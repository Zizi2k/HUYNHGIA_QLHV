const express = require('express');
const multer = require('multer');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { getUserScope } = require('../utils/adminScope');

const router = express.Router();
const categories = ['Tiếng Anh', 'Tin học MOS', 'Tiếng Trung', 'Toán học', 'Kỹ năng', 'Khác'];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 6, fields: 12 } }).fields([{ name: 'cover', maxCount: 1 }, { name: 'photos', maxCount: 6 }]);
let schema;

function route(handler) {
  return async (req, res, next) => {
    try {
      schema ||= Promise.all([
        pool.query(`CREATE TABLE IF NOT EXISTS hub_posts (
          id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, author_id INT NOT NULL, owner_scope CHAR(2) NULL,
          kind ENUM('event','news') NOT NULL, category VARCHAR(40) NOT NULL,
          title VARCHAR(160) NOT NULL, summary VARCHAR(350) NOT NULL, body TEXT NOT NULL,
          location VARCHAR(160) NULL, starts_ms BIGINT NULL, ends_ms BIGINT NULL,
          featured BOOLEAN NOT NULL DEFAULT FALSE, registration_open BOOLEAN NOT NULL DEFAULT FALSE,
          cover_mime VARCHAR(20) NULL, cover_data MEDIUMBLOB NULL, created_ms BIGINT NOT NULL,
          INDEX hub_kind_date (kind,created_ms)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
        pool.query(`CREATE TABLE IF NOT EXISTS hub_registrations (
          post_id INT UNSIGNED NOT NULL, user_id INT NOT NULL, PRIMARY KEY (post_id,user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
        pool.query(`CREATE TABLE IF NOT EXISTS hub_post_photos (
          post_id INT UNSIGNED NOT NULL, position TINYINT UNSIGNED NOT NULL,
          mime VARCHAR(20) NOT NULL, photo MEDIUMBLOB NOT NULL, PRIMARY KEY (post_id,position)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
      ]).catch(error => { schema = null; throw error; });
      await schema;
      await handler(req, res);
    } catch (error) { next(error); }
  };
}

function authorOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Chỉ quản trị viên và quản lý được đăng bài.' });
  next();
}

function readCover(req, res, next) {
  upload(req, res, error => error ? res.status(400).json({ message: 'Chọn tối đa 6 ảnh, mỗi ảnh tối đa 4 MB.' }) : next());
}

function coverMime(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

router.use(authenticate, (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

router.get('/', route(async (req, res) => {
  const scope = getUserScope(req.user);
  const canPublish = req.user.role === 'admin';
  const [items] = await pool.query(
    `SELECT p.id,p.author_id,p.owner_scope,p.kind,p.category,p.title,p.summary,p.body,p.location,
      p.starts_ms,p.ends_ms,p.featured,p.registration_open,p.cover_mime,p.created_ms,
      (SELECT COUNT(*) FROM hub_post_photos WHERE post_id=p.id) AS photo_count,
      r.user_id IS NOT NULL AS registered
      FROM hub_posts p LEFT JOIN hub_registrations r ON r.post_id=p.id AND r.user_id=?
      ORDER BY p.created_ms DESC,p.id DESC`, [req.user.id],
  );
  res.json({ categories, canPublish, items: items.map(({ author_id, owner_scope, ...item }) => ({
    ...item, canEdit: canPublish && (!scope || owner_scope === scope || Number(author_id) === Number(req.user.id)),
  })) });
}));

router.get('/:id/cover', route(async (req, res) => {
  const [[row]] = await pool.query('SELECT cover_mime,cover_data FROM hub_posts WHERE id=?', [req.params.id]);
  if (!row?.cover_data) return res.sendStatus(404);
  res.set('X-Content-Type-Options', 'nosniff').type(row.cover_mime).send(row.cover_data);
}));

router.get('/:id/photos/:position', route(async (req, res) => {
  const [[row]] = await pool.query(
    'SELECT f.mime,f.photo FROM hub_post_photos f JOIN hub_posts p ON p.id=f.post_id WHERE f.post_id=? AND f.position=?',
    [req.params.id, req.params.position],
  );
  if (!row) return res.sendStatus(404);
  res.set('X-Content-Type-Options', 'nosniff').type(row.mime).send(row.photo);
}));

async function savePost(req, res) {
  const { kind, category, title, summary = '', body, location = '', start, end, featured, registration, removeCover } = req.body || {};
  const validText = [title, summary, body, location].every(value => typeof value === 'string');
  if (!['event', 'news'].includes(kind) || !categories.includes(category) || !validText ||
      !title.trim() || title.length > 160 || summary.length > 350 || !body.trim() || body.length > 12000 || location.length > 160) {
    return res.status(400).json({ message: 'Kiểm tra loại bài, danh mục, tiêu đề và nội dung.' });
  }
  const event = kind === 'event';
  const startTime = event ? Number(start) : null;
  const endTime = event ? Number(end) : null;
  if (event && (!Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime) ||
    startTime <= 0 || endTime <= startTime || endTime > 4102444800000)) {
    return res.status(400).json({ message: 'Giờ kết thúc phải sau giờ bắt đầu.' });
  }
  let cover = req.files?.cover?.[0];
  const photos = req.files?.photos ?? [];
  const uploads = cover ? [cover, ...photos] : photos;
  if ((event && photos.length) || uploads.some(file => !coverMime(file.buffer)) ||
      uploads.reduce((total, file) => total + file.size, 0) > 4 * 1024 * 1024) {
    return res.status(400).json({ message: 'Ảnh phải là PNG, JPEG hoặc WebP. Tổng dung lượng mỗi lần tải tối đa 4 MB.' });
  }
  const values = [kind, category, title.trim(), summary.trim(), body.trim(), event ? location.trim() : null,
    startTime, endTime, event && featured === '1', event && registration === '1'];
  const scope = getUserScope(req.user);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let id = req.params.id;
    let count = 0;
    if (id) {
      const [[existing]] = await conn.query(
        'SELECT cover_mime FROM hub_posts WHERE id=? AND kind=? AND (? IS NULL OR owner_scope=? OR author_id=?) FOR UPDATE',
        [id, kind, scope, scope, req.user.id],
      );
      if (!existing) {
        await conn.rollback();
        return res.status(404).json({ message: 'Bài viết không tồn tại hoặc bạn không có quyền sửa.' });
      }
      const [[gallery]] = await conn.query('SELECT COUNT(*) AS total FROM hub_post_photos WHERE post_id=?', [id]);
      count = Number(gallery.total);
      if (!cover && !existing.cover_mime && !count) cover = photos.shift();
      if (count + photos.length > 5) {
        await conn.rollback();
        return res.status(400).json({ message: 'Mỗi tin có tối đa 5 ảnh bổ sung ngoài ảnh đại diện.' });
      }
      const replaceCover = Boolean(cover) || removeCover === '1';
      await conn.query(
        `UPDATE hub_posts SET category=?,title=?,summary=?,body=?,location=?,starts_ms=?,ends_ms=?,featured=?,registration_open=?,
         cover_mime=IF(?,?,cover_mime),cover_data=IF(?,?,cover_data) WHERE id=?`,
        [...values.slice(1), replaceCover, coverMime(cover?.buffer), replaceCover, cover?.buffer ?? null, id],
      );
    } else {
      cover ??= photos.shift();
      const [result] = await conn.query(
        `INSERT INTO hub_posts (kind,category,title,summary,body,location,starts_ms,ends_ms,featured,registration_open,
         author_id,owner_scope,cover_mime,cover_data,created_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...values, req.user.id, scope, coverMime(cover?.buffer), cover?.buffer ?? null, Date.now()],
      );
      id = result.insertId;
    }
    for (const photo of photos) {
      await conn.query('INSERT INTO hub_post_photos (post_id,position,mime,photo) VALUES (?,?,?,?)',
        [id, ++count, coverMime(photo.buffer), photo.buffer]);
    }
    await conn.commit();
    res.status(req.params.id ? 200 : 201).json({ id: Number(id) });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

router.post('/', authorOnly, readCover, route(savePost));
router.put('/:id', authorOnly, readCover, route(savePost));

router.put('/:id/registration', route(async (req, res) => {
  const now = Date.now();
  const [result] = await pool.query(
    `INSERT IGNORE INTO hub_registrations (post_id,user_id) SELECT id,? FROM hub_posts
     WHERE id=? AND kind='event' AND registration_open=1 AND ends_ms>?`, [req.user.id, req.params.id, now],
  );
  if (!result.affectedRows) {
    const [[existing]] = await pool.query('SELECT post_id FROM hub_registrations WHERE post_id=? AND user_id=?', [req.params.id, req.user.id]);
    if (!existing) return res.status(409).json({ message: 'Sự kiện hiện không nhận đăng ký.' });
  }
  res.sendStatus(204);
}));

router.delete('/:id/registration', route(async (req, res) => {
  await pool.query('DELETE FROM hub_registrations WHERE post_id=? AND user_id=?', [req.params.id, req.user.id]);
  res.sendStatus(204);
}));

module.exports = router;
