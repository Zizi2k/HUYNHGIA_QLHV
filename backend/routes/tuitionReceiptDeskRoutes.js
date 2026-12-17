const {ensureReceiptBooks,receiptNumber,courseSnapshot}=require('../services/receiptBooks');
const router = require('express').Router();
const pool = require('../config/db');
const { appendStudentCodeScopeSql, isSuperAdmin } = require('../utils/adminScope');
const { ensureDepartments, managedBy, managerStatus } = require('../services/staffDepartments');
const { PROFILE_SELECT, CENTER_TUITION } = require('../utils/tuitionProfileDb');
const { applySessionFees, vnMonth, monthField } = require('../services/sessionTuition');
const { computeDebt, archiveCourse, transferHistory } = require('../utils/tuitionHelpers');
const { buildReceiptData, receiptCourseProfile, receiptDetails, applyReceiptDetails } = require('../utils/tuitionReceiptHelpers');
const { buildTuitionReceiptPdf } = require('../utils/tuitionReceiptPdf');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const vnToday = () => new Date(Date.now() + 25200000).toISOString().slice(0, 10);
function date(value) {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail(400, 'Ngày không hợp lệ');
  return value;
}
function money(value, min = 0) {
  if (!Number.isSafeInteger(value) || value < min || value > 9999999999) fail(400, 'Số tiền phải là số nguyên VND hợp lệ');
  return value;
}
function field(value, max) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > max) fail(400, 'Thông tin phiếu thu không hợp lệ');
  return value.trim() || null;
}
async function scope(user) {
  const [[account]] = await pool.query('SELECT id,role,admin_scope,code,status FROM users WHERE id=?', [user.id]);
  if (!account?.status) fail(403, 'Không có quyền quản lý phiếu thu');
  const filter = appendStudentCodeScopeSql(account);
  if (isSuperAdmin(account)) return { ...filter, canEditReceipt: true };
  if (account.role === 'admin') return { ...filter, sql: filter.sql + CENTER_TUITION, canEditReceipt: true };
  await ensureDepartments();
  if (account.role !== 'teacher' || !await managerStatus(pool, account.id)) fail(403, 'Không có quyền quản lý phiếu thu');
  return {
    sql: filter.sql + ` AND EXISTS (SELECT 1 FROM class_members cm JOIN users staff ON staff.id=cm.user_id
      WHERE cm.class_id=tp.class_id AND staff.role IN ('teacher','admin') AND staff.status=1
      AND (cm.user_id=? OR ((1=1${CENTER_TUITION}) AND ${managedBy('cm.user_id')})))`,
    params: [...filter.params, account.id, account.id],
  };
}
const handle = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res, await scope(req.user)); }
  catch (err) {
    if (!err.status) console.error('Tuition receipt desk:', err.message);
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể xử lý phiếu thu học phí' });
  }
};
const receiptProfileSelect = PROFILE_SELECT.replace('SELECT tp.*,',
  `SELECT tp.*, NOT (1=1${CENTER_TUITION}) AS external_class,`);

async function profile(db, id, access, lock = false) {
  const [[row]] = await db.query(`${receiptProfileSelect} WHERE tp.id=?${access.sql}${lock ? ' FOR UPDATE' : ''}`, [id, ...access.params]);
  if (!row) fail(404, 'Không tìm thấy hồ sơ học phí trong phạm vi quản lý');
  return row;
}
const paymentRows = async (db, id, lock = false) => (await db.query(`SELECT p.*,u.fullname AS recorder_name,
  DATE_FORMAT(p.payment_date,'%Y-%m-%d') AS paid_date
  FROM tuition_payments p LEFT JOIN users u ON u.id=p.recorded_by
  WHERE p.profile_id=? ORDER BY p.id DESC${lock ? ' FOR UPDATE' : ''}`, [id]))[0];

router.get('/profiles', handle(async (req, res, access) => {
  const search = field(req.query.search, 100);
  const q = '%' + (search || '') + '%';
  const [rows] = await pool.query(`SELECT tp.id,tp.fullname,tp.student_code,tp.subject,tp.class_label,
      NOT (1=1${CENTER_TUITION}) AS external_class
    FROM tuition_profiles tp WHERE (tp.student_code LIKE ? OR tp.fullname LIKE ?)${access.sql}
    ORDER BY tp.fullname,tp.id LIMIT 50`, [q, q, ...access.params]);
  res.json(rows);
}));

