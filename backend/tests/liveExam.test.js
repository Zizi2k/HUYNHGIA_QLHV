const test = require('node:test');
const assert = require('node:assert/strict');
const { createExam, submit, close, grade, publish, view } = require('../services/liveExam');
const { sampleLiveDocx, parseLiveDocx } = require('../utils/liveExamDocx');
const students = [{id:1,fullname:'An'},{id:2,fullname:'Bình'}];
function makeExam(){
 return createExam({title:'Toán',questions:[
   {kind:'choice',prompt:'2+2?',options:['3','4'],correct:1,maxPoints:4,seconds:10},
   {kind:'essay',prompt:'Giải thích',maxPoints:6,seconds:20}
 ]},students,1000);
}
test('mixed exam scores per question, ranks and prevents disclosure before publication',()=>{
 const exam=makeExam(),[choice,essay]=exam.questions;
 const studentView=view(exam,{id:1},false,1000);
 assert.equal(studentView.question.correct,undefined);
 assert.equal(studentView.deadline,11000);
 submit(exam,1,choice.id,1,2000);
 assert.equal(view(exam,{id:1},false,2100).deadline,22000);
 submit(exam,1,choice.id,1,3000);
 assert.equal(exam.attempts[0].index,1);
 submit(exam,1,essay.id,'Bài giải',5000);
 submit(exam,2,choice.id,0,8000);
 close(exam,9000);
 assert.throws(()=>publish(exam),/chấm hết/);
 grade(exam,1,essay.id,5);
 publish(exam);
 assert.deepEqual(exam.ranking.map(x=>[x.name,x.total,x.rank]),[['An',9,1],['Bình',0,2]]);
 assert.equal(view(exam,{id:3},false),null);
 assert.throws(()=>grade(exam,1,essay.id,6),/công bố/);
});
test('disconnect cannot extend question deadlines',()=>{
 const exam=makeExam();
 const late=view(exam,{id:1},false,12000);
 assert.equal(late.index,1);assert.equal(late.deadline,31000);
 assert.throws(()=>submit(exam,2,exam.questions[0].id,1,12000),/hết thời gian/);
 assert.equal(view(exam,{id:2},false,32000).question,null);
});
test('DOCX template imports multiple questions and native fraction',async()=>{
 const qs=await parseLiveDocx(await sampleLiveDocx());
 assert.equal(qs.length,4);assert.equal(qs[0].correct,0);assert.equal(qs[1].correct,1);
 assert.equal(qs[2].correct,null);assert.equal(qs[3].kind,'essay');
 assert.match(qs[3].prompt,/\$\\frac\{1\}\{2\}\$/);
});

test('new mixed exams present all multiple-choice questions before essays',()=>{
 const exam=createExam({title:'Mixed',questions:[
   {kind:'essay',prompt:'Giải thích',maxPoints:6,seconds:20},
   {kind:'choice',prompt:'2+2?',options:['3','4'],correct:1,maxPoints:4,seconds:10},
 ]},students,1000);
 assert.deepEqual(exam.questions.map(q=>q.kind),['choice','essay']);
 assert.equal(view(exam,{id:1},false,1000).choiceCount,1);
 assert.equal(view(exam,{id:1},false,1000).essayCount,1);
});

test('append essay to an open exam preserves active deadlines, previous answers and gives completed students new time',()=>{
 const { appendEssays }=require('../services/liveExam');
 const exam=createExam({title:'Đang làm',questions:[
   {kind:'choice',prompt:'2+2?',options:['3','4'],correct:1,maxPoints:10,seconds:10}
 ]},students,1000);
 exam.questions[0].maxPoints=4; // Existing exam from before the 10-point rule.
 submit(exam,1,exam.questions[0].id,1,2000);
 const input={requestId:'1b499724-0797-4d70-a5ae-b1ca77a5baf3',questions:[
   {kind:'essay',prompt:'Giải thích',maxPoints:6,seconds:20}
 ]};
 appendEssays(exam,input,3000);
 appendEssays(exam,input,3500);
 assert.equal(exam.questions.length,2);
 assert.equal(exam.attempts[0].answers[0].score,4);
 assert.equal(exam.attempts[0].deadline,23000);
 assert.equal(exam.attempts[1].deadline,11000);
 submit(exam,2,exam.questions[0].id,1,4000);
 assert.equal(exam.attempts[1].deadline,24000);
 submit(exam,1,exam.questions[1].id,'Đáp án',5000);
 grade(exam,1,exam.questions[1].id,6);
 close(exam,6000);publish(exam);
 assert.equal(exam.ranking[0].total,10);
 assert.throws(()=>appendEssays(exam,input,7000),/đang mở/);
});

