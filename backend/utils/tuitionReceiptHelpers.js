const { formatMoney, computeDebt, transferHistory } = require('./tuitionHelpers');
const { numberToVietnameseWords } = require('./vietnameseNumberWords');

const ORG_BY_PREFIX = {
  EG: {
    unitName: 'ENGLISH GARDEN CENTRE',
    unitAddress: '47A Đường số 7, Hẻm 10 An Dương Vương, Kp. Long Mỹ, P. Long Hoa, Tây Ninh',
  },
  HG: {
    unitName: 'Trung tâm Ngoại ngữ - Tin học Huỳnh Gia',
    unitAddress: 'Ấp 5, An Viễn, Thành phố Đồng Nai',
  },
};

function resolveReceiptOrg(studentCode) {
  const code = String(studentCode || '').trim().toUpperCase();
  if (code.startsWith('EG')) return ORG_BY_PREFIX.EG;
  return ORG_BY_PREFIX.HG;
}

function paymentReasonLabel(paymentType) {
  if (paymentType === 'book') return 'sách';
  if (paymentType === 'both') return 'cả 2';
  return 'học phí';
}

function formatReceiptDate(dateValue) {
  const d = dateValue ? new Date(dateValue) : new Date();
  if (Number.isNaN(d.getTime())) return { day: '...', month: '...', year: '...' };
  return {
    day: String(d.getDate()),
    month: String(d.getMonth() + 1),
    year: String(d.getFullYear()),
  };
}

function formatReceiptSerial(value, paymentId) {
  if (value != null && String(value).trim() !== '') {
    const s = String(value).trim();
    if (/^\d+$/.test(s)) return s.padStart(6, '0');
    return s;
  }
  return String(paymentId).padStart(6, '0');
}

function formatBookNo(value, paymentDate) {
  if (value != null && String(value).trim() !== '') {
    return String(value).trim();
  }
  return String(new Date(paymentDate || Date.now()).getFullYear());
}

function receiptCourseProfile(payment, profile, payments) {
  const snap=typeof payment.course_snapshot==='string'?JSON.parse(payment.course_snapshot):payment.course_snapshot;
  if(snap)return {...profile,...snap,linked_class_name:snap.class_label};
  const history=transferHistory(profile);
  const original=history.find(c=>Number(payment.id)<=Number(c.cutoff_payment_id));
  if(original)return {...profile,...original,linked_class_name:original.class_label};
  if(history.length){
    const parts=computeDebt(profile,payments).payment_allocations?.[payment.id]||[];
    const refs=new Set(parts.map(part=>part.course_ref));
    const labels=[...new Set(parts.map(part=>part.class_label).filter(Boolean))].join(' / ');
    const historical=refs.size===1?history.find(item=>refs.has(item.course_ref)):null;
    if(historical)return {...profile,...historical,linked_class_name:historical.class_label};
    if(labels)return {...profile,class_label:labels,linked_class_name:labels,course_name:[...refs].join(' · ')};
  }
  return profile;
}

function dateLabel(value){
  const {dateKey}=require('../services/classTerm');
  return value ? dateKey(value).split('-').reverse().join('/') : '';
}

const receiptDetailFields = {
  unitName: 150, unitAddress: 250, payerName: 150, studentCode: 50,
  studentClass: 120, courseName: 150, courseStart: 30, courseEnd: 30,
  payerAddress: 250, reason: 300, attachments: 200, originalDocuments: 80,
  directorName: 150, accountantName: 150, payerSignatureName: 150, treasurerName: 150,
};

function receiptDetails(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('Nội dung phiếu thu không hợp lệ.'), { status: 400 });
  }
  return Object.fromEntries(Object.entries(input).map(([key, value]) => {
    if (!Object.hasOwn(receiptDetailFields, key) || typeof value !== 'string' || value.length > receiptDetailFields[key]) {
      throw Object.assign(new Error('Có trường phiếu thu không hợp lệ hoặc quá dài.'), { status: 400 });
    }
    return [key, value.trim()];
  }));
}

function applyReceiptDetails(receipt, details) {
  const { unitName, unitAddress, ...values } = details;
  return { ...receipt, ...values, org: {
    unitName: unitName ?? receipt.org.unitName,
    unitAddress: unitAddress ?? receipt.org.unitAddress,
  } };
}

function buildReceiptData(payment, profile, recorder) {
  const org = resolveReceiptOrg(profile.student_code);
  const date = formatReceiptDate(payment.payment_date);
  const amount = Number(payment.amount) || 0;

  const receipt = {
    receiptNo: formatReceiptSerial(payment.receipt_no, payment.id),
    bookNo: payment.payment_channel==='outside'&&!payment.book_no?'—':formatBookNo(payment.book_no,payment.payment_date),
    org,
    payerName: profile.fullname,
    payerAddress: profile.current_class || profile.class_label || '',
    reason: paymentReasonLabel(payment.payment_type),
    amount,
    amountFormatted: formatMoney(amount),
    amountInWords: numberToVietnameseWords(amount),
    paymentDate: date,
    payerSignatureName: profile.fullname,
    treasurerName: recorder?.fullname || recorder?.recorder_name || '',
    note: payment.note || '',
    method: {cash:'Tiền mặt',nam_a:'Chuyển khoản Trung tâm · Nam Á',acb:'Chuyển khoản Trung tâm · ACB',outside:'Chuyển khoản ngoài'}[payment.payment_channel] || (payment.method==='cash'?'Tiền mặt':'Chuyển khoản'),
    courseStart: dateLabel(profile.start_date),
    courseEnd: dateLabel(profile.end_date),
    periodMonth: payment.period_month,
    studentCode: profile.student_code,
    studentClass: profile.linked_class_name || profile.class_label,
    courseName: profile.course_name,
  };
  const saved = payment.receipt_details;
  return saved ? applyReceiptDetails(receipt, typeof saved === 'string' ? JSON.parse(saved) : saved) : receipt;
}

module.exports = {
  resolveReceiptOrg,
  paymentReasonLabel,
  buildReceiptData,
  receiptDetails,
  applyReceiptDetails,
  receiptCourseProfile,
  formatReceiptDate,
  formatReceiptSerial,
  formatBookNo,
};