router.get('/profiles/:id', handle(async (req, res, access) => {
  const raw = await profile(pool, req.params.id, access);
  const [row] = await applySessionFees(pool,[raw],monthField(req.query.month||vnMonth()));
  const payments = await paymentRows(pool, row.id);
  res.json({ ...row, ...computeDebt(row, payments), payments });
}));

async function save(req, res, access) {
  const b = req.body || {};
  const amount = money(b.amount, 1);
  const paymentDate = date(b.payment_date);
  if (paymentDate > vnToday() || typeof b.period_month !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.period_month) ||
    !['tuition', 'book', 'both'].includes(b.payment_type) || (!b.payment_channel && !['cash', 'transfer'].includes(b.method))) fail(400, 'Thông tin thanh toán không hợp lệ');
  await ensureReceiptBooks();
  const {ensureSessionTuition}=require('../services/sessionTuition');
  await ensureSessionTuition();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const raw = await profile(conn, req.params.id, access, true);
    if(raw.reservation)fail(409,'Hồ sơ đang bảo lưu. Hãy cho học lại trước khi thu hoặc sửa phiếu.');
    const [row] = await applySessionFees(conn,[raw],b.period_month);
    if(row.session_billing&&(b.next||b.payment_type==='both'))fail(400,'Học phí theo buổi: thu riêng học phí hoặc sách, không mở khóa mới.');
    const payments = await paymentRows(conn, row.id, true);
    const cutoff = Number(row.cycle_after_payment_id);
    const current = computeDebt(row, payments);
    if (cutoff !== b.cycle || Math.round(current.total_paid * 100) !== b.paid_cents) fail(409, 'Học phí vừa thay đổi. Hãy tải lại hồ sơ trước khi lưu.');
    let id = null;
    if (req.params.paymentId) {
      id = Number(req.params.paymentId);
      if (!payments.some((p) => p.id === id && p.id > cutoff && (!row.session_billing||p.period_month===b.period_month))) fail(409, 'Chỉ sửa phiếu của khóa hiện tại.');
      if (b.next) fail(400, 'Không mở khóa mới từ thao tác sửa phiếu.');
    }
    const debt = computeDebt(row, payments.filter((p) => p.id !== id));
    const limit = { tuition: debt.tuition_debt, book: debt.book_debt, both: debt.total_debt }[b.payment_type];
    if (amount * 100 > Math.round(limit * 100)) fail(400, 'Số tiền vượt quá khoản còn phải thu.');
    const previous=payments.find(p=>Number(p.id)===id);
    const serial=await receiptNumber(conn,b,previous,req.user);
    const fields=[b.payment_type,amount,serial.method,paymentDate,b.period_month,field(b.note,500),serial.book,serial.number,serial.channel];
    if (id) {
      await conn.query(`UPDATE tuition_payments SET payment_type=?,amount=?,method=?,payment_date=?,period_month=?,note=?,book_no=?,receipt_no=?,payment_channel=? WHERE id=?`, [...fields, id]);
    } else {
      const [inserted] = await conn.query(`INSERT INTO tuition_payments
        (payment_type,amount,method,payment_date,period_month,note,book_no,receipt_no,payment_channel,profile_id,recorded_by,course_snapshot)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [...fields, row.id, req.user.id, courseSnapshot(row)]);
      id = inserted.insertId;
      if(transferHistory(row).length){
        const issued={id,amount,payment_type:b.payment_type,period_month:b.period_month};
        const snapshot=courseSnapshot(receiptCourseProfile(issued,row,[...payments,issued]));
        await conn.query('UPDATE tuition_payments SET course_snapshot=? WHERE id=?',[snapshot,id]);
      }
    }
    if (b.next) {
      const tuition = money(b.next.tuition);
      const books = money(b.next.books);
      const from = date(b.next.start_date), to = date(b.next.end_date);
      if (to < from || from < paymentDate) fail(400, 'Ngày khóa mới phải hợp lệ và không trước ngày thu.');
      const after = computeDebt(row, [...payments, { id, amount, payment_type: b.payment_type }]);
      if (Math.round(after.total_debt * 100) !== 0) fail(409, 'Chỉ bắt đầu khóa mới khi khóa hiện tại đã thu đủ.');
      const snapshot = { start_date: row.start_date, end_date: row.end_date, fee_after_discount: row.fee_after_discount,
        book_fee: row.book_fee, cycle_after_payment_id: cutoff, ...after };
      await conn.query(`INSERT INTO tuition_cycle_history (profile_id,closed_by,last_payment_id,snapshot) VALUES (?,?,?,?)`,
        [row.id, req.user.id, id, JSON.stringify(snapshot)]);
      if (transferHistory(row).length) await conn.query('UPDATE tuition_profiles SET course_transfer_history=? WHERE id=?',[JSON.stringify(archiveCourse(row,[...payments,{id,amount,payment_type:b.payment_type}])),row.id]);
      await conn.query(`UPDATE tuition_profiles SET cycle_after_payment_id=?,base_fee=?,fee_before_discount=?,
        fee_after_discount=?,book_fee=?,discount_id=NULL,discount_reason=NULL,start_date=?,end_date=?,
        needs_fee_renewal=0,fee_renewal_note=NULL,fee_renewal_flagged_at=NULL,fee_renewal_flagged_by=NULL WHERE id=?`,
      [id, tuition, tuition, tuition, books, from, to, row.id]);
    }
    await conn.commit();
    res.json({ id, renewed: Boolean(b.next) });
  } catch (err) { await conn.rollback(); throw err; }
  finally { conn.release(); }
}
router.post('/profiles/:id/payments', handle(save));
router.put('/profiles/:id/payments/:paymentId', handle(save));
async function loadReceipt(req, access) {
  const row = await profile(pool, req.params.id, access);
  const payments = await paymentRows(pool, row.id);
  const payment = payments.find(p => String(p.id) === req.params.paymentId);
  if (!payment) fail(404, 'Không tìm thấy phiếu thu');
  return buildReceiptData(payment, receiptCourseProfile(payment, row, payments), { fullname: payment.recorder_name });
}

router.get('/profiles/:id/payments/:paymentId/draft', handle(async (req, res, access) => {
  if (!access.canEditReceipt) fail(403, 'Chỉ admin được sửa nội dung phiếu thu.');
  res.json(await loadReceipt(req, access));
}));

router.post('/profiles/:id/payments/:paymentId/preview', handle(async (req, res, access) => {
  if (!access.canEditReceipt) fail(403, 'Chỉ admin được sửa nội dung phiếu thu.');
  const receipt = applyReceiptDetails(await loadReceipt(req, access), receiptDetails(req.body));
  res.type('application/pdf').send(await buildTuitionReceiptPdf(receipt));
}));

router.post('/profiles/:id/payments/:paymentId/send',handle(async(req,res,access)=>{
  const details = req.body?.details;
  if (details !== undefined && !access.canEditReceipt) fail(403, 'Chỉ admin được sửa nội dung phiếu thu.');
  const validated = details === undefined ? null : receiptDetails(details);
  if (validated) await ensureReceiptBooks();
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const row=await profile(conn,req.params.id,access,true);
    const [[recipient]]=await conn.query("SELECT id FROM users WHERE id=? AND role='student' AND status=TRUE",[row.user_id]);
    if(!recipient)fail(409,'Hồ sơ chưa liên kết với tài khoản học viên đang hoạt động.');
    const [[payment]]=await conn.query('SELECT id,receipt_no,amount FROM tuition_payments WHERE profile_id=? AND id=?',[row.id,req.params.paymentId]);
    if(!payment)fail(404,'Không tìm thấy phiếu thu trong hồ sơ.');
    if (validated) await conn.query('UPDATE tuition_payments SET receipt_details=? WHERE id=?', [JSON.stringify(validated), payment.id]);
    const linkPath='/my-receipts?receipt='+payment.id;
    const [[unread]]=await conn.query("SELECT id FROM notifications WHERE user_id=? AND type='tuition_receipt' AND link_path=? AND is_read=0 LIMIT 1",[recipient.id,linkPath]);
    if(!unread)await require('../utils/notificationDb').createNotification(conn,{
      userId:recipient.id,type:'tuition_receipt',title:'Phiếu thu học phí',
      body:'Phiếu số '+(payment.receipt_no||payment.id)+' · '+Number(payment.amount).toLocaleString('vi-VN')+' đ. Mở thông báo để xem phiếu.',
      classId:row.class_id,linkPath,sentBy:req.user.id,
    });
    await conn.commit();
    res.json({message:unread?'Học viên đã có thông báo phiếu thu chưa đọc.':'Đã gửi phiếu thu đến tài khoản học viên.'});
  }finally{try{await conn.rollback();}finally{conn.release();}}
}));

router.get('/profiles/:id/payments/:paymentId/pdf', handle(async (req, res, access) => {
  res.type('application/pdf').send(await buildTuitionReceiptPdf(await loadReceipt(req, access)));
}));

module.exports = router;
