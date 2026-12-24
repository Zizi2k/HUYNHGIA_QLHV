const express = require('express');
const multer = require('multer');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { getUserScope } = require('../utils/adminScope');

const router = express.Router();
const branches = ['HG', 'EG'];
const stickers = ['👍', '🎉', '💪', '❤️', '😂', '✨', '📚', '🙌'];
const reactions = ['👍', '❤️', '😂', '😮', '🔥', '👏'];
const fileExts = /\.(pdf|docx?|xlsx?|pptx?|txt|csv)$/i;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 2 } });
const recallWindow = 24 * 60 * 60 * 1000;
const wrap = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
let schema;

function ensureSchema() {
  schema ||= Promise.all([pool.query(`CREATE TABLE IF NOT EXISTS community_messages (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    branch CHAR(2) NOT NULL,
    sender_id INT NOT NULL,
    body TEXT NULL,
    sticker VARCHAR(16) CHARACTER SET utf8mb4 NULL,
    file_name VARCHAR(255) NULL,
    image_mime VARCHAR(32) NULL,
    file_data MEDIUMBLOB NULL,
    created_ms BIGINT NOT NULL,
    removal ENUM('recalled','moderated') NULL,
    INDEX community_recent (branch,id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`), pool.query(`CREATE TABLE IF NOT EXISTS community_reactions (
    message_id INT UNSIGNED NOT NULL,
    user_id INT NOT NULL,
    emoji VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    PRIMARY KEY (message_id,user_id)
  ) ENGINE=InnoDB`), pool.query(`CREATE TABLE IF NOT EXISTS community_pins (
    branch CHAR(2) NOT NULL PRIMARY KEY,
    message_id INT UNSIGNED NOT NULL
  ) ENGINE=InnoDB`)]).catch(err => { schema = null; throw err; });
  return schema;
}

function imageMime(buffer) {
  if (buffer.length < 12) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'image/jpeg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function voiceMime(file) {
  if (!file || file.buffer.length < 12) return null;
  const mime = file.mimetype.split(';')[0];
  const bytes = file.buffer;
  if (mime === 'audio/webm' && bytes.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))) return mime;
  if (mime === 'audio/ogg' && bytes.toString('ascii', 0, 4) === 'OggS') return mime;
  if (mime === 'audio/mp4' && bytes.toString('ascii', 4, 8) === 'ftyp') return mime;
  return null;
}

function branchAccess(account) {
  if (!account?.status) return [];
  const scope = getUserScope(account);
  if (scope) return [scope];
  if (account.role === 'admin') return branches;
  const prefix = String(account.code || '').trim().slice(0, 2).toUpperCase();
  return branches.includes(prefix) ? [prefix] : [];
}

router.use(authenticate, async (req, res, next) => {
  try {
    const [[account]] = await pool.query('SELECT id,role,code,admin_scope,status FROM users WHERE id=?', [req.user.id]);
    if (!account?.status) return res.status(403).json({ message: 'Tài khoản không có quyền vào cộng đồng.' });
    req.communityAccount = account;
    req.communityBranches = branchAccess(account);
    res.set('Cache-Control', 'private, no-store');
    next();
  } catch (error) { next(error); }
});

router.get('/', (req, res) => res.json({
  branches: req.communityBranches,
  canModerate: req.communityAccount.role === 'admin',
  stickers,
  reactions,
}));

router.use('/:branch', async (req, res, next) => {
  if (!req.communityBranches.includes(req.params.branch)) return res.status(403).json({ message: 'Bạn chỉ có quyền truy cập cộng đồng của chi nhánh mình.' });
  try { await ensureSchema(); next(); }
  catch (error) { next(error); }
});

router.get('/:branch/messages', wrap(async (req, res) => {
  const limit = Number(req.query.limit ?? 50);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) return res.status(400).json({ message: 'Số tin nhắn không hợp lệ.' });
  const [rows] = await pool.query(
    `SELECT m.id,m.sender_id,m.body,m.sticker,m.file_name,m.image_mime,m.created_ms,m.removal,u.fullname,u.avatar_url,u.role AS sender_role
     FROM community_messages m LEFT JOIN users u ON u.id=m.sender_id
     WHERE m.branch=? ORDER BY m.id DESC LIMIT ?`,
    [req.params.branch, limit + 1],
  );
  const messages = rows.slice(0, limit).reverse();
  const ids = messages.filter(message => !message.removal).map(message => message.id);
  const [pinned, reactionRows] = await Promise.all([
    pool.query(`SELECT m.id,m.body,m.sticker,m.file_name,m.image_mime,u.fullname
      FROM community_pins p JOIN community_messages m ON m.id=p.message_id AND m.branch=p.branch
      LEFT JOIN users u ON u.id=m.sender_id WHERE p.branch=? AND m.removal IS NULL`, [req.params.branch]),
    ids.length ? pool.query(`SELECT message_id,emoji,COUNT(*) AS count,MAX(user_id=?) AS mine
      FROM community_reactions WHERE message_id IN (?) GROUP BY message_id,emoji`, [req.communityAccount.id, ids]) : [[]],
  ]);
  const grouped = new Map();
  for (const { message_id, emoji, count, mine } of reactionRows[0]) {
    if (!grouped.has(message_id)) grouped.set(message_id, []);
    grouped.get(message_id).push({ emoji, count: Number(count), mine: Boolean(Number(mine)) });
  }
  res.json({
    messages: messages.map(message => ({ ...message, reactions: grouped.get(message.id) || [] })),
    pinned: pinned[0][0] || null, hasMore: rows.length > limit, now: Date.now(),
  });
}));

