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
