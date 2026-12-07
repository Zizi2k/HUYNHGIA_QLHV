const {canManageClass}=require('../middleware/classAccess');
function packageRule(total,mainCount,extraCount){
  if(!Number.isSafeInteger(total)||total<0||total>9999999999||!Number.isSafeInteger(mainCount)||mainCount<1||mainCount>1000||!Number.isSafeInteger(extraCount)||extraCount<0||extraCount>1000) throw Object.assign(new Error('Học phí và số buổi dự kiến không hợp lệ.'),{status:400});
  const plannedSessions=mainCount+extraCount;
  return {rate:Math.floor(total/plannedSessions),packageTotal:total,plannedSessions};
}
async function configureEnrollment(db,{profileId,userId,classId,subject,tuition,feeAfter,startDate,actor}){
  if(!tuition.billing_mode)return;
  const fail=message=>{throw Object.assign(new Error(message),{status:400});};
  if(actor?.role!=='admin')fail('Chỉ admin thiết lập học phí.');
  if(!['course','session'].includes(tuition.billing_mode))fail('Cách tính học phí không hợp lệ.');
  const extra=Number(tuition.enrichment_class_id||0);
  const [[main]]=await db.query('SELECT id,name,subject,class_kind,management_type FROM classes WHERE id=?',[classId]);
  if(main?.class_kind==='enrichment')fail('Hãy chọn lớp chính để đăng ký học phí.');
  let extraClass;
  if(extra){
    if(extra===Number(classId)||!await canManageClass(actor,extra))fail('Không có quyền quản lý lớp tăng cường.');
    [[extraClass]]=await db.query('SELECT id,name,subject,class_kind,management_type FROM classes WHERE id=?',[extra]);
    if(!extraClass||extraClass.subject!==subject||extraClass.class_kind!=='enrichment'||extraClass.management_type!==main.management_type)fail('Lớp tăng cường phải cùng môn và loại quản lý.');
    const [[member]]=await db.query('SELECT id FROM class_members WHERE class_id=? AND user_id=?',[extra,userId]);
    if(!member)await db.query('INSERT INTO class_members (class_id,user_id) VALUES (?,?)',[extra,userId]);
    await db.query('UPDATE tuition_profiles SET enrichment_class=? WHERE id=?',[extraClass.name,profileId]);
  }
  if(tuition.billing_mode==='course')return;
  if(main.management_type!=='center')fail('Học phí theo buổi hiện chỉ áp dụng cho lớp thuộc trung tâm.');
  if(!['english','chinese','computer'].includes(subject))fail('Môn này chưa hỗ trợ tính theo buổi.');
  const rule=packageRule(Number(feeAfter),Number(tuition.main_sessions),extra?Number(tuition.enrichment_sessions):0);
  if(extra&&!Number(tuition.enrichment_sessions))fail('Nhập số buổi tăng cường.');
  const month=String(startDate||'').slice(0,7);
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))fail('Ngày bắt đầu không hợp lệ.');
  const rules=[{classId:Number(classId),kind:'main',...rule},...(extra?[{classId:extra,kind:'enrichment',mainClassId:Number(classId)}]:[])];
  await db.query('INSERT INTO tuition_session_plans(profile_id,effective_month,rules,changed_by) VALUES (?,?,?,?)',[profileId,month,JSON.stringify(rules),actor.id]);
}
module.exports={packageRule,configureEnrollment};
