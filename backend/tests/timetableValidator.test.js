jest.mock('../src/models/TimetableEntry', () => ({
  find: jest.fn(),
}));
jest.mock('../src/models/Subject', () => ({
  findById: jest.fn(),
}));
jest.mock('../src/models/Lab', () => ({
  findById: jest.fn(),
}));
jest.mock('../src/models/Section', () => ({
  findById: jest.fn(),
}));
jest.mock('../src/models/Room', () => ({
  findById: jest.fn(),
}));
jest.mock('../src/models/Faculty', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/User', () => ({
  find: jest.fn(),
}));
jest.mock('../src/models/FacultyTeachingAssignment', () => ({
  find: jest.fn(),
}));
jest.mock('../src/services/timetableSettings', () => ({
  getTimetableSettingsByScope: jest.fn(async entries => {
    const settings = require('../../shared/timetableSlots.json');
    return Object.fromEntries(entries.map(entry => [
      `${entry.section?.department}:${Number(entry.section?.year)}`,
      settings,
    ]));
  }),
}));

const TimetableEntry = require('../src/models/TimetableEntry');
const Subject = require('../src/models/Subject');
const Lab = require('../src/models/Lab');
const Section = require('../src/models/Section');
const Room = require('../src/models/Room');
const Faculty = require('../src/models/Faculty');
const User = require('../src/models/User');
const FacultyTeachingAssignment = require('../src/models/FacultyTeachingAssignment');
const mongoose = require('mongoose');
const { validateEntry, duplicateKeyMessage } = require('../src/services/timetableValidator');
const { getTimetableSettingsByScope } = require('../src/services/timetableSettings');

const queryWithResult = result => ({
  select: () => ({ lean: async () => result }),
});

const conflictQueryWithResult = result => {
  const query = {
    populate: () => query,
    lean: async () => result,
  };
  return query;
};

const baseEntry = overrides => ({
  section: 'section-1',
  batch: null,
  day: 1,
  startSlot: 1,
  slotCount: 1,
  subject: 'subject-1',
  faculty: 'faculty-1',
  room: 'room-1',
  academicYear: '2026-2027',
  semester: 5,
  ...overrides,
});

beforeEach(() => {
  getTimetableSettingsByScope.mockImplementation(async entries => {
    const settings = require('../../shared/timetableSlots.json');
    return Object.fromEntries(entries.map(entry => [
      `${entry.section?.department}:${Number(entry.section?.year)}`,
      settings,
    ]));
  });
});

function arrange({ subjectType = 'theory', batches = ['A1', 'A2'], conflicts = [[], [], []] } = {}) {
  Subject.findById.mockReturnValue(queryWithResult({ type: subjectType, code: 'CS101', name: 'Algorithms', facultyId: 'faculty-profile' }));
  Lab.findById.mockReturnValue(queryWithResult({ type: 'lab', code: 'CS102', name: 'Algorithms Lab', facultyId: 'faculty-profile' }));
  Faculty.findOne.mockReturnValue(queryWithResult({ _id: 'faculty-profile' }));
  Faculty.find.mockReturnValue(queryWithResult([{ _id: 'faculty-profile', userId: 'faculty-1', firstName: 'Faculty', lastName: 'One' }]));
  FacultyTeachingAssignment.find.mockReturnValue(queryWithResult([{ facultyId: 'faculty-profile' }]));
  User.find.mockReturnValue(queryWithResult([{ _id: 'faculty-1', role: 'faculty', isActive: true }]));
  Section.findById.mockReturnValue(queryWithResult({ department: 'IT', year: 3, sectionName: 'A', batches }));
  Room.findById.mockReturnValue(queryWithResult({
    building: 'ATC',
    roomNo: '101',
    name: 'ATC-101',
    type: subjectType === 'lab' ? 'lab' : 'classroom',
  }));
  conflicts.forEach(conflict => TimetableEntry.find.mockReturnValueOnce(conflictQueryWithResult(conflict)));
}

afterEach(() => jest.resetAllMocks());

test('rejects a lab that crosses lunch from slot 3 to slot 4', async () => {
  arrange({ subjectType: 'lab' });
  const result = await validateEntry(baseEntry({ batch: 'A1', startSlot: 3, slotCount: 2 }));
  expect(result.valid).toBe(false);
  expect(result.errors).toContain('Lab rule: a lab cannot overlap the configured lunch break.');
  expect(TimetableEntry.find).not.toHaveBeenCalled();
});

