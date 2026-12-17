const pool = require('../config/db');
const { dateKey } = require('./classTerm');

const books = { nam_a: '1', cash: '2', acb: '3' };
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
let ready;
function ensureReceiptBooks() {
  if (!ready) ready = (async () => {
    for (const [column, definition] of [
      ['payment_channel','VARCHAR(20) NULL'], ['course_snapshot','JSON NULL'], ['receipt_details','JSON NULL'],
    ]) {
      try { await pool.query('ALTER TABLE tuition_payments ADD COLUMN '+column+' '+definition); }
      catch (error) { if (error.code !== 'ER_DUP_FIELDNAME') throw error; }
    }
    await pool.query(`CREATE TABLE IF NOT EXISTS tuition_receipt_sequences (
      book_no VARCHAR(20) PRIMARY KEY, last_number BIGINT NOT NULL DEFAULT 0
    ) ENGINE=InnoDB`);
  })().catch(error => { ready=null; throw error; });
  return ready;
}
function clean(value) {
  const text=String(value??'').trim();
  if(text.length>20)fail(400,'Quyển và số phiếu tối đa 20 ký tự.');
  return text||null;
}
async function receiptNumber(db, input, previous, actor) {
  const requested=input.payment_channel;
  const channel=requested || (input.method==='cash'||!input.method?'cash':'legacy_transfer');
  if(!['cash','nam_a','acb','outside','legacy_transfer'].includes(channel))fail(400,'Hình thức thanh toán không hợp lệ.');
  const method=channel==='cash'?'cash':'transfer';
  const previousChannel=previous?.payment_channel || (previous?.method==='cash'?'cash':'legacy_transfer');
  const same=previous && channel===previousChannel;
  const priorBook=clean(previous?.book_no), priorNumber=clean(previous?.receipt_no);
  const suppliedNumber=clean(input.receipt_no);
  const book=same&&priorBook ? priorBook : books[channel] || (channel==='legacy_transfer'?clean(input.book_no):null);
  if(actor?.role!=='admin'&&suppliedNumber&&suppliedNumber!==priorNumber)fail(403,'Chỉ admin được sửa số phiếu.');
  let number=(same ? (suppliedNumber || priorNumber) : suppliedNumber===priorNumber ? null : suppliedNumber);
  if(same&&number===priorNumber&&number)return {method,channel,book,number};
  if (!books[channel] || book!==books[channel]) return {method,channel,book,number};
  if(number&&!/^[0-9]{1,12}$/.test(number))fail(400,'Số phiếu phải gồm tối đa 12 chữ số.');
  await db.query('INSERT IGNORE INTO tuition_receipt_sequences(book_no) VALUES (?)',[book]);
  const [[sequence]]=await db.query('SELECT last_number FROM tuition_receipt_sequences WHERE book_no=? FOR UPDATE',[book]);
  const [[existing]]=await db.query(`SELECT MAX(CAST(receipt_no AS UNSIGNED)) AS last_number FROM tuition_payments
    WHERE book_no=? AND receipt_no REGEXP '^[0-9]{1,12}$'`,[book]);
  const last=Math.max(Number(sequence.last_number),Number(existing.last_number||0));
  const serial=number ? Number(number) : last+1;
  if(serial<1||serial>999999999999)fail(400,'Số phiếu vượt giới hạn.');
  const [[duplicate]]=await db.query(`SELECT id FROM tuition_payments WHERE book_no=?
    AND receipt_no REGEXP '^[0-9]{1,12}$' AND CAST(receipt_no AS UNSIGNED)=? AND id<>? LIMIT 1 FOR UPDATE`,[book,serial,previous?.id||0]);
  if(duplicate)fail(409,'Số phiếu đã được sử dụng trong quyển này.');
  await db.query('UPDATE tuition_receipt_sequences SET last_number=? WHERE book_no=?',[Math.max(last,serial),book]);
  return {method,channel,book,number:String(serial)};
}
function courseSnapshot(profile) {
  return JSON.stringify({
    start_date:dateKey(profile.start_date)||null,end_date:dateKey(profile.end_date)||null,
    student_code:profile.student_code,class_label:profile.linked_class_name||profile.class_label,
    current_class:profile.current_class,course_name:profile.course_name,
  });
}
module.exports={ensureReceiptBooks,receiptNumber,courseSnapshot,books};
