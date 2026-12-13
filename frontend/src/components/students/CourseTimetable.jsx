import {useMemo,useState,useEffect} from 'react';
import {Badge,Button,Card} from 'react-bootstrap';
import './CourseTimetable.css';
import { useBranding } from '../../context/BrandingContext';
import StudioWeekGrid from './StudioWeekGrid';
const days=['Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7','Chủ nhật'];
const date=v=>v?.split('-').reverse().join('/');
const add=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)};
export default function CourseTimetable({projected,classes,attendance}){
 const studio = useBranding().systemAppearance.dashboard === 'studio';
 const [index,setIndex]=useState(0);
 const weeks=useMemo(()=>{const map=new Map();projected.forEach((r,i)=>{const d=new Date(r.date+'T00:00:00Z'),m=add(r.date,-((d.getUTCDay()+6)%7));if(!map.has(m))map.set(m,[]);map.get(m).push({...r,number:i+1})});return [...map.entries()]},[projected]);
 useEffect(()=>setIndex(0),[projected]);
 if(!weeks.length)return null;
 const [m,rows]=weeks[Math.min(index,weeks.length-1)];
 const attended=new Set(attendance.map(r=>r.date+':'+r.class_id));
 const name=id=>classes.find(c=>Number(c.id)===Number(id));
 const sessions=projected.length,periods=projected.reduce((a,r)=>a+Number(r.periods||0),0);
 return <Card className="study-timetable mb-4"><Card.Body>
 <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"><div><h2 className="h5 mb-1">Thời khóa biểu toàn khóa</h2><div className="text-muted small">{sessions} buổi · {periods} tiết · {weeks.length} tuần có lịch</div></div><div className="d-flex gap-2 align-items-center"><Button variant="outline-primary" size="sm" disabled={index===0} onClick={()=>setIndex(i=>i-1)}>‹</Button><span className="fw-semibold">Tuần {Math.min(index+1,weeks.length)}/{weeks.length}</span><Button variant="outline-primary" size="sm" disabled={index>=weeks.length-1} onClick={()=>setIndex(i=>i+1)}>›</Button></div></div>
 <div className="study-timetable-range">{date(m)} — {date(add(m,6))}</div>
 {studio ? <StudioWeekGrid days={days} dates={days.map((_, i) => add(m, i))} rows={rows} classes={classes} attended={attended} /> : <div className="study-timetable-grid">{days.map((day,i)=>{const d=add(m,i);return <div className="study-timetable-day" key={d}><header><strong>{day}</strong><small>{date(d).slice(0,5)}</small></header>{rows.filter(r=>r.date===d).map(r=>{const cls=name(r.classId);return <div className={'study-timetable-event '+(cls?.class_kind==='enrichment'?'extra':'main')} key={r.number}><span className="small fw-bold">Buổi {r.number} · {cls?.class_kind==='enrichment'?'Tăng cường':'Lớp chính'}</span><strong>{cls?.name||'Lớp học'}</strong><span>{r.shiftName||r.shiftCode||'Ca học'}</span><span>{r.start} – {r.end}</span><span>{r.periods} tiết</span>{attended.has(r.date+':'+r.classId)&&<Badge bg="success">Đã học</Badge>}</div>})}{!rows.some(r=>r.date===d)&&<span className="study-timetable-empty">Không có lịch</span>}</div>})}</div>}
 <div className="d-flex gap-3 flex-wrap mt-3 small"><span><span className="study-dot main"/> Lớp chính</span><span><span className="study-dot extra"/> Lớp tăng cường</span><span className="text-muted">Lịch dự kiến, không phải đặt chỗ thực tế.</span></div>
 </Card.Body></Card>
}
