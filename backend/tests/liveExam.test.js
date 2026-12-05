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
