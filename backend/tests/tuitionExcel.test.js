const test=require('node:test');
const assert=require('node:assert/strict');
const ExcelJS=require('exceljs');
const {buildSessionWorkbook,buildMonthlyWorkbook}=require('../utils/tuitionExcel');
async function read(w){const x=new ExcelJS.Workbook();await x.xlsx.load(await w.xlsx.writeBuffer());return x;}
test('session export groups subjects, detail rows, numeric amount and frozen header',async()=>{
 const p={student_code:'00001',fullname:'Học viên A',user_id:9,subject:'english',tuition_paid:100000,tuition_debt:500000,session_billing:{sessions:6,amount:600000,details:[{classId:1,mainClassId:1,className:'EN chính',mainClassName:'EN chính',kind:'main',sessions:3,rate:100000,amount:300000},{classId:2,mainClassId:1,className:'EN TC',mainClassName:'EN chính',kind:'enrichment',sessions:3,rate:100000,amount:300000}]}};
 const wb=await read(buildSessionWorkbook([p,{...p,subject:'computer',tuition_paid:0,tuition_debt:80000,session_billing:{sessions:1,amount:80000,details:[{classId:3,mainClassId:3,kind:'main',sessions:1,rate:80000,amount:80000}]}},{id:4,student_code:'FIXED',fullname:'Theo khóa'}],'2026-12'));
 assert.equal(wb.worksheets.length,3);const s=wb.worksheets[0],d=wb.worksheets[2];
 assert.equal(s.getCell('B5').value,'00001');assert.equal(s.getCell('E5').value,7);assert.equal(s.getCell('F5').value,680000);assert.equal(s.getCell('H6').value,580000);
 assert.match(s.getCell('F5').numFmt,/#,##0/);assert.equal(s.views[0].ySplit,4);assert.equal(d.getCell('E6').value,'Tăng cường');assert.equal(d.getCell('I8').value,680000);
});
test('monthly export keeps amount numeric and cash/transfer totals',async()=>{
 const wb=await read(buildMonthlyWorkbook([{student_code:'0002',fullname:'B',course_name:'Tiếng Anh A1',start_date:'2026-12-01',end_date:'2027-02-28',fee_after_discount:100000,book_fee:20000,total_debt:70000,month_paid:{cash:30000,transfer:20000,total:50000}}],'2026-12','english'));
 const s=wb.worksheets[0];assert.equal(s.getCell('G5').value,50000);assert.equal(s.getCell('H6').value,30000);assert.equal(s.getCell('I6').value,20000);assert.equal(s.getCell('J6').value,70000);assert.equal(s.getCell('K5').value,'Tiếng Anh A1');assert.equal(s.getCell('L5').value,'2026-12-01');assert.equal(s.getCell('M5').value,'2027-02-28');
});
