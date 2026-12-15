const router=require('express').Router();
const pool=require('../config/db');
const {authenticate}=require('../middleware/auth');
const {appendStudentCodeScopeSql,isSuperAdmin}=require('../utils/adminScope');
const {CENTER_TUITION}=require('../utils/tuitionProfileDb');
const {ensureDepartments,managerStatus,managedBy}=require('../services/staffDepartments');
const study=require('../services/courseStudyPlan');
const {getPlan,vnMonth}=require('../services/sessionTuition');
router.use(authenticate);
async function access(user){
 const [[account]]=await pool.query('SELECT id,role,admin_scope,code,status FROM users WHERE id=?',[user.id]);
 if(!account?.status)throw Object.assign(new Error('Không có quyền.'),{status:403});
 if(account.role==='student')return {sql:' AND tp.user_id=?',params:[account.id],edit:false};
 const scope=appendStudentCodeScopeSql(account);
 if(account.role==='admin')return {sql:scope.sql+(isSuperAdmin(account)?'':CENTER_TUITION),params:scope.params,edit:true};
 if(account.role==='teacher'){
  await ensureDepartments();const manager=await managerStatus(pool,account.id);
  return {sql:scope.sql+` AND EXISTS (SELECT 1 FROM class_members cm WHERE cm.class_id=tp.class_id AND (cm.user_id=? ${manager?' OR ((1=1'+CENTER_TUITION+') AND '+managedBy('cm.user_id')+')':''}))`,params:[...scope.params,account.id,...(manager?[account.id]:[])],edit:manager};
 }
 throw Object.assign(new Error('Không có quyền.'),{status:403});
}
const wrap=fn=>async(req,res)=>{try{await study.ensureStudyPlans();await require('../services/sessionTuition').ensureSessionTuition();await fn(req,res,await access(req.user));}catch(e){res.status(e.status||500).json({message:e.status?e.message:'Không thể xử lý lịch học.'});}};
router.get('/',wrap(async(req,res,a)=>{
 const search='%'+String(req.query.search||'').slice(0,100)+'%';
 const [rows]=await pool.query(`SELECT tp.id,tp.fullname,tp.student_code,tp.class_label,tp.start_date,tp.end_date FROM tuition_profiles tp WHERE (tp.fullname LIKE ? OR tp.student_code LIKE ?)${a.sql} ORDER BY tp.fullname LIMIT 200`,[search,search,...a.params]);
 res.json({rows,canEdit:a.edit});
}));
async function find(db,id,a,lock=false){
 const [[p]]=await db.query(`SELECT tp.* FROM tuition_profiles tp WHERE tp.id=?${a.sql}${lock?' FOR UPDATE':''}`,[id,...a.params]);
 if(!p)throw Object.assign(new Error('Không tìm thấy học viên.'),{status:404});return p;
}
const shifts=require('../services/studyShifts');
router.get('/shifts/catalog',wrap(async(req,res)=>{
 if(!['admin','teacher'].includes(req.user.role))return res.status(403).json({message:'Không có quyền xem danh mục ca.'});
 await shifts.ensureShifts();res.json(await shifts.listShifts(pool,req.user.role==='admin'));
}));
router.put('/shifts/catalog',wrap(async(req,res)=>{
 if(req.user.role!=='admin')return res.status(403).json({message:'Chỉ admin được thiết lập ca học.'});
 const s=shifts.validateShift(req.body);await shifts.ensureShifts();
 await pool.query('INSERT INTO study_shifts(code,name,start_time,end_time,periods,active) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),start_time=VALUES(start_time),end_time=VALUES(end_time),periods=VALUES(periods),active=VALUES(active)',[s.code,s.name,s.start,s.end,s.periods,s.active]);res.json({message:'Đã lưu ca học'});
}));
router.get('/:id',wrap(async(req,res,a)=>{
 const p=await find(pool,req.params.id,a),info=await study.details(pool,p);
 const session=await getPlan(pool,p.id,vnMonth());
 let payment=null;
 if(!session&&(a.edit||req.user.role==='student')){
  const [payments]=await pool.query('SELECT * FROM tuition_payments WHERE profile_id=?',[p.id]);
  const debt=require('../utils/tuitionHelpers').computeDebt(p,payments);
  payment={tuition_debt:debt.tuition_debt,total_debt:debt.total_debt};
 }
 res.json({...info,payment,canEdit:a.edit&&!info.plan?.inherited,sessionMode:!!session,profile:{id:p.id,fullname:p.fullname,student_code:p.student_code,class_label:p.class_label,start_date:p.start_date,end_date:p.end_date,fee:a.edit||req.user.role==='student'?Number(p.fee_after_discount):null}});
}));
router.put('/:id',wrap(async(req,res,a)=>{
 if(!a.edit)return res.status(403).json({message:'Chỉ admin hoặc quản lý được cập nhật.'});
 const db=await pool.getConnection();try{await db.beginTransaction();const p=await find(db,req.params.id,a,true);
 if((await study.classesFor(db,p)).some(c=>c.class_term))return res.status(409).json({message:'Lịch này lấy từ lớp. Hãy chỉnh trong mục Lớp học.'});
 await study.savePlan(db,p,req.body.planned_sessions,req.body.weekly,req.user.id);await db.commit();res.json({message:'Đã lưu lịch dự kiến.'});
 }catch(e){await db.rollback();throw e;}finally{try{await db.rollback();}finally{db.release();}}
}));
module.exports=router;
