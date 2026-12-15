const test=require('node:test');
const assert=require('node:assert/strict');
const {receiptNumber,courseSnapshot}=require('../services/receiptBooks');
const {calculateReservation,isPausedOn}=require('../services/tuitionReservation');
const {buildReceiptData,receiptCourseProfile}=require('../utils/tuitionReceiptHelpers');

test('independent book counters, manual correction advances sequence and duplicate is rejected',async()=>{
 const counters=new Map(),entries=[];
 const db={query:async(sql,args)=>{
   if(sql.startsWith('INSERT')){if(!counters.has(args[0]))counters.set(args[0],0);return [[]];}
   if(sql.startsWith('SELECT last_number'))return [[{last_number:counters.get(args[0])}]];
   if(sql.startsWith('SELECT MAX'))return [[{last_number:0}]];
   if(sql.startsWith('SELECT id'))return [entries.filter(e=>e.book===args[0]&&Number(e.number)===args[1])];
   if(sql.startsWith('UPDATE')){counters.set(args[1],args[0]);return [[]];}
   assert.fail(sql);
 }};
 const actor={role:'admin'};
 async function issue(channel,number){const x=await receiptNumber(db,{payment_channel:channel,receipt_no:number},null,actor);entries.push(x);return x;}
 assert.deepEqual(await issue('nam_a'),{channel:'nam_a',method:'transfer',book:'1',number:'1'});
 assert.equal((await issue('cash')).book,'2');
 assert.equal((await issue('acb')).book,'3');
 assert.equal((await issue('nam_a','20')).number,'20');
 assert.equal((await issue('nam_a')).number,'21');
 assert.equal((await issue('cash')).number,'2');
 await assert.rejects(issue('nam_a','000020'),/đã được sử dụng/);
 assert.equal((await issue('outside')).book,null);
 await assert.rejects(receiptNumber(db,{payment_channel:'cash',receipt_no:'30'},null,{role:'teacher'}),/Chỉ admin/);
});

test('reservation preserves remaining days over month/year boundaries and excludes the paused days',()=>{
 const profile={start_date:'2026-12-01',end_date:'2026-12-20',fee_after_discount:350000};
 const held=calculateReservation(profile,false,'2026-12-15');
 assert.equal(held.reservation.remaining_days,6);
 const resumed=calculateReservation({...profile,reservation:held.reservation},true,'2027-01-30');
 assert.equal(resumed.endDate,'2027-02-04');
 assert.equal(resumed.reservation,null);
 assert.equal(isPausedOn({reservation_history:resumed.history},'2027-01-01'),true);
 assert.equal(isPausedOn({reservation_history:resumed.history},'2027-01-30'),false);
});

test('reprinting a receipt retains course dates and code recorded at issue',()=>{
 const old={student_code:'HGTA0001',fullname:'Học viên',start_date:'2026-10-01',end_date:'2026-12-31',class_label:'Lớp cũ'};
 const payment={id:15,amount:200000,method:'transfer',payment_channel:'acb',book_no:'3',receipt_no:'8',course_snapshot:courseSnapshot(old)};
 const current={...old,student_code:'HGTA0002',end_date:'2027-01-10',class_label:'Lớp mới'};
 const data=buildReceiptData(payment,receiptCourseProfile(payment,current,[]));
 assert.deepEqual([data.studentCode,data.studentClass,data.courseStart,data.courseEnd,data.bookNo,data.receiptNo],
   ['HGTA0001','Lớp cũ','01/10/2026','31/12/2026','3','000008']);
});
