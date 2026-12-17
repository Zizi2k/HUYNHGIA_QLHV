const test=require('node:test');
const assert=require('node:assert/strict');
const pool=require('../config/db');
const {prepareTerm, quote, scheduledDates}=require('../services/classTerm');
const {calculate}=require('../services/sessionTuition');

test('weekly shifts produce a fixed-course quote based on remaining main sessions', async t=>{
  t.mock.method(pool,'query',async()=>[[]]);
  const db={query:async()=>[[{active:1,code:'EVE',name:'Ca tối',start:'18:00',end:'19:30',periods:2}]]};
  const input={startDate:'2026-10-05',endDate:'2026-12-21',fee:1500000,weekly:[{day:1,shiftCode:'EVE'}]};
  const term=await prepareTerm(db,input,'main');
  const row={class_term:term,class_kind:'main',management_type:'center'};
  assert.equal(scheduledDates(term,term.startDate).length,12);
  assert.deepEqual(quote(row,'2026-11-30'),{
    startDate:'2026-11-30',endDate:'2026-12-21',fee:500000,total:12,remaining:4,
  });
  assert.equal(quote(row,'2026-10-01').fee,1500000);
  assert.throws(()=>quote(row,'2026-12-22'),/không còn buổi/);
  assert.equal(quote({...row,class_kind:'enrichment'},'2026-11-30').fee,0);
  assert.equal(quote({...row,management_type:'external'},'2026-11-30'),null);
  await assert.rejects(prepareTerm(db,{...input,weekly:[{day:1,shiftCode:'MISSING'}]},'main'),/Ca học/);
});

test('enrichment is free from the policy date without recomputing preceding sessions',()=>{
  const rules=[{classId:1,kind:'main',rate:100000},{classId:2,kind:'enrichment',mainClassId:1}];
  const rows=[
    {class_id:2,session_id:1,session_date:'2026-12-14',status:'present'},
    {class_id:2,session_id:2,session_date:'2026-12-15',status:'present'},
    {class_id:1,session_id:3,session_date:'2026-12-16',status:'present'},
  ];
  assert.equal(calculate(rules,rows).amount,200000);
  assert.equal(calculate(rules,rows.slice(1)).details[1].amount,0);
});

test('fixed class price is inherited without requiring a weekly schedule',async(t)=>{
  t.mock.method(require('../config/db'), 'query', async () => [[]]);
  const {insertTuitionProfile}=require('../utils/tuitionProfileDb');
  const classRow={id:3,management_type:'center',class_kind:'main',class_fee:'750000',class_term:null};
  const conn={query:async(sql,values)=>{
    if(sql.startsWith('SELECT id FROM withdrawn_students'))return [[]];
    if(sql.startsWith('SELECT * FROM classes'))return [[classRow]];
    if(sql.startsWith('INSERT INTO tuition_profiles')){
      assert.deepEqual(values.slice(11,15),[750000,750000,750000,0]);
      assert.deepEqual(values.slice(17),['2026-12-15','2027-03-15']);
      return [{insertId:5}];
    }
    assert.fail(sql);
  }};
  assert.equal(await insertTuitionProfile(conn,{
    studentCode:'HGTA0001',userId:2,fullname:'Học viên mới',subject:'english',classId:3,
    tuition:{base_fee:0,fee_before_discount:0,fee_after_discount:0},startDate:'2026-12-15',endDate:'2027-03-15',
  }),5);
});
