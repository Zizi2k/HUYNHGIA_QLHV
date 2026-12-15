import {useAuth} from '../context/AuthContext';
import StudyShiftCatalog from '../components/students/StudyShiftCatalog';
import CourseTimetable from '../components/students/CourseTimetable';
import {useEffect,useState} from 'react';
import {Button,Form,Row,Col,Alert,Table,Card,Badge,ProgressBar,Spinner} from 'react-bootstrap';
import {useSearchParams} from 'react-router-dom';
import api from '../services/api';

const days=['Chủ nhật','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7'];
const money=n=>Math.round(n||0).toLocaleString('vi-VN')+' đ';
const date=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
const err=e=>e.response?.data?.message||'Không thể tải lịch học.';
export default function CourseStudyPlansPage(){
 const {user}=useAuth();
 const [showCatalog,setShowCatalog]=useState(false);
 const [params,setParams]=useSearchParams(),id=params.get('profile')||'';
 const [search,setSearch]=useState(''),[rows,setRows]=useState([]),[data,setData]=useState(null),[count,setCount]=useState(''),[weekly,setWeekly]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 async function list(q=''){try{setRows((await api.get('/course-study-plans',{params:{search:q}})).data.rows)}catch(e){setError(err(e))}}
 useEffect(()=>{list()},[]);
 async function load(profile){setBusy(true);setError('');try{const d=(await api.get('/course-study-plans/'+profile)).data;setData(d);setCount(d.plan?.planned_sessions||'');setWeekly(d.plan?.weekly||[])}catch(e){setError(err(e));setData(null)}finally{setBusy(false)}}
 useEffect(()=>{setData(null);setNotice('');if(id)load(id)},[id]);
 async function save(e){e.preventDefault();setBusy(true);setError('');try{await api.put('/course-study-plans/'+id,{planned_sessions:Number(count),weekly});await load(id);setNotice('Đã lưu số buổi và lịch tuần.')}catch(e){setError(err(e))}finally{setBusy(false)}}
 const name=cid=>data?.classes.find(c=>Number(c.id)===Number(cid))?.name||'Lớp '+cid;
 const update=(i,k,v)=>setWeekly(prev=>prev.map((r,j)=>i===j?{...r,[k]:v}:r));
 const planned=data?.plan?.planned_sessions||0;
 return <main className="page-container">
 <h1 className="h3 mb-2">Lịch học & tiến độ toàn khóa</h1><p className="text-muted">Theo dõi buổi học thực tế, lịch tuần và ngày dự kiến hoàn thành của từng học viên.</p>
 {user?.role==='admin'&&<div className="mb-3"><Button variant="outline-primary" onClick={()=>setShowCatalog(v=>!v)}>Danh mục ca học {showCatalog?"▲":"▼"}</Button></div>}{showCatalog&&<StudyShiftCatalog/>}
 {error&&<Alert variant="danger">{error}</Alert>}{notice&&<Alert variant="success">{notice}</Alert>}
 <Form onSubmit={e=>{e.preventDefault();list(search)}} className="d-flex gap-2 mb-3"><Form.Control placeholder="Tìm tên, mã học viên" value={search} onChange={e=>setSearch(e.target.value)}/><Button type="submit">Tìm</Button></Form>
 <Form.Select value={id} onChange={e=>setParams(e.target.value?{profile:e.target.value}:{})}><option value="">Chọn học viên / khóa học</option>{id&&!rows.some(r=>String(r.id)===id)&&<option value={id}>{data?.profile.fullname||'Học viên đã chọn'}</option>}{rows.map(r=><option key={r.id} value={r.id}>{r.fullname} · {r.student_code} · {r.class_label}</option>)}</Form.Select>
 {busy&&!data&&<Spinner className="mt-3"/>}
 {data&&<><Card className="my-3"><Card.Body>
 <h2 className="h5">{data.profile.fullname} · {data.profile.student_code}</h2><p>{data.classes.map(c=>c.name).join(' + ')} · Bắt đầu {date(data.profile.start_date)}</p>
 <Row className="g-2">{[['Số buổi dự kiến',planned||'Chưa đặt'],['Đã điểm danh',data.actual],['Số ngày đã học',data.actual_days],['Số ngày dự kiến',data.projected_days||'—'],['Còn lại',planned?data.remaining:'—'],['Hạn dự kiến ban đầu',date(data.deadline)],['Dự kiến đủ buổi',date(data.expected_end)],['Ngày hết khóa đăng ký',date(data.profile.end_date)]].map(([l,v])=><Col xs={6} md={4} key={l}><div className="border rounded p-3"><small>{l}</small><div className="fw-bold fs-5">{v}</div></div></Col>)}</Row>
 {!!planned&&<><ProgressBar className="mt-3" now={Math.min(100,data.actual/planned*100)} label={data.actual+'/'+planned}/><div className="mt-2">{data.actual>=planned?<Badge bg="success">Đã đủ buổi</Badge>:<Badge bg="warning" text="dark">Chưa đủ buổi</Badge>}</div></>}
 {data.reservation&&<p className="mt-3 mb-0">Đang bảo lưu · Giữ lại {data.reservation.remaining_days} ngày.</p>}
 {data.plan?.inherited&&<p className="mt-3 mb-0">Lịch lấy từ lớp. Các buổi tăng cường được hiển thị và miễn phí.</p>}
 {data.profile.fee!==null&&!!data.billable_sessions&&!data.sessionMode&&<p className="mt-2 mb-0">Học phí ghi danh {money(data.profile.fee)} · Bình quân {money(data.profile.fee/data.billable_sessions)}/buổi lớp chính.</p>}
 {data.payment&&<p className="mt-2">Còn nợ học phí {money(data.payment.tuition_debt)} · {data.payment.tuition_debt===0?<Badge bg="success">Đã đóng đủ học phí</Badge>:<Badge bg="warning" text="dark">Chưa đóng đủ</Badge>}</p>}
 {data.sessionMode&&<p className="mt-2">Học phí theo buổi vẫn tính theo quy tắc theo tháng đã thiết lập.</p>}
 </Card.Body></Card>
 {data.canEdit&&<Card className="mb-3"><Card.Body><Form onSubmit={save}><h2 className="h5">Thiết lập lịch tuần dự kiến</h2><Form.Label>Số buổi dự kiến toàn khóa</Form.Label><Form.Control required type="number" min="1" max="520" step="1" value={count} onChange={e=>setCount(e.target.value)}/>
 {!data.sessionMode&&Number(count)>0&&<p className="text-success mt-2">Đơn giá phân bổ: {money(data.profile.fee/Number(count))}/buổi</p>}
 <p className="small text-muted">Chọn ngày giờ từng lớp. Lịch dự kiến không tự đăng ký chỗ hoặc thay đổi điểm danh.</p>
 {weekly.map((r,i)=><Row key={i} className="g-2 mb-2 align-items-end"><Col xs={12} md={3}><Form.Label>Lớp</Form.Label><Form.Select value={r.classId} onChange={e=>update(i,'classId',Number(e.target.value))}>{data.classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</Form.Select></Col><Col xs={6} md={2}><Form.Label>Thứ</Form.Label><Form.Select value={r.day} onChange={e=>update(i,'day',Number(e.target.value))}>{days.map((d,j)=><option key={j} value={j}>{d}</option>)}</Form.Select></Col><Col xs={6} md={2}><Form.Label>Bắt đầu</Form.Label><Form.Control required type="time" value={r.start} onChange={e=>update(i,'start',e.target.value)}/></Col><Col xs={6} md={2}><Form.Label>Kết thúc</Form.Label><Form.Control required type="time" value={r.end} onChange={e=>update(i,'end',e.target.value)}/></Col><Col xs={4} md={2}><Form.Label>Số tiết</Form.Label><Form.Control required type="number" min="1" max="12" value={r.periods} onChange={e=>update(i,'periods',Number(e.target.value))}/></Col><Col xs={2} md={1}><Button variant="outline-danger" onClick={()=>setWeekly(weekly.filter((_,j)=>i!==j))}>×</Button></Col></Row>)}
 <Button variant="outline-primary" disabled={!data.classes.length||weekly.length>=28} onClick={()=>setWeekly([...weekly,{classId:Number(data.classes[0].id),day:6,start:'09:00',end:'10:30',periods:2}])}>+ Thêm buổi định kỳ</Button>{' '}<Button type="submit" disabled={busy}>Lưu lịch học</Button></Form></Card.Body></Card>}
 <CourseTimetable projected={data.projected} classes={data.classes} attendance={data.attendance}/>
 <Card className="mb-3"><Card.Body><h2 className="h5">Lịch tuần</h2>{!(data.plan?.weekly||[]).length?<p>Chưa thiết lập lịch tuần.</p>:data.plan.weekly.map((r,i)=><div key={i} className="border-bottom py-2">{days[r.day]} · {name(r.classId)} · {r.start} – {r.end} · {r.periods} tiết</div>)}</Card.Body></Card>
 {[['Lịch dự kiến toàn khóa',data.projected],['Lịch dự kiến các buổi còn lại',data.future],['Lịch đăng ký thực tế',data.bookings],['Buổi đã điểm danh',data.attendance]].map(([title,items])=><Card className="mb-3" key={title}><Card.Body><h2 className="h5">{title} ({items.length})</h2>{!items.length?<p className="text-muted">Chưa có dữ liệu.</p>:<div style={{maxHeight:360,overflow:'auto'}}><Table responsive striped size="sm"><thead><tr><th>#</th><th>Ngày</th><th>Lớp</th><th>Ca học</th><th>Giờ</th><th>Tiết</th></tr></thead><tbody>{items.map((r,i)=><tr key={i}><td>{i+1}</td><td>{date(r.date)}</td><td>{name(r.classId??r.class_id)}</td><td>{r.shiftName||r.shiftCode||"—"}</td><td>{r.start?r.start+' – '+r.end:'—'}</td><td>{r.periods||'—'}</td></tr>)}</tbody></Table></div>}</Card.Body></Card>)}
 </>}
 </main>
}