test('scheduled exam hides questions before opening and preserves absolute deadlines after reconnect',()=>{
 const exam=createExam({title:'Hẹn giờ',scheduledAt:5000,questions:[
   {kind:'choice',prompt:'2+2?',options:['3','4'],correct:1,maxPoints:4,seconds:10},
   {kind:'essay',prompt:'Giải thích',maxPoints:6,seconds:20}
 ]},students,1000);
 assert.equal(view(exam,{id:1},false,4000).question,null);
 assert.equal(view(exam,{id:1},false,4000).phase,'scheduled');
 assert.throws(()=>submit(exam,1,exam.questions[0].id,1,4000),/chưa đến giờ/);
 const opened=view(exam,{id:1},false,6500);
 assert.equal(opened.phase,'open');
 assert.equal(opened.deadline,15000);
 assert.equal(view(exam,{id:2},false,17000).deadline,35000);
});
test('teacher can change or cancel a future scheduled exam',()=>{
 const {reschedule,cancelSchedule}=require('../services/liveExam');
 const exam=createExam({title:'Test',scheduledAt:5000,questions:[
  {kind:'essay',prompt:'Giải thích',maxPoints:10,seconds:20}
 ]},students,1000);
 reschedule(exam,9000,2000);
 assert.equal(exam.startedAt,9000);
 cancelSchedule(exam,3000);
 assert.equal(view(exam,{id:1},false,4000),null);
 assert.throws(()=>reschedule(exam,10000,4000),/trước khi đề bắt đầu/);
});

test('answer review opens for own attempt only after teacher closes the exam',()=>{
 const exam=makeExam(),[choice,essay]=exam.questions;
 submit(exam,1,choice.id,0,2000);
 submit(exam,1,essay.id,'Bài An',3000);
 assert.equal(view(exam,{id:1},false,4000).review,null);
 submit(exam,2,choice.id,1,4000);
 assert.equal(view(exam,{id:2},false,5000).review,null);
 close(exam,6000);
 const result=view(exam,{id:1},false,6000).review;
 assert.equal(result[0].correct,1);
 assert.equal(result[0].answer,0);
 assert.equal(result[0].score,0);
 assert.equal(result[1].answer,'Bài An');
 assert.equal(result[1].score,null);
 assert.equal(view(exam,{id:2},false,6000).review[1].answer,null);
 assert.equal(view(exam,{id:3},false,6000),null);
 grade(exam,1,essay.id,5);
 publish(exam);
 assert.equal(view(exam,{id:1},false,7000).review[1].score,5);
});


test('exam setup rejects totals below or above ten and accepts fractional points',()=>{
 const essay={kind:'essay',prompt:'Giải thích',maxPoints:4.5,seconds:20};
 const choice={kind:'choice',prompt:'2+2?',options:['3','4'],correct:1,maxPoints:5.5,seconds:10};
 assert.throws(()=>createExam({title:'Thiếu',questions:[essay]},students,1000),/Tổng điểm/);
 assert.throws(()=>createExam({title:'Thừa',questions:[essay,{...choice,maxPoints:6}]},students,1000),/Tổng điểm/);
 assert.equal(createExam({title:'Đúng',questions:[essay,choice]},students,1000).questions.length,2);
 const current=makeExam();
 assert.throws(()=>require('../services/liveExam').appendEssays(current,{requestId:'1b499724-0797-4d70-a5ae-b1ca77a5baf3',questions:[essay]},2000),/Tổng điểm/);
 assert.equal(current.questions.length,2);
});

