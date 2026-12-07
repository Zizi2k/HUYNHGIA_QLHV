import {useEffect,useState} from 'react';
import {Button,Form,Row,Col,Card,Table,Alert} from 'react-bootstrap';
import api from '../../services/api';
const empty={code:'',name:'',start:'09:00',end:'10:30',periods:2,active:true};
export default function StudyShiftCatalog(){
 const [rows,setRows]=useState([]),[form,setForm]=useState(empty),[editing,setEditing]=useState(false),[error,setError]=useState('');
 const load=()=>api.get('/course-study-plans/shifts/catalog').then(r=>setRows(r.data)).catch(e=>setError(e.response?.data?.message||'Không tải được ca học'));
 useEffect(()=>{load()},[]);
 const save=async e=>{e.preventDefault();try{await api.put('/course-study-plans/shifts/catalog',form);setForm(empty);setEditing(false);setError('');load()}catch(e){setError(e.response?.data?.message||'Lưu thất bại')}};
 const set=(k,v)=>setForm({...form,[k]:v});
 return <Card className="mb-3"><Card.Body><h2 className="h5">Danh mục ca học</h2><p className="text-muted small">Ca dùng chung khi đăng ký học viên và nhập Excel. Thay đổi ca không đổi lịch cũ đã lưu.</p>
 {error&&<Alert variant="danger">{error}</Alert>}
 <Form onSubmit={save}><Row className="g-2 align-items-end"><Col md={2}><Form.Label>Mã ca</Form.Label><Form.Control required readOnly={editing} maxLength={30} value={form.code} onChange={e=>set('code',e.target.value.toUpperCase())}/></Col><Col md={3}><Form.Label>Tên ca</Form.Label><Form.Control required maxLength={100} value={form.name} onChange={e=>set('name',e.target.value)}/></Col><Col md={2}><Form.Label>Từ</Form.Label><Form.Control type="time" required value={form.start} onChange={e=>set('start',e.target.value)}/></Col><Col md={2}><Form.Label>Đến</Form.Label><Form.Control type="time" required value={form.end} onChange={e=>set('end',e.target.value)}/></Col><Col md={1}><Form.Label>Tiết</Form.Label><Form.Control type="number" min="1" max="12" required value={form.periods} onChange={e=>set('periods',Number(e.target.value))}/></Col><Col md={2}><Form.Check label="Hoạt động" checked={form.active} onChange={e=>set('active',e.target.checked)}/><Button type="submit">Lưu ca</Button></Col></Row></Form>
 <Table responsive className="mt-3" size="sm"><thead><tr><th>Mã ca</th><th>Tên ca</th><th>Giờ</th><th>Tiết</th><th>Trạng thái</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.code}><td>{r.code}</td><td>{r.name}</td><td>{r.start}–{r.end}</td><td>{r.periods}</td><td>{r.active?'Hoạt động':'Tạm tắt'}</td><td><Button variant="outline-primary" size="sm" onClick={()=>{setForm({...r,active:Boolean(r.active)});setEditing(true)}}>Sửa</Button></td></tr>)}</tbody></Table>{editing&&<Button variant="secondary" onClick={()=>{setForm(empty);setEditing(false)}}>Thêm ca khác</Button>}</Card.Body></Card>
}
