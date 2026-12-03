const ExcelJS = require('exceljs');
const AttendanceSubmission = require('../models/AttendanceSubmission');
const Admin = require('../models/Admin');
const FileAsset = require('../models/FileAsset');
const Notice = require('../models/Notice');
const { normalizeSession } = require('../utils/academicSession');
const { normalizeDepartment, departmentLabel } = require('../utils/departments');
const { buildAdminAttendanceDashboard } = require('../services/adminAttendanceDashboard');
const academicConfig = require('../../../shared/academicConfig.json');
const attendanceConfig = require('../../../shared/attendanceConfig.json');

const cleanFilenamePart = value => String(value || '')
  .replace(/[^a-z0-9]+/gi, '_')
  .replace(/^_|_$/g, '') || 'all';

const getFilters = query => {
  const session = normalizeSession(query.session);
  const year = query.year ? Number(query.year) : null;
  const semester = query.semester ? Number(query.semester) : null;
  if (!/^\d{4}-\d{4}$/.test(session)) return { error: 'Select a valid academic session.' };
  if (!Number.isInteger(year) || year < 1 || year > 4) return { error: 'Select a valid year.' };
  if (!Number.isInteger(semester) || !(academicConfig.SEMESTERS_BY_YEAR[String(year)] || []).includes(semester)) {
    return { error: 'Select a semester from the chosen year.' };
  }
  return {
    filters: {
      session,
      department: normalizeDepartment(query.department),
      year,
      semester,
    },
  };
};

const uniqueSubjects = report => {
  const subjects = new Map();
  report.subjectStats.forEach(subject => {
    const key = `${subject.itemType}:${subject.itemId}`;
    if (!subjects.has(key)) subjects.set(key, subject);
  });
  return [...subjects.values()];
};