function sharedExam(scheduledAt=null){
 return createExam({title:'Toán chung',timing:'shared',totalSeconds:120,scheduledAt,questions:[
   {kind:'choice',prompt:'2+2?',options:['3','4'],correct:1,maxPoints:4,seconds:10},
   {kind:'essay',prompt:'Giải thích',maxPoints:6,seconds:20}
 ]},students,1000);
}
test('shared timer exposes all questions without answers and has one absolute deadline',()=>{
 const exam=sharedExam(5000);
 assert.equal(view(exam,{id:1},false,4999).questions,undefined);
 const open=view(exam,{id:1},false,5000);
 assert.equal(open.questions.length,2);
 assert.equal(open.questions[0].correct,undefined);
 assert.equal(open.deadline,125000);
 assert.equal(view(exam,{id:2},false,9000).deadline,125000);
 assert.throws(()=>sharedExam(500),/tương lai/);
 assert.throws(()=>createExam({title:'Test',timing:'shared',totalSeconds:0,questions:exam.questions},students,1000),/thời gian chung/i);
});
test('shared drafts survive JSON serialization, preserve formatting and prevent stale overwrite',()=>{
 const {saveDraft,submitAll}=require('../services/liveExam');
 let exam=sharedExam(),[choice,essay]=exam.questions;
 const rich='Bước 1\nBước 2: $\\frac{1}{2}$\n\n```hg-geometry\n[{"kind":"triangle","points":[[10,10],[80,80]]}]\n```';
 saveDraft(exam,1,[{questionId:essay.id,answer:rich,version:2}],2000);
 saveDraft(exam,2,[{questionId:choice.id,answer:0,version:1}],2100);
 exam=JSON.parse(JSON.stringify(exam));
 saveDraft(exam,1,[{questionId:essay.id,answer:'bản cũ',version:1}],2200);
 assert.equal(view(exam,{id:1},false,2300).drafts[essay.id].answer,rich);
 assert.equal(view(exam,{id:2},false,2300).drafts[essay.id],undefined);
 submitAll(exam,1,[{questionId:choice.id,answer:1,version:3}],2400);
 assert.equal(exam.attempts[0].answers[1].answer,rich);
 assert.equal(exam.attempts[0].answers[0].score,4);
 assert.equal(exam.attempts[1].drafts[choice.id].answer,0);
 assert.equal(exam.attempts[0].deadline,null);
 assert.throws(()=>saveDraft(exam,1,[{questionId:choice.id,answer:0,version:5}],2500),/đã nộp/);
 submitAll(exam,1,[{questionId:choice.id,answer:1,version:3}],2600);
});
test('shared deadline finalizes every accepted draft and does not accept late edits',()=>{
 const {saveDraft,submitAll,refresh}=require('../services/liveExam');
 const exam=sharedExam(),[choice,essay]=exam.questions;
 saveDraft(exam,1,[{questionId:essay.id,answer:'Giải\n$2+2$',version:1}],2000);
 saveDraft(exam,2,[{questionId:choice.id,answer:1,version:2}],3000);
 assert.throws(()=>submitAll(exam,1,[{questionId:choice.id,answer:1,version:3}],121001),/hết giờ/);
 refresh(exam,121001);
 assert.equal(exam.phase,'grading');
 assert.equal(exam.attempts[0].answers[0].answer,null);
 assert.equal(exam.attempts[0].answers[1].answer,'Giải\n$2+2$');
 assert.equal(exam.attempts[1].answers[0].score,4);
 grade(exam,1,essay.id,5);publish(exam);
 assert.equal(exam.ranking[0].total,5);
});
test('teacher close submits stored drafts, rejects invalid users and updates atomically',()=>{
 const {saveDraft}=require('../services/liveExam');
 const exam=sharedExam(),[choice,essay]=exam.questions;
 assert.throws(()=>saveDraft(exam,99,[],2000),/không được giao/);
 assert.throws(()=>saveDraft(exam,1,[{questionId:choice.id,answer:1,version:1},{questionId:essay.id,answer:123,version:1}],2000),/không hợp lệ/);
 assert.deepEqual(exam.attempts[0].drafts,{});
 saveDraft(exam,1,[{questionId:choice.id,answer:1,version:1}],3000);
 close(exam,4000);
 assert.equal(exam.phase,'grading');
 assert.equal(exam.attempts[0].answers[0].score,4);
 assert.equal(exam.attempts[1].answers[0].score,0);
});

