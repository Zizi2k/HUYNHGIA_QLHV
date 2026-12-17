const pool = require('../config/db');
const { listShifts, ensureShifts, resolveWeekly } = require('./studyShifts');

let schema;
function ensureClassTerm() {
  if (!schema) schema = (async()=>{
    for(const definition of ['class_term JSON NULL','class_fee DECIMAL(12,0) NULL',"branch ENUM('HG','EG') NULL"]){
      try{await pool.query('ALTER TABLE classes ADD COLUMN '+definition);}
      catch(error){if(error.code!=='ER_DUP_FIELDNAME')throw error;}
    }
  })().catch(error=>{schema=null;throw error;});
  return schema;
}
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const dateKey = value => value instanceof Date ? (Number.isFinite(value.getTime()) ? value.toISOString() : '').slice(0, 10) : String(value || '').slice(0, 10);
const today = () => dateKey(new Date(Date.now() + 7 * 3600000));
const validDate = value => typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && dateKey(new Date(value)) === value;

async function prepareTerm(db, input, kind, current) {
  if (input === undefined) return undefined;
  if (input === null) return null;
  if (!input || !Array.isArray(input.weekly) || !input.weekly.length || input.weekly.length > 7) {
    fail('Chọn từ 1 đến 7 ngày có ca học trong tuần.');
  }
  const selected = input.weekly.map(item => ({ day: Number(item?.day), shiftCode: item?.shiftCode }));
  if (selected.some(item => !Number.isInteger(item.day) || item.day < 0 || item.day > 6) ||
      new Set(selected.map(item => item.day)).size !== selected.length) fail('Mỗi ngày chọn một ca học hợp lệ.');
  await ensureShifts();
  const shifts = await listShifts(db);
  const allowedOld = new Map((current?.weekly || []).map(item => [item.day, item]));
  const weekly = selected.map(item => {
    const old = allowedOld.get(item.day);
    if (old?.shiftCode === item.shiftCode && !shifts.some(shift => shift.code === item.shiftCode)) return old;
    const [{ classId, ...slot }] = resolveWeekly([{ ...item, classId: 1 }], shifts, [{ id: 1 }]);
    return slot;
  });
  const { startDate, endDate } = input;
  if (!validDate(startDate) || !validDate(endDate) || endDate < startDate ||
      Date.parse(endDate) - Date.parse(startDate) > 730 * 86400000) fail('Nhập ngày bắt đầu và kết thúc hợp lệ, tối đa 2 năm.');
  const fee = kind === 'enrichment' ? 0 : Number(input.fee);
  if ((kind !== 'enrichment' && (input.fee === '' || input.fee == null)) ||
      !Number.isSafeInteger(fee) || fee < 0 || fee > 100000000) fail('Nhập học phí toàn khóa từ 0 đến 100 triệu đồng.');
  const term = { weekly, startDate, endDate, fee };
  if (!scheduledDates(term, startDate).length) fail('Khóa học cần ít nhất một buổi theo lịch tuần đã chọn.');
  return term;
}

function decodeTerm(value) { return typeof value === 'string' ? JSON.parse(value) : value; }

function scheduledDates(term, from, until = term.endDate) {
  const first = from > term.startDate ? from : term.startDate;
  const last = until < term.endDate ? until : term.endDate;
  const slots = new Map(term.weekly.map(slot => [slot.day, slot]));
  const result = [];
  for (const date = new Date(first + 'T00:00:00Z'); dateKey(date) && dateKey(date) <= last && result.length < 731;
    date.setUTCDate(date.getUTCDate() + 1)) {
    const slot = slots.get(date.getUTCDay());
    if (slot) result.push({ ...slot, date: dateKey(date) });
  }
  return result;
}

function classFee(input,kind) {
  if(kind==='enrichment')return 0;
  if(input===null||input==='')return null;
  if(input===undefined)return undefined;
  const amount=Number(input);
  if(!Number.isSafeInteger(amount)||amount<0||amount>100000000)fail('Nhập học phí từ 0 đến 100 triệu đồng.');
  return amount;
}
function quote(classRow, startDate) {
  const term = decodeTerm(classRow.class_term);
  if (classRow.management_type !== 'center') return null;
  const price=classRow.class_kind==='enrichment'?0:classRow.class_fee??term?.fee;
  if(price==null)return null;
  if(!term){
    if(!validDate(startDate))fail('Ngày vào lớp không hợp lệ.');
    return {startDate,endDate:null,fee:Number(price),total:null,remaining:null};
  }
  if (!validDate(startDate)) fail('Ngày vào lớp không hợp lệ.');
  const start = startDate < term.startDate ? term.startDate : startDate;
  const total = scheduledDates(term, term.startDate).length;
  const remaining = scheduledDates(term, start).length;
  if (!remaining) fail('Khóa học không còn buổi nào từ ngày vào lớp. Hãy kiểm tra ngày hoặc chọn lớp khác.');
  const fee = classRow.class_kind === 'enrichment' ? 0 : Math.round(Number(price) * remaining / total);
  return { startDate: start, endDate: term.endDate, fee, total, remaining };
}

module.exports = { classFee, ensureClassTerm, prepareTerm, decodeTerm, scheduledDates, quote, dateKey, today };