const buildWorkbook = report => {
  const workbook = new ExcelJS.Workbook();
  const headerStyle = { bold: true, color: { argb: 'FFFFFFFF' } };
  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  const styleHeader = sheet => {
    sheet.getRow(1).font = headerStyle;
    sheet.getRow(1).fill = headerFill;
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    if (sheet.columnCount) {
      sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(sheet.columnCount).letter}1` };
    }
  };

  const overview = workbook.addWorksheet('Overview');
  overview.addRows([
    ['Semester Attendance Report'],
    ['Academic session', report.filters.session],
    ['Department', report.filters.department ? departmentLabel(report.filters.department) : 'All departments'],
    ['Year / semester', `${report.filters.year} / ${report.filters.semester}`],
    ['Semester months', report.filters.months.join(', ') || 'No months in selected period'],
    ['Detention threshold', `Below ${attendanceConfig.DETENTION_THRESHOLD_PERCENT}% in a subject`],
    ['Submission status', `${report.submissionSummary.approved} of ${report.submissionSummary.expected} approved`],
    ['Report status', report.canPublish ? 'Complete and approved' : 'Incomplete - not for final detention publication'],
    [],
    ['Students', report.summary.totalStudents],
    ['Students with approved attendance', report.summary.studentsWithAttendance],
    ['Detained students', report.summary.detainedStudents],
    ['Present / marked classes', `${report.summary.totalPresent} / ${report.summary.totalMarked}`],
    ['Overall attendance', report.summary.overallAttendancePercentage == null ? '—' : `${report.summary.overallAttendancePercentage}%`],
  ]);
  overview.getRow(1).font = { bold: true, size: 16 };
  overview.getColumn(1).width = 38;
  overview.getColumn(2).width = 48;

  const subjects = uniqueSubjects(report);
  const studentColumns = [
    { header: 'Roll No.', key: 'enrollmentNo', width: 20 },
    { header: 'Student name', key: 'studentName', width: 28 },
    { header: 'Department', key: 'department', width: 24 },
    { header: 'Year', key: 'year', width: 10 },
    { header: 'Section', key: 'section', width: 12 },
    ...subjects.map((subject, index) => ({
      header: `${subject.code || subject.name} (${subject.classesHeld} classes)`,
      key: `subject_${index}`,
      width: 24,
    })),
    { header: 'Overall present / marked', key: 'overall', width: 24 },
    { header: 'Overall attendance', key: 'overallPercentage', width: 20 },
    { header: 'Detained subjects', key: 'detainedSubjects', width: 40 },
  ];
  const studentSheet = workbook.addWorksheet('Semester Attendance');
  studentSheet.columns = studentColumns;
  studentSheet.addRows(report.students.map(student => {
    const row = {
      enrollmentNo: student.enrollmentNo,
      studentName: student.studentName,
      department: departmentLabel(student.department) || student.department,
      year: student.year,
      section: student.section,
      overall: `${student.overall.present}/${student.overall.total}`,
      overallPercentage: student.overall.percentage == null ? '—' : `${student.overall.percentage}%`,
      detainedSubjects: student.detainedSubjects.map(subject => subject.code || subject.name).join(', ') || '—',
    };
    subjects.forEach((course, index) => {
      const attendance = student.subjects.find(subject => (
        subject.itemType === course.itemType && subject.itemId === course.itemId
      ));
      row[`subject_${index}`] = !attendance || !attendance.total
        ? '—'
        : `${attendance.present}/${attendance.total} (${attendance.percentage}%)`;
    });
    return row;
  }));
  styleHeader(studentSheet);

  const detentionSheet = workbook.addWorksheet('Detention List');
  detentionSheet.columns = [
    { header: 'Roll No.', key: 'enrollmentNo', width: 20 },
    { header: 'Student name', key: 'studentName', width: 28 },
    { header: 'Department', key: 'department', width: 24 },
    { header: 'Year', key: 'year', width: 10 },
    { header: 'Subject', key: 'subject', width: 32 },
    { header: 'Present / classes', key: 'counts', width: 20 },
    { header: 'Attendance', key: 'percentage', width: 16 },
    { header: 'Threshold', key: 'threshold', width: 14 },
  ];
  detentionSheet.addRows(report.detentionList.map(student => ({
    enrollmentNo: student.enrollmentNo,
    studentName: student.studentName,
    department: departmentLabel(student.department) || student.department,
    year: student.year,
    subject: `${student.code || ''} ${student.name || ''}`.trim(),
    counts: `${student.present}/${student.total}`,
    percentage: `${student.percentage}%`,
    threshold: `${attendanceConfig.DETENTION_THRESHOLD_PERCENT}%`,
  })));
  styleHeader(detentionSheet);

  const submissionSheet = workbook.addWorksheet('Faculty Submissions');
  submissionSheet.columns = [
    { header: 'Status', key: 'status', width: 24 },
    { header: 'Department', key: 'department', width: 24 },
    { header: 'Subject / lab', key: 'item', width: 32 },
    { header: 'Faculty', key: 'facultyName', width: 24 },
    { header: 'Month', key: 'month', width: 14 },
    { header: 'Batch', key: 'batch', width: 18 },
    { header: 'Admin comment', key: 'reviewRemark', width: 40 },
  ];
  submissionSheet.addRows(report.submissions.map(submission => ({
    status: submission.status.replace(/-/g, ' '),
    department: departmentLabel(submission.department) || submission.department,
    item: `${submission.itemCode} ${submission.itemName}`.trim(),
    facultyName: submission.facultyName || (submission.status === 'unassigned' ? 'Not assigned' : ''),
    month: submission.month,
    batch: submission.batch,
    reviewRemark: submission.reviewRemark,
  })));
  styleHeader(submissionSheet);
  return workbook;
};

const buildDetentionWorkbook = report => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Detention List');
  sheet.columns = [
    { header: 'Roll No.', key: 'enrollmentNo', width: 20 },
    { header: 'Student name', key: 'studentName', width: 28 },
    { header: 'Department', key: 'department', width: 24 },
    { header: 'Year', key: 'year', width: 10 },
    { header: 'Subject', key: 'subject', width: 32 },
    { header: 'Present / classes', key: 'counts', width: 20 },
    { header: 'Attendance', key: 'percentage', width: 16 },
  ];
  sheet.addRows(report.detentionList.map(student => ({
    enrollmentNo: student.enrollmentNo,
    studentName: student.studentName,
    department: departmentLabel(student.department) || student.department,
    year: student.year,
    subject: `${student.code || ''} ${student.name || ''}`.trim(),
    counts: `${student.present}/${student.total}`,
    percentage: `${student.percentage}%`,
  })));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF991B1B' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return workbook;
};

const sendExcel = async (res, report) => {
  const workbook = buildWorkbook(report);
  const filename = `Semester_Attendance_${cleanFilenamePart(report.filters.session)}_S${report.filters.semester}_${cleanFilenamePart(report.filters.department)}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await workbook.xlsx.write(res);
  res.end();
};

const loadReport = async (req, res) => {
  const result = getFilters(req.query);
  if (result.error) {
    res.status(400).json({ success: false, message: result.error });
    return null;
  }
  return buildAdminAttendanceDashboard(result.filters);
};

exports.getReport = async (req, res) => {
  try {
    const report = await loadReport(req, res);
    if (report) res.json({ success: true, data: report });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.exportReport = async (req, res) => {
  try {
    const report = await loadReport(req, res);
    if (report) await sendExcel(res, report);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.reviewSubmission = async (req, res) => {
  try {
    const { submissionId, status, remark = '' } = req.body;
    if (!submissionId || !['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Select an attendance submission and an approval decision.' });
    }
    const reviewRemark = String(remark).trim().slice(0, 500);
    if (status === 'rejected' && !reviewRemark) {
      return res.status(400).json({ success: false, message: 'Add a short reason so faculty knows what to correct.' });
    }
    const admin = await Admin.findOne({ userId: req.user._id }).lean();
    if (!admin) return res.status(404).json({ success: false, message: 'Admin profile not found.' });
    const submission = await AttendanceSubmission.findById(submissionId);
    if (!submission) return res.status(404).json({ success: false, message: 'Attendance submission not found.' });
    if (submission.status !== 'pending') {
      return res.status(409).json({ success: false, message: 'Only pending submissions can be reviewed.' });
    }
    submission.status = status;
    submission.reviewedBy = admin._id;
    submission.reviewedAt = new Date();
    submission.reviewRemark = status === 'rejected' ? reviewRemark : '';
    await submission.save();
    return res.json({ success: true, data: { submission } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.publishDetention = async (req, res) => {
  let asset;
  try {
    const report = await loadReport(req, res);
    if (!report) return;
    if (!report.canPublish) {
      return res.status(409).json({
        success: false,
        message: 'Detention cannot be published until every required faculty submission is approved.',
      });
    }
    if (!report.detentionList.length) {
      return res.status(400).json({ success: false, message: 'No students are below the detention threshold in this semester.' });
    }
    const admin = await Admin.findOne({ userId: req.user._id }).lean();
    if (!admin) return res.status(404).json({ success: false, message: 'Admin profile not found.' });
    const department = report.filters.department ? departmentLabel(report.filters.department) : 'All departments';
    const filename = `Detention_${cleanFilenamePart(report.filters.session)}_S${report.filters.semester}_${cleanFilenamePart(report.filters.department)}_${Date.now()}.xlsx`;
    const workbook = buildDetentionWorkbook(report);
    const data = await workbook.xlsx.writeBuffer();
    asset = await FileAsset.create({
      key: `attendance-detentions/${filename}`,
      data,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      fileName: filename,
      size: data.length,
    });
    const targetStudentIds = [...new Set(report.detentionList.map(student => student.studentId))];
    const notice = await Notice.create({
      title: `Semester attendance detention list — ${department}, Year ${report.filters.year}`,
      body: `The approved attendance report for ${report.filters.session}, Semester ${report.filters.semester} has been reviewed. The attached list includes students below ${attendanceConfig.DETENTION_THRESHOLD_PERCENT}% in one or more subjects.`,
      audience: 'students',
      authorRole: 'admin',
      category: 'attendance',
      session: report.filters.session,
      term: report.filters.semester % 2 ? 'july-december' : 'january-june',
      targetStudentIds,
      postedBy: admin._id,
      attachments: [`/uploads/attendance-detentions/${filename}`],
    });
    return res.status(201).json({ success: true, data: { noticeId: notice._id, studentsNotified: targetStudentIds.length } });
  } catch (error) {
    if (asset?._id) await FileAsset.findByIdAndDelete(asset._id);
    return res.status(500).json({ success: false, message: error.message });
  }
};
