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

function computeDebt(profile, payments = []) {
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
  enrichProfile,
  formatMonthYear,
  formatMoney,
};
