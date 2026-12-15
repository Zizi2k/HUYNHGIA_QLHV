import WeeklyShiftFields from '../students/WeeklyShiftFields';
import { useEffect, useState } from 'react';
import { classService } from '../../services';
import { billingFields, EnrollmentBillingFields } from '../tuition/EnrollmentBillingFields';
import { Modal, Form, Button, Alert, Spinner, Row, Col } from 'react-bootstrap';
import { calcEndDate, formatDateVi } from '../students/studentConstants';
import { isFeeAfterAutoCalculated } from '../tuition/tuitionDiscountCalc';

const emptyStudentFields = {
  code: '',
  fullname: '',
  phone: '',
  zalo: '',
};

const emptyTuitionFields = {
  planned_sessions:"", weekly_selection:[],
  ...billingFields,
  course_id: '',
  start_date: new Date().toISOString().slice(0, 10),
  enrichment_class: '',
  current_class: '',
  base_fee: '',
  fee_before_discount: '',
  fee_after_discount: '',
  book_fee: '',
  discount_id: '',
  discount_reason: '',
};

export function ClassTuitionFields({ form, discounts, courses, onChange, editing = false, hideEnrichment=false, automatic=false, quote, freeClass=false }) {
  const selectedCourse = courses.find((c) => String(c.id) === String(form.course_id));
  const endDatePreview = quote?.endDate || calcEndDate(form.start_date, selectedCourse?.duration_months);
  const feeAfterAuto = isFeeAfterAutoCalculated(form.discount_id);
  return (
    <>
      <hr className="my-4" />
      <h6 className="fw-bold mb-3">Khóa học & thời hạn</h6>
      <Row className="g-3 mb-3">
        <Col md={6}>
          <Form.Group>
            <Form.Label>Khóa học <span className="text-danger">*</span></Form.Label>
            <Form.Select
              value={form.course_id}
              onChange={(e) => onChange('course_id', e.target.value)}
              required={!editing&&!automatic}
            >
              <option value="">— Chọn khóa —</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.duration_months} tháng)
                </option>
              ))}
            </Form.Select>
          </Form.Group>
        </Col>
        <Col md={3}>
          <Form.Group>
            <Form.Label>Ngày bắt đầu <span className="text-danger">*</span></Form.Label>
            <Form.Control
              type="date"
              value={form.start_date}
              onChange={(e) => onChange('start_date', e.target.value)}
              required={!editing}
            />
          </Form.Group>
        </Col>
        <Col md={3}>
          <Form.Group>
            <Form.Label>Ngày kết thúc</Form.Label>
            <Form.Control
              value={endDatePreview ? formatDateVi(endDatePreview) : '—'}
              readOnly
              className="bg-light"
            />
          </Form.Group>
        </Col>
      </Row>

      <h6 className="fw-bold mb-3">Thông tin học phí</h6>
      {automatic&&<Alert variant="info" className="py-2">
        {freeClass?'Lớp tăng cường miễn phí.':quote?
          `${quote.total?`Còn ${quote.remaining}/${quote.total} buổi · `:''}Học phí theo lớp ${quote.fee.toLocaleString('vi-VN')} đ.`:
          'Học phí được tính tự động theo ngày vào lớp và số buổi còn lại.'}
      </Alert>}
      <Row className="g-3">
        {!hideEnrichment&&<Col md={6}>
          <Form.Group>
            <Form.Label>Lớp tăng cường</Form.Label>
            <Form.Control
              value={form.enrichment_class}
              onChange={(e) => onChange('enrichment_class', e.target.value)}
            />
          </Form.Group>
        </Col>}
        <Col md={6}>
          <Form.Group>
            <Form.Label>Đang học lớp</Form.Label>
            <Form.Control
              value={form.current_class}
              onChange={(e) => onChange('current_class', e.target.value)}
            />
          </Form.Group>
        </Col>
        <Col md={6}>
          <Form.Group>
            <Form.Label>HP ban đầu <span className="text-danger">*</span></Form.Label>
            <Form.Control
              type="number"
              min="0"
              value={automatic?(quote?.fee ?? (freeClass?0:'')):form.base_fee}
              disabled={automatic}
              onChange={(e) => onChange('base_fee', e.target.value)}
              required
            />
          </Form.Group>
        </Col>
        <Col md={6}>
          <Form.Group>
            <Form.Label>HP trước giảm <span className="text-danger">*</span></Form.Label>
            <Form.Control
              type="number"
              min="0"
              value={automatic?(quote?.fee ?? (freeClass?0:'')):form.fee_before_discount}
              disabled={automatic}
              onChange={(e) => onChange('fee_before_discount', e.target.value)}
              required
            />
          </Form.Group>
        </Col>
        <Col md={6}>
          <Form.Group>
            <Form.Label>
              HP sau giảm <span className="text-danger">*</span>
              {feeAfterAuto && <small className="text-muted ms-1">(tự tính)</small>}
            </Form.Label>
            <Form.Control
              type="number"
              min="0"
              value={automatic?(quote?.fee ?? (freeClass?0:'')):form.fee_after_discount}
              disabled={automatic}
              onChange={(e) => onChange('fee_after_discount', e.target.value)}
              readOnly={feeAfterAuto}
              className={feeAfterAuto ? 'bg-light' : ''}
              required
            />
          </Form.Group>
        </Col>
        <Col md={6}>
          <Form.Group>
            <Form.Label>Phí sách <span className="text-danger">*</span></Form.Label>
            <Form.Control
              type="number"
              min="0"
              value={freeClass?0:form.book_fee}
              disabled={freeClass}
              onChange={(e) => onChange('book_fee', e.target.value)}
              required={!automatic}
            />
          </Form.Group>
        </Col>
        <Col md={6}>
          <Form.Group>
            <Form.Label>Mức giảm</Form.Label>
            <Form.Select
              value={form.discount_id}
              onChange={(e) => onChange('discount_id', e.target.value)}
            >
              <option value="">— Không —</option>
              {discounts.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Form.Select>
          </Form.Group>
        </Col>
        <Col md={12}>
          <Form.Group>
            <Form.Label>
              Lý do giảm
              {form.discount_id ? <span className="text-danger"> *</span> : null}
            </Form.Label>
            <Form.Control
              as="textarea"
              rows={2}
              value={form.discount_reason}
              onChange={(e) => onChange('discount_reason', e.target.value)}
              required={!!form.discount_id}
            />
          </Form.Group>
        </Col>
      </Row>
    </>
  );
}

