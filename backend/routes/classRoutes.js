const express = require('express');
const {
  getClasses, getClassById, createClass, updateClass, uploadClassAvatar, updateClassPrice, quoteClassEnrollment, addMember, removeMember,
  removeAllStudents, deleteClass, getAvailableStudents, getLinkedStudents, createStudentMember, updateStudentMember, syncUsernames,
  getClassCreationTeachers, getAvailableTeachers, addTeacher, removeTeacher, getNextStudentCodeForClass, getShareTargetClasses,
  setMemberFeeRenewal,
} = require('../controllers/classController');
const { importStudents, downloadTemplate } = require('../controllers/importController');
const { getPendingWork, sendReminders, exportGradesExcel } = require('../controllers/classReportController');
const { uploadMemory } = require('../middleware/upload');
const excelUpload = require('../middleware/excelUpload');
const { authenticate, authorize } = require('../middleware/auth');
const { requireClassMember, requireClassTeacher } = require('../middleware/classAccess');

const router = express.Router();

router.use(authenticate);
router.use('/:id/teaching-periods', requireClassMember('id'), require('./teachingPeriodRoutes'));
router.use('/:id/live-exercise', requireClassMember('id'), require('./liveExerciseRoutes'));
router.use('/:id/live-exam', requireClassMember('id'), require('./liveExamRoutes'));
router.get('/', getClasses);
router.get('/share-targets', authorize('admin', 'teacher'), getShareTargetClasses);
router.get('/management-access', authorize('admin','teacher'), async (req,res) => {
  try {
    const staff = require('../services/staffDepartments');
    if(req.user.role==='teacher')await staff.ensureDepartments();
    res.json({canManage:req.user.role==='admin'||await staff.managerStatus(require('../config/db'),req.user.id)});
  } catch { res.status(500).json({message:'Không thể kiểm tra quyền quản lý lớp.'}); }
});
router.get('/creation-teachers', authorize('admin', 'teacher'), getClassCreationTeachers);
router.post('/', authorize('admin','teacher'), createClass);
router.use('/:id', requireClassMember('id'));

router.patch('/:id/price', authorize('admin','teacher'),requireClassTeacher('id'),updateClassPrice);
router.get('/:id/enrollment-quote', authorize('admin','teacher'), requireClassTeacher('id'), quoteClassEnrollment);
router.get('/:id/available-teachers', authorize('admin'), getAvailableTeachers);
router.get('/:id/linked-students', authorize('admin','teacher'), requireClassTeacher('id'), getLinkedStudents);
router.get('/:id/available-students', authorize('admin', 'teacher'), requireClassTeacher('id'), getAvailableStudents);
router.get('/:id/import-template', authorize('admin', 'teacher'), requireClassTeacher('id'), downloadTemplate);
router.post('/:id/import-students', authorize('admin', 'teacher'), requireClassTeacher('id'), (req, res, next) => {
  excelUpload.single('file')(req, res, (err) => {
    if (err) return next(err);
    importStudents(req, res);
  });
});
router.get('/:id/next-student-code', authorize('admin', 'teacher'), requireClassTeacher('id'), getNextStudentCodeForClass);
router.get('/:id/pending-work', authorize('admin', 'teacher'), requireClassTeacher('id'), getPendingWork);
router.post('/:id/send-reminders', authorize('admin', 'teacher'), requireClassTeacher('id'), sendReminders);
router.get('/:id/grades-export', authorize('admin', 'teacher'), requireClassTeacher('id'), exportGradesExcel);
router.post('/:id/students', authorize('admin', 'teacher'), requireClassTeacher('id'), createStudentMember);
router.post('/:id/sync-usernames', authorize('admin', 'teacher'), requireClassTeacher('id'), syncUsernames);
router.post('/:id/members', authorize('admin', 'teacher'), requireClassTeacher('id'), addMember);
router.put('/:id/members/:userId', authorize('admin', 'teacher'), requireClassTeacher('id'), updateStudentMember);
router.patch('/:id/members/:userId/fee-renewal', authorize('admin', 'teacher'), requireClassTeacher('id'), setMemberFeeRenewal);
router.delete('/:id/members/:userId', authorize('admin', 'teacher'), requireClassTeacher('id'), removeMember);
router.delete('/:id/students', authorize('admin'), removeAllStudents);
router.post('/:id/teachers', authorize('admin'), addTeacher);
router.delete('/:id/teachers/:userId', authorize('admin'), removeTeacher);

router.get('/:id', requireClassMember('id'), getClassById);
router.post('/:id/avatar', authorize('admin', 'teacher'), (req, res, next) => {
  uploadMemory.single('avatar')(req, res, (err) => {
    if (err) return next(err);
    uploadClassAvatar(req, res);
  });
});
router.patch('/:id/kind', authorize('admin','teacher'), requireClassTeacher('id'), async (req,res) => {
  if (!['main','enrichment'].includes(req.body.class_kind)) return res.status(400).json({message:'Phân loại không hợp lệ'});
  try {
    await require('../config/db').query('UPDATE classes SET class_kind=? WHERE id=?',[req.body.class_kind,req.params.id]);
    res.json({message:'Đã cập nhật phân loại lớp'});
  } catch (err) {res.status(500).json({message:'Không thể cập nhật phân loại lớp'});}
});
router.put('/:id', authorize('admin','teacher'), requireClassTeacher('id'), updateClass);
router.delete('/:id', authorize('admin'), deleteClass);

module.exports = router;
