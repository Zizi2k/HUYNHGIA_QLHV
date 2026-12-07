const pool=require('../config/db');
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
let schema;
function ensureShifts(){
 if(!schema)schema=pool.query(`CREATE TABLE IF NOT EXISTS study_shifts (
 code VARCHAR(30) PRIMARY KEY, name VARCHAR(100) NOT NULL, start_time TIME NOT NULL,end_time TIME NOT NULL,
 periods INT NOT NULL, active TINYINT(1) NOT NULL DEFAULT 1
 ) ENGINE=InnoDB`).catch(e=>{schema=null;throw e;});
 return schema;
}
function validateShift(body){
 const code=String(body.code||'').trim().toUpperCase(),name=String(body.name||'').trim(),start=body.start,end=body.end,periods=Number(body.periods);
 const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 if(!/^[A-Z0-9_-]{1,30}$/.test(code)||!name||name.length>100||!time(start)||!time(end)||end<=start||!Number.isInteger(periods)||periods<1||periods>12)fail('Kiểm tra mã ca, tên, giờ bắt đầu/kết thúc và số tiết.');
 return {code,name,start,end,periods,active:body.active===false?0:1};
}
async function listShifts(db=pool,includeInactive=false){
 const [rows]=await db.query(`SELECT code,name,TIME_FORMAT(start_time,'%H:%i') start,TIME_FORMAT(end_time,'%H:%i') end,periods,active FROM study_shifts ${includeInactive?'':'WHERE active=1'} ORDER BY start_time,code`);
 return rows;
}
function resolveWeekly(selection,shifts,classes){
 if(!Array.isArray(selection)||selection.length>28)fail('Lịch tuần không hợp lệ.');
 const map=new Map(shifts.filter(s=>s.active).map(s=>[s.code,s]));
 const ids=new Set(classes.map(c=>Number(c.id)));
 return selection.map(r=>{
  const s=map.get(String(r.shiftCode||'').trim().toUpperCase());
  if(!s||!ids.has(Number(r.classId)))fail('Ca học không tồn tại, đã tắt hoặc lớp không hợp lệ.');
  return {classId:Number(r.classId),day:Number(r.day),start:s.start,end:s.end,periods:Number(s.periods),shiftCode:s.code,shiftName:s.name};
 });
}
function importWeekly(row,classId){
 return Array.from({length:7},(_,day)=>({day,classId,shiftCode:String(row['shift_'+day]||'').trim()})).filter(r=>r.shiftCode);
}
module.exports={ensureShifts,validateShift,listShifts,resolveWeekly,importWeekly};
