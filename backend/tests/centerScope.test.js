const test=require('node:test'),assert=require('node:assert/strict');
const {centerStudentSql,isCenterStudent,assertCenterEnrollment}=require('../utils/centerScope');
const {CENTER_TUITION}=require('../utils/tuitionProfileDb');
test('external-only accounts excluded, mixed accounts included by SQL predicate',async()=>{
 const sql=centerStudentSql('u.id');
 assert.match(sql,/NOT EXISTS.*class_members/s);assert.match(sql,/OR EXISTS.*management_type='center'/s);
 assert.match(CENTER_TUITION,/private_class.management_type='external'/);
 assert.match(CENTER_TUITION,/tp.class_id IS NOT NULL OR/);
 assert.equal(await isCenterStudent({query:async()=>[[{allowed:0}]]},1),false);
 assert.equal(await isCenterStudent({query:async()=>[[{allowed:1}]]},1),true);
});
test('center tuition rejects external class and external-only account',async()=>{
 await assert.rejects(assertCenterEnrollment({query:async()=>[[{management_type:'external'}]]},1,2),{status:400});
 await assert.rejects(assertCenterEnrollment({query:async()=>[[{allowed:0}]]},1,null),{status:403});
 await assertCenterEnrollment({query:async()=>[[{allowed:1}]]},1,null);
});