test('reports a faculty double booking with section and subject', async () => {
  arrange({ conflicts: [[{
    day: 1,
    startSlot: 1,
    slotCount: 1,
    semester: 5,
    faculty: { email: 'Prof MK' },
    section: { department: 'CSE', year: 2, sectionName: 'B' },
    subject: { code: 'DB201' },
  }], [], []] });
  const result = await validateEntry(baseEntry());
  expect(result.errors).toContain('Prof MK is already assigned on Monday 9:00 AM-10:00 AM to Computer Science, 2nd Year, Sem 5, Section B (Subject: DB201).');
});

test('uses the conflicting section schedule when reporting a faculty time clash', async () => {
  const customSettings = JSON.parse(JSON.stringify(require('../../shared/timetableSlots.json')));
  customSettings.slots['1'] = { start: '08:45', end: '09:45' };
  getTimetableSettingsByScope.mockResolvedValueOnce({ 'CSE:2': customSettings });
  arrange({ conflicts: [[{
    day: 1,
    startSlot: 1,
    slotCount: 1,
    faculty: { email: 'Prof MK' },
    section: { department: 'CSE', year: 2, sectionName: 'B' },
    subject: { code: 'DB201' },
  }], [], []] });

  const result = await validateEntry(baseEntry());

  expect(result.errors[0]).toContain('Monday 8:45 AM-9:45 AM');
});

test('detects a resource clash between different period numbers when their times overlap', async () => {
  const customSettings = JSON.parse(JSON.stringify(require('../../shared/timetableSlots.json')));
  customSettings.slots['1'] = { start: '08:30', end: '09:30' };
  customSettings.slots['2'] = { start: '09:30', end: '10:30' };
  getTimetableSettingsByScope.mockResolvedValueOnce({ 'CSE:2': customSettings });
  arrange({ conflicts: [[{
    day: 1,
    startSlot: 2,
    slotCount: 1,
    faculty: { email: 'Prof MK' },
    section: { department: 'CSE', year: 2, sectionName: 'B' },
    subject: { code: 'DB201' },
  }], [], []] });

  const result = await validateEntry(baseEntry());

  expect(result.errors[0]).toContain('Monday 9:30 AM-10:30 AM');
});

test('reports a room clash', async () => {
  arrange({ conflicts: [[], [{
    day: 1,
    startSlot: 1,
    slotCount: 1,
    semester: 5,
    room: { name: 'ATC-101' },
    section: { department: 'IT', year: 3, sectionName: 'C' },
    subject: { name: 'Networks' },
  }], []] });
  const result = await validateEntry(baseEntry());
  expect(result.errors).toContain('ATC-101 is already allocated on Monday 9:00 AM-10:00 AM to Information Technology, 3rd Year, Sem 5, Section C (Subject: Networks).');
});

test('reports a theory entry against any existing batch in the section', async () => {
  arrange({ conflicts: [[], [], [{
    batch: 'A1',
    section: { department: 'IT', year: 3, sectionName: 'A' },
    subject: { code: 'OS301' },
  }]] });
  const result = await validateEntry(baseEntry());
  expect(result.errors).toContain('Section conflict: Information Technology, 3rd Year, Sem —, Section A, Batch A1 already has OS301 in an overlapping slot.');
});

test('allows A1 and A2 labs at the same time in different rooms', async () => {
  arrange({ subjectType: 'lab' });
  const result = await validateEntry(baseEntry({ batch: 'A1', startSlot: 5, slotCount: 2 }));
  expect(result).toEqual({ valid: true, errors: [] });
});

test('ignores the entry being edited', async () => {
  arrange();
  const result = await validateEntry(baseEntry(), '507f1f77bcf86cd799439011');
  expect(result.valid).toBe(true);
  expect(TimetableEntry.find).toHaveBeenCalledWith(expect.objectContaining({
    _id: { $ne: expect.any(mongoose.Types.ObjectId) },
  }));
});

test('rejects a batch that is not part of the section', async () => {
  arrange({ subjectType: 'lab' });
  const result = await validateEntry(baseEntry({ batch: 'B9', slotCount: 2 }));
  expect(result.errors).toContain('Batch error: batch B9 is not part of section A.');
  expect(TimetableEntry.find).not.toHaveBeenCalled();
});