test('DOCX essay imports multiple embedded images in order and rejects external relationships',async()=>{
 const JSZip=require('jszip'), zip=new JSZip();
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XHlsAAAAASUVORK5CYII=','base64');
 const draw=id=>`<w:r><w:drawing><wp:inline><a:graphic><a:blip r:embed="${id}"/></a:graphic></wp:inline></w:drawing></w:r>`;
 zip.file('word/document.xml',`<w:document><w:body><w:p><w:r><w:t>Câu 1: [Tự luận] </w:t></w:r>${draw('rId1')}${draw('rId2')}</w:p></w:body></w:document>`);
 const relationships=target=>`<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" ${target}/></Relationships>`;
 zip.file('word/_rels/document.xml.rels',relationships('Target="media/image2.png"'));
 zip.file('word/media/image1.png',image);zip.file('word/media/image2.png',image);
 const ids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'];
 const parsed=await parseLiveDocx(await zip.generateAsync({type:'nodebuffer'}),{storeImages:async buffers=>{assert.equal(buffers.length,2);assert.deepEqual(buffers[1],image);return ids;}});
 assert.equal(parsed[0].kind,'essay');assert.ok(parsed[0].prompt.indexOf(ids[0])<parsed[0].prompt.indexOf(ids[1]));
 zip.file('word/_rels/document.xml.rels',relationships('Target="https://example.invalid/image.png" TargetMode="External"'));
 await assert.rejects(parseLiveDocx(await zip.generateAsync({type:'nodebuffer'}),{storeImages:async()=>assert.fail('must not store')}),/nhúng trực tiếp/);
});

test('XLSX templates preserve tabs and formulas, and deadline submits saved grid edits independently', async () => {
  const { Workbook } = require('exceljs');
  const { importWorkbook } = require('../utils/liveExamWorkbook');
  const { saveDraft, expire, startAttempt } = require('../services/liveExam');
  const file = new Workbook();
  const sheet = file.addWorksheet('Bảng giá');
  sheet.getCell('A1').value = 'Số lượng';
  sheet.getCell('A2').value = 3;
  sheet.getCell('B2').value = { formula: 'A2*2', result: 6 };
  file.addWorksheet('Tổng hợp');
  const workbook = await importWorkbook(await file.xlsx.writeBuffer());
  assert.deepEqual(workbook.map(s => s.name), ['Bảng giá', 'Tổng hợp']);
  assert.equal(workbook[0].cells.B2, '=A2*2');
  const exam = createExam({ title: 'Excel', entryRequired:true, questions:[
    { kind: 'essay', prompt: 'Điền công thức', workbook, maxPoints: 10, seconds: 5 },
  ] }, students, 1000);
  const [question] = exam.questions;
  startAttempt(exam, 1, 1000);
  startAttempt(exam, 2, 1000);
  const updates = [{ questionId: question.id, answer: [{ B2: '=SUM(A2,2)' }, {}], version: 1 }];
  assert.throws(()=>saveDraft(exam,1,[{...updates[0],answer:[{ZZ999:'invalid'},{}]}],1500),/không hợp lệ/);
  saveDraft(exam, 1, updates, 2000);
  const restored = JSON.parse(JSON.stringify(exam));
  expire(restored, restored.attempts[0], 6000);
  expire(restored, restored.attempts[1], 6000);
  assert.deepEqual(restored.attempts[0].answers[0].answer, updates[0].answer);
  assert.equal(restored.attempts[0].submitMethod,'timeout');
  assert.equal(restored.attempts[1].answers[0].answer,null);
  assert.equal(restored.attempts[1].submittedAt,6000);
  assert.throws(()=>saveDraft(restored,1,updates,6200), /hết thời gian/);
  grade(restored,1,question.id,7);
  assert.equal(restored.attempts[0].answers[0].score,7);
});

test('shared completed submission can be safely retried after grading begins', () => {
  const { submitAll, refresh } = require('../services/liveExam');
  const exam = sharedExam();
  const updates = [{questionId:exam.questions[0].id,answer:1,version:1}];
  submitAll(exam,1,updates,2000);
  refresh(exam,121001);
  assert.doesNotThrow(()=>submitAll(exam,1,updates,121002));
  assert.equal(exam.attempts[0].submitMethod,'manual');
  assert.equal(exam.attempts[1].submitMethod,'timeout');
  assert.equal(exam.attempts.length,students.length);
});
