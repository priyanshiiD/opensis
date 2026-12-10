const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const ctrl = require('../controllers/timetableController');
const studentCtrl = require('../controllers/studentController');

router.get('/me/student', authenticate, authorize('student'), studentCtrl.getMyTimetable);
router.get('/me/faculty', authenticate, authorize('faculty'), ctrl.getMyFacultyEntries);
router.get('/me/today', authenticate, authorize('student', 'faculty'), ctrl.getToday);
router.get('/me/pdf', authenticate, authorize('student', 'faculty'), ctrl.downloadMyPdf);
router.get('/settings', authenticate, ctrl.getSettings);

router.use(authenticate, authorize('admin'));
router.put('/settings', ctrl.updateSettings);
router.get('/options', ctrl.getOptions);
router.get('/admin/sections', ctrl.getAdminSections);
router.get('/admin/pdf', ctrl.downloadAdminPdf);
router.get('/faculty/:facultyId', ctrl.getFacultyEntriesForAdmin);
router.get('/diagnostics/faculty-ids', ctrl.diagnoseFacultyIds);
router.get('/', ctrl.getFilteredEntries);
router.get('/section/:sectionId', ctrl.getSectionEntries);
router.post('/validate', ctrl.validateEntriesPreview);
router.post('/', ctrl.createEntries);
router.put('/:id', ctrl.updateEntry);
router.delete('/:id', ctrl.deleteEntry);

module.exports = router;