const router=require('express').Router();
const pool=require('../config/db');
const {appendStudentCodeScopeSql}=require('../utils/adminScope');
const {CENTER_TUITION}=require('../utils/tuitionProfileDb');
const {computeDebt,transferHistory}=require('../utils/tuitionHelpers');
const service=require('../services/sessionTuition');
const wrap=fn=>async(req,res)=>{try{await service.ensureSessionTuition();await fn(req,res);}catch(err){if(!err.status)console.error('Session tuition:',err.message);res.status(err.status||500).json({message:err.status?err.message:'Không thể xử lý học phí theo buổi'});}};
async function loadRows(req){
  const month=service.monthField(req.query.month||service.vnMonth()),scope=appendStudentCodeScopeSql(req.user);
  const [profiles]=await pool.query(`SELECT tp.id,tp.student_code,tp.fullname,tp.user_id,tp.subject,tp.class_label,tp.book_fee,tp.fee_after_discount,tp.cycle_after_payment_id
    FROM tuition_profiles tp WHERE tp.subject IN ('english','chinese','computer')${CENTER_TUITION}${scope.sql} ORDER BY tp.fullname,tp.subject`,scope.params);
  const rows=await service.applySessionFees(pool,profiles,month);
  const configured=rows.filter(p=>p.session_billing);
  const paymentMap=new Map();
  if(configured.length){
    const [payments]=await pool.query('SELECT * FROM tuition_payments WHERE profile_id IN (?)',[configured.map(p=>p.id)]);
    for(const p of payments){if(!paymentMap.has(p.profile_id))paymentMap.set(p.profile_id,[]);paymentMap.get(p.profile_id).push(p);}
  }
  return {month,rows:rows.map(p=>({...p,...(p.session_billing?computeDebt(p,paymentMap.get(p.id)||[]):{})}))};
}
router.get('/',wrap(async(req,res)=>res.json((await loadRows(req)).rows)));
router.get('/export',wrap(async(req,res)=>{
  const {month,rows}=await loadRows(req);
  const subject=String(req.query.subject||'');
  if(subject&&!['english','chinese','computer'].includes(subject))return res.status(400).json({message:'Môn học không hợp lệ'});
  const search=String(req.query.search||'').slice(0,100).toLocaleLowerCase('vi');
  const filtered=rows.filter(r=>(!subject||r.subject===subject)&&(r.fullname+' '+r.student_code).toLocaleLowerCase('vi').includes(search));
  const {buildSessionWorkbook,sendWorkbook}=require('../utils/tuitionExcel');
  await sendWorkbook(res,buildSessionWorkbook(filtered,month,subject),'hoc-phi-theo-buoi-'+month+'.xlsx');
}));
router.get('/:id',wrap(async(req,res)=>{
  const month=service.monthField(req.query.month||service.vnMonth());
  const p=await service.scopedProfile(pool,req.user,req.params.id);
  const [classes,plan]=await Promise.all([service.eligibleClasses(pool,p),service.getPlan(pool,p.id,month)]);
  res.json({classes,plan});
}));
router.put('/:id',wrap(async(req,res)=>{
  const month=service.monthField(req.body.month);
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const p=await service.scopedProfile(conn,req.user,req.params.id);
    const [[locked]]=await conn.query('SELECT course_transfer_history FROM tuition_profiles WHERE id=? FOR UPDATE',[p.id]);
    if(transferHistory(locked).length)throw Object.assign(new Error('Hồ sơ có lịch sử khóa cố định; không đổi sang tính theo buổi để tránh sai công nợ.'),{status:409});
    const rules=service.validateRules(req.body.rules,await service.eligibleClasses(conn,p));
    const [[existing]]=await conn.query("SELECT id FROM tuition_payments WHERE profile_id=? AND period_month>=? AND payment_type='both' AND id>? LIMIT 1",[p.id,month,Number(p.cycle_after_payment_id||0)]);
    if(existing)throw Object.assign(new Error('Có phiếu thu gộp học phí và sách từ tháng này. Hãy đối soát phiếu hoặc chọn tháng bắt đầu sau kỳ đã thu.'),{status:409});
    await conn.query(`INSERT INTO tuition_session_plans(profile_id,effective_month,rules,changed_by) VALUES(?,?,?,?)
      ON DUPLICATE KEY UPDATE rules=VALUES(rules),changed_by=VALUES(changed_by)`,[p.id,month,JSON.stringify(rules),req.user.id]);
    await conn.commit();res.json({message:'Đã lưu đơn giá và liên kết lớp tăng cường'});
  }catch(err){await conn.rollback();throw err;}finally{conn.release();}
}));
module.exports=router;
