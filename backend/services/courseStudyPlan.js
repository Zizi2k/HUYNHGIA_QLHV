const pool=require('../config/db');
const {transferHistory}=require('../utils/tuitionHelpers');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const today=()=>new Date(Date.now()+25200000).toISOString().slice(0,10);
const dateKey=v=>typeof v==='string'?v.slice(0,10):v instanceof Date?v.toISOString().slice(0,10):'';
const revision=p=>[dateKey(p.start_date),p.course_id||0,p.cycle_after_payment_id||0,transferHistory(p).length].join(':');
let schema;
function ensureStudyPlans(){
 if(!schema)schema=pool.query(`CREATE TABLE IF NOT EXISTS course_study_plans (
 profile_id INT NOT NULL, revision_key VARCHAR(100) NOT NULL, planned_sessions INT NOT NULL,
 weekly JSON NOT NULL, updated_by INT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 PRIMARY KEY(profile_id,revision_key), FOREIGN KEY(profile_id) REFERENCES tuition_profiles(id) ON DELETE CASCADE
 ) ENGINE=InnoDB`).catch(e=>{schema=null;throw e;});
 return schema;
}
async function classesFor(db,p){
 await require('./classTerm').ensureClassTerm();
 const [rows]=await db.query(`SELECT DISTINCT c.id,c.name,c.class_kind,c.class_term FROM classes c
 WHERE c.id=? OR (c.subject=? AND c.class_kind='enrichment' AND c.name=? AND EXISTS
 (SELECT 1 FROM class_members cm WHERE cm.class_id=c.id AND cm.user_id=?)
 AND c.management_type=(SELECT management_type FROM classes WHERE id=?))`,[p.class_id,p.subject,p.enrichment_class||'',p.user_id,p.class_id]);
 return rows;
}
function validatePlan(count,weekly,classes){
 if(!Number.isSafeInteger(count)||count<1||count>520)fail('Số buổi dự kiến phải từ 1 đến 520.');
 if(!Array.isArray(weekly)||weekly.length>28)fail('Lịch tuần không hợp lệ.');
 const ids=new Set(classes.map(c=>Number(c.id))),seen=new Set();
 const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 return weekly.map(r=>{
  const id=Number(r.classId),day=Number(r.day),periods=Number(r.periods);
  if(!ids.has(id)||!Number.isInteger(day)||day<0||day>6||!time(r.start)||!time(r.end)||r.end<=r.start||!Number.isInteger(periods)||periods<1||periods>12)fail('Kiểm tra lớp, thứ, giờ và số tiết.');
  const key=id+':'+day;if(seen.has(key))fail('Mỗi lớp chỉ có một buổi điểm danh mỗi ngày.');seen.add(key);
  return {classId:id,day,start:r.start,end:r.end,periods,...(r.shiftCode?{shiftCode:String(r.shiftCode).slice(0,30),shiftName:String(r.shiftName||"").slice(0,100)}:{})};
 });
}
function project(start,count,weekly,skip=new Set()){
 if(!start||!count||!weekly.length)return [];
 const rows=[],day=new Date(start+'T00:00:00Z');
 for(let i=0;i<3700&&rows.length<count;i++,day.setUTCDate(day.getUTCDate()+1)){
  const date=day.toISOString().slice(0,10);
  for(const r of weekly.filter(x=>x.day===day.getUTCDay()).sort((a,b)=>a.start.localeCompare(b.start)||a.classId-b.classId)){
   if(skip.has(date+':'+r.classId))continue;
   rows.push({...r,date});if(rows.length===count)break;
  }
 }
 return rows;
}
async function getPlan(db,p){
 const [[row]]=await db.query('SELECT planned_sessions,weekly FROM course_study_plans WHERE profile_id=? AND revision_key=?',[p.id,revision(p)]);
 return row?{planned_sessions:Number(row.planned_sessions),weekly:typeof row.weekly==='string'?JSON.parse(row.weekly):row.weekly}:null;
}
async function overviewPlans(db,profiles){
 if(!profiles.length)return new Map();
 const [rows]=await db.query('SELECT profile_id,revision_key,planned_sessions FROM course_study_plans WHERE profile_id IN (?)',[profiles.map(p=>p.id)]);
 const revisions=new Map(profiles.map(p=>[Number(p.id),revision(p)]));
 const plans=new Map(rows.filter(r=>r.revision_key===revisions.get(Number(r.profile_id))).map(r=>[Number(r.profile_id),{planned_sessions:Number(r.planned_sessions),actual:0}]));
 if(!plans.size)return plans;
 const [counts]=await db.query(`SELECT tp.id AS profile_id,COUNT(DISTINCT s.id) AS actual
 FROM tuition_profiles tp JOIN attendance_records r ON r.student_id=tp.user_id
 JOIN attendance_sessions s ON s.id=r.session_id JOIN classes c ON c.id=s.class_id
 WHERE tp.id IN (?) AND s.session_date>=tp.start_date AND s.session_date<=?
 AND r.status IN ('present','late')
 AND (s.class_id=tp.class_id OR (c.subject=tp.subject AND c.class_kind='enrichment'
 AND c.name=tp.enrichment_class AND EXISTS (SELECT 1 FROM class_members cm WHERE cm.class_id=c.id AND cm.user_id=tp.user_id)
 AND c.management_type=(SELECT management_type FROM classes WHERE id=tp.class_id)))
 GROUP BY tp.id`,[[...plans.keys()],today()]);
 for(const r of counts)if(plans.has(Number(r.profile_id)))plans.get(Number(r.profile_id)).actual=Number(r.actual);
 return plans;
}
async function savePlan(db,p,count,weekly,actor){
 if(!dateKey(p.start_date))fail('Hồ sơ chưa có ngày bắt đầu khóa.');
 const classes=await classesFor(db,p);
 const rows=validatePlan(Number(count),weekly,classes);
 await db.query('INSERT INTO course_study_plans(profile_id,revision_key,planned_sessions,weekly,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE planned_sessions=VALUES(planned_sessions),weekly=VALUES(weekly),updated_by=VALUES(updated_by)',[p.id,revision(p),Number(count),JSON.stringify(rows),actor]);
}
async function saveCount(db,id,count,actor,selection){
 if(count===undefined||count==='')return;
 const [[p]]=await db.query('SELECT * FROM tuition_profiles WHERE id=?',[id]);
 const current=await getPlan(db,p);
 const weekly=selection===undefined?current?.weekly||[]:require("./studyShifts").resolveWeekly(selection,await require("./studyShifts").listShifts(db),await classesFor(db,p));
 await savePlan(db,p,count,weekly,actor);
}
async function attendanceFor(db,p,classes){
 const start=dateKey(p.start_date),ids=classes.map(c=>c.id);
 const [attendance]=ids.length&&start&&p.user_id?await db.query(`SELECT DISTINCT s.id,s.class_id,DATE_FORMAT(s.session_date,'%Y-%m-%d') AS date
 FROM attendance_records r JOIN attendance_sessions s ON s.id=r.session_id
 WHERE r.student_id=? AND s.class_id IN (?) AND s.session_date>=? AND s.session_date<=? AND r.status IN ('present','late') ORDER BY date,s.id`,[p.user_id,ids,start,today()]):[[]];
 return attendance;
}
async function details(db,p){
 const terms=require('./classTerm');
 const pause=require('./tuitionReservation');
 await terms.ensureClassTerm();
 const classes=await classesFor(db,p),personal=await getPlan(db,p),start=dateKey(p.start_date),ids=classes.map(c=>c.id);
 const inherited=classes.flatMap(c=>{
   const term=terms.decodeTerm(c.class_term);
   if(!term||!start)return [];
   const end=dateKey(p.end_date)||term.endDate;
   const schedule=Number(c.id)===Number(p.class_id)&&p.reservation_history&&end>term.endDate?{...term,endDate:end}:term;
   return terms.scheduledDates(schedule,start,end).filter(slot=>!pause.isPausedOn(p,slot.date))
     .map(slot=>({...slot,classId:Number(c.id)}));
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
 const classWeekly=classes.flatMap(c=>(terms.decodeTerm(c.class_term)?.weekly||[])
   .map(slot=>({...slot,classId:Number(c.id)})));
 const plan=classWeekly.length ? {planned_sessions:inherited.length,weekly:classWeekly,inherited:true} : personal;
 const count=plan?.planned_sessions||0,weekly=(plan?.weekly||[]).filter(r=>ids.some(id=>Number(id)===r.classId));
 const attendance=await attendanceFor(db,p,classes);
 const actual=attendance.filter(row=>!pause.isPausedOn(p,row.date)).length,remaining=Math.max(0,count-actual);
 const projected=plan?.inherited?inherited:project(start,count,weekly);
 const attended=new Set(attendance.map(r=>r.date+':'+r.class_id));
 const future=plan?.inherited?inherited.filter(r=>r.date>=today()&&!attended.has(r.date+':'+r.classId)):
   project(start>today()?start:today(),remaining,weekly,attended);
 const [bookings]=ids.length&&p.user_id?await db.query(`SELECT s.class_id,DATE_FORMAT(s.slot_date,'%Y-%m-%d') date,TIME_FORMAT(s.start_time,'%H:%i') start,TIME_FORMAT(s.end_time,'%H:%i') end
 FROM student_schedule_bookings b JOIN teacher_schedule_slots s ON s.id=b.slot_id
 WHERE b.student_id=? AND s.class_id IN (?) AND s.slot_date>=? ORDER BY s.slot_date,s.start_time LIMIT 520`,[p.user_id,ids,start||today()]):[[]];
 return {reservation:pause.reservation(p.reservation),billable_sessions:plan?.inherited?inherited.filter(slot=>Number(slot.classId)===Number(p.class_id)&&classes.some(c=>Number(c.id)===Number(p.class_id)&&c.class_kind!=='enrichment')).length:count,classes:classes.map(({class_term,...item})=>item),plan,attendance,bookings,actual,remaining,actual_days:new Set(attendance.map(r=>r.date)).size,projected_days:new Set(projected.map(r=>r.date)).size,projected,future,deadline:projected.at(-1)?.date||null,expected_end:count&&actual>=count?attendance[count-1]?.date:future.at(-1)?.date||null};
}
module.exports={ensureStudyPlans,classesFor,validatePlan,project,getPlan,savePlan,saveCount,details,revision,attendanceFor,overviewPlans};
