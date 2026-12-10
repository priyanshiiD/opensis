const Student = require('../models/Student');
const Faculty = require('../models/Faculty');
const Subject = require('../models/Subject');
const Lab = require('../models/Lab');
const Section = require('../models/Section');
const {
  normalizeDepartment,
  departmentLabel,
  refreshDepartmentDirectory,
} = require('../utils/departments');

const yearLabel = year => ({
  1: '1st Year',
  2: '2nd Year',
  3: '3rd Year',
  4: '4th Year',
})[year] || 'Unknown year';

const groupByDepartment = (rows, directory) => {
  const departmentNames = new Map(directory.map(department => [department.code, department.name]));
  const grouped = new Map();
  rows.forEach(({ _id, count }) => {
    const raw = String(_id || '').trim();
    const code = normalizeDepartment(raw);
    const label = raw
      ? departmentNames.get(code) || departmentLabel(raw) || raw
      : 'Unassigned';
    grouped.set(label, (grouped.get(label) || 0) + count);
  });
  return [...grouped.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
};

const countByDepartment = Model => Model.aggregate([
  { $group: { _id: { $ifNull: ['$branch', '$department'] }, count: { $sum: 1 } } },
]);

const buildAdminDashboardReport = async () => {
  const departments = await refreshDepartmentDirectory();
  const [
    students,
    faculty,
    subjects,
    labs,
    sections,
    studentDepartments,
    studentYears,
    facultyDepartments,
  ] = await Promise.all([
    Student.countDocuments(),
    Faculty.countDocuments(),
    Subject.countDocuments(),
    Lab.countDocuments(),
    Section.countDocuments(),
    countByDepartment(Student),
    Student.aggregate([
      {
        $group: {
          _id: { $ifNull: ['$year', { $ceil: { $divide: ['$currentSemester', 2] } }] },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Faculty.aggregate([
      { $group: { _id: '$department', count: { $sum: 1 } } },
    ]),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    totals: {
      students,
      faculty,
      departments: departments.filter(department => department.isActive !== false).length,
      subjects,
      labs,
      sections,
    },
    studentsByDepartment: groupByDepartment(studentDepartments, departments),
    studentsByYear: studentYears.map(({ _id, count }) => ({
      year: Number(_id),
      label: yearLabel(Number(_id)),
      count,
    })),
    facultyByDepartment: groupByDepartment(facultyDepartments, departments),
  };
};

module.exports = { buildAdminDashboardReport };
