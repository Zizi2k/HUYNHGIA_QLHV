const express = require('express');
const pool = require('../config/db');
const { canManageClass } = require('../middleware/classAccess');
const { change, visibleQuestion, rankSession } = require('../services/liveExercise');

const router = express.Router();
let schema;
function ensureLiveExerciseSchema() {
  if (!schema) schema = (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS live_exercises (
      class_id INT PRIMARY KEY, question JSON NULL,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS live_exercise_history (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, class_id INT NOT NULL, question JSON NOT NULL,
      INDEX (class_id, id), FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);
    await pool.query(`CREATE TABLE IF NOT EXISTS live_exercise_presence (
      class_id INT NOT NULL, user_id INT NOT NULL, seen_at DATETIME NOT NULL,
      PRIMARY KEY (class_id, user_id),
      FOREIGN KEY (class_id, user_id) REFERENCES class_members(class_id, user_id) ON DELETE CASCADE
    ) ENGINE=InnoDB`);
  })().catch((error) => { schema = undefined; throw error; });
  return schema;
}

const parse = (value) => typeof value === 'string' ? JSON.parse(value) : value;
const unpack = (value) => {
  const parsed = parse(value);
  return Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
};
function roomView(room, userId, manage, preferredId) {
  const eligible = room.filter((q) => q.phase === 'open' && (q.deadlineAt == null || q.deadlineAt > Date.now()));
  const waiting = (q) => q.entries ? q.entries.filter((entry) => entry.response == null).map((entry) => entry.student.id)
    : q.student ? [q.student.id] : [];
  const selected = manage ? room.find((q) => q.id === preferredId) : eligible.find((q) => waiting(q).includes(userId))
    ?? [...room].reverse().find((q) => q.entries?.some((entry) => entry.student.id === userId) || q.student?.id === userId);
  const myResults = manage ? [] : room.flatMap((q) => {
    const visible = visibleQuestion(q, userId, false);
    return visible.score == null ? [] : [{ id: q.id, prompt: q.prompt.slice(0, 160),
      score: visible.score, maxPoints: visible.maxPoints }];
  });
  return {
    question: visibleQuestion(selected ?? room.at(-1), userId, manage),
    ranking: room.find((q) => q.ranking)?.ranking ?? null,
    ...(manage ? { questions: room.map(({ id, prompt, phase }) => ({ id, prompt, phase })),
      busyStudentIds: [...new Set(eligible.flatMap(waiting))] } : { myResults }),
  };
}
const handle = (handler) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (!/^[1-9]\d{0,9}$/.test(req.classId)) return res.status(400).json({ message: 'Lớp không hợp lệ' });
    await ensureLiveExerciseSchema();
    await handler(req, res, await canManageClass(req.user, req.classId));
  } catch (err) {
    if (!err.status) console.error('Live exercise:', err.message);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể tải bài tập trực tiếp' });
  }
};
const online = `SELECT u.id, u.fullname FROM live_exercise_presence p
  JOIN users u ON u.id = p.user_id
  WHERE p.class_id = ? AND p.seen_at >= NOW() - INTERVAL 30 SECOND
  AND u.role = 'student' AND u.status = 1`;

router.post('/sync', handle(async (req, res, manage) => {
  const id = req.classId;
  if (req.user.role === 'student' && req.body?.present) {
    await pool.query(`INSERT INTO live_exercise_presence (class_id,user_id,seen_at)
      SELECT class_id,user_id,NOW() FROM class_members WHERE class_id=? AND user_id=?
      ON DUPLICATE KEY UPDATE seen_at=IF(seen_at < NOW() - INTERVAL 9 SECOND, NOW(), seen_at)`, [id, req.user.id]);
  }
  const [[rows], [students]] = await Promise.all([
    pool.query('SELECT question FROM live_exercises WHERE class_id=?', [id]),
    manage ? pool.query(online + ' ORDER BY u.fullname, u.id', [id]) : [[]],
  ]);
  res.json({ ...roomView(unpack(rows[0]?.question), req.user.id, manage, req.body?.preferredId), students, manage, serverNow: Date.now() });
}));

