const AttendanceSubmission = require('../models/AttendanceSubmission');
const FacultyTeachingAssignment = require('../models/FacultyTeachingAssignment');
const LabBatch = require('../models/LabBatch');
const Student = require('../models/Student');
const StudentAcademicHistory = require('../models/StudentAcademicHistory');
const Subject = require('../models/Subject');
const Lab = require('../models/Lab');
const academicConfig = require('../../../shared/academicConfig.json');
const attendanceConfig = require('../../../shared/attendanceConfig.json');
const { attendanceSubmissionScopeKey } = require('./attendanceSubmission');
const { departmentValues, normalizeDepartment, departmentLabel } = require('../utils/departments');

const idOf = value => String(value?._id || value || '');
const courseKey = (itemType, itemId) => `${itemType}:${itemId}`;
const courseLabelKey = item => `${item.itemType}:${String(item.code || item.name || '').trim().toLowerCase()}`;
const percentage = (present, total) => total ? Number(((present / total) * 100).toFixed(2)) : null;
const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const sessionMonthRange = (session, semester, now = new Date()) => {
  const startYear = Number(String(session).slice(0, 4));
  const endYear = Number(String(session).slice(5, 9));
  const oddSemester = Number(semester) % 2 === 1;
  const year = oddSemester ? startYear : endYear;
  const firstMonth = oddSemester ? 7 : 1;
  const lastMonth = oddSemester ? 12 : 6;
  const latestMonth = now.getFullYear() * 12 + now.getMonth();
  const months = [];
  for (let month = firstMonth; month <= lastMonth; month += 1) {
    const monthIndex = year * 12 + month - 1;
    if (monthIndex > latestMonth) break;
    months.push(`${year}-${String(month).padStart(2, '0')}`);
  }
  return months;
};

const groupTotals = students => {
  const totalStudents = students.length;
  const studentsWithAttendance = students.filter(student => student.overall.total > 0).length;
  const detainedStudents = students.filter(student => student.detainedSubjects.length > 0).length;
  const totalPresent = students.reduce((sum, student) => sum + student.overall.present, 0);
  const totalMarked = students.reduce((sum, student) => sum + student.overall.total, 0);
  return {
    totalStudents,
    studentsWithAttendance,
    studentsWithoutAttendance: totalStudents - studentsWithAttendance,
    detainedStudents,
    totalPresent,
    totalMarked,
    overallAttendancePercentage: percentage(totalPresent, totalMarked),
  };
};

const makeStudentInfo = (profile, history, snapshot) => {
  const semester = Number(history?.semester || snapshot?.semester || profile?.currentSemester || 0);
  return {
    studentId: idOf(history?.studentId || snapshot?.studentId || profile?._id),
    enrollmentNo: profile?.enrollmentNo || snapshot?.enrollmentNo || '',
    studentName: [profile?.firstName, profile?.lastName].filter(Boolean).join(' ').trim()
      || snapshot?.studentName || 'Student profile unavailable',
    department: normalizeDepartment(history?.branch || profile?.branch || snapshot?.branch) || '',
    year: Number(history?.year) || Number(profile?.year) || Math.ceil(semester / 2),
    section: String(history?.section || profile?.section || snapshot?.section || '').trim().toUpperCase(),
    semester,
  };
};

const getCatalogFilter = (filters, branchValues) => ({
  semester: filters.semester,
  $or: [
    { session: filters.session },
    { session: { $exists: false } },
    { session: null },
    { session: '' },
  ],
  ...(branchValues.length ? {
    $and: [{
      $or: [
        { branch: { $in: branchValues } },
        { isCommon: true },
      ],
    }],
  } : {}),
});

const scopeDepartmentItems = (items, itemType, department) => {
  const typedItems = items.map(item => ({ ...item, itemType }));
  if (!department) return typedItems;
  const ownItems = typedItems.filter(item => normalizeDepartment(item.branch) === normalizeDepartment(department));
  const ownLabels = new Set(ownItems.map(courseLabelKey));
  return [
    ...ownItems,
    ...typedItems.filter(item => item.isCommon && !ownLabels.has(courseLabelKey(item))),
  ];
};

