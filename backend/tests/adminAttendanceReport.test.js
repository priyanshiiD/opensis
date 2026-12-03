jest.mock('../src/models/AttendanceSubmission', () => ({ find: jest.fn() }));
jest.mock('../src/models/FacultyTeachingAssignment', () => ({ find: jest.fn() }));
jest.mock('../src/models/LabBatch', () => ({ find: jest.fn() }));
jest.mock('../src/models/Student', () => ({ find: jest.fn() }));
jest.mock('../src/models/StudentAcademicHistory', () => ({ find: jest.fn() }));
jest.mock('../src/models/Subject', () => ({ find: jest.fn() }));
jest.mock('../src/models/Lab', () => ({ find: jest.fn() }));

const AttendanceSubmission = require('../src/models/AttendanceSubmission');
const FacultyTeachingAssignment = require('../src/models/FacultyTeachingAssignment');
const LabBatch = require('../src/models/LabBatch');
const Student = require('../src/models/Student');
const StudentAcademicHistory = require('../src/models/StudentAcademicHistory');
const Subject = require('../src/models/Subject');
const Lab = require('../src/models/Lab');
const { attendanceSubmissionScopeKey } = require('../src/services/attendanceSubmission');
const { buildAdminAttendanceDashboard } = require('../src/services/adminAttendanceDashboard');

const session = '2026-2027';
const subject = {
  _id: 'subject-1',
  code: 'IT101',
  name: 'Programming',
  branch: 'IT',
  semester: 1,
  session,
};
const faculty = { _id: 'faculty-1', firstName: 'Asha', lastName: 'Sharma' };
const profiles = [
  { _id: 'student-1', enrollmentNo: '1001', firstName: 'A', lastName: 'One', branch: 'IT', currentSemester: 1, year: 1, section: 'A' },
  { _id: 'student-2', enrollmentNo: '1002', firstName: 'B', lastName: 'Two', branch: 'IT', currentSemester: 1, year: 1, section: 'A' },
];

const makeQuery = value => {
  const query = {
    select: () => query,
    populate: () => query,
    sort: () => query,
    lean: async () => value,
  };
  return query;
};

const makeSubmission = (month, statuses, status = 'approved') => {
  const date = `${month}-10`;
  return {
    _id: `submission-${month}`,
    scopeKey: attendanceSubmissionScopeKey({
      facultyId: faculty._id,
      itemType: 'class',
      itemId: subject._id,
      session,
      semester: 1,
      month,
      batch: '',
    }),
    facultyId: faculty._id,
    itemId: subject._id,
    itemType: 'class',
    itemCode: subject.code,
    itemName: subject.name,
    department: 'IT',
    year: 1,
    semester: 1,
    session,
    month,
    batch: '',
    status,
    submittedAt: new Date(`${date}T12:00:00.000Z`),
    reviewedAt: new Date(`${date}T13:00:00.000Z`),
    sessionDates: [date],
    students: profiles.map((profile, index) => ({
      studentId: profile._id,
      enrollmentNo: profile.enrollmentNo,
      studentName: `${profile.firstName} ${profile.lastName}`,
      attendance: [{ date, status: statuses[index] }],
    })),
  };
};

let submissions;
let filters;

beforeEach(() => {
  jest.clearAllMocks();
  filters = { session, department: 'IT', year: 1, semester: 1 };
  submissions = [
    makeSubmission('2026-07', ['present', 'present']),
    makeSubmission('2026-08', ['present', 'absent']),
    makeSubmission('2026-09', ['absent', 'absent']),
    makeSubmission('2026-10', ['present', 'present']),
    makeSubmission('2026-11', ['present', 'absent']),
  ];
  AttendanceSubmission.find.mockImplementation(query => makeQuery(
    query.status === 'approved' ? submissions.filter(item => item.status === 'approved') : submissions,
  ));
  FacultyTeachingAssignment.find.mockReturnValue(makeQuery([{
    facultyId: faculty,
    itemType: 'class',
    subjectId: subject,
  }]));
  LabBatch.find.mockReturnValue(makeQuery([]));
  StudentAcademicHistory.find.mockReturnValue(makeQuery(profiles.map(profile => ({
    studentId: profile._id,
    session,
    semester: 1,
    year: 1,
    branch: 'IT',
    section: profile.section,
  }))));
  Student.find.mockImplementation(query => makeQuery(
    query._id?.$in
      ? profiles.filter(profile => query._id.$in.includes(profile._id))
      : [],
  ));
  Subject.find.mockReturnValue(makeQuery([subject]));
  Lab.find.mockReturnValue(makeQuery([]));
});

test('builds a semester report from approved monthly snapshots and subject-level detention', async () => {
  const report = await buildAdminAttendanceDashboard(filters, new Date('2026-11-15T12:00:00.000Z'));

  expect(report.summary).toMatchObject({
    totalStudents: 2,
    studentsWithAttendance: 2,
    detainedStudents: 1,
    totalPresent: 6,
    totalMarked: 10,
    overallAttendancePercentage: 60,
  });
  expect(report.subjectStats[0]).toMatchObject({
    code: 'IT101',
    classesHeld: 5,
    rosterCount: 2,
    detainedStudents: 1,
    totalPresent: 6,
    totalMarked: 10,
  });
  expect(report.submissionSummary).toMatchObject({
    expected: 5,
    approved: 5,
    pending: 0,
    rejected: 0,
    missing: 0,
  });
  expect(report.canPublish).toBe(true);
  expect(report.students.find(student => student.enrollmentNo === '1001').detainedSubjects).toHaveLength(0);
  expect(report.students.find(student => student.enrollmentNo === '1002').detainedSubjects[0]).toMatchObject({
    present: 2,
    total: 5,
    percentage: 40,
    detained: true,
  });
});

test('excludes unapproved attendance and blocks publication while a monthly submission is rejected', async () => {
  submissions[4] = makeSubmission('2026-11', ['present', 'absent'], 'rejected');

  const report = await buildAdminAttendanceDashboard(filters, new Date('2026-11-15T12:00:00.000Z'));

  expect(report.summary.totalMarked).toBe(8);
  expect(report.submissionSummary).toMatchObject({ approved: 4, rejected: 1, expected: 5 });
  expect(report.canPublish).toBe(false);
  expect(report.students.find(student => student.enrollmentNo === '1002').subjects[0].total).toBe(4);
});

test('does not count attendance snapshot dates that are still in the future', async () => {
  submissions.push(makeSubmission('2026-12', ['present', 'present']));

  const report = await buildAdminAttendanceDashboard(filters, new Date('2026-12-03T12:00:00.000Z'));

  expect(report.summary.totalMarked).toBe(10);
  expect(report.subjectStats[0].classesHeld).toBe(5);
  expect(report.submissionSummary).toMatchObject({ expected: 6, approved: 6 });
});
