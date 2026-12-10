jest.mock('../src/models/Student', () => ({ countDocuments: jest.fn(), aggregate: jest.fn() }));
jest.mock('../src/models/Faculty', () => ({ countDocuments: jest.fn(), aggregate: jest.fn() }));
jest.mock('../src/models/Subject', () => ({ countDocuments: jest.fn() }));
jest.mock('../src/models/Lab', () => ({ countDocuments: jest.fn() }));
jest.mock('../src/models/Section', () => ({ countDocuments: jest.fn() }));
jest.mock('../src/utils/departments', () => ({
  normalizeDepartment: jest.fn(value => ({
    'Computer Science and Engineering': 'CSE',
  }[value] || value)),
  departmentLabel: jest.fn(value => value),
  refreshDepartmentDirectory: jest.fn(),
}));

const Student = require('../src/models/Student');
const Faculty = require('../src/models/Faculty');
const Subject = require('../src/models/Subject');
const Lab = require('../src/models/Lab');
const Section = require('../src/models/Section');
const { refreshDepartmentDirectory } = require('../src/utils/departments');
const { buildAdminDashboardReport } = require('../src/services/adminDashboardReport');

beforeEach(() => {
  jest.clearAllMocks();
  Student.countDocuments.mockResolvedValue(24);
  Faculty.countDocuments.mockResolvedValue(6);
  Subject.countDocuments.mockResolvedValue(12);
  Lab.countDocuments.mockResolvedValue(4);
  Section.countDocuments.mockResolvedValue(8);
  Student.aggregate
    .mockResolvedValueOnce([
      { _id: 'CSE', count: 15 },
      { _id: 'Computer Science and Engineering', count: 9 },
    ])
    .mockResolvedValueOnce([
      { _id: 1, count: 10 },
      { _id: 2, count: 8 },
      { _id: 3, count: 6 },
    ]);
  Faculty.aggregate.mockResolvedValue([
    { _id: 'CSE', count: 4 },
    { _id: 'IT', count: 2 },
  ]);
  refreshDepartmentDirectory.mockResolvedValue([
    { code: 'CSE', name: 'Computer Science and Engineering', isActive: true },
    { code: 'IT', name: 'Information Technology', isActive: false },
  ]);
});

test('builds a concise report with canonical department and year distributions', async () => {
  const report = await buildAdminDashboardReport();

  expect(report.totals).toEqual({
    students: 24,
    faculty: 6,
    departments: 1,
    subjects: 12,
    labs: 4,
    sections: 8,
  });
  expect(report.studentsByDepartment).toEqual([
    { label: 'Computer Science and Engineering', count: 24 },
  ]);
  expect(report.studentsByYear).toEqual([
    { year: 1, label: '1st Year', count: 10 },
    { year: 2, label: '2nd Year', count: 8 },
    { year: 3, label: '3rd Year', count: 6 },
  ]);
  expect(report.facultyByDepartment).toEqual([
    { label: 'Computer Science and Engineering', count: 4 },
    { label: 'Information Technology', count: 2 },
  ]);
  expect(Number.isNaN(Date.parse(report.generatedAt))).toBe(false);
});
