const pool = require('../config/db');
const { CENTER_TUITION } = require('../utils/tuitionProfileDb');
const { appendStudentCodeScopeSql } = require('../utils/adminScope');
const FREE_ENRICHMENT_FROM = '2026-12-15';
const subjects = ['english','chinese','computer'];
const vnMonth=()=>new Date(Date.now()+25200000).toISOString().slice(0,7);
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
function monthField(month){if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))fail('Tháng không hợp lệ');return month;}
function validateRules(rules, eligible){
  if(!Array.isArray(rules)||!rules.length||rules.length>100)fail('Chọn từ 1 đến 100 lớp tính học phí.');
  const allowed=new Set(eligible.map(c=>Number(c.id))), seen=new Set();
  const result=rules.map(r=>{
    if(!r||!Number.isSafeInteger(r.classId)||!allowed.has(r.classId)||seen.has(r.classId))fail('Lớp không hợp lệ, trùng lặp hoặc học viên chưa tham gia.');
    seen.add(r.classId);
    if(r.kind==='main'){
      if(!Number.isSafeInteger(r.rate)||r.rate<0||r.rate>100000000)fail('Đơn giá buổi học phải là số nguyên VND từ 0 đến 100 triệu.');
      return {classId:r.classId,kind:'main',rate:r.rate};
    }
    if(r.kind!=='enrichment'||!Number.isSafeInteger(r.mainClassId)||r.mainClassId===r.classId)fail('Chọn lớp chính cho lớp tăng cường.');
    return {classId:r.classId,kind:'enrichment',mainClassId:r.mainClassId};
  });
  for(const r of result)if(r.kind==='enrichment'&&!result.some(x=>x.classId===r.mainClassId&&x.kind==='main'))fail('Lớp tăng cường phải liên kết trực tiếp đến một lớp chính.');
  return result;
}
function calculate(rules,attendance){
  const map=new Map(rules.map(r=>[r.classId,r])), groups=new Map(), seen=new Set(), mainCounts=new Map();
  for(const row of [...attendance].sort((a,b)=>String(a.session_date||"").localeCompare(String(b.session_date||""))||Number(a.session_id)-Number(b.session_id))){
    if(!['present','late'].includes(row.status))continue;
    const r=map.get(Number(row.class_id));if(!r)continue;
    if(r.kind==='enrichment'&&String(row.session_date||'')>=FREE_ENRICHMENT_FROM)continue;
    const key=String(row.session_id);if(seen.has(key))continue;seen.add(key);
    const main=r.kind==='main'?r:map.get(r.mainClassId);if(!main)continue;
    const g=groups.get(r.classId)||{classId:r.classId,mainClassId:main.classId,kind:r.kind,rate:main.rate,sessions:0,amount:0};
    const count=mainCounts.get(main.classId)||0;
    const amount=Number.isSafeInteger(main.packageTotal)&&main.plannedSessions>0?
      Math.round((count+1)*main.packageTotal/main.plannedSessions)-Math.round(count*main.packageTotal/main.plannedSessions):main.rate;
    mainCounts.set(main.classId,count+1);
    g.sessions++;g.amount+=amount;groups.set(r.classId,g);
  }
  const details=rules.map(r=>groups.get(r.classId)||{classId:r.classId,mainClassId:r.kind==='main'?r.classId:r.mainClassId,kind:r.kind,rate:r.kind==='main'?r.rate:map.get(r.mainClassId).rate,sessions:0,amount:0});
  return {sessions:details.reduce((s,r)=>s+r.sessions,0),amount:details.reduce((s,r)=>s+r.amount,0),details};
}
let schema;
function ensureSessionTuition(){
  if(!schema)schema=pool.query(`CREATE TABLE IF NOT EXISTS tuition_session_plans (
    profile_id INT NOT NULL, effective_month CHAR(7) NOT NULL, rules JSON NOT NULL,
    changed_by INT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY(profile_id,effective_month), FOREIGN KEY(profile_id) REFERENCES tuition_profiles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`).catch(err=>{schema=null;throw err;});
  return schema;
}
const decode=v=>typeof v==='string'?JSON.parse(v):v;
async function eligibleClasses(db,profile){
  if(!profile.user_id||!subjects.includes(profile.subject))return [];
  const [rows]=await db.query(`SELECT c.id,c.name,c.code FROM classes c JOIN class_members cm ON cm.class_id=c.id
    WHERE cm.user_id=? AND c.subject=? AND c.management_type='center' AND c.archived_at IS NULL ORDER BY c.name,c.id`,[profile.user_id,profile.subject]);
  return rows;
}
async function getPlan(db,profileId,month){
  const [[row]]=await db.query('SELECT effective_month,rules FROM tuition_session_plans WHERE profile_id=? AND effective_month<=? ORDER BY effective_month DESC LIMIT 1',[profileId,month]);
  return row?{effective_month:row.effective_month,rules:decode(row.rules)}:null;
}
async function applySessionFees(db,profiles,month=vnMonth()){
  monthField(month);if(!profiles.length)return profiles;
  await ensureSessionTuition();
  const [plans]=await db.query(`SELECT p.profile_id,p.effective_month,p.rules,t.first_month FROM tuition_session_plans p
    JOIN (SELECT profile_id,MAX(effective_month) AS effective_month,MIN(effective_month) AS first_month FROM tuition_session_plans WHERE profile_id IN (?) AND effective_month<=? GROUP BY profile_id) t
    ON t.profile_id=p.profile_id AND t.effective_month=p.effective_month`,[profiles.map(p=>p.id),month]);
  const byProfile=new Map(plans.map(p=>[Number(p.profile_id),{...p,rules:decode(p.rules)}]));
  const configured=profiles.filter(p=>byProfile.get(Number(p.id))?.rules.length&&p.user_id);
  if(!configured.length)return profiles;
  const ids=[...new Set(configured.map(p=>p.user_id))];
  const classIds=[...new Set(configured.flatMap(p=>byProfile.get(Number(p.id)).rules.map(r=>r.classId)))];
  const [classes]=await db.query('SELECT id,name,class_kind FROM classes WHERE id IN (?)',[classIds]);
  const classNames=new Map(classes.map(c=>[Number(c.id),c.name]));
  const freeClasses=new Set(classes.filter(c=>c.class_kind==='enrichment').map(c=>Number(c.id)));
  const [records]=await db.query(`SELECT r.student_id,s.id AS session_id,s.class_id,r.status,DATE_FORMAT(s.session_date,'%Y-%m-%d') AS session_date
    FROM attendance_records r JOIN attendance_sessions s ON s.id=r.session_id JOIN classes c ON c.id=s.class_id
    WHERE r.student_id IN (?) AND s.session_date>=CONCAT(?,'-01') AND s.session_date<DATE_ADD(CONCAT(?,'-01'),INTERVAL 1 MONTH)
    AND c.management_type='center' AND r.status IN ('present','late')`,[ids,month,month]);
  const byStudent=new Map();for(const r of records){const key=Number(r.student_id);if(!byStudent.has(key))byStudent.set(key,[]);byStudent.get(key).push(r);}
  return profiles.map(p=>{
    const plan=byProfile.get(Number(p.id));if(!plan?.rules.length||!p.user_id)return p;
    const result=calculate(plan.rules,(byStudent.get(Number(p.user_id))||[]).filter(row=>!(freeClasses.has(Number(row.class_id))&&row.session_date>=FREE_ENRICHMENT_FROM)&&!require('./tuitionReservation').isPausedOn(p,row.session_date)));
    result.details=result.details.map(d=>({...d,className:classNames.get(d.classId),mainClassName:classNames.get(d.mainClassId)}));
    return {...p,base_fee:result.amount,fee_before_discount:result.amount,fee_after_discount:result.amount,
      session_billing:{month,effective_month:plan.effective_month,first_month:plan.first_month,legacy_fee:Number(p.fee_after_discount)||0,original:{base_fee:p.base_fee,fee_before_discount:p.fee_before_discount,fee_after_discount:p.fee_after_discount},...result},book_fee:Number(p.book_fee)||0};
  });
}
async function scopedProfile(db,user,id){
  const scope=appendStudentCodeScopeSql(user);
  const [[p]]=await db.query(`SELECT tp.* FROM tuition_profiles tp WHERE tp.id=?${CENTER_TUITION}${scope.sql}`,[id,...scope.params]);
  if(!p)fail('Không tìm thấy hồ sơ trong phạm vi quản lý',404);
  return p;
}
module.exports={vnMonth,monthField,validateRules,calculate,ensureSessionTuition,eligibleClasses,getPlan,applySessionFees,scopedProfile};
