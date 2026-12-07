import { Form, Row, Col, Alert } from 'react-bootstrap';
export const billingFields={billing_mode:'course',enrichment_class_id:'',main_sessions:'',enrichment_sessions:''};
export function EnrollmentBillingFields({form,onChange,classes,mainClassId}) {
  const main=classes.find(c=>String(c.id)===String(mainClassId));
  const options=classes.filter(c=>c.class_kind==='enrichment'&&c.subject===main?.subject&&c.management_type===main?.management_type&&String(c.id)!==String(mainClassId));
  const count=Number(form.main_sessions||0)+(form.enrichment_class_id?Number(form.enrichment_sessions||0):0);
  const rate=count>0?Number(form.fee_after_discount||0)/count:0;
  return <div className="border rounded p-3 my-3">
    <h6 className="fw-bold">Cách tính học phí</h6>
    <Form.Select value={form.billing_mode||'course'} onChange={e=>onChange('billing_mode',e.target.value)}>
      <option value="course">Theo khóa (trọn gói)</option><option value="session">Theo buổi (theo điểm danh)</option>
    </Form.Select>
    {main?.class_kind==='enrichment'&&<Alert variant="warning" className="mt-2">Chọn lớp chính để đăng ký học phí. Thêm học viên hiện có vào lớp tăng cường qua danh sách thành viên.</Alert>}
    <Form.Label className="mt-2">Lớp tăng cường liên kết</Form.Label>
    <Form.Select value={form.enrichment_class_id||''} onChange={e=>onChange('enrichment_class_id',e.target.value)}>
      <option value="">Không có lớp tăng cường</option>{options.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </Form.Select>
    {form.billing_mode==='session'&&<>
      <p className="small text-muted mt-2">Học phí sau giảm là mức dự kiến cho tổng số buổi của cả hai lớp trong một tháng. Hệ thống tính theo số buổi có mặt/đi muộn.</p>
      <Row className="g-2"><Col><Form.Label>Buổi lớp chính/tháng</Form.Label><Form.Control required type="number" min="1" max="1000" step="1" value={form.main_sessions||''} onChange={e=>onChange('main_sessions',e.target.value)}/></Col>
      {form.enrichment_class_id&&<Col><Form.Label>Buổi tăng cường/tháng</Form.Label><Form.Control required type="number" min="1" max="1000" step="1" value={form.enrichment_sessions||''} onChange={e=>onChange('enrichment_sessions',e.target.value)}/></Col>}</Row>
      <div className="mt-2 fw-semibold">Đơn giá chung: {rate.toLocaleString('vi-VN',{maximumFractionDigits:2})} đ/buổi · {count} buổi dự kiến</div>
    </>}
  </div>;
}
