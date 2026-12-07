// A mixed-enrollment student still belongs to the centre for their centre classes.
// External-only accounts must not appear in centre-wide selectors or finance.
function centerStudentSql(userId) {
  return `(NOT EXISTS (SELECT 1 FROM class_members ext_cm JOIN classes ext_c ON ext_c.id=ext_cm.class_id
    WHERE ext_cm.user_id=${userId} AND ext_c.management_type='external')
    OR EXISTS (SELECT 1 FROM class_members ctr_cm JOIN classes ctr_c ON ctr_c.id=ctr_cm.class_id
    WHERE ctr_cm.user_id=${userId} AND ctr_c.management_type='center'))`;
}
async function isCenterStudent(db,id){
 if(!id)return true;
 const [[row]]=await db.query(`SELECT ${centerStudentSql('u.id')} AS allowed FROM users u WHERE u.id=?`,[id]);
 return Boolean(row?.allowed);
}
async function assertCenterEnrollment(db,userId,classId){
 if(classId){
  const [[c]]=await db.query('SELECT management_type FROM classes WHERE id=?',[classId]);
  if(c?.management_type==='external')throw Object.assign(new Error('Lớp ngoài trung tâm không được đưa vào học phí trung tâm.'),{status:400});
 }
 if(!await isCenterStudent(db,userId))throw Object.assign(new Error('Học viên chỉ thuộc lớp ngoài trung tâm. Không đưa vào học phí trung tâm.'),{status:403});
}
module.exports={centerStudentSql,isCenterStudent,assertCenterEnrollment};