test('rejects an entry extending beyond the final slot', async () => {
  arrange({ subjectType: 'lab' });
  const result = await validateEntry(baseEntry({ batch: 'A1', startSlot: 7, slotCount: 2 }));
  expect(result.errors).toContain('Slot range error: the entry must fit within the 7 periods configured for this schedule (ends by 4:00 PM - 5:00 PM).');
});

test('rejects a theory entry with a batch', async () => {
  arrange();
  const result = await validateEntry(baseEntry({ batch: 'A1' }));
  expect(result.errors).toContain('Theory rule: a theory entry must have batch set to null.');
  expect(TimetableEntry.find).not.toHaveBeenCalled();
});

test('rejects a semester that does not belong to the section year', async () => {
  arrange();
  const result = await validateEntry(baseEntry({ semester: 3 }));
  expect(result.errors).toContain('Academic validation error: semester is not allowed for the selected year.');
  expect(TimetableEntry.find).not.toHaveBeenCalled();
});

test('rejects a section name that is not allowed for its year', async () => {
  arrange();
  Section.findById.mockReturnValue(queryWithResult({ department: 'IT', year: 3, sectionName: 'N', batches: ['A1'] }));
  const result = await validateEntry(baseEntry({ batch: null }));
  expect(result.errors).toContain('Academic validation error: section is not allowed for the selected year.');
  expect(TimetableEntry.find).not.toHaveBeenCalled();
});

test('rejects labs that start at lunch or the final slot', async () => {
  arrange({ subjectType: 'lab' });
  const lunch = await validateEntry(baseEntry({ startSlot: 3, slotCount: 2, batch: 'A1' }));
  expect(lunch.errors).toContain('Lab rule: a lab cannot overlap the configured lunch break.');

  arrange({ subjectType: 'lab' });
  const afterHours = await validateEntry(baseEntry({ startSlot: 7, slotCount: 2, batch: 'A1' }));
  expect(afterHours.errors).toContain('Slot range error: the entry must fit within the 7 periods configured for this schedule (ends by 4:00 PM - 5:00 PM).');
});

test('allows different lab batches at the same time while checking both lab slots', async () => {
  arrange({ subjectType: 'lab' });
  const result = await validateEntry(baseEntry({ startSlot: 5, slotCount: 2, batch: 'A2' }));
  expect(result).toEqual({ valid: true, errors: [] });
  expect(TimetableEntry.find).toHaveBeenNthCalledWith(1, expect.objectContaining({ day: 1, academicYear: '2026-2027' }));
  expect(TimetableEntry.find).toHaveBeenNthCalledWith(2, expect.objectContaining({ day: 1, academicYear: '2026-2027' }));
  expect(TimetableEntry.find).toHaveBeenNthCalledWith(3, expect.objectContaining({ slots: { $in: [5, 6] } }));
});

test('reports a conflict when another class uses a lab second slot', async () => {
  arrange({
    subjectType: 'lab',
    conflicts: [[{
      day: 1,
      startSlot: 6,
      slotCount: 1,
      slots: [6],
      semester: 5,
      faculty: { email: 'Faculty B' },
      section: { department: 'IT', year: 3, sectionName: 'B' },
      subject: { code: 'DB301' },
    }], [], []],
  });

  const result = await validateEntry(baseEntry({ startSlot: 5, slotCount: 2, batch: 'A1' }));
  expect(result.valid).toBe(false);
  expect(result.errors[0]).toContain('Faculty B is already assigned');
});

test('rejects a faculty that is not assigned to the selected subject', async () => {
  arrange();
  Faculty.find.mockReturnValue(queryWithResult([]));
  Faculty.findOne.mockReturnValue(queryWithResult({ _id: 'different-faculty-profile' }));
  const result = await validateEntry(baseEntry());
  expect(result.badRequestErrors).toContain('Faculty error: the selected faculty is not assigned to this subject.');
});

test('converts duplicate faculty and room keys into conflict messages', () => {
  expect(duplicateKeyMessage({ code: 11000, keyPattern: { faculty: 1, day: 1, slots: 1 } }))
    .toBe('Faculty conflict: this faculty is already booked for an overlapping slot.');
  expect(duplicateKeyMessage({ code: 11000, keyPattern: { room: 1, day: 1, slots: 1 } }))
    .toBe('Room conflict: this room is already booked for an overlapping slot.');
});

