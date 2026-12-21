const test=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const express=require('express');
const jwt=require('jsonwebtoken');
const pool=require('../config/db');
const {authenticate}=require('../middleware/auth');
const {requireClassMember}=require('../middleware/classAccess');
const router=require('../routes/liveExamRoutes');

test('HTTP shared exam: independent concurrent submissions, image permissions, history',async t=>{
  process.env.JWT_SECRET='fixture-only-shared-exam';
  const sessions=new Map(), assets=new Map();
  const rows=a=>[a];
  const query=async(sql,p=[])=>{
    if(sql.startsWith('ALTER TABLE users ADD COLUMN teacher_deleted_at'))return rows([]);
    if(sql.startsWith('SELECT status FROM users'))return rows([{status:1}]);
    if(sql.startsWith('ALTER TABLE classes ADD COLUMN '))return rows([]);
    if(sql.startsWith('CREATE TABLE'))return rows([]);
    if(sql.startsWith('SELECT management_type,archived_at,branch FROM classes'))return rows([{management_type:'center'}]);
    if(sql.startsWith('SELECT id FROM class_members'))return rows(p[0]==='7'&&[1,2,3].includes(p[1])?[{id:p[1]}]:[]);
    if(sql.startsWith('SELECT cm.id FROM class_members'))return rows(p[0]==='7'&&p[1]===1?[{id:1}]:[]);
    if(sql.startsWith('SELECT id FROM classes'))return rows([{id:7}]);
    if(sql.startsWith('SELECT DISTINCT u.id,u.fullname'))return rows([{id:2,fullname:'An'},{id:3,fullname:'Bình'}]);
    if(sql.startsWith('INSERT INTO live_exam_sessions')){sessions.set(p[0],{id:p[0],started_at:p[2],data:p[3]});return rows([]);}
    if(sql.startsWith('UPDATE live_exam_sessions')){sessions.get(p[1]).data=p[0];return rows([]);}
    if(sql.startsWith('SELECT')&&sql.includes('FROM live_exam_sessions')){
      if(sql.includes('WHERE id='))return rows(sessions.has(p[0])?[{...sessions.get(p[0])}]:[]);
      const items=[...sessions.values()].reverse().filter(row=>{
        const data=JSON.parse(row.data);
        if(sql.includes('createRequestId'))return data.createRequestId===p[1]&&data.createdBy===p[2];
        if(sql.includes('reviewArchivedAt')&&data.reviewArchivedAt)return false;
        if(sql.includes('JSON_CONTAINS'))return data.phase!=='cancelled'&&data.attempts.some(a=>a.student.id===Number(p[1]));
        return true;
      });
      return rows(sql.includes(' AS title')?items.map(row=>{
        const {title,phase}=JSON.parse(row.data);
        return {id:row.id,title,phase};
      }):items);
    }
    if(sql.startsWith('SELECT COUNT(*) AS count FROM live_exam_assets'))return rows([{count:[...assets.values()].filter(a=>a.owner===p[1]).length}]);
    if(sql.startsWith('INSERT INTO live_exam_assets')){assets.set(p[0],{owner:p[2],shared:p[3],mime:p[4],content:p[5]});return rows([]);}
    if(sql.startsWith('SELECT id FROM live_exam_assets'))return rows(p[1].filter(id=>assets.get(id)?.shared===2).map(id=>({id})));
    if(sql.startsWith('SELECT id, owner_id, shared, mime, content FROM live_exam_assets'))return rows(p[1].flatMap(id=>{const asset=assets.get(id);return asset&&(asset.shared||asset.owner===p[2])?[{...asset,id,owner_id:asset.owner}]:[];}));
    if(sql.startsWith('SELECT mime,content FROM live_exam_assets')){const a=assets.get(p[0]);return rows(a&&(a.shared===1||(a.shared===0&&a.owner===p[2])||p[3]===1)?[a]:[]);}
    throw Error('Unexpected SQL '+sql);
  };
  // Simulate the real database transaction's mutually exclusive FOR UPDATE lock.
  let queue=Promise.resolve();
  t.mock.method(pool,'query',query);
  t.mock.method(pool,'getConnection',async()=>{
    let release;return {query,beginTransaction:async()=>{const before=queue;queue=new Promise(resolve=>{release=resolve;});await before;},commit:async()=>{},rollback:async()=>{release?.();},release:()=>{}};
  });
  const app=express();app.use(express.json());app.use('/api/classes/:id/live-exam',authenticate,requireClassMember('id'),router);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await pool.end();});
  const admin={id:9,role:'admin'},teacher={id:1,role:'teacher'},a={id:2,role:'student'},b={id:3,role:'student'},outsider={id:4,role:'student'};
  const url='http://127.0.0.1:'+server.address().port+'/api/classes/7/live-exam';
  async function request(path,user,body,status=200){
    const multipart=body instanceof FormData;
    const res=await fetch(url+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+jwt.sign(user,process.env.JWT_SECRET),...(!multipart?{'Content-Type':'application/json'}:{})},body:body?(multipart?body:JSON.stringify(body)):undefined});
    assert.equal(res.status,status,path);return res;
  }
  const json=async(...args)=>(await request(...args)).json();
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XHlsAAAAASUVORK5CYII=','base64');
  const image=()=>{const f=new FormData();f.append('file',new Blob([png],{type:'image/png'}),'fixture.png');return f;};
  const teacherImage=await json('/assets',teacher,image());
  const studentImage=await json('/assets',a,image());
  const secondImage=await json('/assets',a,image());
  const solutionImage=await json('/solution-assets',teacher,image());
  await request('/solution-assets',a,image(),403);
  await request('/assets/'+solutionImage.id,a,undefined,404);
  await request('/assets/export',a,{ids:[solutionImage.id]},404);
  const modelAnswer='Lời giải ban đầu\n\n'+String.fromCharCode(96).repeat(3)+'hg-image\n'+solutionImage.id+'\n'+String.fromCharCode(96).repeat(3);
  const zipResponse=await request('/assets/export',a,{ids:[studentImage.id,secondImage.id,studentImage.id]});
  const zip=await require('jszip').loadAsync(await zipResponse.arrayBuffer());
  assert.deepEqual(Object.keys(zip.files),['anh-01.png','anh-02.png']);
  assert.deepEqual(await zip.file('anh-01.png').async('nodebuffer'),png);
  await request('/assets/export',b,{ids:[teacherImage.id,studentImage.id]},404);
  await request('/assets/export',teacher,{ids:[studentImage.id,secondImage.id]});
  await request('/assets/export',outsider,{ids:[teacherImage.id]},403);
  await request('/assets/export',a,{ids:[]},400);

  await request('/assets/'+teacherImage.id,b);
  await request('/assets/'+studentImage.id,b,undefined,404);
  await request('/assets/'+studentImage.id,teacher);
  await request('/assets/'+studentImage.id,outsider,undefined,403);
  const fake=new FormData();fake.append('file',new Blob(['<svg/>'],{type:'image/svg+xml'}),'fake.svg');
  await request('/assets',a,fake,400);
  const {exam}=await json('/start',teacher,{title:'Đề chung',timing:'shared',totalSeconds:120,questions:[
    {kind:'choice',prompt:'2+2',options:['3','4'],correct:1,maxPoints:4,seconds:60},
    {kind:'essay',prompt:'Giải',maxPoints:6,seconds:60,solution:modelAnswer}
  ]});
  const q=exam.questions,action='/'+exam.id+'/action';
  assert.equal(q[1].solution,modelAnswer);
  const editedSolution='Lời giải đã sửa'+modelAnswer.slice('Lời giải ban đầu'.length);
  await request(action,a,{action:'updateSolution',questionId:q[1].id,solution:editedSolution},403);
  await json(action,teacher,{action:'updateSolution',questionId:q[1].id,solution:editedSolution});
  const archive='/history/'+exam.id+'/archive';
  await request(archive,admin,{},409);
  await request(archive,teacher,{},403);
  await request(archive,a,{},403);
  const answer='Bước 1\n$\\frac{1}{2}$\n\n```hg-image\n'+studentImage.id+'\n```\n\n```hg-image\n'+secondImage.id+'\n```';
  await Promise.all([
    json(action,a,{action:'saveDraft',updates:[{questionId:q[1].id,answer,version:2}]}),
    json(action,b,{action:'saveDraft',updates:[{questionId:q[0].id,answer:1,version:1}]})
  ]);
  const av=(await json('/',a)).exam,bv=(await json('/',b)).exam;
  assert.equal(av.drafts[q[1].id].answer,answer);
  assert.equal(bv.drafts[q[1].id],undefined);
  assert.equal(av.questions[0].correct,undefined);
  assert.equal(av.questions[1].solution,undefined);
  await Promise.all([
    json(action,a,{action:'submitAll',updates:[{questionId:q[0].id,answer:0,version:3}]}),
    json(action,b,{action:'submitAll',updates:[]})
  ]);
  await json(action,teacher,{action:'close'});
  const full=await json('/history/'+exam.id,teacher);
  assert.equal(full.attempts[0].answers[1].answer,answer);
  assert.equal(full.attempts[1].answers[0].score,4);
  await request('/history/'+exam.id,a,undefined,403);
  assert.equal((await json('/',a)).exam.review[1].answer,answer);
  assert.equal((await json('/',b)).exam.review[1].answer,null);
  await request(archive,admin,{},409);
  const gemini = require('../services/geminiService');
  t.mock.method(gemini,'askGemini',async({message,images})=>{
    assert.equal(JSON.parse(message).maxPoints,6);
    assert.match(JSON.parse(message).referenceSolution,/Lời giải đã sửa/);
    assert.equal(JSON.parse(message).solutionImageCount,1);
    assert.equal(JSON.parse(message).teacherRubric,'Chấm theo phương pháp');
    assert.deepEqual(images.map(image=>image.data),[png.toString('base64'),png.toString('base64'),png.toString('base64')]);
    return JSON.stringify({score:4,feedback:'Đúng phương pháp.'});
  });
  const aiRoute='/'+exam.id+'/essay-suggestion';
  const gradingInput={studentId:a.id,questionId:q[1].id,rubric:'Chấm theo phương pháp'};
  await request(aiRoute,a,gradingInput,403);
  assert.deepEqual(await json(aiRoute,teacher,gradingInput),{score:4,feedback:'Đúng phương pháp.'});
  assert.equal((await json('/history/'+exam.id,teacher)).attempts[0].answers[1].score,null);
  await json(action,teacher,{action:'grade',studentId:a.id,questionId:q[1].id,score:5,feedback:'Nhận xét đã duyệt.'});
  await json(action,teacher,{action:'publish'});
  await request(archive,teacher,{},403);
  await request('/history/not-this-exam/archive',admin,{},404);
  assert.equal((await json('/history',admin)).length,1);
  await json(archive,admin,{});
  await json(archive,admin,{});
  assert.equal((await json('/history',teacher)).length,0);
  await request('/history/'+exam.id,admin,undefined,404);
  assert.equal((await json('/',admin)).exam,null);
  const student=(await json('/',a)).exam;
  assert.equal(student.review[1].answer,answer);
  assert.equal(student.review[1].score,5);
  assert.equal(student.review[1].solution,undefined);
  assert.equal(student.review[1].feedback,'Nhận xét đã duyệt.');
  assert.equal(student.ranking.length,2);

  const input={title:'Đề riêng',studentIds:[a.id],questions:[
    {kind:'choice',prompt:'3+3',options:['5','6'],correct:1,maxPoints:10,seconds:60}
  ]};
  const first=(await json('/start',teacher,input)).exam;
  const requestId=require('node:crypto').randomUUID();
  const second=(await json('/start',teacher,{...input,requestId,title:'Đề song song',studentIds:[b.id]})).exam;
  assert.equal((await json('/start',teacher,{...input,requestId,title:'Đề song song',studentIds:[b.id]})).exam.id,second.id);
  assert.notEqual(first.id,second.id);
  assert.ok(!(await json('/',a)).exams.some(item=>item.id===second.id));
  const denied=await json('/?examId='+second.id,a);
  assert.notEqual(denied.exam?.id,second.id);
  await request('/'+second.id+'/action',a,{action:'startAttempt'},403);
  await request('/'+second.id+'/action',teacher,{action:'grantStudents',studentIds:[outsider.id]},400);
  await json('/'+second.id+'/action',teacher,{action:'grantStudents',studentIds:[a.id]});
  await json('/'+second.id+'/action',teacher,{action:'grantStudents',studentIds:[a.id]});
  const menu=await json('/?examId='+second.id,a);
  assert.equal(menu.exam.id,second.id);
  assert.ok(menu.exams.some(item=>item.id===first.id));
  assert.equal(menu.exam.waitingToStart,true);
  assert.equal(menu.exam.question,null);
  const started=(await json('/'+second.id+'/action',a,{action:'startAttempt'})).exam;
  assert.equal(started.question.prompt,'3+3');
  assert.equal(started.question.correct,undefined);
  assert.equal((await json('/'+second.id+'/action',a,{action:'startAttempt'})).exam.deadline,started.deadline);
  assert.equal((await json('/?examId='+first.id,a)).exam.waitingToStart,true);

  const workbook = new (require('exceljs').Workbook)();
  workbook.addWorksheet('Sheet1').getCell('A1').value = 5;
  const workbookFile = new FormData();
  workbookFile.append('file', new Blob([await workbook.xlsx.writeBuffer()]), 'test.xlsx');
  await request('/workbook/import', a, workbookFile, 403);
  const template = await json('/workbook/import', teacher, workbookFile);
  const excel=(await json('/start',teacher,{title:'Excel trực tuyến',questions:[
    {kind:'essay',prompt:'Tính tổng',workbook:template,maxPoints:10,seconds:60},
  ]})).exam;
  const link='/'+excel.id+'/action';
  await Promise.all([json(link,a,{action:'startAttempt'}),json(link,b,{action:'startAttempt'})]);
  const edits=[{B1:'=A1*2'}], questionId=excel.questions[0].id;
  await json(link,a,{action:'submit',questionId,answer:edits});
  await json(link,b,{action:'saveDraft',updates:[{questionId,version:1,answer:[{B1:'=SUM(A1,2)'}]}]});
  const row=sessions.get(excel.id), saved=JSON.parse(row.data);
  saved.attempts[1].deadline=Date.now()-1;
  row.data=JSON.stringify(saved);
  const viewed=(await json('/?examId='+excel.id,teacher)).exam;
  assert.deepEqual(viewed.attempts.map(person=>person.submitMethod),['manual','timeout']);
  assert.deepEqual(viewed.attempts.map(person=>person.answers[0].answer),[edits,[{B1:'=SUM(A1,2)'}]]);
  assert.equal(JSON.parse(row.data).attempts[1].submitMethod,'timeout');

});
