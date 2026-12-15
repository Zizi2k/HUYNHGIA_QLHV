const ExcelJS=require('exceljs');
const {SUBJECTS}=require('./tuitionHelpers');
const num=v=>Number(v)||0;
const amountFormat='#,##0" đ";[Red](#,##0" đ");0" đ"';
const border={style:'thin',color:{argb:'FFDCE4EF'}};
const fill=color=>({type:'pattern',pattern:'solid',fgColor:{argb:color}});
function sheet(wb,name,title,subtitle,columns,rows,totals={}){
  const ws=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:4}],pageSetup:{paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:4'}});
  ws.columns=columns.map(c=>({key:c.key,width:c.width}));
  const n=columns.length;
  ws.mergeCells(1,1,1,n);ws.getCell('A1').value=title;
  ws.getRow(1).height=31;ws.getCell('A1').font={name:'Arial',size:16,bold:true,color:{argb:'FFFFFFFF'}};ws.getCell('A1').fill=fill('FF17365D');ws.getCell('A1').alignment={horizontal:'center',vertical:'middle'};
  ws.mergeCells(2,1,2,n);ws.getCell('A2').value=subtitle;ws.getCell('A2').font={name:'Arial',size:11,italic:true,color:{argb:'FF334155'}};ws.getCell('A2').alignment={horizontal:'center',vertical:'middle',wrapText:true};ws.getRow(2).height=30;
  ws.getRow(4).values=columns.map(c=>c.label);ws.getRow(4).height=33;
  ws.getRow(4).eachCell(c=>{c.font={name:'Arial',bold:true,color:{argb:'FFFFFFFF'},size:10};c.fill=fill('FF256C9C');c.alignment={horizontal:'center',vertical:'middle',wrapText:true};c.border={top:border,bottom:border,left:border,right:border};});
  for(const [i,item] of rows.entries()){
    const row=ws.addRow(columns.map(c=>item[c.key]??''));row.height=30;
    row.eachCell({includeEmpty:true},(c,col)=>{const config=columns[col-1];c.font={name:'Arial',size:10,color:{argb:'FF1E293B'}};c.fill=fill(i%2?'FFF1F6FC':'FFFFFFFF');c.alignment={horizontal:config.money||config.numeric?'right':'left',vertical:'middle',wrapText:true};c.border={top:border,bottom:border,left:border,right:border};if(config.money)c.numFmt=amountFormat;});
  }
  if(Object.keys(totals).length){
    const row=ws.addRow(columns.map((c,i)=>i===0?'TỔNG CỘNG':totals[c.key]??''));row.height=29;
    row.eachCell({includeEmpty:true},(c,col)=>{c.fill=fill('FFDCEFE5');c.font={name:'Arial',size:10,bold:true,color:{argb:'FF14532D'}};c.alignment={vertical:'middle',horizontal:columns[col-1].money||columns[col-1].numeric?'right':'left',wrapText:true};c.border={top:border,bottom:border,left:border,right:border};if(columns[col-1].money)c.numFmt=amountFormat;});
  }
  ws.autoFilter={from:{row:4,column:1},to:{row:Math.max(4,4+rows.length),column:n}};
  ws.pageSetup.printArea='A1:'+ws.getColumn(n).letter+ws.rowCount;
  return ws;
}
const c=(key,label,width,money=false,numeric=false)=>({key,label,width,money,numeric});
const sum=(rows,keys)=>Object.fromEntries(keys.map(k=>[k,rows.reduce((s,r)=>s+num(r[k]),0)]));
function makeWorkbook(){const w=new ExcelJS.Workbook();w.creator='Huỳnh Gia';return w;}
function buildSessionWorkbook(profiles,month,subject=''){
  const wb=makeWorkbook(),groups=new Map(),details=[],bySubject=[];
  const configured=profiles.filter(p=>p.session_billing);
  for(const p of configured){
    const key=p.user_id?'u:'+p.user_id:'c:'+p.student_code;
    const g=groups.get(key)||{code:p.student_code,name:p.fullname,subjects:new Set(),sessions:0,fee:0,paid:0,debt:0};
    g.subjects.add(SUBJECTS[p.subject]||p.subject);g.sessions+=num(p.session_billing.sessions);g.fee+=num(p.session_billing.amount);g.paid+=num(p.tuition_paid);g.debt+=num(p.tuition_debt);groups.set(key,g);
    bySubject.push({code:p.student_code,name:p.fullname,subject:SUBJECTS[p.subject]||p.subject,sessions:num(p.session_billing.sessions),fee:num(p.session_billing.amount),paid:num(p.tuition_paid),debt:num(p.tuition_debt)});
    for(const d of p.session_billing.details)details.push({code:p.student_code,name:p.fullname,subject:SUBJECTS[p.subject]||p.subject,className:d.className||'Lớp #'+d.classId,kind:d.kind==='enrichment'?'Tăng cường':'Chính',main:d.mainClassName||'Lớp #'+d.mainClassId,sessions:num(d.sessions),rate:num(d.rate),amount:num(d.amount)});
  }
  const summary=[...groups.values()].map((g,i)=>({...g,stt:i+1,subjects:[...g.subjects].join(', ')}));
  const subtitle='Tháng '+month+' · '+(SUBJECTS[subject]||'Tất cả môn')+' · Chỉ hồ sơ tính theo buổi (không gồm sách)';
  sheet(wb,'Tổng hợp học viên','BẢNG TỔNG HỢP HỌC PHÍ THEO BUỔI',subtitle,[c('stt','STT',8,false,true),c('code','Mã học viên',19),c('name','Họ và tên',31),c('subjects','Môn học',30),c('sessions','Số buổi',12,false,true),c('fee','Học phí',19,true),c('paid','Đã thu',19,true),c('debt','Còn phải thu',19,true)],summary,sum(summary,['sessions','fee','paid','debt']));
  sheet(wb,'Chi tiết theo môn','CHI TIẾT HỌC PHÍ THEO MÔN',subtitle,[c('code','Mã học viên',19),c('name','Họ và tên',31),c('subject','Môn học',20),c('sessions','Số buổi',12,false,true),c('fee','Học phí',19,true),c('paid','Đã thu',19,true),c('debt','Còn phải thu',19,true)],bySubject,sum(bySubject,['sessions','fee','paid','debt']));
  sheet(wb,'Chi tiết theo lớp','CHI TIẾT LỚP CHÍNH VÀ TĂNG CƯỜNG',subtitle,[c('code','Mã học viên',19),c('name','Họ và tên',30),c('subject','Môn học',19),c('className','Lớp điểm danh',29),c('kind','Loại lớp',16),c('main','Lớp áp dụng đơn giá',29),c('sessions','Số buổi',12,false,true),c('rate','Đơn giá/buổi',19,true),c('amount','Thành tiền',19,true)],details,sum(details,['sessions','amount']));
  return wb;
}
function buildMonthlyWorkbook(students,month,subject,classLabels=[]){
  const wb=makeWorkbook();
  const rows=students.map((p,i)=>({stt:i+1,code:p.student_code,name:p.fullname,className:p.class_label||'—',fee:num(p.fee_after_discount),book:num(p.book_fee),paid:num(p.month_paid?.total),cash:num(p.month_paid?.cash),transfer:num(p.month_paid?.transfer),debt:num(p.total_debt),course:p.course_name||'—',start:p.start_date||'—',end:p.end_date||'—'}));
  const subtitle='Tháng '+month+' · '+(SUBJECTS[subject]||subject)+' · '+(classLabels.length?classLabels.join(', '):'Tất cả lớp thuộc phạm vi quản lý');
  sheet(wb,'Báo cáo tháng','BÁO CÁO HỌC PHÍ THÁNG',subtitle,[c('stt','STT',8,false,true),c('code','Mã học viên',19),c('name','Họ và tên',30),c('className','Lớp',24),c('fee','Học phí sau giảm',20,true),c('book','Phí sách',17,true),c('paid','Thu trong tháng',20,true),c('cash','Tiền mặt',19,true),c('transfer','Chuyển khoản',19,true),c('debt','Còn nợ',19,true),c('course','Khóa học',26),c('start','Ngày vào học',16),c('end','Ngày kết thúc',16)],rows,sum(rows,['fee','book','paid','cash','transfer','debt']));
  return wb;
}
async function sendWorkbook(res,wb,filename){const buffer=await wb.xlsx.writeBuffer();res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(filename).send(Buffer.from(buffer));}
module.exports={buildSessionWorkbook,buildMonthlyWorkbook,sendWorkbook};
