jest.mock('../src/models/AttendanceSubmission', () => ({ findOne: jest.fn() }));

const AttendanceSubmission = require('../src/models/AttendanceSubmission');
const {
  attendanceSubmissionScopeKey,
  findLockedAttendanceSubmission,
  snapshotMonthlyAttendance,
} = require('../src/services/attendanceSubmission');

const makeQuery = value => {
  const query = {
    select: () => query,
    lean: async () => value,
  };
  return query;
};

test('submission scope distinguishes semester month and lab batch', () => {
  const base = {
    facultyId: 'faculty-1',
    itemType: 'lab',
    itemId: 'lab-1',
    session: '2026-2027',
    semester: 1,
    month: '2026-08',
  };

  expect(attendanceSubmissionScopeKey({ ...base, batch: 'A' }))
    .not.toBe(attendanceSubmissionScopeKey({ ...base, batch: 'B' }));
  expect(attendanceSubmissionScopeKey({ ...base, month: '2026-09', batch: 'A' }))
    .not.toBe(attendanceSubmissionScopeKey({ ...base, batch: 'A' }));
});

test.each(['preparing', 'pending', 'approved'])('locks %s monthly submissions', async status => {
  AttendanceSubmission.findOne.mockReturnValue(makeQuery({ status }));
  await expect(findLockedAttendanceSubmission({
    facultyId: 'faculty-1',
    itemType: 'class',
    itemId: 'subject-1',
    session: '2026-2027',
    semester: 1,
    month: '2026-08',
  })).resolves.toEqual({ status });

  AttendanceSubmission.findOne.mockReturnValue(makeQuery(null));
  await expect(findLockedAttendanceSubmission({
    facultyId: 'faculty-1',
    itemType: 'class',
    itemId: 'subject-1',
    session: '2026-2027',
    semester: 1,
    month: '2026-08',
  })).resolves.toBeNull();
});

test('snapshots monthly counts and unique session dates for admin review', () => {
  const scope = {
    facultyId: 'faculty-1',
    itemType: 'class',
    itemId: 'subject-1',
    session: '2026-2027',
    semester: 1,
    month: '2026-08',
    batch: '',
  };
  const snapshot = snapshotMonthlyAttendance({
    scope,
    summary: {
      subject: { _id: 'subject-1', code: 'IT101', name: 'Programming', branch: 'IT', semester: 1 },
      batchName: '',
      monthBounds: { year: 2026, month: 8 },
      monthDates: [{ day: 10 }, { day: 11 }],
      attendanceDocs: [
        { date: new Date(2026, 7, 10) },
        { date: new Date(2026, 7, 10, 8) },
        { date: new Date(2026, 7, 11) },
      ],
      rows: [{
        studentId: 'student-1',
        enrollmentNo: '1001',
        studentName: 'A Student',
        statuses: ['P', 'A'],
      }],
    },
  });

  expect(snapshot).toMatchObject({
    scopeKey: attendanceSubmissionScopeKey(scope),
    itemCode: 'IT101',
    department: 'IT',
    status: 'pending',
    sessionDates: ['2026-08-10', '2026-08-11'],
    students: [{
      studentId: 'student-1',
      attendance: [
        { date: '2026-08-10', status: 'present' },
        { date: '2026-08-11', status: 'absent' },
      ],
    }],
  });
});
