const test = require('node:test');
const assert = require('node:assert/strict');
const { computeDebt } = require('../utils/tuitionHelpers');

test('khóa mới không dùng lại các phiếu của khóa trước, kể cả cùng tháng', () => {
  const fee = { fee_after_discount: 600000, book_fee: 100000, cycle_after_payment_id: 15 };
  const history = [{ id: 15, amount: 700000, payment_type: 'both', period_month: '2026-11' }];
  assert.equal(computeDebt(fee, history).total_debt, 700000);
  const next = { id: 16, amount: 400000, payment_type: 'tuition', period_month: '2026-11' };
  assert.equal(computeDebt(fee, [...history, next]).total_debt, 300000);
  assert.equal(computeDebt(fee, [...history, { ...next, amount: 500000 }]).total_debt, 200000);
});

test('không đánh dấu thu đủ khi một khoản dư nhưng khoản khác còn thiếu', () => {
  const debt = computeDebt({ fee_after_discount: 500, book_fee: 100 }, [{ amount: 600, payment_type: 'tuition' }]);
  assert.equal(debt.book_debt, 100);
  assert.equal(debt.status, 'partial');
});
