const academicConfig = require('../../../shared/academicConfig.json');

const normalizeKey = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/&/g, 'and')
  .replace(/\s+/g, ' ');

const departmentLookup = new Map();
const aliasesByDepartment = new Map();
const activeDepartmentCodes = new Set();

const setDepartmentDirectory = (departments) => {
  departmentLookup.clear();
  aliasesByDepartment.clear();
  activeDepartmentCodes.clear();
  (departments || []).forEach((department) => {
    const code = String(department.code || department.value || '').trim().toUpperCase();
    if (!code) return;
    const values = Array.from(new Set([
      code,
      department.name,
      ...(department.aliases || []),
    ].filter(Boolean)));
    aliasesByDepartment.set(code, values);
    if (department.isActive !== false) activeDepartmentCodes.add(code);
    values.forEach((alias) => departmentLookup.set(normalizeKey(alias), code));
  });
};

setDepartmentDirectory((academicConfig.DEPARTMENTS || []).map((code) => ({
  code,
  name: academicConfig.DEPARTMENT_LABELS?.[code] || code,
  aliases: academicConfig.DEPARTMENT_ALIASES?.[code] || [],
})));

const normalizeDepartment = (value) => {
  const normalized = normalizeKey(value);
  if (!normalized) return '';
  return departmentLookup.get(normalized) || String(value).trim();
};

const departmentValues = (value) => {
  const canonical = normalizeDepartment(value);
  return aliasesByDepartment.get(canonical) || (canonical ? [canonical] : []);
};

const departmentLabel = (value) => {
  const canonical = normalizeDepartment(value);
  const aliases = aliasesByDepartment.get(canonical) || [];
  return aliases.find(alias => normalizeKey(alias) !== normalizeKey(canonical)) || canonical || '';
};

const departmentMatches = (left, right) => {
  const leftValue = normalizeDepartment(left);
  const rightValue = normalizeDepartment(right);
  return Boolean(leftValue && rightValue && leftValue === rightValue);
};

const isDepartmentRegistered = (value) => departmentLookup.has(normalizeKey(value));
const isDepartmentActive = (value) => activeDepartmentCodes.has(normalizeDepartment(value));

const departmentReferenceModels = [
  ['Student', 'branch', 'students'],
  ['StudentAcademicHistory', 'branch', 'student academic history'],
  ['Faculty', 'department', 'faculty'],
  ['Subject', 'branch', 'subjects'],
  ['Lab', 'branch', 'labs'],
  ['Section', 'department', 'sections'],
  ['FacultyTeachingAssignment', 'branch', 'teaching assignments'],
  ['HodSignature', 'department', 'HOD signatures'],
  ['AdmitCard', 'branch', 'admit cards'],
  ['Attendance', 'branch', 'attendance'],
  ['ResultUploadBatch', 'department', 'result uploads'],
  ['SubjectMarks', 'department', 'subject marks'],
  ['ResultLock', 'department', 'result locks'],
  ['MstMark', 'branch', 'MST marks'],
  ['Notice', 'branch', 'notices'],
  ['Result', 'branch', 'results'],
];

const findDepartmentReferencesForDirectory = async (departments) => {
  const valuesByCode = new Map(departments.map(department => [
    String(department.code).trim().toUpperCase(),
    departmentValues(department.code),
  ]));
  const values = [...new Set([...valuesByCode.values()].flat())];
  if (!values.length) return new Map();

  const usages = await Promise.all(departmentReferenceModels.map(async ([modelName, field, label]) => {
    const Model = require(`../models/${modelName}`);
    const matches = await Model.distinct(field, { [field]: { $in: values } })
      .collation({ locale: 'en', strength: 2 });
    return { label, matches };
  }));

  return new Map([...valuesByCode.entries()].map(([code, departmentAliases]) => {
    const normalizedAliases = new Set(departmentAliases.map(normalizeKey));
    const references = usages
      .filter(usage => usage.matches.some(value => normalizedAliases.has(normalizeKey(value))))
      .map(usage => usage.label);
    return [code, references];
  }));
};

const findDepartmentReferences = async (value) => {
  const code = normalizeDepartment(value).toUpperCase();
  const referencesByCode = await findDepartmentReferencesForDirectory([{ code }]);
  return referencesByCode.get(code) || [];
};