test('allows a lab with multiple eligible faculty members', async () => {
  arrange({ subjectType: 'lab' });
  Faculty.find.mockReturnValue(queryWithResult([
    { _id: 'faculty-profile-1', userId: 'faculty-1', firstName: 'Faculty', lastName: 'One' },
    { _id: 'faculty-profile-2', userId: 'faculty-2', firstName: 'Faculty', lastName: 'Two' },
  ]));
  FacultyTeachingAssignment.find.mockReturnValue(queryWithResult([
    { facultyId: 'faculty-profile-1' },
    { facultyId: 'faculty-profile-2' },
  ]));
  User.find.mockReturnValue(queryWithResult([
    { _id: 'faculty-1', role: 'faculty', isActive: true },
    { _id: 'faculty-2', role: 'faculty', isActive: true },
  ]));

  const result = await validateEntry(baseEntry({
    subjectType: 'Lab',
    faculties: ['faculty-1', 'faculty-2'],
    startSlot: 1,
    slotCount: 2,
    batch: 'A1',
  }));
  expect(result.valid).toBe(true);
  expect(result.errors).toEqual([]);
});

test('rejects a theory entry when multiple faculty members are provided', async () => {
  arrange({ subjectType: 'theory' });
  const result = await validateEntry(baseEntry({
    faculties: ['faculty-1', 'faculty-2'],
  }));
  expect(result.valid).toBe(false);
  expect(result.errors).toContain('Theory rule: theory classes must have exactly one faculty member.');
});

test('detects a conflict when a secondary faculty member has an overlapping class', async () => {
  arrange({
    subjectType: 'lab',
    conflicts: [[{
      day: 1,
      startSlot: 1,
      slotCount: 2,
      slots: [1, 2],
      semester: 5,
      faculty: { _id: 'faculty-2', email: 'prof2@college.edu', name: 'Prof Two' },
      section: { department: 'IT', year: 3, sectionName: 'B' },
      subject: { code: 'CS302' },
    }], [], []],
  });
  Faculty.find.mockReturnValue(queryWithResult([
    { _id: 'faculty-profile-1', userId: 'faculty-1', firstName: 'Faculty', lastName: 'One' },
    { _id: 'faculty-profile-2', userId: 'faculty-2', firstName: 'Faculty', lastName: 'Two' },
  ]));
  FacultyTeachingAssignment.find.mockReturnValue(queryWithResult([
    { facultyId: 'faculty-profile-1' },
    { facultyId: 'faculty-profile-2' },
  ]));
  User.find.mockReturnValue(queryWithResult([
    { _id: 'faculty-1', role: 'faculty', isActive: true },
    { _id: 'faculty-2', role: 'faculty', isActive: true },
  ]));

  const result = await validateEntry(baseEntry({
    subjectType: 'Lab',
    faculties: ['faculty-1', 'faculty-2'],
    startSlot: 1,
    slotCount: 2,
    batch: 'A1',
  }));
  expect(result.valid).toBe(false);
  expect(result.errors.some(err => err.includes('Prof Two is already assigned'))).toBe(true);
});

test('rejects a lab faculty member who is not assigned in the academic scheme', async () => {
  arrange({ subjectType: 'lab' });
  Faculty.find.mockReturnValue(queryWithResult([
    { _id: 'faculty-profile-1', userId: 'faculty-1', firstName: 'Faculty', lastName: 'One' },
    { _id: 'unauthorized-profile', userId: 'unauthorized-user', firstName: 'Unauthorized', lastName: 'Faculty' },
  ]));
  FacultyTeachingAssignment.find.mockReturnValue(queryWithResult([
    { facultyId: 'faculty-profile-1' },
  ]));
  User.find.mockReturnValue(queryWithResult([
    { _id: 'faculty-1', role: 'faculty', isActive: true },
    { _id: 'unauthorized-user', role: 'faculty', isActive: true },
  ]));

  const result = await validateEntry(baseEntry({
    subjectType: 'Lab',
    faculties: ['faculty-1', 'unauthorized-user'],
    startSlot: 1,
    slotCount: 2,
    batch: 'A1',
  }));
  expect(result.valid).toBe(false);
  expect(result.badRequestErrors.some(err => err.includes('is not assigned to this lab in the academic scheme'))).toBe(true);
});
