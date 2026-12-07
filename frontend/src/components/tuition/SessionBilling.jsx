import { useEffect,useMemo,useState } from 'react';
import { Alert,Badge,Button,Form,Modal,Table,Spinner } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { currentMonthValue,subjectLabel,formatMoney } from './tuitionConstants';
const base='/tuition/session-billing';
const money=n=>formatMoney(n)+' ₫';
export default function SessionBilling(){
  const [month,setMonth]=useState(currentMonthValue),[rows,setRows]=useState([]),[search,setSearch]=useState(''),[subject,setSubject]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState(null),[classes,setClasses]=useState([]),[rules,setRules]=useState([]),[effective,setEffective]=useState(null);
  const [exporting,setExporting]=useState(false);
  async function exportExcel(){setExporting(true);setError('');try{const {data}=await api.get(base+'/export',{params:{month,subject,search},responseType:'blob'});const url=URL.createObjectURL(data);const a=document.createElement('a');a.href=url;a.download='hoc-phi-theo-buoi-'+month+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setError('Không thể xuất Excel học phí theo buổi.');}finally{setExporting(false);}}
  const load=async()=>{setBusy(true);setError('');try{setRows((await api.get(base,{params:{month}})).data);}catch(e){setError(e.response?.data?.message||'Không thể tải dữ liệu');}finally{setBusy(false);}};
  useEffect(()=>{void load();},[month]);
  const filtered=useMemo(()=>rows.filter(r=>(!subject||r.subject===subject)&&((r.fullname+' '+r.student_code).toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')))),[rows,search,subject]);
  const groups=useMemo(()=>{
    const map=new Map();
    for(const r of filtered){const key=r.user_id||r.student_code;const g=map.get(key)||{key,name:r.fullname,code:r.student_code,profiles:[],sessions:0,amount:0,paid:0,debt:0};g.profiles.push(r);if(r.session_billing){g.sessions+=r.session_billing.sessions;g.amount+=r.session_billing.amount;g.paid+=r.tuition_paid;g.debt+=r.tuition_debt;}map.set(key,g);}
    return [...map.values()];
  },[filtered]);
  async function edit(row){setBusy(true);setError('');try{const {data}=await api.get(base+'/'+row.id,{params:{month}});setClasses(data.classes);setRules(data.plan?.rules||[]);setEffective(data.plan?.effective_month);setSelected(row);}catch(e){setError(e.response?.data?.message||'Không thể tải lớp');}finally{setBusy(false);}}
  const change=(id,patch)=>setRules(old=>old.map(r=>r.classId===id?{...r,...patch}:r));
  function enable(c,checked){setRules(old=>checked?[...old,{classId:c.id,kind:'main',rate:0}]:old.filter(r=>r.classId!==c.id));}
  const valid=rules.length>0&&rules.every(r=>classes.some(c=>c.id===r.classId)&&(r.kind==='main'?Number.isSafeInteger(Number(r.rate))&&Number(r.rate)>=0&&String(r.rate)!=='':rules.some(x=>x.classId===Number(r.mainClassId)&&x.kind==='main')));
  async function save(){if(!valid||busy)return;if(!window.confirm('Áp dụng cách tính theo buổi từ tháng '+month+' đến khi có thiết lập mới? Học phí cố định ở tháng này được thay thế bằng số buổi thực tế.'))return;setBusy(true);setError('');try{await api.put(base+'/'+selected.id,{month,rules:rules.map(r=>r.kind==='main'?{classId:r.classId,kind:r.kind,rate:Number(r.rate)}:{classId:r.classId,kind:r.kind,mainClassId:Number(r.mainClassId)})});setSelected(null);await load();}catch(e){setError(e.response?.data?.message||'Không thể lưu');}finally{setBusy(false);}}
  return <section>
    <Alert variant="info">Chỉ tính các buổi <strong>Có mặt / Đi muộn</strong>. Lớp tăng cường lấy đơn giá lớp chính của cùng môn; điểm danh hai lớp trong cùng ngày vẫn là hai buổi. Thiết lập có hiệu lực từ tháng được chọn và được dùng lại ở các tháng sau. Đơn giá là mức thực thu mỗi buổi. Số liệu bên dưới chỉ gồm môn đã bật tính theo buổi; phí sách và hồ sơ tính theo khóa được quản lý riêng.</Alert>
    {error&&<Alert variant="danger">{error}</Alert>}
    <div className="row g-2 mb-3">
      <Form.Group className="col-md-3"><Form.Label>Tháng tính phí</Form.Label><Form.Control type="month" value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></Form.Group>
      <Form.Group className="col-md-3"><Form.Label>Môn</Form.Label><Form.Select value={subject} onChange={e=>setSubject(e.target.value)}><option value="">Tất cả</option>{['english','chinese','computer'].map(s=><option key={s} value={s}>{subjectLabel(s)}</option>)}</Form.Select></Form.Group>
      <Form.Group className="col-md-6"><Form.Label>Tìm học viên</Form.Label><Form.Control value={search} onChange={e=>setSearch(e.target.value)} placeholder="Họ tên hoặc mã học viên"/></Form.Group>
    </div>
    <div className="d-flex justify-content-end mb-3"><Button variant="success" disabled={exporting||busy} onClick={exportExcel}><i className="bi bi-file-earmark-excel me-2"/>{exporting?'Đang xuất…':'Xuất Excel học phí'}</Button></div>
    <div className="row g-2 mb-3">{[['Tổng buổi đã học',groups.reduce((s,g)=>s+g.sessions,0)],['Học phí theo buổi',money(groups.reduce((s,g)=>s+g.amount,0))],['Còn phải thu',money(groups.reduce((s,g)=>s+g.debt,0))]].map(([label,value])=><div className="col-md-4" key={label}><div className="border rounded p-3"><div className="text-muted small">{label}</div><strong className="fs-5">{value}</strong></div></div>)}</div>
    {busy&&!selected?<Spinner animation="border" size="sm"/>:<Table responsive hover><thead><tr><th>Học viên</th><th>Buổi</th><th>Học phí tháng</th><th>Đã thu</th><th>Còn phải thu</th><th>Chi tiết môn/lớp</th></tr></thead><tbody>
      {groups.map(g=><tr key={g.key}><td><strong>{g.name}</strong><div className="small text-muted">{g.code}</div></td><td>{g.profiles.some(p=>p.session_billing)?g.sessions:'—'}</td><td>{g.profiles.some(p=>p.session_billing)?money(g.amount):'—'}</td><td>{g.profiles.some(p=>p.session_billing)?money(g.paid):'—'}</td><td className="text-danger">{g.profiles.some(p=>p.session_billing)?money(g.debt):'—'}</td><td>{g.profiles.map(p=><details key={p.id} className="mb-2 border rounded p-2"><summary>{subjectLabel(p.subject)} · {p.session_billing?<Badge bg="success">{p.session_billing.sessions} buổi</Badge>:<Badge bg="secondary">Theo khóa / chưa thiết lập</Badge>}</summary>
        {p.session_billing&&<div className="small my-2">{p.session_billing.details.map(d=><div key={d.classId}>{d.className||'Lớp #'+d.classId} {d.kind==='enrichment'?'(tăng cường)':''}: {d.sessions} × {money(d.rate)} = {money(d.amount)}</div>)}</div>}
        <div className="d-flex gap-2 flex-wrap mt-2"><Button size="sm" variant="outline-primary" disabled={busy} onClick={()=>void edit(p)}>Thiết lập lớp / đơn giá</Button>{p.session_billing&&<Link className="btn btn-sm btn-outline-success" to={'/tuition-receipts?profile='+p.id+'&month='+month}>Phiếu thu tháng</Link>}</div>
      </details>)}</td></tr>)}
    </tbody></Table>}
    <Modal show={!!selected} onHide={()=>!busy&&setSelected(null)} size="lg" scrollable>
      <Modal.Header closeButton><Modal.Title>Thiết lập học phí theo buổi</Modal.Title></Modal.Header><Modal.Body>
        <p><strong>{selected?.fullname} · {subjectLabel(selected?.subject)}</strong> · Áp dụng từ {month}</p>
        {effective&&<p className="small text-muted">Thiết lập hiện tại từ {effective}.</p>}
        {error&&<Alert variant="danger">{error}</Alert>}
        {!classes.length&&<Alert variant="warning">Học viên chưa liên kết tài khoản hoặc chưa tham gia lớp thuộc đúng môn. Kiểm tra môn học của lớp và danh sách thành viên.</Alert>}
        {classes.map(c=>{const r=rules.find(x=>x.classId===c.id);return <div key={c.id} className="border rounded p-3 mb-2">
          <Form.Check label={c.name+' · '+(c.code||c.id)} checked={!!r} onChange={e=>enable(c,e.target.checked)}/>
          {r&&<div className="row g-2 mt-1"><Form.Group className="col-md-5"><Form.Label>Loại lớp</Form.Label><Form.Select value={r.kind} onChange={e=>change(c.id,{kind:e.target.value,mainClassId:'',rate:r.rate??0})}><option value="main">Lớp chính</option><option value="enrichment">Lớp tăng cường</option></Form.Select></Form.Group>
          {r.kind==='main'?<Form.Group className="col-md-7"><Form.Label>Đơn giá mỗi buổi (VNĐ)</Form.Label><Form.Control type="number" min={0} max={100000000} step={1} value={r.rate} onChange={e=>change(c.id,{rate:e.target.value})}/></Form.Group>:<Form.Group className="col-md-7"><Form.Label>Liên kết lớp chính</Form.Label><Form.Select value={r.mainClassId||''} onChange={e=>change(c.id,{mainClassId:Number(e.target.value)})}><option value="">Chọn lớp chính cùng môn</option>{rules.filter(x=>x.classId!==c.id&&x.kind==='main').map(x=><option key={x.classId} value={x.classId}>{classes.find(y=>y.id===x.classId)?.name} · {money(x.rate)}/buổi</option>)}</Form.Select><Form.Text>Không thu riêng; mỗi buổi lấy giá của lớp chính đã chọn.</Form.Text></Form.Group>}</div>}
        </div>;})}
        {rules.some(r=>!classes.some(c=>c.id===r.classId))&&<Alert variant="warning">Có lớp đã rời khỏi danh sách hiện tại. <Button size="sm" variant="outline-secondary" onClick={()=>setRules(old=>old.filter(r=>classes.some(c=>c.id===r.classId)))}>Bỏ lớp không còn tham gia khỏi thiết lập mới</Button></Alert>}
      </Modal.Body><Modal.Footer><Button variant="secondary" disabled={busy} onClick={()=>setSelected(null)}>Đóng</Button><Button disabled={!valid||busy} onClick={()=>void save()}>Lưu thiết lập</Button></Modal.Footer>
    </Modal>
  </section>;
}
