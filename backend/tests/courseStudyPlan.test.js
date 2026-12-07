const test=require('node:test'),assert=require('node:assert/strict');
const {project,validatePlan,revision}=require('../services/courseStudyPlan');
const classes=[{id:1},{id:2}];
const weekly=validatePlan(6,[{classId:1,day:6,start:'09:00',end:'10:30',periods:2},{classId:1,day:0,start:'09:00',end:'10:30',periods:2},{classId:2,day:0,start:'14:00',end:'15:30',periods:2}],classes);
test('weekly schedule combines classes chronologically and stops at target',()=>{
 const rows=project('2026-12-07',6,weekly);
 assert.deepEqual(rows.map(r=>r.date),['2026-12-12','2026-12-13','2026-12-13','2026-12-19','2026-12-20','2026-12-20']);
 assert.equal(rows[2].classId,2);
 assert.equal(project('2026-12-13',2,weekly,new Set(['2026-12-13:1']))[0].classId,2);
});
test('invalid count, class, and duplicate attendance days rejected',()=>{
 assert.throws(()=>validatePlan(0,weekly,classes));
 assert.throws(()=>validatePlan(4,[{...weekly[0],classId:3}],classes));
 assert.throws(()=>validatePlan(4,[weekly[0],weekly[0]],classes));
});
test('new course starts a fresh plan',()=>{
 assert.notEqual(revision({start_date:'2026-12-07',course_id:1,cycle_after_payment_id:1}),revision({start_date:'2026-12-07',course_id:1,cycle_after_payment_id:2}));
});
test('overview batches current revisions and attendance progress',async()=>{
 const {overviewPlans,revision}=require('../services/courseStudyPlan');
 const p={id:1,start_date:'2026-12-07',course_id:1};
 let calls=0;
 const db={query:async(sql)=>{calls++;return sql.includes('course_study_plans')?[[{profile_id:1,revision_key:revision(p),planned_sessions:16},{profile_id:1,revision_key:'old',planned_sessions:9}]]:[[{profile_id:1,actual:3}]];}};
 const result=await overviewPlans(db,[p]);assert.equal(calls,2);assert.deepEqual(result.get(1),{planned_sessions:16,actual:3});
});
