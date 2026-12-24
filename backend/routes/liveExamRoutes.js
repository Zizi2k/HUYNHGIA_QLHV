const express = require('express');
const {randomUUID}=require('node:crypto');
const pool = require('../config/db');
const { canManageClass } = require('../middleware/classAccess');
const exam = require('../services/liveExam');
const { parseLiveDocx, sampleLiveDocx, DOCX_IMAGE_LIMIT, DOCX_UPLOAD_MB, DOCX_UPLOAD_BYTES } = require('../utils/liveExamDocx');
const upload = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const docxUpload = require('multer')({ limits: { fileSize: DOCX_UPLOAD_BYTES, files: 1, fields: 0 } });
const managerAssetLimit = DOCX_IMAGE_LIMIT * 6;
const router = express.Router();
let schema;
function ensureSchema() {
  if (!schema) schema = (async()=>{await pool.query(`CREATE TABLE IF NOT EXISTS live_exam_sessions (
    id VARCHAR(36) PRIMARY KEY, class_id INT NOT NULL, started_at BIGINT NOT NULL, data JSON NOT NULL,
    INDEX (class_id, started_at), FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);
  await pool.query(`CREATE TABLE IF NOT EXISTS live_exam_assets (
    id CHAR(36) PRIMARY KEY, class_id INT NOT NULL, owner_id INT NOT NULL,
    shared BOOLEAN NOT NULL DEFAULT FALSE, mime VARCHAR(20) NOT NULL, content MEDIUMBLOB NOT NULL,
    INDEX (class_id,owner_id), FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`);})().catch(error => { schema = null; throw error; });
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
const imageUpload=require('multer')({storage:require('multer').memoryStorage(),limits:{fileSize:1024*1024,files:1}});
function imageMime(b){
  if(b?.length>12&&b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(b?.length>12&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(b?.length>12&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'image/webp';
  return null;
}
router.post(['/assets','/solution-assets'],(req,res,next)=>imageUpload.single('file')(req,res,error=>{
  if(error)return res.status(400).json({message:'Ảnh tối đa 1 MB.'});next();
}),wrap(async(req,res,manage)=>{
  const solution = req.path.replace(/\/$/, '').toLowerCase() === '/solution-assets';
  if (solution) teacher(manage);
  if(!manage&&req.user.role!=='student')return res.status(403).json({message:'Không có quyền tải ảnh.'});
  const mime=imageMime(req.file?.buffer);
  if(!mime)return res.status(400).json({message:'Chỉ hỗ trợ PNG, JPEG và WebP.'});
  const [[quota]]=await pool.query('SELECT COUNT(*) AS count FROM live_exam_assets WHERE class_id=? AND owner_id=?',[req.classId,req.user.id]);
  if(Number(quota.count)>=(manage ? managerAssetLimit : 300))return res.status(409).json({message:'Đã đạt giới hạn ảnh của lớp.'});
  const id=randomUUID();
  // Visibility: 0 = student-owned, 1 = class-shared, 2 = staff-only solution.
  await pool.query('INSERT INTO live_exam_assets(id,class_id,owner_id,shared,mime,content) VALUES(?,?,?,?,?,?)',[id,req.classId,req.user.id,solution ? 2 : Number(manage),mime,req.file.buffer]);
  res.json({id});
}));
router.post('/assets/export',wrap(async(req,res,manage)=>{
  const ids=req.body?.ids;
  if(!Array.isArray(ids)||!ids.length||ids.length>30||ids.some(id=>typeof id!=='string'||!/^[-0-9a-f]{36}$/i.test(id)))return res.status(400).json({message:'Chọn từ 1 đến 30 ảnh hợp lệ.'});
  const zip=new (require('jszip'))();
  const unique=[...new Set(ids)];
  for(let i=0;i<unique.length;i++){
    const [[row]]=await pool.query('SELECT mime,content FROM live_exam_assets WHERE id=? AND class_id=? AND (shared=1 OR (shared=0 AND owner_id=?) OR ?=1)',[unique[i],req.classId,req.user.id,manage?1:0]);
    if(!row)return res.status(404).json({message:'Không tìm thấy ảnh hoặc không có quyền xem.'});
    const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[row.mime];
    if(!extension)return res.status(400).json({message:'Định dạng ảnh không hợp lệ.'});
    zip.file('anh-'+String(i+1).padStart(2,'0')+'.'+extension,row.content);
  }
  res.type('application/zip').attachment('hinh-anh-tu-luan.zip').send(await zip.generateAsync({type:'nodebuffer'}));
}));
router.get('/assets/:id',wrap(async(req,res,manage)=>{
  const [[row]]=await pool.query('SELECT mime,content FROM live_exam_assets WHERE id=? AND class_id=? AND (shared=1 OR (shared=0 AND owner_id=?) OR ?=1)',[req.params.id,req.classId,req.user.id,manage?1:0]);
  if(!row)return res.status(404).json({message:'Không tìm thấy ảnh.'});
  res.set('X-Content-Type-Options','nosniff').type(row.mime).send(row.content);
}));
router.post('/workbook/import',(req,res,next)=>upload.single('file')(req,res,error=>{
  if(error)return res.status(400).json({message:'Chọn một tệp XLSX tối đa 5 MB.'});
  next();
}),wrap(async(req,res,manage)=>{
  teacher(manage);
  if (!req.file?.originalname.toLowerCase().endsWith('.xlsx')) return res.status(400).json({message:'Chọn tệp XLSX.'});
  try {
    res.json(await require('../utils/liveExamWorkbook').importWorkbook(req.file.buffer));
  } catch (error) {
    res.status(400).json({message:error.status ? error.message : 'Không đọc được bảng tính XLSX.'});
  }
}));
router.get('/template',wrap(async (req,res,manage)=>{
  teacher(manage);
  res.type('application/vnd.openxmlformats-officedocument.wordprocessingml.document').attachment('Mau_de_kiem_tra.docx').send(await sampleLiveDocx());
}));
router.post('/import',(req,res,next)=>docxUpload.single('file')(req,res,error=>{
  if(error)return res.status(400).json({message:`File DOCX không hợp lệ hoặc vượt ${DOCX_UPLOAD_MB} MB.`});
  next();
}),wrap(async (req,res,manage)=>{
  teacher(manage);
  if (!req.file?.originalname.toLowerCase().endsWith('.docx')) return res.status(400).json({message:'Chọn file DOCX.'});
  try {
    res.json(await parseLiveDocx(req.file.buffer,{storeImages:async buffers=>{
      const images=buffers.map(buffer=>({buffer,mime:imageMime(buffer)}));
      if(images.some(x=>!x.mime))throw Error('Ảnh Word chỉ hỗ trợ PNG, JPEG hoặc WebP.');
      const conn=await pool.getConnection();
      try{
        await conn.beginTransaction();
        await conn.query('SELECT id FROM classes WHERE id=? FOR UPDATE',[req.classId]);
        const [[quota]]=await conn.query('SELECT COUNT(*) AS count FROM live_exam_assets WHERE class_id=? AND owner_id=?',[req.classId,req.user.id]);
        if(Number(quota.count)+images.length>managerAssetLimit)throw Error('Đã đạt giới hạn ảnh của lớp.');
        const ids=[];
        const batches = [];
        let batch = [], batchBytes = 0;
        for (const {buffer, mime} of images) {
          if (batchBytes + buffer.length > 2 * 1024 * 1024 || batch.length >= 50) {
            batches.push(batch);
            batch = [];
            batchBytes = 0;
          }
          const id = randomUUID();
          ids.push(id);
          batch.push([id, req.classId, req.user.id, true, mime, buffer]);
          batchBytes += buffer.length;
        }
        if (batch.length) batches.push(batch);
        for (const values of batches) {
          await conn.query('INSERT INTO live_exam_assets(id,class_id,owner_id,shared,mime,content) VALUES ?', [values]);
        }
        await conn.commit();return ids;
      }finally{await conn.rollback();conn.release();}
    }}));
  }
  catch(err){ res.status(400).json({message:err.message}); }
}));
async function persistExpired(data,classId,now) {
  if(data && ((data.phase==='scheduled' && now>=data.startedAt) ||
      (data.phase==='open' && data.attempts.some(a=>a.deadline!=null&&a.deadline<=now)))){
    const conn=await pool.getConnection();
    try{
      await conn.beginTransaction();
      const [[row]]=await conn.query('SELECT data FROM live_exam_sessions WHERE id=? AND class_id=? FOR UPDATE',[data.id,classId]);
      if(row){
        data=parse(row.data);
        exam.refresh(data,now);
        if(data.phase==='open')data.attempts.forEach(attempt=>exam.expire(data,attempt,now));
        await conn.query('UPDATE live_exam_sessions SET data=? WHERE id=?',[JSON.stringify(data),data.id]);
      }
      await conn.commit();
    }finally{await conn.rollback();conn.release();}
  }
  return data;
}
router.get('/history',wrap(async(req,res,manage)=>{
  teacher(manage);
  const [rows]=await pool.query("SELECT id,started_at,data FROM live_exam_sessions WHERE class_id=? AND JSON_EXTRACT(data,'$.reviewArchivedAt') IS NULL ORDER BY started_at DESC LIMIT 30",[req.classId]);
  res.json(rows.map(r=>{const data=parse(r.data);return {id:r.id,title:data.title,startedAt:data.startedAt ?? r.started_at,phase:data.phase,ranking:data.ranking};}));
}));
router.get('/history/:examId',wrap(async(req,res,manage)=>{
  teacher(manage);
  const [[row]]=await pool.query('SELECT data FROM live_exam_sessions WHERE id=? AND class_id=?',[req.params.examId,req.classId]);
  if(!row||parse(row.data).reviewArchivedAt)return res.status(404).json({message:'Không tìm thấy đề.'});
  const now=Date.now();
  res.json(exam.view(await persistExpired(parse(row.data),req.classId,now),req.user,true,now));
}));
// Hide completed reviews without deleting submissions, grades, or student access.
router.post('/history/:examId/archive',wrap(async(req,res,manage)=>{
  teacher(manage);
  if(req.user.role!=='admin')return res.status(403).json({message:'Chỉ admin được xóa mục lịch sử.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[row]]=await conn.query('SELECT data FROM live_exam_sessions WHERE id=? AND class_id=? FOR UPDATE',[req.params.examId,req.classId]);
    if(!row)return res.status(404).json({message:'Không tìm thấy đề.'});
    const data=parse(row.data);
    if(!['published','cancelled'].includes(data.phase))return res.status(409).json({message:'Chỉ xóa mục đề đã công bố điểm hoặc đã hủy.'});
    if(!data.reviewArchivedAt){
      data.reviewArchivedAt=Date.now();
      await conn.query('UPDATE live_exam_sessions SET data=? WHERE id=?',[JSON.stringify(data),data.id]);
    }
    await conn.commit();
    res.json({id:data.id,archived:true});
  }finally{await conn.rollback();conn.release();}
}));
async function classStudents(db, classId) {
  const [rows] = await db.query(
    `SELECT DISTINCT u.id,u.fullname FROM class_members cm JOIN users u ON u.id=cm.user_id
     WHERE cm.class_id=? AND u.role='student' AND u.status=1 ORDER BY u.fullname,u.id`, [classId],
  );
  return rows;
}

router.get('/students', wrap(async (req, res, manage) => {
  teacher(manage);
  res.json(await classStudents(pool, req.classId));
}));

async function availableExams(classId, user, manage) {
  if (!manage && user.role !== 'student') return [];
  const permission = manage
    ? "JSON_EXTRACT(data,'$.reviewArchivedAt') IS NULL"
    : "JSON_CONTAINS(JSON_EXTRACT(data,'$.attempts[*].student.id'), ?) AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.phase')) <> 'cancelled'";
  const [rows] = await pool.query(
    `SELECT id, JSON_UNQUOTE(JSON_EXTRACT(data,'$.title')) AS title,
       JSON_UNQUOTE(JSON_EXTRACT(data,'$.phase')) AS phase
     FROM live_exam_sessions WHERE class_id=? AND ${permission}
     ORDER BY (JSON_UNQUOTE(JSON_EXTRACT(data,'$.phase')) IN ('scheduled','open','grading')) DESC, started_at DESC, id DESC LIMIT 100`,
    manage ? [classId] : [classId, JSON.stringify(Number(user.id))],
  );
  return rows;
}

router.get('/',wrap(async(req,res,manage)=>{
  const exams = await availableExams(req.classId, req.user, manage);
  const requested = req.query.examId;
  const selected = exams.find((item) => item.id === requested) || exams[0];
  const [rows] = selected ? await pool.query(
    'SELECT id,data FROM live_exam_sessions WHERE id=? AND class_id=?', [selected.id, req.classId],
  ) : [[]];
  let data=rows.length?parse(rows[0].data):null;
  const now=Date.now();
  data=await persistExpired(data,req.classId,now);
  const current = exam.view(data, req.user, manage, now);
  res.json({ manage, exam: current, exams: exams.map(item => current?.id === item.id ? { ...item, phase: current.phase } : item), serverNow: now });
}));
async function validateSolutionImages(conn, classId, questions) {
  const ids = [...new Set(questions.flatMap(q => exam.solutionImageIds(q.solution || '')))];
  if (!ids.length) return;
  const [rows] = await conn.query(
    'SELECT id FROM live_exam_assets WHERE class_id=? AND shared=2 AND id IN (?)',
    [classId, ids],
  );
  if (rows.length !== ids.length) throw Object.assign(new Error('Hãy tải ảnh bằng nút chèn ảnh trong phần lời giải mẫu.'), {status:400});
}
router.post('/start',wrap(async(req,res,manage)=>{
  teacher(manage);
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    await conn.query('SELECT id FROM classes WHERE id=? FOR UPDATE',[req.classId]);
    const requestId = req.body?.requestId;
    if (typeof requestId === 'string' && /^[0-9a-f-]{36}$/i.test(requestId)) {
      const [[previous]] = await conn.query(
        `SELECT data FROM live_exam_sessions WHERE class_id=?
         AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.createRequestId'))=?
         AND JSON_EXTRACT(data,'$.createdBy')=? LIMIT 1`, [req.classId, requestId, req.user.id],
      );
      if (previous) return res.json({ manage, exam: exam.view(parse(previous.data), req.user, true), serverNow: Date.now() });
    }
    const students = await classStudents(conn, req.classId);
    const data = exam.createExam({ ...req.body, entryRequired: true }, students);
    await validateSolutionImages(conn, req.classId, data.questions);
    data.createdBy = Number(req.user.id);
    if (typeof requestId === 'string' && /^[0-9a-f-]{36}$/i.test(requestId)) data.createRequestId = requestId;
    await conn.query('INSERT INTO live_exam_sessions (id,class_id,started_at,data) VALUES (?,?,?,?)',[data.id,req.classId,Date.now(),JSON.stringify(data)]);
    await conn.commit();
    res.json({manage,exam:data,serverNow:Date.now()});
  }finally{await conn.rollback();conn.release();}
}));
router.post('/:examId/copy', wrap(async (req, res, manage) => {
  teacher(manage);
  const sourceClassId = Number(req.classId);
  const targetClassId = req.body?.targetClassId;
  const requestId = req.body?.requestId;
  if (!Number.isSafeInteger(targetClassId) || targetClassId < 1 ||
      typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(requestId)) {
    return res.status(400).json({ message: 'Thông tin sao chép đề không hợp lệ.' });
  }
  if (!(await canManageClass(req.user, String(targetClassId)))) {
    return res.status(403).json({ message: 'Bạn không quản lý lớp nhận đề.' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM classes WHERE id=? FOR UPDATE', [targetClassId]);
    const [[previous]] = await conn.query(
      `SELECT id FROM live_exam_sessions WHERE class_id=?
       AND JSON_UNQUOTE(JSON_EXTRACT(data,'$.createRequestId'))=?
       AND JSON_EXTRACT(data,'$.createdBy')=? LIMIT 1`,
      [targetClassId, requestId, req.user.id],
    );
    if (previous) return res.json({ id: previous.id });
    const [[row]] = await conn.query('SELECT data FROM live_exam_sessions WHERE id=? AND class_id=?', [req.params.examId, sourceClassId]);
    if (!row) return res.status(404).json({ message: 'Không tìm thấy đề gốc.' });
    const original = parse(row.data);
    if (sourceClassId === targetClassId && !['grading', 'published'].includes(original.phase)) {
      return res.status(409).json({ message: 'Chỉ mở lượt làm lại khi đề gốc đã kết thúc.' });
    }
    const { copyExam } = require('../services/liveExamCopy');
    const now = Date.now();
    const fresh = await copyExam(conn, original, sourceClassId, targetClassId, await classStudents(conn, targetClassId), req.user.id, now);
    fresh.createRequestId = requestId;
    await conn.query('INSERT INTO live_exam_sessions (id,class_id,started_at,data) VALUES (?,?,?,?)',
      [fresh.id, targetClassId, now, JSON.stringify(fresh)]);
    await conn.commit();
    res.status(201).json({ id: fresh.id });
  } finally {
    await conn.rollback();
    conn.release();
  }
}));
router.post('/:examId/essay-suggestion',wrap(async(req,res,manage)=>{
  teacher(manage);
  const { studentId, questionId, rubric = '' } = req.body || {};
  if (!Number.isSafeInteger(studentId) || typeof questionId !== 'string' ||
      typeof rubric !== 'string' || rubric.length > 3000) {
    return res.status(400).json({message:'Thông tin chấm tự luận không hợp lệ.'});
  }
  const [[row]] = await pool.query(
    'SELECT data FROM live_exam_sessions WHERE id=? AND class_id=?',
    [req.params.examId, req.classId],
  );
  if (!row) return res.status(404).json({message:'Không tìm thấy đề.'});
  const data = parse(row.data);
  if (!['open','grading'].includes(data.phase)) {
    return res.status(409).json({message:'Đề hiện không ở trạng thái chấm điểm.'});
  }
  const index = data.questions.findIndex(question => question.id === questionId);
  const question = data.questions[index];
  const record = data.attempts.find(attempt => attempt.student.id === studentId)?.answers[index];
  if (question?.kind !== 'essay' || record?.answer == null) {
    return res.status(404).json({message:'Không tìm thấy câu tự luận đã nộp.'});
  }
  const { suggestEssayGrade } = require('../services/liveExamAiGrade');
  res.json(await suggestEssayGrade(pool, req.classId, studentId, question, record.answer, rubric.trim()));
}));
router.post('/:examId/action',wrap(async(req,res,manage)=>{
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[row]]=await conn.query('SELECT data FROM live_exam_sessions WHERE id=? AND class_id=? FOR UPDATE',[req.params.examId,req.classId]);
    if(!row)return res.status(404).json({message:'Không tìm thấy đề.'});
    const data=parse(row.data), body=req.body;
    if(!['submit','saveDraft','submitAll','startAttempt'].includes(body.action))exam.refresh(data);
    if(['submit','saveDraft','submitAll','startAttempt'].includes(body.action)){
      if(req.user.role!=='student')return res.status(403).json({message:'Chỉ học viên được nộp.'});
      if(body.action==='startAttempt')exam.startAttempt(data,req.user.id);
      else if(body.action==='saveDraft')exam.saveDraft(data,req.user.id,body.updates);
      else if(body.action==='submitAll')exam.submitAll(data,req.user.id,body.updates);
      else exam.submit(data,req.user.id,body.questionId,body.answer);
    }else{
      teacher(manage);
      if(body.action==='grantStudents'){
        if (!Array.isArray(body.studentIds)) return res.status(400).json({message:'Danh sách học viên không hợp lệ.'});
        exam.grantStudents(data,exam.selectStudents(await classStudents(conn,req.classId),body.studentIds));
      }
      else if(body.action==='reschedule')exam.reschedule(data,body.scheduledAt);
      else if(body.action==='cancelSchedule')exam.cancelSchedule(data);
      else if(body.action==='appendEssays'){
        const previousCount = data.questions.length;
        exam.appendEssays(data,body);
        await validateSolutionImages(conn, req.classId, data.questions.slice(previousCount));
      }
      else if(body.action==='updateSolution'){
        const question = exam.updateSolution(data, body.questionId, body.solution);
        await validateSolutionImages(conn, req.classId, [question]);
      }
      else if(body.action==='close')exam.close(data);
      else if(body.action==='grade')exam.grade(data,body.studentId,body.questionId,body.score,body.feedback);
      else if(body.action==='publish')exam.publish(data);
      else return res.status(400).json({message:'Thao tác không hợp lệ.'});
    }
    const now=Date.now();
    const current=exam.view(data,req.user,manage,now);
    await conn.query('UPDATE live_exam_sessions SET data=? WHERE id=?',[JSON.stringify(data),data.id]);
    await conn.commit();
    res.json({manage,exam:current,serverNow:now});
  }finally{await conn.rollback();conn.release();}
}));
async function submitExpiredAttempts(now = Date.now()) {
  await ensureSchema();
  const [rows] = await pool.query(
    `SELECT id,class_id,data FROM live_exam_sessions
     WHERE JSON_UNQUOTE(JSON_EXTRACT(data,'$.phase')) IN ('scheduled','open')
       AND (
         (JSON_UNQUOTE(JSON_EXTRACT(data,'$.phase'))='scheduled'
           AND CAST(JSON_UNQUOTE(JSON_EXTRACT(data,'$.startedAt')) AS UNSIGNED)<=?)
         OR EXISTS (
           SELECT 1 FROM JSON_TABLE(data, '$.attempts[*]'
             COLUMNS (deadline BIGINT PATH '$.deadline' NULL ON EMPTY)) AS attempts
           WHERE attempts.deadline<=?
         )
       )
     ORDER BY started_at,id LIMIT 30`, [now, now],
  );
  for (const row of rows) await persistExpired(parse(row.data),row.class_id,now);
}
router.submitExpiredAttempts = submitExpiredAttempts;
module.exports=router;
