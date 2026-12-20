const pool = require('../config/db');
const { assertClassAccess } = require('../middleware/classAccess');
const { handleDeletion } = require('../utils/deletionPolicy');
const { logAction } = require('../utils/auditLog');
const { getUploadedFiles, persistUploadedFile } = require('../utils/fileStorage');
const {
  resolveNewAttachments,
  syncLegacyColumns,
  attachAttachmentsToRows,
  insertAttachments,
  deleteAttachmentsForResource,
} = require('../utils/contentAttachments');

const getLessons = async (req, res) => {
  try {
    if (!(await assertClassAccess(req.user, req.params.classId, res))) return;

    const [rows] = await pool.query(
      'SELECT * FROM lessons WHERE class_id = ? ORDER BY created_at ASC',
      [req.params.classId]
    );
    res.json(await attachAttachmentsToRows(rows, 'lesson'));
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const createLesson = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    if (!(await assertClassAccess(req.user, req.params.classId, res, { manage: true }))) return;

    const { title, description } = req.body;
    if (!title?.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập tiêu đề' });
    }

    const attachments = await resolveNewAttachments(req.body, getUploadedFiles(req));
    if (!attachments.length) {
      return res.status(400).json({ message: 'Vui lòng chọn ít nhất một tệp tin hoặc dán link' });
    }

    const legacy = syncLegacyColumns(attachments);
    await conn.beginTransaction();

    const [result] = await conn.query(
      'INSERT INTO lessons (class_id, title, description, file_url, file_type) VALUES (?, ?, ?, ?, ?)',
      [req.params.classId, title.trim(), description || null, legacy.file_url, legacy.file_type]
    );
    const lessonId = result.insertId;
    await insertAttachments(conn, 'lesson', lessonId, attachments);

    await conn.commit();
    await logAction({
      actorId: req.user.id,
      action: 'create',
      resourceType: 'lesson',
      resourceId: lessonId,
      resourceLabel: title.trim(),
      metadata: { class_id: Number(req.params.classId) },
    });
    res.status(201).json({ message: 'Đăng tài liệu thành công', id: lessonId });
  } catch (err) {
    await conn.rollback();
    res.status(err.message?.includes('Link') ? 400 : 500).json({
      message: err.message || 'Lỗi hệ thống',
    });
  } finally {
    conn.release();
  }
};

const deleteLesson = async (req, res) => {
  try {
    const [lessons] = await pool.query('SELECT id, title, class_id FROM lessons WHERE id = ?', [
      req.params.id,
    ]);
    if (lessons.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy bài giảng' });
    }
    const lesson = lessons[0];
    if (!(await assertClassAccess(req.user, lesson.class_id, res, { manage: true }))) return;

    await deleteAttachmentsForResource('lesson', lesson.id);

    return handleDeletion(req, res, {
      resourceType: 'lesson',
      resourceId: lesson.id,
      resourceLabel: lesson.title,
      metadata: { class_id: lesson.class_id },
      successMessage: 'Xóa bài giảng thành công',
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const updateLessonCover = async (req, res) => {
  let conn;
  try {
    const [rows] = await pool.query('SELECT class_id FROM lessons WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ message: 'Không tìm thấy bài giảng' });
    const { class_id: classId } = rows[0];
    if (!(await assertClassAccess(req.user, classId, res, { manage: true }))) return;

    const data = req.file?.buffer;
    const header = data?.subarray(0, 12).toString('latin1') || '';
    let extension;
    if (header.startsWith('\xff\xd8\xff')) extension = 'jpg';
    else if (header.startsWith('\x89PNG\r\n\x1a\n')) extension = 'png';
    else if (/^GIF8[79]a/.test(header)) extension = 'gif';
    else if (header.startsWith('RIFF') && header.slice(8) === 'WEBP') extension = 'webp';

    if (req.method !== 'DELETE' && !extension) {
      return res.status(400).json({ message: 'Chọn ảnh JPG, PNG, GIF hoặc WebP.' });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();
    const cover = extension
      ? await persistUploadedFile({ buffer: data, originalname: `lesson-cover.${extension}` }, conn)
      : null;
    const coverUrl = cover?.file_url || null;
    const [result] = await conn.query(
      'UPDATE lessons SET cover_url = ? WHERE id = ? AND class_id = ?',
      [coverUrl, req.params.id, classId],
    );
    if (!result.affectedRows) {
      await conn.rollback();
      return res.status(404).json({ message: 'Không tìm thấy bài giảng' });
    }
    await conn.commit();
    return res.json({ cover_url: coverUrl });
  } catch (err) {
    if (conn) await conn.rollback();
    return res.status(500).json({ message: 'Không thể lưu ảnh bìa bài giảng.' });
  } finally {
    conn?.release();
  }
};

module.exports = { getLessons, createLesson, deleteLesson, updateLessonCover };