router.get('/history', handle(async (req, res, manage) => {
  if (!manage) return res.status(403).json({ message: 'Chỉ giáo viên quản lý lớp được xem lịch sử' });
  const [rows] = await pool.query('SELECT question FROM live_exercise_history WHERE class_id=? ORDER BY id DESC LIMIT 30', [req.classId]);
  res.json(rows.map((r) => parse(r.question)));
}));

router.post('/action', handle(async (req, res, manage) => {
  const id = req.classId;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('INSERT INTO live_exercises (class_id) SELECT id FROM classes WHERE id=? ON DUPLICATE KEY UPDATE class_id=live_exercises.class_id', [id]);
    const [rows] = await conn.query('SELECT question FROM live_exercises WHERE class_id=? FOR UPDATE', [id]);
    if (!rows.length) return res.status(404).json({ message: 'Không tìm thấy lớp' });
    let room = unpack(rows[0].question);
    const body = req.body ?? {};
    const current = room.find((q) => q.id === body.questionId);
    if (!current && (room.length || body.questionId != null)) return res.status(409).json({ message: 'Câu hỏi đã thay đổi. Vui lòng tải lại phòng.' });
    let next;
    if (body.action === 'finish') {
      if (!manage) return res.status(403).json({ message: 'Không có quyền công bố điểm tổng' });
      if (!current?.sessionId || room.some((q) => q.phase !== 'closed') || current.id !== req.body.questionId ||
          current.revision !== req.body.revision) return res.status(409).json({ message: 'Hãy kết thúc câu hiện tại trước khi công bố điểm tổng' });
      if (room.some((q) => q.ranking)) next = current;
      else {
        const [history] = await conn.query(`SELECT question FROM live_exercise_history
          WHERE class_id=? AND JSON_UNQUOTE(JSON_EXTRACT(question,'$.sessionId'))=?`, [id, current.sessionId]);
        next = { ...current, revision: current.revision + 1, ranking: rankSession([...history.map((r) => parse(r.question)), ...room]) };
      }
    } else if (body.action === 'publishParallel') {
      if (!manage) return res.status(403).json({ message: 'Không có quyền giao câu hỏi' });
      if (!current?.sessionId || !room.some((q) => q.phase === 'open') || room.length >= 10 || current.revision !== body.revision) {
        return res.status(409).json({ message: 'Không thể giao câu song song. Mỗi nhóm câu có tối đa 10 câu trước khi kết thúc tất cả.' });
      }
      next = await change(null, { ...body, action: 'publish', questionId: null, revision: 0, maxPoints: body.maxPoints ?? 10 }, req.user, manage);
      next.sessionId = current.sessionId;
      room.push(next);
    } else {
      if (body.action === 'publish' && room.some((q) => q.phase !== 'closed')) {
        return res.status(409).json({ message: 'Hãy kết thúc các câu đang mở hoặc chọn giao song song.' });
      }
      next = await change(current && body.action === 'publish' && room.some((q) => q.ranking)
        ? { ...current, ranking: [] } : current,
        body, req.user, manage, async (studentId) => {
      if (room.some((q) => q.id !== current?.id && q.phase === 'open' && (q.deadlineAt == null || q.deadlineAt > Date.now())
        && (q.entries?.some((entry) => entry.student.id === studentId && entry.response == null) || q.student?.id === studentId))) {
        throw Object.assign(new Error('Học viên đang làm câu hỏi khác'), { status: 409 });
      }
      const [students] = await conn.query(online + ' AND u.id=?', [id, studentId]);
      return students[0];
    });
    }
    if (body.action === 'publish') {
      for (const q of room) await conn.query('INSERT INTO live_exercise_history (class_id,question) VALUES (?,?)', [id, JSON.stringify(q)]);
      room = [next];
    } else if (body.action !== 'publishParallel') {
      room = room.map((q) => q.id === next.id ? next : q);
    }
    await conn.query('UPDATE live_exercises SET question=? WHERE class_id=?', [JSON.stringify(room.length === 1 ? room[0] : room), id]);
    await conn.commit();
    res.json({ ...roomView(room, req.user.id, manage, next.id), serverNow: Date.now() });
  } finally {
    try { await conn.rollback(); } finally { conn.release(); }
  }
}));

module.exports = router;
