const { PassThrough } = require('stream');
const ExcelJS = require('exceljs');

jest.mock('../src/models/AttendanceSubmission', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Admin', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/FileAsset', () => ({ create: jest.fn(), findByIdAndDelete: jest.fn() }));
jest.mock('../src/models/Notice', () => ({ create: jest.fn() }));
jest.mock('../src/services/adminAttendanceDashboard', () => ({ buildAdminAttendanceDashboard: jest.fn() }));

const AttendanceSubmission = require('../src/models/AttendanceSubmission');
const Admin = require('../src/models/Admin');
const FileAsset = require('../src/models/FileAsset');
const Notice = require('../src/models/Notice');
const { buildAdminAttendanceDashboard } = require('../src/services/adminAttendanceDashboard');
const controller = require('../src/controllers/adminAttendanceController');

const filters = { session: '2026-2027', department: 'IT', year: '1', semester: '1' };
const admin = { _id: 'admin-1' };
const report = {
  filters: { ...filters, months: ['2026-07'], detentionThresholdPercent: 75 },
  summary: {
    totalStudents: 1,
    studentsWithAttendance: 1,
    detainedStudents: 1,
    totalPresent: 12,
    totalMarked: 23,
    overallAttendancePercentage: 52.17,
  },
  submissionSummary: { expected: 1, approved: 1, completionPercent: 100 },
  canPublish: true,
  departmentStats: [],
  subjectStats: [{
    itemId: 'subject-1',
    itemType: 'class',
    code: 'CGMM',
    name: 'Computer Graphics',
    department: 'IT',
    classesHeld: 23,
    detainedStudents: 1,
  }],
  students: [{
    studentId: 'student-1',
    enrollmentNo: '1001',
    studentName: 'A Student',
    department: 'IT',
    year: 1,
    section: 'A',
    overall: { present: 12, total: 23, percentage: 52.17 },
    detainedSubjects: [{ code: 'CGMM' }],
    subjects: [{
      itemId: 'subject-1',
      itemType: 'class',
      code: 'CGMM',
      name: 'Computer Graphics',
      present: 12,
      total: 23,
      percentage: 52.17,
    }],
  }],
  detentionList: [{
    studentId: 'student-1',
    enrollmentNo: '1001',
    studentName: 'A Student',
    department: 'IT',
    year: 1,
    code: 'CGMM',
    name: 'Computer Graphics',
    present: 12,
    total: 23,
    percentage: 52.17,
  }],
  submissions: [{
    status: 'approved',
    department: 'IT',
    itemCode: 'CGMM',
    itemName: 'Computer Graphics',
    facultyName: 'A Faculty',
    month: '2026-07',
    batch: '',
    reviewRemark: '',
  }],
};

const createResponse = () => ({
  statusCode: 200,
  headers: {},
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  setHeader(name, value) { this.headers[name] = value; },
});

beforeEach(() => {
  jest.clearAllMocks();
  buildAdminAttendanceDashboard.mockResolvedValue(report);
});

test('admin can approve a pending monthly submission', async () => {
  const submission = {
    status: 'pending',
    save: jest.fn().mockResolvedValue(undefined),
  };
  Admin.findOne.mockReturnValue({ lean: async () => admin });
  AttendanceSubmission.findById.mockResolvedValue(submission);
  const res = createResponse();

  await controller.reviewSubmission({
    user: { _id: 'user-1' },
    body: { submissionId: 'submission-1', status: 'approved' },
  }, res);

  expect(res.statusCode).toBe(200);
  expect(submission.status).toBe('approved');
  expect(submission.reviewedBy).toBe(admin._id);
  expect(submission.save).toHaveBeenCalled();
});

test('admin must provide a correction reason when rejecting a submission', async () => {
  const res = createResponse();

  await controller.reviewSubmission({
    user: { _id: 'user-1' },
    body: { submissionId: 'submission-1', status: 'rejected' },
  }, res);

  expect(res.statusCode).toBe(400);
  expect(AttendanceSubmission.findById).not.toHaveBeenCalled();
});

test('semester Excel includes subject class totals and student attendance', async () => {
  const stream = new PassThrough();
  stream.setHeader = jest.fn();
  const chunks = [];
  stream.on('data', chunk => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    stream.once('finish', resolve);
    stream.once('error', reject);
  });

  await controller.exportReport({ query: filters }, stream);
  await finished;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.concat(chunks));

  const sheet = workbook.getWorksheet('Semester Attendance');
  expect(sheet.getRow(1).values).toContain('CGMM (23 classes)');
  expect(sheet.getRow(2).values).toContain('12/23 (52.17%)');
});

test('detention cannot be published while submissions are incomplete', async () => {
  buildAdminAttendanceDashboard.mockResolvedValue({ ...report, canPublish: false });
  const res = createResponse();

  await controller.publishDetention({ user: { _id: 'user-1' }, query: filters }, res);

  expect(res.statusCode).toBe(409);
  expect(Notice.create).not.toHaveBeenCalled();
  expect(FileAsset.create).not.toHaveBeenCalled();
});

test('publishes the final detention workbook to affected students after all approvals', async () => {
  Admin.findOne.mockReturnValue({ lean: async () => admin });
  FileAsset.create.mockResolvedValue({ _id: 'file-1' });
  Notice.create.mockResolvedValue({ _id: 'notice-1' });
  const res = createResponse();

  await controller.publishDetention({ user: { _id: 'user-1' }, query: filters }, res);

  expect(res.statusCode).toBe(201);
  expect(FileAsset.create).toHaveBeenCalledWith(expect.objectContaining({
    key: expect.stringMatching(/^attendance-detentions\//),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  expect(Notice.create).toHaveBeenCalledWith(expect.objectContaining({
    authorRole: 'admin',
    session: '2026-2027',
    targetStudentIds: ['student-1'],
  }));
  expect(res.body.data.studentsNotified).toBe(1);
});
