const test=require('node:test');
const assert=require('node:assert/strict');
const {validateLinkedCode,requireEnrollmentManager,lockLinkedStudent,listLinkedCandidates}=require('../utils/crossEnrollment');
const {regenerateClassUsernames}=require('../utils/username');
const {findUserForStudentLogin}=require('../utils/studentIdentity');
const student={id:7,fullname:'Học viên mẫu',username:'demo001',code:'HGTIN0001'};
function db(opts={}){
 return {query:async(sql,p)=>{
  if(sql.includes('FROM users WHERE id='))return [[opts.missing?undefined:student].filter(Boolean)];
  if(sql.includes('SELECT cm.id'))return [[opts.noSource?undefined:{id:12}].filter(Boolean)];
  if(sql.includes('user_id=? AND class_id=?'))return [[opts.existing?{id:3}:undefined].filter(Boolean)];
  if(sql.includes('student_code=? LIMIT'))return [[opts.collision?{id:4}:undefined].filter(Boolean)];
  if(sql.includes('FROM users WHERE code='))return [[]];
  throw Error(sql);
 }};
}
test('linked account requires target subject prefix and same center',()=>{
 validateLinkedCode('HGTA0012','english',student.code);validateLinkedCode('HGTT0001','chinese',student.code);
 assert.throws(()=>validateLinkedCode('HGTIN0012','english',student.code),/tiền tố/);
 assert.throws(()=>validateLinkedCode('EGTA0012','english',student.code),/cùng cơ sở/);
});
test('existing student account preserved, duplicates and external-only students rejected',async()=>{
 const actor={role:'admin',admin_scope:'HG'};
 assert.equal(await lockLinkedStudent(db(),actor,7,10,'HGTA0012','english'),student);
 await assert.rejects(lockLinkedStudent(db({noSource:true}),actor,7,10,'HGTA0012','english'),{status:403});
 await assert.rejects(lockLinkedStudent(db({existing:true}),actor,7,10,'HGTA0012','english'),{status:409});
 await assert.rejects(lockLinkedStudent(db({collision:true}),actor,7,10,'HGTA0012','english'),{status:409});
 await assert.rejects(lockLinkedStudent(db(),{role:'admin',admin_scope:'EG'},7,10,'HGTA0012','english'),{status:403});
});
test('only admin or actual manager can link',async()=>{
 await requireEnrollmentManager({role:'admin'},null,()=>false);
 await requireEnrollmentManager({role:'teacher',id:8},null,async()=>true);
 await assert.rejects(requireEnrollmentManager({role:'teacher',id:8},null,async()=>false),{status:403});
 await assert.rejects(requireEnrollmentManager({role:'student'},null,async()=>true),{status:403});
});
test('username synchronization preserves shared account with multiple profiles',async()=>{
 const conn={query:async(sql)=>{assert.match(sql,/profile_count/);return [[{...student,profile_count:2}]];}};
 assert.equal((await regenerateClassUsernames(conn,10))[0].username,student.username);
});
test('same username supports new subject alias without replacing original login',async()=>{
 const pool={query:async(sql,p)=>{assert.match(sql,/tp.student_code/);assert.equal(p[0],student.username);return [[student]];}};
 assert.equal((await findUserForStudentLogin(pool,student.username,'HGTA0012')).id,7);
});
