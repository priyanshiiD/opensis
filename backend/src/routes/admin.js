const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/adminController');
const complaintCtrl = require('../controllers/complaintController');
const subjectImportCtrl = require('../controllers/subjectImportController');
const excelUpload = require('../middleware/excelUpload');
const importUpload = require('../middleware/importUpload');
const upload = require('../middleware/upload');
const hodSignatureUpload = require('../middleware/hodSignatureUpload');
const hodSignatureCtrl = require('../controllers/hodSignatureController');
const departmentCtrl = require('../controllers/departmentController');
const attendanceCtrl = require('../controllers/adminAttendanceController');

router.use(authenticate);

router.get('/departments', authorize('admin'), departmentCtrl.listAllDepartments);
router.post('/departments', authorize('admin'), departmentCtrl.createDepartment);
router.delete('/departments/:code', authorize('admin'), departmentCtrl.deleteDepartment);
router.patch('/departments/:code/restore', authorize('admin'), departmentCtrl.restoreDepartment);
router.get('/hod-signatures', authorize('admin'), hodSignatureCtrl.listSignatures);
router.put('/hod-signatures/:department', authorize('admin'), hodSignatureUpload.single('signature'), hodSignatureCtrl.uploadSignature);
router.delete('/hod-signatures/:department', authorize('admin'), hodSignatureCtrl.deleteSignature);
router.get('/dashboard-report', authorize('admin'), ctrl.getDashboardReport);
router.get('/attendance/report', authorize('admin'), attendanceCtrl.getReport);
router.get('/attendance/export', authorize('admin'), attendanceCtrl.exportReport);
router.patch('/attendance/submissions/review', authorize('admin'), attendanceCtrl.reviewSubmission);
router.post('/attendance/detention/publish', authorize('admin'), attendanceCtrl.publishDetention);

// Allow faculty to read students (for marks upload)
router.get('/students/export', authorize('admin'), ctrl.exportStudents);
router.get('/students', authorize('admin', 'faculty'), ctrl.getStudents);
router.post('/students', authorize('admin'), ctrl.enrollStudent);
router.post('/students/bulk-upload', authorize('admin'), excelUpload.single('file'), ctrl.bulkUploadStudents);
router.get('/students/:id', authorize('admin'), ctrl.getStudent);
router.post('/students/academic-history/backfill', authorize('admin'), ctrl.backfillAcademicHistory);
router.patch('/students/:id/academic-history/:historyId', authorize('admin'), ctrl.updateAcademicHistory);
router.patch('/students/:id', authorize('admin'), ctrl.updateStudent);
router.delete('/students/:id', authorize('admin'), ctrl.deleteStudent);

router.get('/faculty/export', authorize('admin'), ctrl.exportFaculty);
router.post('/faculty', authorize('admin'), ctrl.enrollFaculty);
router.post('/faculty/bulk-upload', authorize('admin'), excelUpload.single('file'), ctrl.bulkUploadFaculty);
router.get('/faculty', authorize('admin'), ctrl.getFaculty);
router.get('/faculty/:id', authorize('admin'), ctrl.getFacultyById);
router.patch('/faculty/:id', authorize('admin'), ctrl.updateFaculty);
router.get('/faculty/:id/teaching-assignments', authorize('admin'), ctrl.getTeachingAssignments);
router.put('/faculty/:id/teaching-assignments', authorize('admin'), ctrl.replaceTeachingAssignments);
router.delete('/faculty/:id', authorize('admin'), ctrl.deleteFaculty);

router.get('/subjects/common-year1', authorize('admin'), ctrl.getCommonYearOne);
router.get('/subjects/export', authorize('admin'), subjectImportCtrl.exportSubjects);
router.get('/subjects/import/template', authorize('admin'), subjectImportCtrl.downloadTemplate);
router.post('/subjects/import/preview', authorize('admin'), importUpload.single('file'), subjectImportCtrl.previewImport);
router.post('/subjects/import/confirm', authorize('admin'), subjectImportCtrl.confirmImport);
router.post('/subjects/import-common', authorize('admin'), ctrl.importCommonYearOne);
router.post('/subjects/copy', authorize('admin'), ctrl.copyScheme);
router.post('/subjects/copy-year1-all-branches', authorize('admin'), ctrl.copyYearOneToAllBranches);
router.post('/subjects', authorize('admin'), upload.single('syllabusFile'), ctrl.createSubject);
router.get('/subjects', authorize('admin'), ctrl.getSubjects);
router.get('/subjects/:id/students', authorize('admin'), ctrl.getSubjectStudents);
router.patch('/subjects/:id', authorize('admin'), upload.single('syllabusFile'), ctrl.updateSubject);
router.delete('/subjects/:id', authorize('admin'), ctrl.deleteSubject);

