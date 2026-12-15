import { useEffect, useState } from 'react';
import { Alert, Form, Row, Col } from 'react-bootstrap';
import api from '../../services/api';

export const classDays = ['Chủ nhật','Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy'];
const days = [1,2,3,4,5,6,0];
export function classTermValue(input) {
  if(typeof input==='string'){try{return JSON.parse(input);}catch{return null;}}
  return input;
}

export default function ClassTermFields({ value, onChange, free, classFee }) {
  const [shifts,setShifts]=useState([]);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    api.get('/course-study-plans/shifts/catalog').then(({data})=>{if(active)setShifts(data.filter(shift=>shift.active));})
      .catch(()=>{if(active)setError('Không tải được danh sách ca học.');});
    return()=>{active=false;};
  },[]);
  const change=(key,next)=>onChange({...value,[key]:next});
  return <section className="border rounded p-3 my-3">
    <Form.Check type="switch" id="enable-class-term" label="Thiết lập lịch học tuần và thời hạn khóa"
      checked={Boolean(value)} onChange={event=>onChange(event.target.checked?{startDate:'',endDate:'',fee:free?0:'',weekly:[]}:null)}/>
    {value&&<>
      {error&&<Alert variant="warning" className="mt-2">{error}</Alert>}
      <Row className="g-2 mt-1">
        <Col><Form.Label htmlFor="class-term-start">Bắt đầu</Form.Label><Form.Control id="class-term-start" required type="date" value={value.startDate} onChange={event=>change('startDate',event.target.value)}/></Col>
        <Col><Form.Label htmlFor="class-term-end">Kết thúc</Form.Label><Form.Control id="class-term-end" required type="date" min={value.startDate} value={value.endDate} onChange={event=>change('endDate',event.target.value)}/></Col>
      </Row>
      {free?<p className="mt-2 mb-1">Lớp tăng cường miễn phí.</p>:classFee===undefined&&<Form.Group className="mt-2">
        <Form.Label htmlFor="class-term-fee">Học phí toàn khóa (đ)</Form.Label>
        <Form.Control id="class-term-fee" required type="number" min={0} max={100000000} step={1} value={value.fee} onChange={event=>change('fee',event.target.value)}/>
      </Form.Group>}
      <div className="mt-3 d-grid gap-2">
        {days.map(day=>{
          const selected=value.weekly.find(slot=>Number(slot.day)===day);
          return <Form.Group key={day} className="d-flex align-items-center gap-2">
            <Form.Label className="mb-0" style={{minWidth:88}} htmlFor={'class-shift-'+day}>{classDays[day]}</Form.Label>
            <Form.Select id={'class-shift-'+day} value={selected?.shiftCode||''} onChange={event=>{
              const rest=value.weekly.filter(slot=>Number(slot.day)!==day);
              change('weekly',event.target.value?[...rest,{day,shiftCode:event.target.value}]:rest);
            }}>
              <option value="">Không học</option>
              {selected&&!shifts.some(shift=>shift.code===selected.shiftCode)&&<option value={selected.shiftCode}>{selected.shiftName||selected.shiftCode}</option>}
              {shifts.map(shift=><option key={shift.code} value={shift.code}>{shift.name} · {shift.start}–{shift.end}</option>)}
            </Form.Select>
          </Form.Group>;
        })}
      </div>
      <Form.Text>Học viên kế thừa lịch lớp. Học phí ghi danh tính theo số buổi lớp chính còn lại trong kỳ.</Form.Text>
    </>}
  </section>;
}
