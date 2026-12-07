const test=require('node:test'),assert=require('node:assert/strict');
const {validateShift,resolveWeekly,importWeekly}=require('../services/studyShifts');
const {validatePlan,project}=require('../services/courseStudyPlan');
test('catalog snapshot yields full calendar for main and extra class',()=>{
 const shift=validateShift({code:'CA01',name:'Ca sáng',start:'09:00',end:'10:30',periods:2});
 const rows=validatePlan(4,resolveWeekly([{classId:1,day:6,shiftCode:'CA01'},{classId:2,day:0,shiftCode:'CA01'}],[shift],[{id:1},{id:2}]),[{id:1},{id:2}]);
 assert.equal(rows[0].shiftName,'Ca sáng');
 const result=project('2026-12-07',4,rows);
 assert.deepEqual(result.map(r=>r.date),['2026-12-12','2026-12-13','2026-12-19','2026-12-20']);
});
test('Excel weekdays map to approved shift codes and inactive shifts are rejected',()=>{
 assert.deepEqual(importWeekly({shift_6:'CA01',shift_0:'CA02'},7),[{day:0,classId:7,shiftCode:'CA02'},{day:6,classId:7,shiftCode:'CA01'}]);
 assert.throws(()=>resolveWeekly([{day:6,classId:7,shiftCode:'CA01'}],[{code:'CA01',active:0}],[{id:7}]));
 assert.throws(()=>validateShift({code:'ca',name:'Ca',start:'12:00',end:'09:00',periods:2}));
});
test('student import workbook has weekday dropdowns and configured shift sheet',async t=>{
 const pool=require('../config/db');
 t.mock.method(pool,'query',async sql=>sql.startsWith('CREATE TABLE')?[[]]:[[{code:'CA01',name:'Ca sáng',start:'09:00',end:'10:30',periods:2,active:1}]]);
 const {downloadTemplate}=require('../controllers/importController');
 let buffer;
 const res={setHeader(){},send(v){buffer=v},status(n){throw Error('HTTP '+n)}};
 await downloadTemplate({params:{id:1}},res);
 const wb=new (require('exceljs').Workbook)();await wb.xlsx.load(buffer);
 assert.equal(wb.getWorksheet('Hoc vien').getCell('Q1').value,'Thứ 2');
 assert.equal(wb.getWorksheet('Hoc vien').getCell('W1').value,'Chủ nhật');
 assert.equal(wb.getWorksheet('Hoc vien').getCell('V2').dataValidation.type,'list');
 assert.equal(wb.getWorksheet('Danh muc ca').getCell('A2').value,'CA01');
});
