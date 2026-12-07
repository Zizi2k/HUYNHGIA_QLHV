import {useEffect,useState} from 'react';
import {Button,Row,Col,Form,Alert} from 'react-bootstrap';
import api from '../../services/api';
const days=['Chủ nhật','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'];
export default function WeeklyShiftFields({mainId,extraId,classes=[],value=[],onChange}){
 const [shifts,setShifts]=useState([]),[error,setError]=useState('');
 useEffect(()=>{api.get('/course-study-plans/shifts/catalog').then(r=>setShifts(r.data.filter(s=>s.active))).catch(()=>setError('Không thể tải danh mục ca.'));},[]);
 const ids=[mainId,extraId].filter(Boolean).map(Number);
 const rows=value.filter(r=>ids.includes(Number(r.classId)));
 const change=(i,k,v)=>onChange(rows.map((r,j)=>i===j?{...r,[k]:v}:r));
 return <div className="border rounded p-3 my-3"><h6 className="fw-bold">Lịch học cố định trong tuần</h6><p className="small text-muted">Chọn thứ và ca đã được admin thiết lập. Lịch dự kiến sẽ tự tạo khi lưu học viên.</p>
 {error&&<Alert variant="warning">{error}</Alert>}
 {!shifts.length&&<div className="small text-muted">Chưa có ca hoạt động. Admin thiết lập tại Lịch học & tiến độ → Danh mục ca học.</div>}
 {rows.map((r,i)=><Row className="g-2 mb-2 align-items-end" key={i}><Col md={4}><Form.Label>Lớp</Form.Label><Form.Select value={r.classId} onChange={e=>change(i,'classId',Number(e.target.value))}>{ids.map(id=><option key={id} value={id}>{classes.find(c=>Number(c.id)===id)?.name||(id===Number(mainId)?'Lớp chính':'Lớp tăng cường')}</option>)}</Form.Select></Col><Col md={3}><Form.Label>Thứ</Form.Label><Form.Select value={r.day} onChange={e=>change(i,'day',Number(e.target.value))}>{days.map((d,j)=><option key={j} value={j}>{d}</option>)}</Form.Select></Col><Col md={4}><Form.Label>Ca học</Form.Label><Form.Select required value={r.shiftCode} onChange={e=>change(i,'shiftCode',e.target.value)}><option value="">Chọn ca</option>{shifts.map(s=><option key={s.code} value={s.code}>{s.name} · {s.start}–{s.end} · {s.periods} tiết</option>)}</Form.Select></Col><Col md={1}><Button variant="outline-danger" onClick={()=>onChange(rows.filter((_,j)=>i!==j))}>×</Button></Col></Row>)}
 <Button type="button" variant="outline-primary" disabled={!mainId||!shifts.length||rows.length>=14} onClick={()=>onChange([...rows,{classId:Number(mainId),day:6,shiftCode:''}])}>+ Thêm ngày học</Button>
 </div>
}
