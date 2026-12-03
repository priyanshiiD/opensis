const AttendanceSubmission = require('../models/AttendanceSubmission');

const localDateKey = value => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const attendanceSubmissionScopeKey = ({ facultyId, itemType, itemId, session, semester, month, batch = '' }) => [
  String(session),
  Number(semester),
  String(month),
  String(facultyId),
  itemType,
  String(itemId),
  String(batch || ''),
].join(':');

const findLockedAttendanceSubmission = async (scope) => {
  const submission = await AttendanceSubmission.findOne({
    scopeKey: attendanceSubmissionScopeKey(scope),
    status: { $in: ['preparing', 'pending', 'approved'] },
  }).select('status').lean();
  return submission || null;
};

const snapshotMonthlyAttendance = ({ summary, scope }) => {
  const sessionDates = [...new Set(summary.attendanceDocs.map(attendance => (
    localDateKey(attendance.date)
  )))].sort();
  const students = summary.rows.map(row => ({
    studentId: row.studentId,
    enrollmentNo: row.enrollmentNo,
    studentName: row.studentName,
    attendance: summary.monthDates.flatMap((entry, index) => {
      const status = row.statuses[index];
      return status ? [{ date: `${summary.monthBounds.year}-${String(summary.monthBounds.month).padStart(2, '0')}-${String(entry.day).padStart(2, '0')}`, status: status === 'P' ? 'present' : 'absent' }] : [];
    }),
  }));
  return {
    ...scope,
    scopeKey: attendanceSubmissionScopeKey(scope),
    itemCode: summary.subject.code,
    itemName: summary.subject.name,
    department: summary.subject.branch,
    year: Math.ceil(Number(summary.subject.semester) / 2),
    semester: Number(summary.subject.semester),
    batch: summary.batchName || '',
    sessionDates,
    students,
    status: 'pending',
    submittedAt: new Date(),
    reviewedBy: undefined,
    reviewedAt: undefined,
    reviewRemark: '',
  };
};

module.exports = {
  attendanceSubmissionScopeKey,
  findLockedAttendanceSubmission,
  snapshotMonthlyAttendance,
};
