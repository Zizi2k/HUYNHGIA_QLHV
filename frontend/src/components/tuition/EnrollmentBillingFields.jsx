import { Form, Alert } from 'react-bootstrap';
export const billingFields={billing_mode:'course',enrichment_class_id:'',main_sessions:'',enrichment_sessions:''};
export function EnrollmentBillingFields({form,onChange,classes,mainClassId}) {
  const main=classes.find(c=>String(c.id)===String(mainClassId));
  const options=classes.filter(c=>c.class_kind==='enrichment'&&c.subject===main?.subject&&c.management_type===main?.management_type&&String(c.id)!==String(mainClassId));
  return <div className="border rounded p-3 my-3">
    <h6 className="fw-bold">Học phí theo khóa</h6>
    {main?.class_kind==='enrichment'&&<Alert variant="warning" className="mt-2">Chọn lớp chính để đăng ký học phí. Thêm học viên hiện có vào lớp tăng cường qua danh sách thành viên.</Alert>}
    <Form.Label className="mt-2">Lớp tăng cường liên kết</Form.Label>
    <Form.Select value={form.enrichment_class_id||''} onChange={e=>onChange('enrichment_class_id',e.target.value)}>
      <option value="">Không có lớp tăng cường</option>{options.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </Form.Select>
    <Form.Text>Lớp tăng cường miễn phí. Hệ thống tính phí phần còn lại của lớp chính nếu lớp đã có lịch khóa.</Form.Text>
  </div>;
}