router.post('/labs', authorize('admin'), upload.single('syllabusFile'), ctrl.createLab);
router.get('/labs', authorize('admin'), ctrl.getLabs);
router.get('/labs/:id/students', authorize('admin'), ctrl.getLabStudents);
router.patch('/labs/:id', authorize('admin'), upload.single('syllabusFile'), ctrl.updateLab);
router.delete('/labs/:id', authorize('admin'), ctrl.deleteLab);

router.post('/notices', authorize('admin'), ctrl.createNotice);
router.get('/notices', authorize('admin'), ctrl.getNotices);
router.delete('/notices/:id', authorize('admin'), ctrl.deleteNotice);

router.post('/exam-timetables', authorize('admin'), upload.single('timetableFile'), ctrl.uploadExamTimetable);
router.get('/exam-timetables', authorize('admin'), ctrl.getExamTimetables);
router.delete('/exam-timetables/:id', authorize('admin'), ctrl.deleteExamTimetable);

router.get('/admit-cards/eligible', authorize('admin'), ctrl.getAdmitCardStudents);
router.get('/admit-cards', authorize('admin'), ctrl.getAdmitCards);
router.post('/admit-cards/generate', authorize('admin'), ctrl.generateAdmitCards);
router.delete('/admit-cards', authorize('admin'), ctrl.deleteAdmitCards);

router.post('/class-schedule', authorize('admin'), ctrl.createClassSchedule);
router.get('/class-schedule', authorize('admin'), ctrl.getClassSchedules);
router.get('/feedback', authorize('admin'), ctrl.getFeedback);
router.get('/feedback/config', authorize('admin'), ctrl.getFeedbackConfig);
router.put('/feedback/config', authorize('admin'), ctrl.updateFeedbackConfig);
router.get('/feedback/export', authorize('admin'), ctrl.exportFeedback);
router.patch('/feedback/:id/status', authorize('admin'), ctrl.updateFeedbackStatus);
router.post('/feedback/seed-demo', authorize('admin'), ctrl.seedFeedbackDemo);

// Complaints Management
router.get('/complaints/summary', authorize('admin'), complaintCtrl.getAdminSummary);
router.get('/complaints/faculty-handlers', authorize('admin'), complaintCtrl.getFacultyHandlers);
router.get('/complaints', authorize('admin'), complaintCtrl.getAdminComplaints);
router.get('/complaints/:id', authorize('admin'), complaintCtrl.getAdminComplaintById);
router.patch('/complaints/:id', authorize('admin'), complaintCtrl.updateAdminComplaint);

router.get('/stats', authorize('admin'), ctrl.getStats);
router.get('/fees', authorize('admin'), ctrl.getFees);

router.get('/results', authorize('admin'), ctrl.getResults);
router.get('/results/student-lookup', authorize('admin'), ctrl.lookupStudentResults);
router.get('/results/submission-status', authorize('admin'), ctrl.getSubmissionStatus);
router.patch('/results/submission-status/review', authorize('admin'), ctrl.reviewSubmissionStatus);
router.post('/results/generate-gradesheet', authorize('admin'), ctrl.generateGradesheet);
router.post('/results/calculate-percentage', authorize('admin'), ctrl.generateGradesheet); // backward compat
router.patch('/results/publish', authorize('admin'), ctrl.publishResults);
router.get('/results/analytics', authorize('admin'), ctrl.getResultAnalytics);
router.get('/results/export', authorize('admin'), ctrl.exportGradesheet);
router.get('/revaluation-requests', authorize('admin'), ctrl.getRevaluationRequests);
router.patch('/revaluation-requests/:id', authorize('admin'), ctrl.updateRevaluationRequest);

module.exports = router;
