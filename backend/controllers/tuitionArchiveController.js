const pool = require('../config/db');
const { ensureWithdrawnStudents, rememberWithdrawn } = require('../utils/withdrawnStudents');
const { CENTER_TUITION } = require('../utils/tuitionProfileDb');
const { appendStudentCodeScopeSql } = require('../utils/adminScope');
const { computeDeletionDebt, upsertFeeDebtRecord, SUBJECT_LABELS } = require('../utils/feeDebt');
const { sendListExcel, excelDate } = require('../utils/listExcel');
const { logAction } = require('../utils/auditLog');
const { ensureSessionTuition } = require('../services/sessionTuition');

let schema;
function ensureArchive() {
  if (!schema) {
    schema = pool.query(`CREATE TABLE IF NOT EXISTS tuition_deleted_profiles (
      id BIGINT PRIMARY KEY AUTO_INCREMENT,
      profile_id INT NOT NULL,
      student_code VARCHAR(50) NOT NULL,
      fullname VARCHAR(255) NOT NULL,
      subject VARCHAR(30) NOT NULL,
      class_label VARCHAR(255),
      snapshot JSON NOT NULL,
      deleted_by INT NOT NULL,
      deleted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX (student_code, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch((error) => {
      schema = null;
      throw error;
    });
  }
  return schema;
}

async function archive(req, res, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 ||
      ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
    return res.status(400).json({ message: 'Chọn từ 1 đến 200 hồ sơ hợp lệ.' });
  }
  const unique = [...new Set(ids)].sort((a, b) => a - b);
  const scope = appendStudentCodeScopeSql(req.user);
  let conn;
  try {
    await ensureArchive();
    await ensureWithdrawnStudents();
    await ensureSessionTuition();
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [profiles] = await conn.query(
      `SELECT tp.* FROM tuition_profiles tp WHERE tp.id IN (?)${CENTER_TUITION}${scope.sql}
       ORDER BY tp.id FOR UPDATE`, [unique, ...scope.params],
    );
    if (profiles.length !== unique.length) {
      return res.status(409).json({ message: 'Có hồ sơ đã xóa hoặc ngoài phạm vi quản lý. Vui lòng tải lại danh sách.' });
    }
    for (const profile of profiles) {
      const [payments] = await conn.query('SELECT * FROM tuition_payments WHERE profile_id=? FOR UPDATE', [profile.id]);
      const [plans] = await conn.query('SELECT * FROM tuition_session_plans WHERE profile_id=? FOR UPDATE', [profile.id]);
      const [cycles] = await conn.query('SELECT * FROM tuition_cycle_history WHERE profile_id=? FOR UPDATE', [profile.id]);
      const debt = await computeDeletionDebt(conn, profile, payments);
      if (debt.total_debt > 0) {
        await upsertFeeDebtRecord(conn, {
          userId: profile.user_id, profile, debt, actorId: req.user.id,
          source: 'tuition_archived', note: 'Xóa hồ sơ học phí khi còn nợ',
        });
      } else {
        await rememberWithdrawn(conn, profile);
      }
      await conn.query(
        `INSERT INTO tuition_deleted_profiles
         (profile_id,student_code,fullname,subject,class_label,snapshot,deleted_by)
         VALUES (?,?,?,?,?,?,?)`,
        [profile.id, profile.student_code, profile.fullname, profile.subject, profile.class_label,
          JSON.stringify({ profile, payments, plans, cycles, debt }), req.user.id],
      );
      await logAction({
        conn, actorId: req.user.id, action: 'delete', resourceType: 'tuition_profile',
        resourceId: profile.id, resourceLabel: `${profile.fullname} (${profile.student_code})`,
      });
    }
    await conn.query('DELETE FROM tuition_cycle_history WHERE profile_id IN (?)', [unique]);
    await conn.query('DELETE FROM tuition_profiles WHERE id IN (?)', [unique]);
    await conn.commit();
    return res.json({ count: profiles.length, message: 'Đã chuyển hồ sơ vào danh sách học viên đã xóa.' });
  } catch (error) {
    console.error('Archive tuition profiles:', error.message);
    return res.status(500).json({ message: 'Không thể chuyển hồ sơ vào danh sách đã xóa.' });
  } finally {
    if (conn) {
      try { await conn.rollback(); } finally { conn.release(); }
    }
  }
}

const archiveBulk = (req, res) => archive(req, res, req.body?.ids);
const archiveSingle = (req, res) => archive(req, res, [Number(req.params.id)]);

async function listArchived(req, res) {
  try {
    await ensureArchive();
    const scope = appendStudentCodeScopeSql(req.user, 'a.student_code');
    const before = Number(req.query.before);
    const cursor = Number.isSafeInteger(before) && before > 0 ? before : Number.MAX_SAFE_INTEGER;
    const [rows] = await pool.query(
      `SELECT a.id,a.student_code,a.fullname,a.subject,a.class_label,a.deleted_at,u.fullname AS deleted_by_name
       FROM tuition_deleted_profiles a LEFT JOIN users u ON u.id=a.deleted_by
       WHERE a.id<?${scope.sql} ORDER BY a.id DESC LIMIT 51`, [cursor, ...scope.params],
    );
    res.json({ rows: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null });
  } catch (error) {
    console.error('List archived tuition profiles:', error.message);
    res.status(500).json({ message: 'Không tải được danh sách học viên đã xóa.' });
  }
}

async function exportArchived(req, res) {
  try {
    await ensureArchive();
    const scope = appendStudentCodeScopeSql(req.user, 'a.student_code');
    const [rows] = await pool.query(
      `SELECT a.student_code,a.fullname,a.subject,a.class_label,a.deleted_at,u.fullname AS deleted_by_name,
         JSON_EXTRACT(a.snapshot,'$.debt.total_paid') AS amount_paid,
         JSON_EXTRACT(a.snapshot,'$.debt.total_debt') AS amount_due
       FROM tuition_deleted_profiles a LEFT JOIN users u ON u.id=a.deleted_by
       WHERE 1=1${scope.sql} ORDER BY a.id DESC`, scope.params,
    );
    await sendListExcel(res, 'hoc-vien-da-xoa', 'Học viên đã xóa', [
      ['Mã học viên', 18], ['Họ và tên', 30], ['Môn', 16], ['Lớp', 24],
      ['Đã đóng lúc xóa (đ)', 21, '#,##0.##'], ['Còn nợ lúc xóa (đ)', 21, '#,##0.##'],
      ['Ngày xóa', 23], ['Người xóa', 26],
    ], rows.map((row) => [
      row.student_code, row.fullname, SUBJECT_LABELS[row.subject] || row.subject, row.class_label,
      row.amount_paid == null ? null : Number(row.amount_paid),
      row.amount_due == null ? null : Number(row.amount_due),
      excelDate(row.deleted_at), row.deleted_by_name,
    ]));
  } catch (error) {
    console.error('Export archived tuition:', error.message);
    res.status(500).json({ message: 'Không thể xuất danh sách học viên đã xóa.' });
  }
}

module.exports = { archiveSingle, archiveBulk, listArchived, exportArchived };
