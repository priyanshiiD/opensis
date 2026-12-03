const idOf = value => String(value?._id || value || '');
const dateKey = value => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function aggregateAttendanceByStudent(attendanceDocs) {
  const sortedDocs = [...attendanceDocs].sort((left, right) => (
    new Date(left.date) - new Date(right.date)
    || new Date(left.updatedAt || left.createdAt || 0) - new Date(right.updatedAt || right.createdAt || 0)
    || idOf(left._id).localeCompare(idOf(right._id))
  ));
  const students = new Map();

  sortedDocs.forEach(attendance => {
    const itemType = attendance.itemType === 'lab' || (!attendance.subjectId && attendance.labId) ? 'lab' : 'class';
    const item = itemType === 'lab' ? attendance.labId : attendance.subjectId;
    const itemId = idOf(item);
    if (!itemId) return;

    (attendance.records || []).forEach(record => {
      const studentId = idOf(record.studentId);
      if (!studentId) return;

      if (!students.has(studentId)) students.set(studentId, new Map());
      const groups = students.get(studentId);
      const key = `${itemType}:${itemId}`;
      if (!groups.has(key)) {
        groups.set(key, {
          subject: item,
          itemType,
          batches: new Set(),
          dates: new Map(),
        });
      }

      const group = groups.get(key);
      const batch = itemType === 'lab' ? attendance.batch || '' : '';
      if (batch) group.batches.add(batch);
      group.dates.set(dateKey(attendance.date), {
        date: attendance.date,
        status: record.status === 'present' ? 'present' : 'absent',
        batch,
      });
    });
  });

  return new Map([...students].map(([studentId, groups]) => [
    studentId,
    [...groups.values()].map(group => {
      const dates = [...group.dates.values()].sort((left, right) => new Date(left.date) - new Date(right.date));
      const batches = [...group.batches];
      const labelledBatches = dates.filter(entry => entry.batch).map(entry => entry.batch);
      const present = dates.filter(entry => entry.status === 'present').length;
      const total = dates.length;
      return {
        subject: group.subject,
        itemType: group.itemType,
        batch: batches.length === 1 ? batches[0] : labelledBatches[labelledBatches.length - 1] || '',
        batches,
        dates: dates.map(({ date, status }) => ({ date, status })),
        total,
        present,
        absent: total - present,
        percentage: total ? Number(((present / total) * 100).toFixed(2)) : 0,
      };
    }),
  ]));
}

module.exports = { aggregateAttendanceByStudent };
