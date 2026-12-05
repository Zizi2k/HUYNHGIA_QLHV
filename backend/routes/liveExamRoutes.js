const express = require('express');
const pool = require('../config/db');
const { canManageClass } = require('../middleware/classAccess');
const exam = require('../services/liveExam');
const { parseLiveDocx, sampleLiveDocx } = require('../utils/liveExamDocx');
const upload = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const router = express.Router();
let schema;
function ensureSchema() {
  if (!schema) schema = pool.query(`CREATE TABLE IF NOT EXISTS live_exam_sessions (
    id VARCHAR(36) PRIMARY KEY, class_id INT NOT NULL, started_at BIGINT NOT NULL, data JSON NOT NULL,
    INDEX (class_id, started_at), FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`).catch(error => { schema = null; throw error; });
  return schema;
}
const parse = v => typeof v === 'string' ? JSON.parse(v) : v;
function wrap(handler) {
  return async (req,res) => {
    res.set('Cache-Control','no-store');
    try {
      await ensureSchema();
      await handler(req,res,await canManageClass(req.user,req.classId));
    } catch (err) {
      if (!err.status) console.error('Live exam:',err.message);
      res.status(err.status || 500).json({message:err.status?err.message:'Không thể xử lý đề kiểm tra.'});
    }
  };
}
function teacher(manage) { if (!manage) throw Object.assign(new Error('Chỉ giáo viên quản lý lớp.'),{status:403}); }
router.get('/template',wrap(async (req,res,manage)=>{
  teacher(manage);
  res.type('application/vnd.openxmlformats-officedocument.wordprocessingml.document').attachment('Mau_de_kiem_tra.docx').send(await sampleLiveDocx());
}));
router.post('/import',(req,res,next)=>upload.single('file')(req,res,error=>{
  if(error)return res.status(400).json({message:'File DOCX không hợp lệ hoặc vượt 5 MB.'});
  next();
}),wrap(async (req,res,manage)=>{
  teacher(manage);
  if (!req.file?.originalname.toLowerCase().endsWith('.docx')) return res.status(400).json({message:'Chọn file DOCX.'});
  try { res.json(await parseLiveDocx(req.file.buffer)); }
  catch(err){ res.status(400).json({message:err.message}); }
}));
router.get('/history',wrap(async(req,res,manage)=>{
  teacher(manage);
  const [rows]=await pool.query('SELECT id,started_at,data FROM live_exam_sessions WHERE class_id=? ORDER BY started_at DESC LIMIT 30',[req.classId]);
  res.json(rows.map(r=>{const data=parse(r.data);return {id:r.id,title:data.title,startedAt:data.startedAt ?? r.started_at,phase:data.phase,ranking:data.ranking};}));
}));
router.get('/',wrap(async(req,res,manage)=>{
  const [rows]=await pool.query('SELECT data FROM live_exam_sessions WHERE class_id=? ORDER BY started_at DESC LIMIT 1',[req.classId]);
  res.json({manage,exam:exam.view(rows.length?parse(rows[0].data):null,req.user,manage),serverNow:Date.now()});
}));
router.post('/start',wrap(async(req,res,manage)=>{
  teacher(manage);
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    await conn.query('SELECT id FROM classes WHERE id=? FOR UPDATE',[req.classId]);
    const [rows]=await conn.query('SELECT data FROM live_exam_sessions WHERE class_id=? ORDER BY started_at DESC LIMIT 1 FOR UPDATE',[req.classId]);
    if(rows.length && !['published','cancelled'].includes(parse(rows[0].data).phase)) return res.status(409).json({message:'Hãy kết thúc và công bố đề trước.'});
    const [students]=await conn.query("SELECT u.id,u.fullname FROM class_members cm JOIN users u ON u.id=cm.user_id WHERE cm.class_id=? AND u.role='student' AND u.status=1",[req.classId]);
    const data=exam.createExam(req.body,students);
    await conn.query('INSERT INTO live_exam_sessions (id,class_id,started_at,data) VALUES (?,?,?,?)',[data.id,req.classId,Date.now(),JSON.stringify(data)]);
    await conn.commit();
    res.json({manage,exam:data,serverNow:Date.now()});
  }finally{await conn.rollback();conn.release();}
}));
router.post('/:examId/action',wrap(async(req,res,manage)=>{
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[row]]=await conn.query('SELECT data FROM live_exam_sessions WHERE id=? AND class_id=? FOR UPDATE',[req.params.examId,req.classId]);
    if(!row)return res.status(404).json({message:'Không tìm thấy đề.'});
    const data=parse(row.data), body=req.body;
    if(body.action==='submit'){
      if(req.user.role!=='student')return res.status(403).json({message:'Chỉ học viên được nộp.'});
      exam.submit(data,req.user.id,body.questionId,body.answer);
    }else{
      teacher(manage);
      if(body.action==='reschedule')exam.reschedule(data,body.scheduledAt);
      else if(body.action==='cancelSchedule')exam.cancelSchedule(data);
      else if(body.action==='appendEssays')exam.appendEssays(data,body);
      else if(body.action==='close')exam.close(data);
      else if(body.action==='grade')exam.grade(data,body.studentId,body.questionId,body.score);
      else if(body.action==='publish')exam.publish(data);
      else return res.status(400).json({message:'Thao tác không hợp lệ.'});
    }
    await conn.query('UPDATE live_exam_sessions SET data=? WHERE id=?',[JSON.stringify(data),data.id]);
    await conn.commit();
    res.json({manage,exam:exam.view(data,req.user,manage),serverNow:Date.now()});
  }finally{await conn.rollback();conn.release();}
}));
module.exports=router;
