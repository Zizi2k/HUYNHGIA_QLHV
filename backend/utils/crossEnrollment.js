const {getUserScope,assertStudentCodeInScope}=require('./adminScope');
const {parseStudentCode,inferSubjectFromCodePrefix}=require('./studentCode');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
function validateLinkedCode(code,subject,accountCode){
  const parsed=parseStudentCode(code);
  if(!parsed||inferSubjectFromCodePrefix(parsed.prefix)!==subject)fail('Mã học viên phải đúng tiền tố của môn lớp mới.');
  const accountPrefix=String(accountCode||'').slice(0,2).toUpperCase();
  if(['HG','EG'].includes(accountPrefix)&&!parsed.prefix.startsWith(accountPrefix))fail('Mã mới phải cùng cơ sở với tài khoản gốc.');
}
async function requireEnrollmentManager(actor,db,managerStatus){
  if(actor.role==='admin')return;
  if(actor.role!=='teacher'||!await managerStatus(db,actor.id))fail('Chỉ admin hoặc quản lý trung tâm được liên kết học viên.',403);
}
async function listLinkedCandidates(db,actor,classId,search=''){
  const scope=getUserScope(actor);
  const q=String(search||'').trim().slice(0,100);
  const like='%'+q+'%';
  const [rows]=await db.query(`SELECT u.id,u.fullname,u.username,u.code,u.phone,u.zalo,
    (SELECT GROUP_CONCAT(DISTINCT CONCAT(c.name,' (',COALESCE(c.subject,''),')') ORDER BY c.name SEPARATOR ' · ')
     FROM class_members cm JOIN classes c ON c.id=cm.class_id
     WHERE cm.user_id=u.id AND c.management_type='center' AND c.archived_at IS NULL) AS class_names
    FROM users u WHERE u.role='student' AND u.status=TRUE
    AND EXISTS (SELECT 1 FROM class_members cm JOIN classes c ON c.id=cm.class_id
      WHERE cm.user_id=u.id AND c.management_type='center' AND c.archived_at IS NULL AND cm.class_id<>?)
    AND NOT EXISTS (SELECT 1 FROM class_members cm WHERE cm.user_id=u.id AND cm.class_id=?)
    ${scope?'AND UPPER(u.code) LIKE ?':''}
    AND (u.fullname LIKE ? OR u.code LIKE ? OR u.username LIKE ? OR EXISTS
      (SELECT 1 FROM tuition_profiles tp JOIN classes c ON c.id=tp.class_id WHERE tp.user_id=u.id AND c.management_type='center' AND tp.student_code LIKE ?))
    ORDER BY u.fullname,u.id LIMIT 100`,[classId,classId,...(scope?[scope+'%']:[]),like,like,like,like]);
  return rows;
}
async function lockLinkedStudent(db,actor,userId,classId,code,subject){
  const [[u]]=await db.query("SELECT id,fullname,username,code,phone,zalo FROM users WHERE id=? AND role='student' AND status=TRUE FOR UPDATE",[userId]);
  if(!u)fail('Không tìm thấy tài khoản học viên.',404);
  assertStudentCodeInScope(actor,u.code);
  validateLinkedCode(code,subject,u.code);
  const [[source]]=await db.query(`SELECT cm.id FROM class_members cm JOIN classes c ON c.id=cm.class_id
     WHERE cm.user_id=? AND cm.class_id<>? AND c.management_type='center' AND c.archived_at IS NULL LIMIT 1`,[userId,classId]);
  if(!source)fail('Học viên không thuộc lớp khác của trung tâm.',403);
  const [[existing]]=await db.query('SELECT id FROM tuition_profiles WHERE user_id=? AND class_id=? LIMIT 1',[userId,classId]);
  if(existing)fail('Tài khoản đã có hồ sơ học phí tại lớp này. Hãy sử dụng hồ sơ hiện có.',409);
  const [[collision]]=await db.query('SELECT id FROM tuition_profiles WHERE student_code=? LIMIT 1',[code]);
  const [[userCollision]]=await db.query('SELECT id FROM users WHERE code=? LIMIT 1',[code]);
  if(collision||userCollision)fail('Mã học viên đã được sử dụng. Hãy lấy mã mới.',409);
  return u;
}
module.exports={validateLinkedCode,requireEnrollmentManager,listLinkedCandidates,lockLinkedStudent};
