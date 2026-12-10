jest.mock('../src/models/TimetableSettings', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const TimetableSettings = require('../src/models/TimetableSettings');
const defaultSettings = require('../../shared/timetableSlots.json');
const {
  getTimetableSettings,
  getTimetableSettingsByScope,
  validateTimetableSettings,
  saveTimetableSettings,
} = require('../src/services/timetableSettings');

const clone = value => JSON.parse(JSON.stringify(value));
const queryWithResult = result => ({ lean: async () => result });
const settingsFor = (department, year) => ({
  ...clone(defaultSettings),
  department,
  year,
});

afterEach(() => jest.clearAllMocks());

test('validates custom period durations for a specific department and year', () => {
  const settings = settingsFor('IT', 1);
  settings.slots['1'] = { start: '08:45', end: '09:45' };
  settings.slots['2'] = { start: '09:45', end: '10:35' };

  const result = validateTimetableSettings(settings);

  expect(result.valid).toBe(true);
  expect(result.settings).toMatchObject({ department: 'IT', year: 1 });
  expect(result.settings.slots['1']).toEqual({
    start: '08:45',
    end: '09:45',
    label: '8:45 AM - 9:45 AM',
  });
  expect(result.settings.slots['2'].label).toBe('9:45 AM - 10:35 AM');
});

test('rejects overlapping periods, invalid lunch times, and a missing scope', () => {
  const settings = settingsFor('IT', 1);
  settings.slots['2'] = { start: '09:45', end: '10:45' };
  settings.lunch = { start: '11:30', end: '12:30' };

  const result = validateTimetableSettings(settings);
  const missingScopeResult = validateTimetableSettings({ ...settings, department: '', year: '' });

  expect(result.valid).toBe(false);
  expect(result.errors).toContain('Period 2 overlaps period 1.');
  expect(result.errors).toContain('Lunch overlaps period 3.');
  expect(missingScopeResult.errors).toContain('Select a valid department and class year.');
});

test('allows an editable period count with lunch placed at its configured clock time', () => {
  const settings = settingsFor('IT', 1);
  settings.periodCount = 5;
  settings.slots = {
    '1': { start: '08:00', end: '09:00' },
    '2': { start: '09:00', end: '10:00' },
    '3': { start: '10:00', end: '11:00' },
    '4': { start: '13:00', end: '14:00' },
    '5': { start: '14:00', end: '15:00' },
  };
  settings.lunch = { start: '11:30', end: '12:30' };

  const result = validateTimetableSettings(settings);

  expect(result.valid).toBe(true);
  expect(result.settings.validSlotNumbers).toEqual([1, 2, 3, 4, 5]);
  expect(result.settings.lunch.label).toBe('11:30 AM - 12:30 PM');
});

test('loads a department-year schedule and falls back to the legacy default record', async () => {
  const scopedSettings = clone(defaultSettings);
  scopedSettings.slots['1'] = { start: '08:45', end: '09:45' };
  TimetableSettings.findOne
    .mockReturnValueOnce(queryWithResult({ ...scopedSettings, department: 'IT', year: 1 }))
    .mockReturnValueOnce(queryWithResult(null))
    .mockReturnValueOnce(queryWithResult({ slots: defaultSettings.slots, lunch: defaultSettings.lunch }));

  const scoped = await getTimetableSettings('Information Technology', 1);
  const fallback = await getTimetableSettings('IT', 2);

  expect(TimetableSettings.findOne).toHaveBeenNthCalledWith(1, { key: 'IT:1' });
  expect(TimetableSettings.findOne).toHaveBeenNthCalledWith(2, { key: 'IT:2' });
  expect(TimetableSettings.findOne).toHaveBeenNthCalledWith(3, { key: 'default' });
  expect(scoped.department).toBe('IT');
  expect(scoped.slots['1'].start).toBe('08:45');
  expect(fallback.slots['1'].start).toBe(defaultSettings.slots['1'].start);
});

test('saves each department-year schedule under its own key', async () => {
  TimetableSettings.findOneAndUpdate.mockReturnValue(queryWithResult({}));

  await saveTimetableSettings(settingsFor('IT', 1));
  await saveTimetableSettings(settingsFor('CSE', 1));

  expect(TimetableSettings.findOneAndUpdate.mock.calls.map(([filter]) => filter)).toEqual([
    { key: 'IT:1' },
    { key: 'CSE:1' },
  ]);
});

test('resolves a separate schedule for every department-year in a mixed timetable', async () => {
  TimetableSettings.findOne.mockReturnValue(queryWithResult(null));

  const settingsByScope = await getTimetableSettingsByScope([
    { section: { department: 'Information Technology', year: 1 } },
    { section: { department: 'CSE', year: 2 } },
  ]);

  expect(Object.keys(settingsByScope).sort()).toEqual(['CSE:2', 'IT:1']);
  expect(TimetableSettings.findOne).toHaveBeenNthCalledWith(1, { key: 'IT:1' });
  expect(TimetableSettings.findOne).toHaveBeenNthCalledWith(2, { key: 'CSE:2' });
});
