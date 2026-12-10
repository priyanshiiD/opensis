jest.mock('../src/models/TimetableEntry', () => ({ find: jest.fn() }));
jest.mock('../src/models/Section', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Subject', () => ({ find: jest.fn() }));
jest.mock('../src/models/Lab', () => ({ find: jest.fn() }));
jest.mock('../src/models/Faculty', () => ({ find: jest.fn() }));
jest.mock('../src/services/timetableSettings', () => ({
  getTimetableSettings: jest.fn(async () => require('../../shared/timetableSlots.json')),
  getTimetableSettingsByScope: jest.fn(async () => ({})),
  validateTimetableSettings: jest.fn(),
  saveTimetableSettings: jest.fn(),
}));
jest.mock('../src/utils/timetablePdf', () => ({
  createTimetablePdf: jest.fn(),
  cleanFilenamePart: value => String(value || '').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, ''),
}));

const TimetableEntry = require('../src/models/TimetableEntry');
const Section = require('../src/models/Section');
const Subject = require('../src/models/Subject');
const Lab = require('../src/models/Lab');
const Faculty = require('../src/models/Faculty');
const { createTimetablePdf } = require('../src/utils/timetablePdf');
const { downloadAdminPdf } = require('../src/controllers/timetableController');

const sectionId = '507f1f77bcf86cd799439011';
const queryWithResult = result => ({
  select: () => ({ lean: async () => result }),
});

beforeEach(() => {
  jest.clearAllMocks();
  Section.findById.mockReturnValue(queryWithResult({
    department: 'IT',
    year: 4,
    sectionName: 'A',
  }));
  const query = {
    populate: () => query,
    sort: () => query,
    lean: async () => [{ _id: 'entry-1', faculty: 'faculty-1' }],
  };
  TimetableEntry.find.mockReturnValue(query);
  Subject.find.mockReturnValue(queryWithResult([]));
  Lab.find.mockReturnValue(queryWithResult([]));
  Faculty.find.mockReturnValue(queryWithResult([]));
});

test('builds the selected section timetable PDF with the HOD signature department', async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

  await downloadAdminPdf({
    query: {
      section: sectionId,
      academicYear: '2026-2027',
      semester: '7',
      term: 'july-december',
    },
  }, res);

  expect(TimetableEntry.find).toHaveBeenCalledWith({
    section: sectionId,
    academicYear: '2026-2027',
    semester: 7,
  });
  expect(createTimetablePdf).toHaveBeenCalledWith(res, expect.objectContaining({
    role: 'admin',
    section: { department: 'IT', year: 4, sectionName: 'A' },
    academicYear: '2026-2027',
    semester: 7,
    term: 'july-december',
    department: 'IT',
    filename: 'Timetable_IT_A_2026_2027_Sem7.pdf',
    entries: [{ _id: 'entry-1', faculty: 'faculty-1', facultyNames: [], facultyName: '' }],
  }));
});

test('rejects an incomplete filter instead of downloading a broader timetable', async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };

  await downloadAdminPdf({ query: { section: sectionId } }, res);

  expect(res.status).toHaveBeenCalledWith(400);
  expect(Section.findById).not.toHaveBeenCalled();
  expect(TimetableEntry.find).not.toHaveBeenCalled();
  expect(createTimetablePdf).not.toHaveBeenCalled();
});
