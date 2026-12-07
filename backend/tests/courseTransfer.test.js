const test = require('node:test');
const assert = require('node:assert/strict');
const {computeDebt, archiveCourse} = require('../utils/tuitionHelpers');
const initial={student_code:'HGTIN0012',class_label:'A',fee_after_discount:1000,book_fee:100,cycle_after_payment_id:0};
const p=(id,amount,payment_type='tuition')=>({id,amount,payment_type});
function transfer(profile,payments,class_label,fee_after_discount,book_fee=0){
  const history=archiveCourse(profile,payments);
  return {...profile,class_label,fee_after_discount,book_fee,course_transfer_history:JSON.stringify(history),cycle_after_payment_id:history.at(-1).cutoff_payment_id};
}
test('paid prior course resets debt but receipt retains old class',()=>{
  const payments=[p(1,1100,'both')], b=transfer(initial,payments,'B',2000);
  const d=computeDebt(b,payments);
  assert.equal(d.total_debt,2000);
  assert.equal(d.course_debts[0].total_debt,0);
  assert.equal(d.payment_allocations[1][0].class_label,'A');
});
test('partial old debt carries separately, payments allocate oldest first',()=>{
  const payments=[p(1,400)],b=transfer(initial,payments,'B',2000);
  let d=computeDebt(b,payments);
  assert.equal(d.total_debt,2700);
  assert.equal(d.prior_course_debt,700);
  payments.push(p(2,900,'both'));
  d=computeDebt(b,payments);
  assert.equal(d.prior_course_debt,0);
  assert.equal(d.current_course_debt,1800);
  assert.deepEqual(d.payment_allocations[2].map(a=>[a.class_label,a.amount]),[['A',600],['A',100],['B',200]]);
});
test('multiple cycles with same cutoff or payment between cycles do not double count',()=>{
  const b=transfer(initial,[],'B',2000);
  const c=transfer(b,[],'C',3000);
  assert.equal(computeDebt(c,[]).total_debt,6100);
  const payments=[p(1,1500,'both')];
  assert.equal(computeDebt(c,payments).total_debt,4600);
  const d=transfer(c,payments,'D',4000);
  assert.equal(computeDebt(d,payments).total_debt,8600);
  assert.equal(computeDebt(d,[...payments,p(2,4600)]).total_debt,4000);
});
