const test=require('node:test');
const assert=require('node:assert/strict');
const {validateRules,calculate,monthField}=require('../services/sessionTuition');
const {computeDebt}=require('../utils/tuitionHelpers');
const classes=[{id:1},{id:2},{id:3},{id:4}];
test('linked enrichment inherits main rate; same day distinct classes count separately',()=>{
 const rules=validateRules([{classId:1,kind:'main',rate:100000},{classId:2,kind:'enrichment',mainClassId:1},{classId:3,kind:'main',rate:150000}],classes);
 const attendance=[...[1,2,3].map(i=>({session_id:i,class_id:1,status:'present'})),...[4,5,6].map(i=>({session_id:i,class_id:2,status:'late'})),{session_id:7,class_id:3,status:'present'},{session_id:8,class_id:2,status:'absent'},{session_id:9,class_id:2,status:'excused'},{session_id:10,class_id:4,status:'present'},{session_id:6,class_id:2,status:'late'}];
 const r=calculate(rules,attendance);
 assert.equal(r.sessions,7);assert.equal(r.amount,750000);assert.equal(r.details[1].amount,300000);
 assert.equal(calculate(rules,[]).amount,0);
});
test('reject duplicates, self-links, chains, other classes and invalid rates',()=>{
 for(const rules of [[{classId:1,kind:'main',rate:-1}],[{classId:8,kind:'main',rate:1}],[{classId:1,kind:'enrichment',mainClassId:1}],[{classId:1,kind:'enrichment',mainClassId:2},{classId:2,kind:'enrichment',mainClassId:3},{classId:3,kind:'main',rate:10}],[{classId:1,kind:'main',rate:10},{classId:1,kind:'main',rate:20}]]) assert.throws(()=>validateRules(rules,classes));
 assert.throws(()=>monthField('2026-13'));
});
test('monthly tuition payments never offset a different month, books stay one-time',()=>{
 const p={fee_after_discount:600000,book_fee:100000,cycle_after_payment_id:0,session_billing:{month:'2026-12',effective_month:'2026-11',legacy_fee:1000000}};
 const payments=[{id:1,period_month:'2026-11',payment_type:'tuition',amount:500000},{id:2,period_month:'2026-12',payment_type:'tuition',amount:200000},{id:3,period_month:'2026-11',payment_type:'book',amount:100000}];
 const d=computeDebt(p,payments);assert.equal(d.tuition_debt,400000);assert.equal(d.book_debt,0);
 assert.equal(computeDebt({fee_after_discount:100000,book_fee:0},[]).tuition_debt,100000);
});
test('apply session billing across profiles, preserve legacy values and zero attendance',async t=>{
 const pool=require('../config/db');
 const {applySessionFees}=require('../services/sessionTuition');
 t.mock.method(pool,'query',async()=>[[]]);
 const db={query:async(sql,params)=>{
  if(sql.includes('FROM tuition_session_plans')){assert.equal(params[1],'2026-12');return [[{profile_id:1,effective_month:'2026-11',first_month:'2026-10',rules:JSON.stringify([{classId:11,kind:'main',rate:90000},{classId:12,kind:'enrichment',mainClassId:11}])},{profile_id:2,effective_month:'2026-12',first_month:'2026-12',rules:[{classId:21,kind:'main',rate:50000}]}]];}
  if(sql.includes('SELECT id,name,class_kind FROM classes'))return [[{id:11,name:'EN chính'},{id:12,name:'EN tăng cường'},{id:21,name:'Tin học'}]];
  if(sql.includes('attendance_records')){assert.deepEqual(params,[[9],'2026-12','2026-12']);return [[{student_id:9,session_id:1,class_id:11,status:'present'},{student_id:9,session_id:2,class_id:12,status:'present'},{student_id:9,session_id:3,class_id:21,status:'late'}]];}
  throw new Error('unexpected query');
 }};
 const profiles=[{id:1,user_id:9,fee_after_discount:600000,book_fee:0},{id:2,user_id:9,fee_after_discount:200000,book_fee:0},{id:3,user_id:9,fee_after_discount:123456}];
 const rows=await applySessionFees(db,profiles,'2026-12');
 assert.equal(rows[0].fee_after_discount,180000);assert.equal(rows[1].fee_after_discount,50000);assert.equal(rows[2].fee_after_discount,123456);
 assert.equal(rows[0].session_billing.details[1].mainClassName,'EN chính');
 assert.equal(rows[0].session_billing.original.fee_after_discount,600000);
});
test('package divides across main and enrichment and reconciles rounding exactly',()=>{
 const {packageRule}=require('../services/enrollmentBilling');
 const rule=packageRule(1500000,8,3);
 const rules=[{classId:1,kind:'main',...rule},{classId:2,kind:'enrichment',mainClassId:1}];
 const records=Array.from({length:11},(_,i)=>({session_id:i+1,class_id:i<8?1:2,status:'present'}));
 const result=calculate(rules,records);
 assert.equal(result.amount,1500000);
 assert.equal(result.sessions,11);
 assert.equal(result.details.reduce((sum,r)=>sum+r.amount,0),1500000);
 assert.equal(calculate(rules,records.slice(0,3)).amount,Math.round(3*1500000/11));
 assert.throws(()=>packageRule(1500000,0,0));
});
test('editing enrichment adds selected class at existing main rate, preserves unrelated rules',()=>{
 const {linkRules,packageRule}=require('../services/enrollmentBilling');
 const rules=[{classId:1,kind:'main',rate:100000},{classId:2,kind:'enrichment',mainClassId:1},{classId:3,kind:'main',rate:80000},{classId:4,kind:'enrichment',mainClassId:3}];
 const updated=linkRules(rules,1,5,null,2);
 assert.deepEqual(updated.map(r=>r.classId),[1,3,4,5]);
 assert.equal(calculate(updated,[{class_id:5,session_id:1,status:'present'},{class_id:1,session_id:2,status:'present'}]).amount,200000);
 const recalculated=linkRules(updated,1,5,packageRule(1500000,10,5),5);
 assert.equal(recalculated[0].rate,100000);
 assert.throws(()=>linkRules(rules,1,4,null,2));
 assert.deepEqual(linkRules(updated,1,5,null,5),updated);
});
