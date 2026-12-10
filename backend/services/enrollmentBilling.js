const {canManageClass}=require('../middleware/classAccess');
function packageRule(total,mainCount,extraCount){
  if(!Number.isSafeInteger(total)||total<0||total>9999999999||!Number.isSafeInteger(mainCount)||mainCount<1||mainCount>1000||!Number.isSafeInteger(extraCount)||extraCount<0||extraCount>1000) throw Object.assign(new Error('Học phí và số buổi dự kiến không hợp lệ.'),{status:400});
  const plannedSessions=mainCount+extraCount;
  return {rate:Math.floor(total/plannedSessions),packageTotal:total,plannedSessions};
}
async function configureEnrollment(db,{profileId,userId,classId,subject,tuition,feeAfter,startDate,actor}){
  if(!tuition.billing_mode)return;
  const fail=message=>{throw Object.assign(new Error(message),{status:400});};
  if(actor?.role!=='admin' && !(actor?.role==='teacher' && await require('./staffDepartments').managerStatus(db,actor.id)))fail('Chỉ admin hoặc quản lý thiết lập học phí.');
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
// Update the selected enrichment membership without creating another tuition profile.
function linkRules(rules, mainId, extraId, replacementRate, oldExtraId=0) {
  const main=rules.find(r=>r.kind==='main'&&Number(r.classId)===Number(mainId));
  if(!main)throw Object.assign(new Error('Chưa có đơn giá lớp chính trong cấu hình học phí theo buổi.'),{status:409});
  if(extraId&&rules.some(r=>Number(r.classId)===extraId&&!(r.kind==='enrichment'&&Number(r.mainClassId)===Number(mainId))))throw Object.assign(new Error('Lớp đã được tính học phí theo quy tắc khác.'),{status:409});
  const updated=rules.filter(r=>!(oldExtraId&&oldExtraId!==extraId&&r.kind==='enrichment'&&Number(r.classId)===oldExtraId&&Number(r.mainClassId)===Number(mainId))).map(r=>r===main&&replacementRate?{...r,...replacementRate}:r);
  if(extraId&&!updated.some(r=>Number(r.classId)===extraId))updated.push({classId:extraId,kind:'enrichment',mainClassId:Number(mainId)});
  return updated;
}
async function updateEnrichment(db,{profile,classId,tuition,feeAfter,actor}) {
  if(!Object.hasOwn(tuition||{},'enrichment_class_id'))return;
  const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
  if(actor.role!=='admin')fail('Chỉ admin được thiết lập liên kết học phí.',403);
  const extra=Number(tuition.enrichment_class_id||0);
  if(!Number.isSafeInteger(extra)||extra<0)fail('Lớp tăng cường không hợp lệ.');
  const [[main]]=await db.query('SELECT id,name,subject,class_kind,management_type FROM classes WHERE id=?',[classId]);
  if(!main||main.class_kind==='enrichment')fail('Vui lòng chọn lớp chính.');
  let selected=null;
  if(extra){
    if(!profile.user_id)fail('Học viên chưa có tài khoản.');
    if(extra===Number(classId)||!await canManageClass(actor,extra))fail('Không có quyền quản lý lớp tăng cường.',403);
    [[selected]]=await db.query('SELECT id,name,subject,class_kind,management_type FROM classes WHERE id=?',[extra]);
    if(!selected||selected.class_kind!=='enrichment'||selected.subject!==profile.subject||selected.management_type!==main.management_type)fail('Lớp tăng cường phải cùng môn và loại quản lý.');
  }
  const {vnMonth,monthField,getPlan}=require('./sessionTuition');
  const month=monthField(tuition.enrichment_effective_month||vnMonth());
  if(month<vnMonth())fail('Tháng áp dụng không được trước tháng hiện tại.');
  const plan=await getPlan(db,profile.id,month);
  if(plan){
    if(main.management_type!=='center')fail('Học phí theo buổi chỉ áp dụng cho lớp thuộc trung tâm.');
    const hasCounts=tuition.main_sessions!==undefined&&tuition.main_sessions!=='';
    const rate=hasCounts?packageRule(Number(feeAfter),Number(tuition.main_sessions),extra?Number(tuition.enrichment_sessions):0):null;
    if(hasCounts&&extra&&Number(tuition.enrichment_sessions)<1)fail('Nhập số buổi tăng cường.');
    const [oldClasses]=profile.enrichment_class?await db.query('SELECT id FROM classes WHERE name=? AND subject=? AND class_kind="enrichment"',[profile.enrichment_class,profile.subject]):[[]];
    const oldExtraId=oldClasses.length===1?Number(oldClasses[0].id):0;
    const rules=linkRules(plan.rules,classId,extra,rate,oldExtraId);
    if(JSON.stringify(rules)!==JSON.stringify(plan.rules)){
      const [[payment]]=await db.query("SELECT id FROM tuition_payments WHERE profile_id=? AND period_month>=? AND payment_type IN ('tuition','both') LIMIT 1",[profile.id,month]);
      if(payment)fail('Tháng áp dụng đã có phiếu thu học phí. Chọn tháng sau để không thay đổi số tiền đã thu.',409);
      const [[future]]=await db.query('SELECT effective_month FROM tuition_session_plans WHERE profile_id=? AND effective_month>? LIMIT 1',[profile.id,month]);
      if(future)fail('Đã có cấu hình học phí ở tháng sau. Hãy đối soát cấu hình trước khi cập nhật.',409);
      await db.query('INSERT INTO tuition_session_plans(profile_id,effective_month,rules,changed_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE rules=VALUES(rules),changed_by=VALUES(changed_by)',[profile.id,month,JSON.stringify(rules),actor.id]);
    }
  }
  if(selected){
    const [[member]]=await db.query('SELECT id FROM class_members WHERE class_id=? AND user_id=?',[extra,profile.user_id]);
    if(!member)await db.query('INSERT INTO class_members(class_id,user_id) VALUES (?,?)',[extra,profile.user_id]);
  }
  await db.query('UPDATE tuition_profiles SET enrichment_class=? WHERE id=?',[selected?.name||null,profile.id]);
}
module.exports={packageRule,configureEnrollment,updateEnrichment,linkRules};