const getExpectedSubmissionRows = async ({ filters, subjects, labs, months }) => {
  const items = [
    ...scopeDepartmentItems(subjects, 'class', filters.department).map(item => ({ item, itemType: 'class' })),
    ...scopeDepartmentItems(labs, 'lab', filters.department).map(item => ({ item, itemType: 'lab' })),
  ];
  const itemIds = new Set(items.map(({ item }) => idOf(item)));
  const assignments = await FacultyTeachingAssignment.find({
    session: filters.session,
    semester: filters.semester,
  }).populate('facultyId', 'firstName lastName employeeId')
    .populate('subjectId', 'code name branch semester')
    .populate('labId', 'code name branch semester')
    .lean();
  const assignmentsByItem = new Map();
  assignments.forEach(assignment => {
    const itemType = assignment.itemType === 'lab' || assignment.labId ? 'lab' : 'class';
    const item = itemType === 'lab' ? assignment.labId : assignment.subjectId;
    const key = courseKey(itemType, idOf(item));
    if (!itemIds.has(idOf(item))) return;
    if (!assignmentsByItem.has(key)) assignmentsByItem.set(key, []);
    assignmentsByItem.get(key).push(assignment);
  });

  const labIds = labs.map(lab => lab._id);
  const labBatchDocs = labIds.length
    ? await LabBatch.find({ labId: { $in: labIds }, session: filters.session }).lean()
    : [];
  const batchesByLab = new Map(labBatchDocs.map(document => [idOf(document.labId), document.batches || []]));
  const expectedScopes = [];
  items.forEach(({ item, itemType }) => {
    const key = courseKey(itemType, idOf(item));
    const itemAssignments = assignmentsByItem.get(key) || [];
    const facultyScopes = new Map();
    itemAssignments.forEach(assignment => {
      const facultyId = idOf(assignment.facultyId);
      if (facultyId) facultyScopes.set(facultyId, assignment.facultyId);
    });
    if (!facultyScopes.size && item.facultyId) facultyScopes.set(idOf(item.facultyId), item.facultyId);
    const scopes = [...facultyScopes.entries()];
    const itemBatches = itemType === 'lab' ? batchesByLab.get(idOf(item)) || [] : [];
    const batchNames = itemType === 'lab' ? itemBatches.map(batch => batch.batchName).filter(Boolean) : [''];
    const missingConfig = itemType === 'lab' && !batchNames.length;
    const effectiveBatches = missingConfig ? [''] : batchNames;
    const effectiveFaculty = scopes.length ? scopes : [['', '']];
    effectiveFaculty.forEach(([facultyId, faculty]) => {
      effectiveBatches.forEach(batch => {
        months.forEach(month => {
          const scope = {
            facultyId: facultyId || `unassigned-${idOf(item)}`,
            itemType,
            itemId: idOf(item),
            session: filters.session,
            semester: filters.semester,
            month,
            batch,
          };
          expectedScopes.push({
            scopeKey: attendanceSubmissionScopeKey(scope),
            itemType,
            itemId: idOf(item),
            itemCode: item.code || '',
            itemName: item.name || '',
            department: normalizeDepartment(item.branch) || item.branch || '',
            facultyId: facultyId || '',
            facultyName: faculty ? [faculty.firstName, faculty.lastName].filter(Boolean).join(' ') : '',
            month,
            batch,
            status: !facultyId ? 'unassigned' : missingConfig ? 'batches-not-configured' : 'missing',
          });
        });
      });
    });
  });

  const submissions = await AttendanceSubmission.find({
    session: filters.session,
    semester: filters.semester,
    month: { $in: months },
  }).select('scopeKey status submittedAt reviewedAt reviewRemark').lean();
  const submissionsByScope = new Map(submissions.map(submission => [submission.scopeKey, submission]));
  return expectedScopes.map(scope => {
    const submission = submissionsByScope.get(scope.scopeKey);
    return {
      ...scope,
      ...(submission ? {
        submissionId: idOf(submission._id),
        status: submission.status,
        submittedAt: submission.submittedAt,
        reviewedAt: submission.reviewedAt,
        reviewRemark: submission.reviewRemark || '',
      } : {}),
    };
  });
};

