const pool = require('../config/db');
const { dateKey, today } = require('./classTerm');
const dayMs=86400000;
let schema;
function ensureReservation(){
  if(!schema)schema=(async()=>{
    for(const key of ['reservation','reservation_history']){
      try{await pool.query('ALTER TABLE tuition_profiles ADD COLUMN '+key+' JSON NULL');}
      catch(error){if(error.code!=='ER_DUP_FIELDNAME')throw error;}
    }
  })().catch(error=>{schema=null;throw error;});
  return schema;
}
function reservation(value){return typeof value==='string'?JSON.parse(value):value;}
function calculateReservation(profile, resume, now=today()) {
  const fail=message=>{throw Object.assign(new Error(message),{status:409});};
  const current=reservation(profile.reservation);
  const end=dateKey(profile.end_date);
  if(resume){
    if(!current)fail('Học viên hiện không bảo lưu.');
    const extended=dateKey(new Date(Date.parse(now)+(current.remaining_days-1)*dayMs));
    return {endDate:extended,reservation:null,history:[...(reservation(profile.reservation_history)||[]),{from:current.paused_at,to:now}]};
  }
  if(current)fail('Học viên đang bảo lưu.');
  if(!end||end<now||dateKey(profile.start_date)>now)fail('Chỉ bảo lưu khóa đang học và có ngày kết thúc.');
  return {endDate:end,history:reservation(profile.reservation_history)||[],reservation:{paused_at:now,remaining_days:Math.round((Date.parse(end)-Date.parse(now))/dayMs)+1}};
}
function isPausedOn(profile,date){
  const active=reservation(profile.reservation);
  return Boolean(active&&date>=active.paused_at)||
    (reservation(profile.reservation_history)||[]).some(period=>date>=period.from&&date<period.to);
}
module.exports={ensureReservation,reservation,calculateReservation,isPausedOn};
