import { useEffect, useMemo, useState } from 'react';
import { Modal, Form, Button, Alert, Spinner } from 'react-bootstrap';
import { studentService } from '../../services';
import { subjectLabel } from './studentConstants';

export default function TransferClassModal({
  show,
  onHide,
  student,
  classes,
  courses,
  onSuccess,
}) {
  const [targetClassId, setTargetClassId] = useState('');
  const [feePolicy,setFeePolicy]=useState('keep');
  const [studentCode,setStudentCode]=useState('');
  const [renew, setRenew] = useState(false);
  const [next, setNext] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const availableClasses = useMemo(() => {
    if (!student) return [];
    return classes.filter(
      (c) => c.subject === student.subject && c.class_kind!=='enrichment' && (renew || Number(c.id) !== Number(student.class_id)),
    );
  }, [classes, student, renew]);

  useEffect(() => {
    if (!show) return;
    setError('');
    setTargetClassId('');
    setRenew(student?.enrollment_status === 'expired');
    setFeePolicy('keep');setStudentCode(student?.student_code||'');
    setNext({course_id:student?.course_id || '',start_date:new Date(Date.now()+25200000).toISOString().slice(0,10),tuition:student?.fee_after_discount ?? '',books:0});
  }, [show, student]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetClassId) {
      setError('Vui lòng chọn lớp đích');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await studentService.transferClass(student.id, {
        class_id: parseInt(targetClassId, 10),
        fee_policy:feePolicy,student_code:studentCode.trim(),
        ...(renew ? {next_course:{...next,course_id:Number(next.course_id),tuition:Number(next.tuition),books:Number(next.books)}} : {}),
      });
      alert(res.data.message);
      onSuccess();
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể chuyển lớp');
    } finally {
      setSaving(false);
    }
  };

  if (!student) return null;

  const currentClassName = student.linked_class_name || student.class_label || '—';

  return (
    <Modal show={show} onHide={onHide} scrollable size="lg">
      <Modal.Header closeButton>
        <Modal.Title>Chuyển lớp học viên</Modal.Title>
      </Modal.Header>
      <Form onSubmit={handleSubmit}>
        <Modal.Body>
          {error && <Alert variant="danger" className="py-2">{error}</Alert>}

          <Alert variant="light" className="border small">
            <div><strong>Học viên:</strong> {student.fullname} ({student.student_code})</div>
            <div><strong>Môn:</strong> {student.subject_label || subjectLabel(student.subject)}</div>
            <div><strong>Lớp hiện tại:</strong> {currentClassName}</div>
          </Alert>

          <Form.Check type="checkbox" className="mb-3" checked={renew}
            label="Kết thúc khóa cũ và đăng ký khóa mới" onChange={e=>{setRenew(e.target.checked);setTargetClassId('');}}/>
          {renew && <div className="border rounded p-3 mb-3">
            <div className="fw-semibold mb-2">Công nợ khóa trước: {Number(student.total_debt||0).toLocaleString('vi-VN')} đ</div>
            <div className="small mb-2">Giữ nguyên tài khoản và phiếu thu cũ. Công nợ cũ được thu trước; không chuyển khoản tiền đã đóng sang khóa mới.</div>
            <Form.Label>Khóa học mới</Form.Label>
            <Form.Select required value={next.course_id??''} onChange={e=>setNext({...next,course_id:e.target.value})}>
              <option value="">Chọn khóa học</option>
              {(courses||[]).filter(c=>c.subject===student.subject&&c.is_active).map(c=><option key={c.id} value={c.id}>{c.name} ({c.duration_months} tháng)</option>)}
            </Form.Select>
            {[['start_date','Ngày bắt đầu','date'],['tuition','Học phí khóa mới (đ)','number'],['books','Tiền sách khóa mới (đ)','number']].map(([key,label,type])=><Form.Group key={key} className="mt-2">
              <Form.Label>{label}</Form.Label><Form.Control required type={type} min={type==='number'?0:undefined} step={type==='number'?1:undefined} value={next[key]??''} onChange={e=>setNext({...next,[key]:e.target.value})}/>
            </Form.Group>)}
            <div className="mt-2 fw-semibold">Tổng cần thu dự kiến: {(Number(student.total_debt||0)+Number(next.tuition||0)+Number(next.books||0)).toLocaleString('vi-VN')} đ</div>
          </div>}
          {!renew&&<Form.Group className="mb-3">
            <Form.Label>Học phí khi chuyển lớp</Form.Label>
            <Form.Select value={feePolicy} onChange={event=>setFeePolicy(event.target.value)}>
              <option value="keep">Giữ nguyên học phí hiện tại</option>
              <option value="destination">Tính theo số buổi còn lại của lớp mới</option>
            </Form.Select>
            <Form.Text>Các khoản đã đóng tiếp tục được đối soát trên hồ sơ hiện tại.</Form.Text>
          </Form.Group>}
          <Form.Group className="mb-3">
            <Form.Label>Mã học viên</Form.Label>
            <Form.Control value={studentCode} onChange={event=>setStudentCode(event.target.value)}
              maxLength={50} placeholder={student.student_code}/>
            <Button type="button" size="sm" variant="outline-secondary" className="mt-2"
              onClick={async()=>{
                try{
                  const prefix=String(student.student_code||'HG').slice(0,2);
                  const {data}=await studentService.getNextCode(student.subject,prefix);
                  setStudentCode(data.next_code);
                }catch(error){setError(error.response?.data?.message||'Không thể lấy mã gợi ý.');}
              }}>Gợi ý mã mới</Button>
            <Form.Text className="d-block">Để nguyên hoặc bỏ trống để giữ mã hiện tại.</Form.Text>
          </Form.Group>
          {availableClasses.length === 0 ? (
            <Alert variant="warning" className="mb-0">
              Không có lớp khác cùng môn để chuyển. Tạo thêm lớp hoặc cập nhật môn cho lớp.
            </Alert>
          ) : (
            <Form.Group>
              <Form.Label>Chuyển sang lớp <span className="text-danger">*</span></Form.Label>
              <Form.Select
                value={targetClassId}
                onChange={(e) => setTargetClassId(e.target.value)}
                required
              >
                <option value="">— Chọn lớp đích —</option>
                {availableClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Form.Select>
              <Form.Text className="text-muted">
                Học viên sẽ rời lớp cũ nếu chọn lớp khác; thông tin và lịch sử đã lưu được giữ nguyên.
              </Form.Text>
            </Form.Group>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onHide}>Hủy</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={saving || availableClasses.length === 0}
          >
            {saving ? <><Spinner size="sm" className="me-2" />Đang chuyển...</> : 'Xác nhận chuyển lớp'}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
