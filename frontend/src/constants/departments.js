import academicConfig from '../../../shared/academicConfig.json';

const normalizeKey = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/&/g, 'and')
  .replace(/\s+/g, ' ');

const departmentLookup = new Map();
const departmentLabels = new Map();
export const DEPARTMENT_OPTIONS = [];

export const setDepartmentDirectory = (departments) => {
  departmentLookup.clear();
  departmentLabels.clear();
  DEPARTMENT_OPTIONS.splice(0, DEPARTMENT_OPTIONS.length);
  (departments || []).forEach((department) => {
    const value = String(department.code || department.value || '').trim().toUpperCase();
    if (!value) return;
    const label = String(department.name || value).trim();
    const aliases = department.aliases || [];
    [value, label, ...aliases].forEach((alias) => {
      departmentLookup.set(normalizeKey(alias), value);
    });
    departmentLabels.set(value, label);
    DEPARTMENT_OPTIONS.push({ value, label });
  });
};

setDepartmentDirectory((academicConfig.DEPARTMENTS || []).map((value) => ({
  code: value,
  name: academicConfig.DEPARTMENT_LABELS?.[value] || value,
  aliases: academicConfig.DEPARTMENT_ALIASES?.[value] || [],
})));

export const getDepartmentValue = (value) => {
  const normalized = normalizeKey(value);
  if (!normalized) return '';
  return departmentLookup.get(normalized) || String(value).trim();
};

export const getDepartmentLabel = (value) => {
  const canonical = getDepartmentValue(value);
  return departmentLabels.get(canonical) || canonical || '';
};

export const departmentMatches = (left, right) => {
  const leftValue = getDepartmentValue(left);
  const rightValue = getDepartmentValue(right);
  return Boolean(leftValue && rightValue && leftValue === rightValue);
};

export default DEPARTMENT_OPTIONS;
