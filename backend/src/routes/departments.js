const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const departmentCtrl = require('../controllers/departmentController');

router.use(authenticate, authorize('admin', 'faculty', 'student'));
router.get('/', departmentCtrl.listDepartments);

module.exports = router;