const buildAdminAttendanceDashboard = async (filters, now = new Date()) => {
  const branchValues = filters.department ? departmentValues(filters.department) : [];
  const catalogFilter = getCatalogFilter(filters, branchValues);
  const [histories, subjects, labs, fallbackStudents, approvedSubmissions] = await Promise.all([
    StudentAcademicHistory.find({
      session: filters.session,
      semester: filters.semester,
      ...(branchValues.length ? { branch: { $in: branchValues } } : {}),
    }).select('studentId session semester year branch section').lean(),
    Subject.find(catalogFilter).select('code name branch semester session isCommon facultyId').sort({ code: 1 }).lean(),
    Lab.find(catalogFilter).select('code name branch semester session isCommon facultyId').sort({ code: 1 }).lean(),
    Student.find({
      session: filters.session,
      currentSemester: filters.semester,
      ...(branchValues.length ? { branch: { $in: branchValues } } : {}),
    }).select('enrollmentNo firstName lastName branch year currentSemester section session').lean(),
    AttendanceSubmission.find({
      session: filters.session,
      semester: filters.semester,
      status: 'approved',
    }).sort({ reviewedAt: 1, submittedAt: 1, _id: 1 }).lean(),
  ]);
  const scopedSubjects = scopeDepartmentItems(subjects, 'class', filters.department);
  const scopedLabs = scopeDepartmentItems(labs, 'lab', filters.department);
  const scopedCourseIds = new Set([...scopedSubjects, ...scopedLabs].map(item => idOf(item._id)));
  const months = sessionMonthRange(filters.session, filters.semester, now);
  const submissionRows = await getExpectedSubmissionRows({ filters, subjects, labs, months });
  const todayDate = localDateKey(now);
  const historyByStudent = new Map(histories.map(history => [idOf(history.studentId), history]));
  const fallbackByStudent = new Map(fallbackStudents.map(student => [idOf(student._id), student]));
  const snapshotsByStudent = new Map();
  const filteredApprovedSubmissions = approvedSubmissions.filter(submission => (
    !filters.department || scopedCourseIds.has(idOf(submission.itemId))
      || branchValues.some(value => normalizeDepartment(value) === normalizeDepartment(submission.department))
  ));
  filteredApprovedSubmissions.forEach(submission => {
    (submission.students || []).forEach(snapshot => {
      const studentId = idOf(snapshot.studentId);
      if (!snapshotsByStudent.has(studentId)) snapshotsByStudent.set(studentId, snapshot);
    });
  });

  const profileIds = new Set([
    ...historyByStudent.keys(),
    ...fallbackByStudent.keys(),
    ...snapshotsByStudent.keys(),
  ]);
  const profiles = profileIds.size
    ? await Student.find({ _id: { $in: [...profileIds] } })
      .select('enrollmentNo firstName lastName branch year currentSemester section session').lean()
    : [];
  const profilesById = new Map(profiles.map(profile => [idOf(profile._id), profile]));
  const studentMap = new Map();
  profileIds.forEach(studentId => {
    const info = makeStudentInfo(
      profilesById.get(studentId) || fallbackByStudent.get(studentId),
      historyByStudent.get(studentId),
      snapshotsByStudent.get(studentId),
    );
    if (info.semester !== filters.semester) return;
    if (filters.year && info.year !== filters.year) return;
    if (filters.department && normalizeDepartment(info.department) !== normalizeDepartment(filters.department)) return;
    studentMap.set(studentId, info);
  });

  const courses = new Map();
  const addCourse = (item, itemType) => {
    const itemId = idOf(item._id || item.itemId);
    if (!itemId) return null;
    const key = courseKey(itemType, itemId);
    if (!courses.has(key)) {
      courses.set(key, {
        key,
        itemId,
        itemType,
        code: item.code || item.itemCode || '',
        name: item.name || item.itemName || 'Subject information unavailable',
        department: normalizeDepartment(item.branch || item.department) || item.branch || item.department || '',
        semester: Number(item.semester || filters.semester),
        isCommon: Boolean(item.isCommon),
        sessionDates: new Set(),
        students: new Map(),
      });
    }
    return courses.get(key);
  };
  scopedSubjects.forEach(subject => addCourse(subject, 'class'));
  scopedLabs.forEach(lab => addCourse(lab, 'lab'));
  filteredApprovedSubmissions.forEach(submission => {
    const course = addCourse({
      itemId: submission.itemId,
      itemCode: submission.itemCode,
      itemName: submission.itemName,
      department: submission.department,
      semester: submission.semester,
    }, submission.itemType);
    if (!course) return;
    const classDates = new Set((submission.sessionDates || []).filter(date => date <= todayDate));
    classDates.forEach(date => course.sessionDates.add(date));
    (submission.students || []).forEach(studentSnapshot => {
      const studentId = idOf(studentSnapshot.studentId);
      if (!studentMap.has(studentId)) return;
      if (!course.students.has(studentId)) course.students.set(studentId, new Map());
      const studentDates = course.students.get(studentId);
      const attendanceByDate = new Map((studentSnapshot.attendance || []).map(entry => [entry.date, entry.status]));
      classDates.forEach(date => {
        studentDates.set(date, attendanceByDate.get(date) || 'absent');
      });
    });
  });

  const students = [...studentMap.values()].map(student => {
    const matchingCourses = [...courses.values()].filter(course => (
      course.semester === student.semester
      && (normalizeDepartment(course.department) === normalizeDepartment(student.department)
        || (course.isCommon && course.semester <= 2))
    ));
    const ownCourseCodes = new Set(matchingCourses
      .filter(course => normalizeDepartment(course.department) === normalizeDepartment(student.department))
      .map(course => courseLabelKey(course)));
    const selectedCourses = matchingCourses.filter(course => (
      normalizeDepartment(course.department) === normalizeDepartment(student.department)
      || !ownCourseCodes.has(courseLabelKey(course))
    ));
    const subjectRows = selectedCourses.map(course => {
      const dates = course.students.get(student.studentId) || new Map();
      const total = dates.size;
      const present = [...dates.values()].filter(status => status === 'present').length;
      const result = {
        itemId: course.itemId,
        itemType: course.itemType,
        code: course.code,
        name: course.name,
        present,
        absent: total - present,
        total,
        classesHeld: course.sessionDates.size,
        percentage: percentage(present, total),
        detained: total > 0 && percentage(present, total) < attendanceConfig.DETENTION_THRESHOLD_PERCENT,
      };
      return result;
    });
    const attendedSubjects = subjectRows.filter(subject => subject.total > 0);
    const total = attendedSubjects.reduce((sum, subject) => sum + subject.total, 0);
    const present = attendedSubjects.reduce((sum, subject) => sum + subject.present, 0);
    const detainedSubjects = attendedSubjects.filter(subject => subject.detained);
    return {
      ...student,
      overall: { present, absent: total - present, total, percentage: percentage(present, total) },
      subjects: subjectRows,
      detainedSubjects,
    };
  }).sort((left, right) => left.department.localeCompare(right.department) || left.enrollmentNo.localeCompare(right.enrollmentNo));

  const departmentMap = new Map();
  students.forEach(student => {
    const key = student.department || 'Unknown';
    if (!departmentMap.has(key)) departmentMap.set(key, []);
    departmentMap.get(key).push(student);
  });
  const departmentStats = [...departmentMap.entries()].map(([value, rows]) => ({
    value,
    label: departmentLabel(value) || value,
    ...groupTotals(rows),
  })).sort((left, right) => left.label.localeCompare(right.label));

  const subjectStats = [];
  [...courses.values()].forEach(course => {
    const departments = [...new Set(students
      .filter(student => student.subjects.some(subject => subject.itemId === course.itemId))
      .map(student => student.department))];
    departments.forEach(department => {
      const roster = students.filter(student => (
        student.semester === course.semester
        && student.department === department
        && student.subjects.some(subject => subject.itemId === course.itemId)
      ));
      const present = roster.reduce((sum, student) => (
        sum + (student.subjects.find(subject => subject.itemId === course.itemId)?.present || 0)
      ), 0);
      const marked = roster.reduce((sum, student) => (
        sum + (student.subjects.find(subject => subject.itemId === course.itemId)?.total || 0)
      ), 0);
      subjectStats.push({
        itemId: course.itemId,
        itemType: course.itemType,
        code: course.code,
        name: course.name,
        department,
        year: Math.ceil(course.semester / 2),
        semester: course.semester,
        classesHeld: course.sessionDates.size,
        studentsWithAttendance: roster.filter(student => (
          student.subjects.find(subject => subject.itemId === course.itemId)?.total > 0
        )).length,
        detainedStudents: roster.filter(student => (
          student.subjects.find(subject => subject.itemId === course.itemId)?.detained
        )).length,
        rosterCount: roster.length,
        totalPresent: present,
        totalMarked: marked,
        attendancePercentage: percentage(present, marked),
      });
    });
  });
  subjectStats.sort((left, right) => right.detainedStudents - left.detainedStudents
    || left.department.localeCompare(right.department) || left.code.localeCompare(right.code));

  const summary = groupTotals(students);
  const detentionList = students.flatMap(student => student.detainedSubjects.map(subject => ({
    studentId: student.studentId,
    enrollmentNo: student.enrollmentNo,
    studentName: student.studentName,
    department: student.department,
    year: student.year,
    section: student.section,
    ...subject,
  })));
  const submissionSummary = {
    expected: submissionRows.length,
    approved: submissionRows.filter(row => row.status === 'approved').length,
    preparing: submissionRows.filter(row => row.status === 'preparing').length,
    pending: submissionRows.filter(row => row.status === 'pending').length,
    rejected: submissionRows.filter(row => row.status === 'rejected').length,
    missing: submissionRows.filter(row => row.status === 'missing').length,
    unassigned: submissionRows.filter(row => ['unassigned', 'batches-not-configured'].includes(row.status)).length,
  };
  const canPublish = submissionSummary.expected > 0
    && submissionSummary.approved === submissionSummary.expected;

  return {
    filters: {
      session: filters.session,
      department: filters.department || '',
      year: filters.year,
      semester: filters.semester,
      months,
      detentionThresholdPercent: attendanceConfig.DETENTION_THRESHOLD_PERCENT,
    },
    summary,
    submissionSummary: {
      ...submissionSummary,
      completionPercent: submissionSummary.expected
        ? Number(((submissionSummary.approved / submissionSummary.expected) * 100).toFixed(1))
        : 0,
    },
    canPublish,
    departmentStats,
    subjectStats,
    students,
    detentionList,
    submissions: submissionRows,
  };
};

module.exports = { buildAdminAttendanceDashboard, sessionMonthRange };
