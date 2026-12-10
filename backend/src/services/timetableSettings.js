const TimetableSettings = require('../models/TimetableSettings');
const defaultSettings = require('../../../shared/timetableSlots.json');
const academicConfig = require('../../../shared/academicConfig.json');
const { isDepartmentActive, normalizeDepartment } = require('../utils/departments');

const MAX_PERIODS = defaultSettings.maxPeriods;

const normalizeScope = (department, year) => {
  const normalizedDepartment = normalizeDepartment(department).toUpperCase();
  const normalizedYear = Number(year);
  if (!isDepartmentActive(normalizedDepartment) || !academicConfig.YEARS.includes(normalizedYear)) return null;
  return {
    department: normalizedDepartment,
    year: normalizedYear,
    key: `${normalizedDepartment}:${normalizedYear}`,
  };
};

const formatTime = value => {
  const [hour, minute] = value.split(':').map(Number);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`;
};

const withLabels = (settings, scope = {}) => {
  const slots = Object.fromEntries(Object.entries(settings.slots).map(([number, slot]) => [
    number,
    { ...slot, label: `${formatTime(slot.start)} - ${formatTime(slot.end)}` },
  ]));
  return {
    ...settings,
    ...scope,
    slots,
    lunch: {
      ...settings.lunch,
      label: `${formatTime(settings.lunch.start)} - ${formatTime(settings.lunch.end)}`,
    },
  };
};

const getTimetableSettings = async (department, year) => {
  const scope = department && year ? normalizeScope(department, year) : null;
  const scopedSettings = scope
    ? await TimetableSettings.findOne({ key: scope.key }).lean()
    : null;
  const stored = scopedSettings || await TimetableSettings.findOne({ key: 'default' }).lean();
  const slots = stored?.slots || defaultSettings.slots;
  const validSlotNumbers = Object.keys(slots)
    .map(Number)
    .filter(number => Number.isInteger(number) && number >= 1 && number <= MAX_PERIODS)
    .sort((left, right) => left - right);
  return withLabels({
    slots,
    lunch: stored?.lunch || defaultSettings.lunch,
    validDays: defaultSettings.validDays,
    validSlotNumbers,
  }, scope ? { department: scope.department, year: scope.year } : {});
};

const toMinutes = value => {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};

const validateTimetableSettings = input => {
  const errors = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Provide a department, class year, period times, and lunch times.'] };
  }
  const scope = normalizeScope(input.department, input.year);
  if (!scope) errors.push('Select a valid department and class year.');
  if (!input.slots || !input.lunch) errors.push('Provide all period times and lunch times.');
  if (errors.length) return { valid: false, errors };

  const suppliedPeriods = Object.keys(input.slots)
    .map(Number)
    .filter(number => Number.isInteger(number) && number >= 1);
  const periodCount = Number(input.periodCount === undefined || input.periodCount === null
    ? suppliedPeriods.length
    : input.periodCount);
  if (!Number.isInteger(periodCount) || periodCount < 1 || periodCount > MAX_PERIODS) {
    errors.push(`The number of periods must be between 1 and ${MAX_PERIODS}.`);
    return { valid: false, errors };
  }

  const slots = {};
  for (let number = 1; number <= periodCount; number += 1) {
    const slot = input.slots[String(number)];
    const start = toMinutes(slot?.start);
    const end = toMinutes(slot?.end);
    if (start === null || end === null || start >= end) {
      errors.push(`Period ${number} must have valid times, and its end must be after its start.`);
      continue;
    }
    slots[String(number)] = { start: slot.start, end: slot.end };
  }

  const lunchStart = toMinutes(input.lunch.start);
  const lunchEnd = toMinutes(input.lunch.end);
  if (lunchStart === null || lunchEnd === null || lunchStart >= lunchEnd) {
    errors.push('Lunch must have valid times, and its end must be after its start.');
  }

  for (let number = 2; number <= periodCount; number += 1) {
    const previous = slots[String(number - 1)];
    const current = slots[String(number)];
    if (!previous || !current) continue;
    const previousEnd = toMinutes(previous.end);
    const currentStart = toMinutes(current.start);
    if (currentStart < previousEnd) errors.push(`Period ${number} overlaps period ${number - 1}.`);
  }

  if (lunchStart !== null && lunchEnd !== null) {
    Object.entries(slots).forEach(([number, slot]) => {
      if (lunchStart < toMinutes(slot.end) && lunchEnd > toMinutes(slot.start)) {
        errors.push(`Lunch overlaps period ${number}.`);
      }
    });
  }

  if (errors.length) return { valid: false, errors };
  return {
    valid: true,
    errors: [],
    settings: withLabels({
      slots,
      lunch: { start: input.lunch.start, end: input.lunch.end },
      validDays: defaultSettings.validDays,
      validSlotNumbers: Array.from({ length: periodCount }, (_, index) => index + 1),
    }, { department: scope.department, year: scope.year }),
  };
};

const saveTimetableSettings = async settings => {
  const scope = normalizeScope(settings.department, settings.year);
  if (!scope) throw new Error('Cannot save timetable settings without a valid department and class year.');
  return TimetableSettings.findOneAndUpdate(
    { key: scope.key },
    { $set: {
      key: scope.key,
      department: scope.department,
      year: scope.year,
      slots: settings.slots,
      lunch: settings.lunch,
    } },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
};

const getTimetableSettingsByScope = async entries => {
  const scopes = new Map();
  (entries || []).forEach(entry => {
    const section = entry.section || {};
    const scope = normalizeScope(section.department, section.year);
    if (scope) scopes.set(scope.key, scope);
  });
  const settings = await Promise.all([...scopes.values()].map(scope =>
    getTimetableSettings(scope.department, scope.year)
  ));
  return Object.fromEntries(settings.map(item => [`${item.department}:${item.year}`, item]));
};

module.exports = {
  getTimetableSettings,
  getTimetableSettingsByScope,
  validateTimetableSettings,
  saveTimetableSettings,
};
