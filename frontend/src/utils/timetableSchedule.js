import { getDepartmentValue } from '../constants/departments';

const toMinutes = value => {
  const [hours, minutes] = String(value || '').split(':').map(Number);
  return hours * 60 + minutes;
};

export const getTimetableSettingsForEntry = (entry, settingsByScope, fallback) => {
  const section = entry.section || {};
  const department = getDepartmentValue(section.department).toUpperCase();
  return settingsByScope?.[`${department}:${Number(section.year)}`] || fallback;
};

export const getLabStartSlots = settings => settings.validSlotNumbers.filter(number => {
  const first = settings.slots[String(number)];
  const second = settings.slots[String(number + 1)];
  if (!first || !second) return false;
  const lunchStart = toMinutes(settings.lunch.start);
  const lunchEnd = toMinutes(settings.lunch.end);
  return !(lunchStart < toMinutes(second.end) && lunchEnd > toMinutes(first.start));
});
