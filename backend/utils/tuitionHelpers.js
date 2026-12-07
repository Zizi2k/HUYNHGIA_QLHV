const SUBJECTS = {
  chinese: 'Tiếng Trung',
  english: 'Tiếng Anh',
  computer: 'Tin học',
  vietnamese: 'Tiếng Việt',
};

const SUBJECT_ALIASES = {
  'tieng trung': 'chinese',
  'tieng anh': 'english',
  'tin hoc': 'computer',
  'tieng viet': 'vietnamese',
  chinese: 'chinese',
  english: 'english',
  computer: 'computer',
  vietnamese: 'vietnamese',
};

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

function parseSubject(value) {
  const key = normalizeHeader(value);
  return SUBJECT_ALIASES[key] || null;
}

function parseAmount(value) {
  if (value === null || value === undefined || value === '') return 0;
  const num = Number(String(value).replace(/[^\d.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function calculateFeeAfterDiscount(feeBefore, discount) {
  const before = parseAmount(feeBefore);
  if (!discount) return before;

  const value = Number(discount.discount_value) || 0;
  if (discount.discount_type === 'percent') {
    const pct = Math.min(Math.max(value, 0), 100);
    return Math.max(0, Math.round(before - (before * pct) / 100));
  }
  return Math.max(0, before - value);
}

async function resolveFeeAfterWithDiscount(conn, feeBefore, discountId) {
  if (!discountId) return parseAmount(feeBefore);
  const [rows] = await conn.query(
    'SELECT discount_type, discount_value FROM fee_discounts WHERE id = ? AND is_active = TRUE',
    [discountId]
  );
  if (!rows.length) return parseAmount(feeBefore);
  return calculateFeeAfterDiscount(feeBefore, rows[0]);
}

async function resolveTuitionAmounts(conn, {
  fee_before_discount, fee_after_discount, discount_id,
}) {
  const feeBefore = parseAmount(fee_before_discount);
  if (discount_id) {
    const feeAfter = await resolveFeeAfterWithDiscount(conn, feeBefore, discount_id);
    return { feeBefore, feeAfter };
  }
  return {
    feeBefore,
    feeAfter: parseAmount(fee_after_discount ?? fee_before_discount),
  };
}

function transferHistory(profile) {
  const value = profile.course_transfer_history;
  return (typeof value === 'string' ? JSON.parse(value) : value) || [];
}

// Replay each completed cycle once; no receipt is counted in two cycles.
function transferredDebt(profile, payments, history) {
  const old = [], allocations = {};
  let previous = Number(history[0].cycle_after_payment_id || 0);
  const ordered = [...payments].sort((a,b) => Number(a.id)-Number(b.id));
  function allocate(p, current) {
    let left = Number(p.amount) || 0;
    const parts = [];
    for (const row of old) {
      for (const type of ['tuition','book']) {
        if (p.payment_type !== 'both' && p.payment_type !== type) continue;
        const key = type+'_debt', used = Math.min(left,row[key]);
        if (used > 0) {
          row[key] -= used; left -= used;
          parts.push({class_label:row.class_label,student_code:row.student_code,course_ref:row.course_ref,amount:used,type});
        }
      }
    }
    if (left > 0) parts.push({class_label:current.class_label,student_code:current.student_code,course_ref:current.course_ref,amount:left,type:p.payment_type});
    allocations[p.id] = parts;
    return {...p,amount:left};
  }
  for (const item of history) {
    const cutoff = Number(item.cutoff_payment_id);
    for (const p of ordered) if (Number(p.id)>previous && Number(p.id)<=cutoff) allocate(p,item);
    old.push({...item,tuition_debt:Number(item.tuition_debt)||0,book_debt:Number(item.book_debt)||0});
    previous=cutoff;
  }
  const current = {...profile,course_ref:profile.student_code+' / '+(history.length+1)};
  const active=ordered.filter(p=>Number(p.id)>Number(profile.cycle_after_payment_id||0));
  const remaining=active.map(p=>allocate(p,current));
  const debt=computeDebt({...profile,course_transfer_history:null},remaining);
  const oldTuition=old.reduce((sum,r)=>sum+r.tuition_debt,0);
  const oldBooks=old.reduce((sum,r)=>sum+r.book_debt,0);
  const total=debt.total_debt+oldTuition+oldBooks;
  const paid=active.reduce((sum,p)=>sum+Number(p.amount),0);
  return {...debt,current_course_debt:debt.total_debt,current_tuition_debt:debt.tuition_debt,current_book_debt:debt.book_debt,
    prior_course_debt:oldTuition+oldBooks,course_debts:old.map(r=>({...r,total_debt:r.tuition_debt+r.book_debt})),
    payment_allocations:allocations,total_paid:paid,tuition_debt:debt.tuition_debt+oldTuition,book_debt:debt.book_debt+oldBooks,total_debt:total,
    status:total===0?'paid':paid>0?'partial':'unpaid'};
}
function archiveCourse(profile,payments) {
  const history=transferHistory(profile), debt=computeDebt(profile,payments);
  const cutoff=Math.max(Number(profile.cycle_after_payment_id||0),...payments.map(p=>Number(p.id)||0));
  return [...history,{class_id:profile.class_id,class_label:profile.linked_class_name||profile.class_label,
    student_code:profile.student_code,course_id:profile.course_id,course_name:profile.course_name,
    course_ref:profile.student_code+' / '+(history.length+1),start_date:profile.start_date,end_date:profile.end_date,
    fee_after_discount:profile.fee_after_discount,book_fee:profile.book_fee,
    tuition_paid_at_close:debt.tuition_paid,book_paid_at_close:debt.book_paid,
    cycle_after_payment_id:Number(profile.cycle_after_payment_id||0),cutoff_payment_id:cutoff,
    tuition_debt:debt.current_tuition_debt??debt.tuition_debt,book_debt:debt.current_book_debt??debt.book_debt}];
}
function computeDebt(profile, payments = []) {
  const history=transferHistory(profile);
  if(history.length && !profile.session_billing) return transferredDebt(profile,payments,history);
  const feeAfter = Number(profile.fee_after_discount) || 0;
  const bookFee = Number(profile.book_fee) || 0;

  if (profile.session_billing) {
    const { month,effective_month,first_month=effective_month,legacy_fee }=profile.session_billing;
    const active=payments.filter(p=>Number(p.id)>Number(profile.cycle_after_payment_id||0)||!profile.cycle_after_payment_id);
    const previous=active.filter(p=>String(p.period_month||'')<first_month);
    const previousBooks=computeDebt({...profile,session_billing:null,fee_after_discount:legacy_fee},previous).book_paid;
    let tuitionPaid=0,bookPaid=previousBooks,combined=0;
    for(const p of active){
      if(String(p.period_month||'')<first_month)continue;
      const amount=Number(p.amount)||0;
      if(p.payment_type==='book')bookPaid+=amount;
      else if(p.period_month===month&&p.payment_type==='tuition')tuitionPaid+=amount;
      else if(p.period_month===month&&p.payment_type==='both')combined+=amount;
    }
    tuitionPaid+=combined; // Session-mode receipts must separate tuition and books.
    const tuitionDebt=Math.max(0,feeAfter-tuitionPaid),bookDebt=Math.max(0,bookFee-bookPaid);
    return {tuition_paid:tuitionPaid,book_paid:bookPaid,total_paid:tuitionPaid+bookPaid,tuition_debt:tuitionDebt,book_debt:bookDebt,total_debt:tuitionDebt+bookDebt,
      status:tuitionDebt+bookDebt===0?'paid':tuitionPaid+bookPaid>0?'partial':'unpaid'};
  }

  let tuitionPaid = 0;
  let bookPaid = 0;

  let combinedPaid = 0;
  payments.forEach((p) => {
    if (Number(profile.cycle_after_payment_id || 0) > 0 && Number(p.id) <= Number(profile.cycle_after_payment_id)) return;
    const amt = Number(p.amount) || 0;
    if (p.payment_type === 'tuition') {
      tuitionPaid += amt;
    } else if (p.payment_type === 'book') {
      bookPaid += amt;
    } else if (p.payment_type === 'both') {
      combinedPaid += amt;
    }
  });
  const toTuition = Math.min(combinedPaid, Math.max(0, feeAfter - tuitionPaid));
  tuitionPaid += toTuition;
  bookPaid += combinedPaid - toTuition;
  const tuitionDebt = Math.max(0, feeAfter - tuitionPaid);
  const bookDebt = Math.max(0, bookFee - bookPaid);
  const totalDebt = tuitionDebt + bookDebt;
  const totalDue = feeAfter + bookFee;
  const totalPaid = tuitionPaid + bookPaid;

  let status = 'unpaid';
  if (totalDue > 0 && totalDebt === 0) status = 'paid';
  else if (totalPaid > 0) status = 'partial';

  return {
    tuition_paid: tuitionPaid,
    book_paid: bookPaid,
    total_paid: totalPaid,
    tuition_debt: tuitionDebt,
    book_debt: bookDebt,
    total_debt: totalDebt,
    status,
  };
}

function enrichProfile(profile, payments = []) {
  const debt = computeDebt(profile, payments);
  const monthPayments = (month) => payments.filter((p) => p.period_month === month);

  return {
    ...profile,
    subject_label: SUBJECTS[profile.subject] || profile.subject,
    discount_name: profile.discount_name || null,
    ...debt,
    _payments: payments,
    monthPaid: (month) => {
      const mp = monthPayments(month);
      const feeAfter = Number(profile.fee_after_discount) || 0;
      let tuition = 0;
      let book = 0;
      mp.forEach((p) => {
        const amt = Number(p.amount) || 0;
        if (p.payment_type === 'tuition') tuition += amt;
        else if (p.payment_type === 'book') book += amt;
        else if (p.payment_type === 'both') {
          const tuitionRemaining = Math.max(0, feeAfter - tuition);
          const toTuition = Math.min(amt, tuitionRemaining);
          tuition += toTuition;
          book += amt - toTuition;
        }
      });
      const total = mp.reduce((s, p) => s + Number(p.amount), 0);
      return { tuition, book, total };
    },
  };
}

function formatMonthYear(month) {
  const [year, mon] = String(month).split('-');
  return `Tháng ${parseInt(mon, 10)}/${year}`;
}

function formatMoney(amount) {
  return Number(amount || 0).toLocaleString('vi-VN');
}

module.exports = {
  SUBJECTS,
  SUBJECT_ALIASES,
  normalizeHeader,
  parseSubject,
  parseAmount,
  calculateFeeAfterDiscount,
  resolveFeeAfterWithDiscount,
  resolveTuitionAmounts,
  computeDebt,
  archiveCourse,
  transferHistory,
  enrichProfile,
  formatMonthYear,
  formatMoney,
};
