const Department = require('../models/Department');
const {
  isDepartmentRegistered,
  findDepartmentReferences,
  findDepartmentReferencesForDirectory,
  refreshDepartmentDirectory,
} = require('../utils/departments');
const { BRANCH_PREFIXES } = require('../utils/subjectCode');
const reservedSubjectPrefixes = new Set(Object.values(BRANCH_PREFIXES));

const createDepartmentCode = (name) => {
  const words = name.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const candidates = new Set();
  const initials = words.map(word => word[0]).join('');
  if (initials.length >= 2) candidates.add(initials.slice(0, 4));
  words.forEach((word) => {
    for (let length = 2; length <= Math.min(4, word.length); length += 1) {
      candidates.add(word.slice(0, length));
    }
  });
  if (words.length > 1) {
    for (let length = 2; length <= Math.min(4, words[0].length); length += 1) {
      candidates.add(`${words[0].slice(0, length)}${initials.slice(1, 5 - length)}`);
    }
  }
  return [...candidates].find(code => /^[A-Z]{2,4}$/.test(code)
    && !reservedSubjectPrefixes.has(code)
    && !isDepartmentRegistered(code));
};

exports.listDepartments = async (req, res) => {
  try {
    const departments = (await refreshDepartmentDirectory()).filter(department => department.isActive !== false);
    return res.json({ success: true, data: { departments } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.listAllDepartments = async (req, res) => {
  try {
    const departments = await refreshDepartmentDirectory();
    const referencesByCode = await findDepartmentReferencesForDirectory(departments);
    const departmentsWithUsage = departments.map((department) => {
      const references = referencesByCode.get(department.code) || [];
      return { ...department, references, canDelete: references.length === 0 };
    });
    return res.json({ success: true, data: { departments: departmentsWithUsage } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.createDepartment = async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().replace(/\s+/g, ' ');
    if (!name) return res.status(400).json({ success: false, message: 'Department name is required.' });
    if (name.length > 100) return res.status(400).json({ success: false, message: 'Department name must be 100 characters or fewer.' });

    await refreshDepartmentDirectory();
    if (isDepartmentRegistered(name)) {
      return res.status(409).json({ success: false, message: 'This department already exists. Restore it from the department list if it was removed.' });
    }

    const code = createDepartmentCode(name);
    if (!code) {
      return res.status(409).json({
        success: false,
        message: 'Could not generate an available 2-4 letter department code. Please choose a more specific name.',
      });
    }
    const department = await Department.create({ code, name });
    await refreshDepartmentDirectory();
    return res.status(201).json({ success: true, data: { department } });
  } catch (error) {
    if (error.code === 11000) {
      const conflictFields = Object.keys(error.keyPattern || {});
      if (conflictFields.some(field => ['value', 'normalizedValue', 'normalizedLabel', 'label'].includes(field))) {
        return res.status(409).json({
          success: false,
          code: 'LEGACY_DEPARTMENT_INDEX',
          message: 'The department database still has an obsolete unique index. Restart the backend to apply its migration; this is a database index conflict, not a name conflict.',
        });
      }
      if (conflictFields.includes('code')) {
        return res.status(409).json({
          success: false,
          code: 'DEPARTMENT_CODE_CONFLICT',
          message: `Generated department code "${error.keyValue?.code || 'unknown'}" is already assigned. This is a code conflict, not a duplicate department name.`,
        });
      }
      return res.status(409).json({
        success: false,
        code: 'DEPARTMENT_UNIQUE_CONFLICT',
        message: `The database reported a uniqueness conflict${conflictFields.length ? ` on ${conflictFields.join(', ')}` : ''}. This does not confirm that the department name already exists.`,
      });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.deleteDepartment = async (req, res) => {
  try {
    await refreshDepartmentDirectory();
    const code = String(req.params.code || '').trim().toUpperCase();
    const department = await Department.findOne({ code }).lean();
    if (!department) return res.status(404).json({ success: false, message: 'Department not found.' });
    if (department.isActive === false) {
      return res.status(409).json({ success: false, message: 'This department has already been removed.' });
    }

    const references = await findDepartmentReferences(code);
    if (references.length) {
      return res.status(409).json({
        success: false,
        message: `Cannot remove this department while it is used by ${references.join(', ')}. Reassign or remove those records first.`,
        data: { references },
      });
    }

    await Department.updateOne({ code }, { $set: { isActive: false } });
    await refreshDepartmentDirectory();
    const removed = await Department.findOne({ code }).lean();
    return res.json({ success: true, data: { department: removed } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.restoreDepartment = async (req, res) => {
  try {
    await refreshDepartmentDirectory();
    const code = String(req.params.code || '').trim().toUpperCase();
    const department = await Department.findOne({ code }).lean();
    if (!department) return res.status(404).json({ success: false, message: 'Department not found.' });
    if (department.isActive !== false) {
      return res.status(409).json({ success: false, message: 'This department is already active.' });
    }

    await Department.updateOne({ code }, { $set: { isActive: true } });
    await refreshDepartmentDirectory();
    const restored = await Department.findOne({ code }).lean();
    return res.json({ success: true, data: { department: restored } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};