const { sendListExcel } = require('./listExcel');

const paymentStatus = { paid: 'Đã đóng đủ', partial: 'Đóng một phần', unpaid: 'Chưa đóng' };
const moneyFormat = '#,##0.##';
const dateFormat = 'dd/mm/yyyy';

function enrollmentDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value).slice(0, 10));
  return Number.isFinite(date.getTime()) ? date : null;
}

function sendCenterEnrollmentExcel(res, profiles, scope) {
  const columns = [
    ['Mã hồ sơ', 12], ['Mã học viên', 17], ['Họ và tên', 30], ['Số điện thoại', 18],
    ['Zalo', 23], ['Môn học', 19], ['Lớp trung tâm', 26], ['Lớp tăng cường', 26],
    ['Lớp phổ thông', 18], ['Khóa học', 31], ['Thời lượng (tháng)', 17],
    ['Ngày bắt đầu', 16, dateFormat], ['Ngày kết thúc', 16, dateFormat], ['Trạng thái khóa', 20],
    ['Học phí ban đầu', 20, moneyFormat], ['Học phí trước giảm', 21, moneyFormat],
    ['Học phí sau giảm', 21, moneyFormat], ['Phí sách', 16, moneyFormat],
    ['Ưu đãi', 24], ['Lý do giảm', 28], ['Tổng đã đóng', 20, moneyFormat],
    ['Nợ học phí', 20, moneyFormat], ['Nợ phí sách', 20, moneyFormat],
    ['Tổng còn nợ', 20, moneyFormat], ['Trạng thái thanh toán', 24], ['Chi nhánh', 14],
  ];
  const rows = profiles.map((p) => [
    p.id, String(p.student_code ?? ''), p.fullname, String(p.phone ?? ''),
    String(p.zalo ?? ''), p.subject_label || p.subject, p.linked_class_name || p.class_label,
    p.enrichment_class, p.current_class, p.course_name, p.course_duration_months,
    enrollmentDate(p.start_date), enrollmentDate(p.end_date), p.enrollment_status_label,
    Number(p.base_fee || 0), Number(p.fee_before_discount || 0), Number(p.fee_after_discount || 0),
    Number(p.book_fee || 0), p.discount_name, p.discount_reason, Number(p.total_paid || 0),
    Number(p.tuition_debt || 0), Number(p.book_debt || 0), Number(p.total_debt || 0), paymentStatus[p.status],
    /^(HG|EG)/i.exec(p.student_code?.trim() || '')?.[0].toUpperCase() || 'Chưa xác định',
  ]);
  res.setHeader('Cache-Control', 'private, no-store');
  const filename = scope ? `du-lieu-${scope.toLowerCase()}` : 'du-lieu-toan-trung-tam';
  return sendListExcel(res, filename, 'Hồ sơ học viên và học phí', columns, rows);
}

module.exports = { sendCenterEnrollmentExcel };
