const { aggregateAttendanceByStudent } = require('../src/services/attendanceAggregation');

test('deduplicates duplicate same-day records and keeps the latest saved status per student and subject', () => {
  const subject = { _id: 'subject-1', code: 'IT101' };
  const reports = aggregateAttendanceByStudent([
    {
      _id: 'record-1',
      date: '2026-08-03T00:00:00.000Z',
      updatedAt: '2026-08-03T10:00:00.000Z',
      subjectId: subject,
      records: [{ studentId: 'student-1', status: 'present' }],
    },
    {
      _id: 'record-2',
      date: '2026-08-03T00:00:00.000Z',
      updatedAt: '2026-08-03T11:00:00.000Z',
      subjectId: subject,
      records: [{ studentId: 'student-1', status: 'absent' }],
    },
  ]);

  expect(reports.get('student-1')[0]).toMatchObject({
    subject,
    itemType: 'class',
    total: 1,
    present: 0,
    absent: 1,
    percentage: 0,
  });
});