router.post('/:branch/messages', (req, res, next) => {
  upload.single('file')(req, res, error => {
    if (error) return res.status(400).json({ message: 'Chọn một ảnh hoặc tệp tối đa 8 MB.' });
    next();
  });
}, wrap(async (req, res) => {
  const { text = '', sticker = '' } = req.body || {};
  if (typeof text !== 'string' || typeof sticker !== 'string' || text.length > 4000 ||
      (sticker && !stickers.includes(sticker)) || (!text.trim() && !sticker && !req.file)) {
    return res.status(400).json({ message: 'Nhập tin nhắn tối đa 4.000 ký tự hoặc chọn ảnh, tệp, sticker.' });
  }
  const mime = req.file ? imageMime(req.file.buffer) || voiceMime(req.file) : null;
  if (req.file && (!req.file.size || (!mime && !fileExts.test(req.file.originalname)))) {
    return res.status(400).json({ message: 'Chỉ hỗ trợ ảnh PNG, JPEG, WebP, bản ghi âm và tệp PDF, Word, Excel, PowerPoint, TXT, CSV.' });
  }
  const name = req.file?.originalname.replace(/[\\/\x00-\x1f\x7f]/g, '_').slice(0, 255) ?? null;
  const [result] = await pool.query(
    'INSERT INTO community_messages (branch,sender_id,body,sticker,file_name,image_mime,file_data,created_ms) VALUES (?,?,?,?,?,?,?,?)',
    [req.params.branch, req.communityAccount.id, text.trim() || null, sticker || null, name, mime, req.file?.buffer || null, Date.now()],
  );
  res.status(201).json({ id: result.insertId });
}));

router.get('/:branch/messages/:id/file', wrap(async (req, res) => {
  const [[row]] = await pool.query(
    'SELECT file_name,image_mime,file_data FROM community_messages WHERE id=? AND branch=? AND removal IS NULL',
    [req.params.id, req.params.branch],
  );
  if (!row?.file_data) return res.status(404).json({ message: 'Tệp đính kèm không còn khả dụng.' });
  res.set('X-Content-Type-Options', 'nosniff');
  if (!row.image_mime) res.attachment(row.file_name);
  res.type(row.image_mime || 'application/octet-stream').send(row.file_data);
}));

router.put('/:branch/messages/:id/reaction', wrap(async (req, res) => {
  const { emoji } = req.body || {};
  if (emoji !== null && !reactions.includes(emoji)) return res.status(400).json({ message: 'Cảm xúc không hợp lệ.' });
  const params = [req.params.id, req.params.branch];
  if (emoji === null) {
    await pool.query(`DELETE r FROM community_reactions r JOIN community_messages m ON m.id=r.message_id
      WHERE m.id=? AND m.branch=? AND r.user_id=?`, [...params, req.communityAccount.id]);
  } else {
    const [result] = await pool.query(`INSERT INTO community_reactions (message_id,user_id,emoji)
      SELECT id,?,? FROM community_messages WHERE id=? AND branch=? AND removal IS NULL
      ON DUPLICATE KEY UPDATE emoji=?`, [req.communityAccount.id, emoji, ...params, emoji]);
    if (!result.affectedRows) {
      const [[message]] = await pool.query('SELECT id FROM community_messages WHERE id=? AND branch=? AND removal IS NULL', params);
      if (!message) return res.status(404).json({ message: 'Tin nhắn không còn khả dụng.' });
    }
  }
  res.sendStatus(204);
}));

router.put('/:branch/pin', wrap(async (req, res) => {
  if (req.communityAccount.role !== 'admin') return res.status(403).json({ message: 'Chỉ người quản lý chi nhánh được ghim tin.' });
  const { messageId } = req.body || {};
  if (!Number.isSafeInteger(messageId) || messageId < 1) return res.status(400).json({ message: 'Tin ghim không hợp lệ.' });
  const params = [messageId, req.params.branch];
  const [result] = await pool.query(`INSERT INTO community_pins (branch,message_id)
    SELECT branch,id FROM community_messages WHERE id=? AND branch=? AND removal IS NULL
    ON DUPLICATE KEY UPDATE message_id=?`, [...params, messageId]);
  if (!result.affectedRows) {
    const [[message]] = await pool.query('SELECT id FROM community_messages WHERE id=? AND branch=? AND removal IS NULL', params);
    if (!message) return res.status(404).json({ message: 'Tin nhắn không còn khả dụng.' });
  }
  res.sendStatus(204);
}));

router.delete('/:branch/pin/:id', wrap(async (req, res) => {
  if (req.communityAccount.role !== 'admin') return res.status(403).json({ message: 'Chỉ người quản lý chi nhánh được bỏ ghim.' });
  await pool.query('DELETE FROM community_pins WHERE branch=? AND message_id=?', [req.params.branch, req.params.id]);
  res.sendStatus(204);
}));

router.delete('/:branch/messages/:id', wrap(async (req, res) => {
  const { id, role } = req.communityAccount;
  const moderated = req.query.mode === 'moderate';
  if (moderated && role !== 'admin') return res.status(403).json({ message: 'Bạn không có quyền xóa tin nhắn của tài khoản khác.' });
  const [result] = await pool.query(
    `UPDATE community_messages SET body=NULL,sticker=NULL,file_name=NULL,image_mime=NULL,file_data=NULL,removal=?
     WHERE id=? AND branch=? AND removal IS NULL ${moderated ? '' : 'AND sender_id=? AND created_ms>=?'}`,
    [moderated ? 'moderated' : 'recalled', req.params.id, req.params.branch, ...(moderated ? [] : [id, Date.now() - recallWindow])],
  );
  if (!result.affectedRows) return res.status(409).json({ message: 'Tin nhắn đã bị gỡ hoặc không còn trong thời hạn thu hồi 24 giờ.' });
  res.sendStatus(204);
}));

module.exports = router;
