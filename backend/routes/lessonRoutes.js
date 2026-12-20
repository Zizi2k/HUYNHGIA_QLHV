const express = require('express');
const { getLessons, createLesson, deleteLesson, updateLessonCover } = require('../controllers/lessonController');
const { shareLesson, sendShareResult } = require('../utils/contentShare');
const { authenticate, authorize } = require('../middleware/auth');
const { lessonUploadMemory } = require('../middleware/upload');

const multer = require('multer');

const router = express.Router();
const coverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single('cover');
const MAX_FILES = 30;

router.use(authenticate);
router.get('/:classId', getLessons);
router.post('/:classId', authorize('admin', 'teacher'), (req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('multipart/form-data')) {
    lessonUploadMemory.array('files', MAX_FILES)(req, res, (err) => {
      if (err) return next(err);
      createLesson(req, res);
    });
  } else {
    createLesson(req, res);
  }
});
router.put('/:id/cover', authorize('admin', 'teacher'), (req, res) => {
  coverUpload(req, res, (err) => {
    if (err) {
      return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        message: err.code === 'LIMIT_FILE_SIZE' ? 'Ảnh bìa tối đa 5 MB.' : 'Vui lòng chọn một ảnh bìa.',
      });
    }
    return updateLessonCover(req, res);
  });
});
router.delete('/:id/cover', authorize('admin', 'teacher'), updateLessonCover);
router.delete('/:id', authorize('admin', 'teacher'), deleteLesson);
router.post('/:id/share', authorize('admin', 'teacher'), async (req, res) => {
  try {
    const result = await shareLesson(req.user, req.params.id, req.body.target_class_ids);
    return sendShareResult(res, result);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
});

module.exports = router;
