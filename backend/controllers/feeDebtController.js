const pool = require('../config/db');
const { getUserScope } = require('../utils/adminScope');
const { logAction } = require('../utils/auditLog');
const { SUBJECT_LABELS } = require('../utils/feeDebt');
const { sendListExcel, excelDate } = require('../utils/listExcel');
const centerDebt = " AND NOT EXISTS (SELECT 1 FROM classes c WHERE c.id=fdr.class_id AND c.management_type='external')";

function scopeFilterSql(user, alias = 'fdr') {
  const scope = getUserScope(user);
  if (!scope) return { sql: '', params: [] };
  return {
    sql: ` AND UPPER(${alias}.student_code) LIKE ?`,
    params: [`${scope}%`],
  };
}

async function debtRows(user) {
  const scope = scopeFilterSql(user);
  const [rows] = await pool.query(
    `SELECT fdr.*,
      u.username AS linked_username,
      u.status AS user_status
     FROM fee_debt_records fdr
     LEFT JOIN users u ON fdr.user_id = u.id
     WHERE fdr.total_debt > 0${centerDebt}${scope.sql}
     ORDER BY fdr.left_at DESC, fdr.updated_at DESC`,
    scope.params,
  );
  return rows;
}

const listFeeDebts = async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Chỉ admin mới xem được danh sách nợ phí' });
    }

    const rows = await debtRows(req.user);

    res.json(rows.map((row) => ({
      ...row,
      subject_label: SUBJECT_LABELS[row.subject] || row.subject || '—',
    })));
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const sourceLabels = {
  attendance_dropped: 'Nghỉ luôn',
  tuition_archived: 'Xóa hồ sơ học phí',
  user_deleted: 'Xóa tài khoản',
};

async function exportFeeDebts(req, res) {
  try {
    const rows = await debtRows(req.user);
    await sendListExcel(res, 'danh-sach-no-phi', 'Nợ phí', [
      ['Mã học viên', 17], ['Họ và tên', 30], ['Lớp', 24], ['Môn', 16],
      ['Điện thoại', 17], ['Zalo', 20], ['Nợ học phí (đ)', 19, '#,##0.##'],
      ['Nợ sách (đ)', 17, '#,##0.##'], ['Tổng nợ (đ)', 18, '#,##0.##'],
      ['Nguồn', 24], ['Ngày ghi nhận', 24],
    ], rows.map((row) => [
      row.student_code, row.fullname, row.class_name, SUBJECT_LABELS[row.subject] || row.subject,
      row.phone, row.zalo, Number(row.tuition_debt), Number(row.book_debt), Number(row.total_debt),
      sourceLabels[row.source] || row.source, excelDate(row.left_at),
    ]));
  } catch (error) {
    console.error('Export fee debt:', error.message);
    res.status(500).json({ message: 'Không thể xuất danh sách nợ phí.' });
  }
}

async function settleFeeDebt(req, res) {
  if (req.body?.confirm_paid !== true) {
    return res.status(400).json({ message: 'Cần xác nhận học viên đã đóng đủ.' });
  }
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const scope = scopeFilterSql(req.user);
    const [[record]] = await conn.query(
      `SELECT fdr.* FROM fee_debt_records fdr WHERE fdr.id=? AND fdr.total_debt>0${centerDebt}${scope.sql} FOR UPDATE`,
      [req.params.id, ...scope.params],
    );
    if (!record) return res.status(404).json({ message: 'Không tìm thấy khoản nợ trong phạm vi quản lý.' });
    await conn.query('DELETE FROM fee_debt_records WHERE id=?', [record.id]);
    await logAction({
      conn, actorId: req.user.id, action: 'update', resourceType: 'fee_debt',
      resourceId: record.id, resourceLabel: record.fullname,
      metadata: { status: 'settled', student_code: record.student_code, total_debt: record.total_debt },
    });
    await conn.commit();
    return res.json({ message: 'Đã xác nhận thu đủ và bỏ khoản khỏi danh sách nợ phí.' });
  } catch (error) {
    console.error('Settle fee debt:', error.message);
    return res.status(500).json({ message: 'Không thể cập nhật khoản nợ phí.' });
  } finally {
    if (conn) {
      try { await conn.rollback(); } finally { conn.release(); }
    }
  }
}

module.exports = { listFeeDebts, exportFeeDebts, settleFeeDebt };
