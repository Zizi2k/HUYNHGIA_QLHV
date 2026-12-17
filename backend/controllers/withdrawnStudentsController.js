const pool = require('../config/db');
const { getUserScope, classScopeWhereSql } = require('../utils/adminScope');
const { ensureClassTerm } = require('../services/classTerm');
const { ensureClassArchive } = require('../utils/classArchive');
const { ensureWithdrawnStudents, findWithdrawn } = require('../utils/withdrawnStudents');
const { logAction } = require('../utils/auditLog');

async function list(req, res) {
  await ensureWithdrawnStudents();
  const scope = getUserScope(req.user);
  const [rows] = await pool.query(
    `SELECT id,student_code,fullname,subject,branch,class_name,left_at FROM withdrawn_students
     ${scope ? 'WHERE branch=?' : ''} ORDER BY subject,branch,fullname,id`, scope ? [scope] : [],
  );
  res.json(rows);
}

async function get(req, res) {
  await ensureWithdrawnStudents();
  const row = await findWithdrawn(pool, req.params.id, req.user);
  if (!row) return res.status(404).json({ message: 'Không tìm thấy hồ sơ đã nghỉ.' });
  res.json(row);
}

async function classes(req, res) {
  await ensureWithdrawnStudents();
  await ensureClassTerm();
  await ensureClassArchive();
  const row = await findWithdrawn(pool, req.params.id, req.user);
  if (!row) return res.status(404).json({ message: 'Không tìm thấy hồ sơ đã nghỉ.' });
  const scope = classScopeWhereSql(row.branch);
  const [rows] = await pool.query(
    `SELECT c.id,c.name,c.branch FROM classes c WHERE c.archived_at IS NULL
     AND c.management_type='center' AND c.class_kind='main' AND c.subject=?
     ${row.branch ? scope.sql : 'AND c.branch IS NULL'} ORDER BY c.name,c.id`,
    [row.subject, ...scope.params],
  );
  res.json(rows);
}

async function remove(req, res) {
  if (req.body?.confirm !== true) return res.status(400).json({ message: 'Cần xác nhận xóa vĩnh viễn.' });
  await ensureWithdrawnStudents();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const row = await findWithdrawn(conn, req.params.id, req.user, true);
    if (!row) return res.status(404).json({ message: 'Không tìm thấy hồ sơ đã nghỉ.' });
    await conn.query('DELETE FROM withdrawn_students WHERE id=?', [row.id]);
    await logAction({
      conn, actorId: req.user.id, action: 'delete', resourceType: 'withdrawn_student',
      resourceId: row.id, resourceLabel: row.fullname, metadata: { student_code: row.student_code },
    });
    await conn.commit();
    res.json({ message: 'Đã xóa hồ sơ khỏi danh sách học viên đã nghỉ.' });
  } finally {
    try { await conn.rollback(); } finally { conn.release(); }
  }
}

module.exports = { list, get, classes, remove };