const migrateLegacyDepartmentIndex = async (Department) => {
  let indexes;
  try {
    indexes = await Department.collection.indexes();
  } catch (error) {
    if (error.code === 26 || error.codeName === 'NamespaceNotFound') return;
    throw error;
  }

  const declaredUniqueIndexes = new Set(Department.schema.indexes()
    .filter(([, options]) => options.unique)
    .map(([key]) => JSON.stringify(Object.entries(key))));
  const schemaPaths = new Set(Object.keys(Department.schema.paths));
  const legacyIndexes = indexes.filter((index) => (
    index.unique
    && index.name !== '_id_'
    && !declaredUniqueIndexes.has(JSON.stringify(Object.entries(index.key || {})))
  ));
  const legacyFields = new Set(['value', 'normalizedValue', 'normalizedLabel', 'label']);
  legacyIndexes.forEach((index) => {
    Object.keys(index.key || {}).forEach((field) => {
      if (!schemaPaths.has(field)) legacyFields.add(field);
    });
  });
  const legacyFieldList = [...legacyFields].filter(field => !schemaPaths.has(field));

  const legacyDepartments = await Department.collection
    .find({
      $or: [
        ...legacyFieldList.map(field => ({ [field]: { $exists: true } })),
        { code: { $exists: false } },
        { code: null },
        { code: '' },
      ],
    })
    .toArray();

  for (const legacy of legacyDepartments) {
    const value = String(legacy.value || '').trim();
    const normalizedValue = String(legacy.normalizedValue || '').trim();
    const normalizedLabel = String(legacy.normalizedLabel || '').trim();
    const legacyValues = legacyFieldList
      .map(field => legacy[field])
      .filter(fieldValue => typeof fieldValue === 'string' && fieldValue.trim());
    const aliasValues = legacyFieldList
      .filter(field => field !== 'label')
      .map(field => legacy[field])
      .filter(fieldValue => typeof fieldValue === 'string' && fieldValue.trim());
    const source = value || normalizedValue || normalizedLabel || legacy.label || legacy.name || legacyValues[0];
    const mappedCode = String(legacy.code || normalizeDepartment(source)).trim().toUpperCase();
    const code = legacy.code || isDepartmentRegistered(source)
      ? mappedCode
      : mappedCode.replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (!source || !code) continue;

    const name = String(legacy.name || legacy.label || normalizedLabel || value || normalizedValue || source).trim();
    const aliases = [...new Set([...(legacy.aliases || []), ...aliasValues])];
    const existing = await Department.collection.findOne({
      code,
      _id: { $ne: legacy._id },
    });

    if (existing) {
      await Department.collection.updateOne(
        { _id: existing._id },
        { $set: { name: existing.name || name, aliases: [...new Set([...(existing.aliases || []), ...aliases])] } },
      );
      await Department.collection.deleteOne({ _id: legacy._id });
    } else {
      await Department.collection.updateOne(
        { _id: legacy._id },
        { $set: { code, name, aliases } },
      );
    }
  }

  await Promise.all(legacyIndexes.map(index => Department.collection.dropIndex(index.name)));
  if (legacyFieldList.length) {
    const unset = Object.fromEntries(legacyFieldList.map(field => [field, '']));
    await Department.collection.updateMany(
      { $or: legacyFieldList.map(field => ({ [field]: { $exists: true } })) },
      { $unset: unset },
    );
  }
};

const refreshDepartmentDirectory = async () => {
  const Department = require('../models/Department');
  await migrateLegacyDepartmentIndex(Department);
  await Promise.all((academicConfig.DEPARTMENTS || []).map((code) => Department.updateOne(
    { code },
    {
      $setOnInsert: {
        code,
        name: academicConfig.DEPARTMENT_LABELS?.[code] || code,
        aliases: academicConfig.DEPARTMENT_ALIASES?.[code] || [],
        isActive: true,
      },
    },
    { upsert: true },
  )));
  const departments = await Department.find({ code: { $type: 'string', $ne: '' } }).sort({ name: 1 }).lean();
  setDepartmentDirectory(departments);
  return departments;
};

const initializeDepartmentDirectory = async () => {
  const Department = require('../models/Department');
  await refreshDepartmentDirectory();
  const [facultyDepartments, studentBranches, subjectBranches, labBranches, sectionDepartments] = await Promise.all([
    require('../models/Faculty').distinct('department'),
    require('../models/Student').distinct('branch'),
    require('../models/Subject').distinct('branch'),
    require('../models/Lab').distinct('branch'),
    require('../models/Section').distinct('department'),
  ]);
  const legacyDepartments = [...new Set([
    ...facultyDepartments,
    ...studentBranches,
    ...subjectBranches,
    ...labBranches,
    ...sectionDepartments,
  ].filter(Boolean).map(value => String(value).trim()).filter(Boolean))];

  for (const value of legacyDepartments) {
    if (isDepartmentRegistered(value)) continue;
    const code = value.toUpperCase();
    await Department.updateOne(
      { code },
      { $setOnInsert: { code, name: value, aliases: [value] } },
      { upsert: true },
    );
  }
  const departments = await refreshDepartmentDirectory();
  await Department.createIndexes();
  return departments;
};

module.exports = {
  normalizeDepartment,
  departmentValues,
  departmentLabel,
  departmentMatches,
  isDepartmentRegistered,
  isDepartmentActive,
  findDepartmentReferences,
  findDepartmentReferencesForDirectory,
  setDepartmentDirectory,
  refreshDepartmentDirectory,
  initializeDepartmentDirectory,
};