export default function AddStudentModal({
  show,
  onHide,
  withTuition = true,
  configureBilling=false,classId,classTerm,classFee,freeClass=false,manualCode=false,canPlan=false,linkMode=false,onSelectLinked,
  subjectLabel,
  loadingMeta,
  saving,
  error,
  form,
  discounts,
  courses = [],
  onChange,
  onSubmit,
}) {
  const [quote,setQuote]=useState(null),[quoteError,setQuoteError]=useState('');
  const priced=Boolean(classTerm)||classFee!=null;
  const automatic=priced||freeClass;
  useEffect(()=>{
    setQuote(null);setQuoteError('');
    if(!show||!priced||!form.start_date)return;
    let active=true;
    classService.quoteEnrollment(classId,form.start_date).then(({data})=>{if(active)setQuote(data);})
      .catch(err=>{if(active)setQuoteError(err.response?.data?.message||'Không thể tính học phí.');});
    return()=>{active=false;};
  },[show,priced,classFee,classTerm?.startDate,classTerm?.endDate,classId,form.start_date]);
  const [classes,setClasses]=useState([]);
  const [candidates,setCandidates]=useState([]),[search,setSearch]=useState(''),[candidateError,setCandidateError]=useState(''),[searching,setSearching]=useState(false);
  useEffect(()=>{if(!show||!linkMode)return;let cancelled=false;setSearching(true);setCandidateError('');const timer=setTimeout(()=>classService.getLinkedStudents(classId,search).then(r=>{if(!cancelled)setCandidates(r.data);}).catch(e=>{if(!cancelled){setCandidates([]);setCandidateError(e.response?.data?.message||'Không tải được danh sách học viên.');}}).finally(()=>{if(!cancelled)setSearching(false);}),250);return()=>{cancelled=true;clearTimeout(timer);};},[show,linkMode,classId,search]);
  useEffect(()=>{if(!show){setSearch('');setCandidates([]);}},[show]);
  useEffect(()=>{if(show&&configureBilling)classService.getAll().then(r=>setClasses(r.data)).catch(()=>setClasses([]));},[show,configureBilling]);
  return (
    <Modal show={show} onHide={onHide} size={withTuition ? 'lg' : undefined} className={withTuition ? 'scrollable-form-modal' : ''}>
      <Modal.Header closeButton>
        <Modal.Title>{linkMode?'Thêm học viên từ lớp khác':'Thêm học viên'}</Modal.Title>
      </Modal.Header>
      <Form onSubmit={onSubmit}>
        <Modal.Body>
          {(error||quoteError) && <Alert variant="danger" className="py-2">{error||quoteError}</Alert>}
          {loadingMeta ? (
            <div className="text-center py-4"><Spinner animation="border" /></div>
          ) : (
            <>
              {withTuition && subjectLabel && (
                <Alert variant="info" className="py-2 small">
                  Môn học: <strong>{subjectLabel}</strong>. Mã được gợi ý theo môn học.
                </Alert>
              )}

              {linkMode&&<div className="border rounded p-3 mb-3">
                <h6 className="fw-bold">Chọn tài khoản học viên hiện có</h6>
                <Form.Control placeholder="Tìm tên, mã học viên hoặc tên đăng nhập" value={search} onChange={e=>setSearch(e.target.value)} className="mb-2"/>
                <Form.Select value={form.link_user_id||''} onChange={e=>{const student=candidates.find(x=>String(x.id)===e.target.value);if(student)onSelectLinked?.(student);}} disabled={searching}>
                  <option value="">— {searching?'Đang tìm…':'Chọn học viên từ lớp khác'} —</option>
                  {form.link_user_id&&!candidates.some(x=>Number(x.id)===Number(form.link_user_id))&&<option value={form.link_user_id}>{form.fullname}</option>}
                  {candidates.map(s=><option key={s.id} value={s.id}>{s.fullname} · {s.code} · {s.class_names}</option>)}
                </Form.Select>
                {candidateError&&<Alert variant="warning" className="mt-2 mb-0">{candidateError}</Alert>}
                {!searching&&!candidates.length&&!candidateError&&<Form.Text>Không tìm thấy học viên phù hợp.</Form.Text>}
                <Form.Text>Tài khoản và tên đăng nhập cũ giữ nguyên; mã mới và học phí của lớp này được lưu riêng.</Form.Text>
              </div>}
              <Row className="g-3">
                <Col md={withTuition ? 6 : 12}>
                  <Form.Group>
                    <Form.Label>Mã học viên <span className="text-danger">*</span></Form.Label>
                    <Form.Control value={form.code} readOnly={!manualCode} required={!manualCode} maxLength={50}
                      placeholder="Để trống để tự cấp mã" onChange={event=>onChange('code',event.target.value)}/>
                    {manualCode&&<Form.Text>Dùng mã gợi ý, nhập mã khác hoặc để trống để tự cấp.</Form.Text>}
                  </Form.Group>
                </Col>
                <Col md={withTuition ? 6 : 12}>
                  <Form.Group>
                    <Form.Label>Họ tên <span className="text-danger">*</span></Form.Label>
                    <Form.Control
                      value={form.fullname} readOnly={linkMode}
                      onChange={(e) => onChange('fullname', e.target.value)}
                      placeholder="VD: Nguyễn Văn A"
                      required
                    />
                  </Form.Group>
                </Col>
                <Col md={withTuition ? 6 : 12}>
                  <Form.Group>
                    <Form.Label>Số điện thoại</Form.Label>
                    <Form.Control
                      value={form.phone} readOnly={linkMode}
                      onChange={(e) => onChange('phone', e.target.value)}
                      placeholder="VD: 0901234567"
                    />
                  </Form.Group>
                </Col>
                <Col md={withTuition ? 6 : 12}>
                  <Form.Group>
                    <Form.Label>Zalo</Form.Label>
                    <Form.Control
                      value={form.zalo} readOnly={linkMode}
                      onChange={(e) => onChange('zalo', e.target.value)}
                      placeholder="Số Zalo hoặc tên Zalo"
                    />
                  </Form.Group>
                </Col>
              </Row>

              {withTuition && (
                <><ClassTuitionFields form={form} discounts={discounts} courses={courses} onChange={onChange} hideEnrichment={linkMode||automatic} automatic={automatic} quote={quote} freeClass={freeClass} />{canPlan&&!automatic&&<Form.Group className="border rounded p-3 my-3"><Form.Label>Số buổi dự kiến toàn khóa</Form.Label><Form.Control type="number" required={!!form.weekly_selection?.length} min="1" max="520" value={form.planned_sessions||""} onChange={e=>onChange("planned_sessions",e.target.value)}/>{Number(form.planned_sessions)>0&&<Form.Text>Đơn giá phân bổ: {Math.round(Number(form.fee_after_discount||0)/Number(form.planned_sessions)).toLocaleString("vi-VN")} đ/buổi</Form.Text>}</Form.Group>}{configureBilling&&!freeClass&&<EnrollmentBillingFields form={form} onChange={onChange} classes={classes} mainClassId={classId}/>} {canPlan&&!automatic&&<WeeklyShiftFields mainId={classId} extraId={form.enrichment_class_id} classes={classes} value={form.weekly_selection||[]} onChange={v=>onChange("weekly_selection",v)}/>}</>
              )}
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onHide}>Hủy</Button>
          <Button type="submit" variant="primary" disabled={saving || loadingMeta || (priced&&!quote) || (linkMode&&(!form.link_user_id||!form.code))}>
            {saving ? <><Spinner size="sm" className="me-2" />Đang lưu...</> : 'Thêm'}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}

export { emptyStudentFields, emptyTuitionFields };
