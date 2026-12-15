import { classTermValue } from '../class/ClassTermFields';
import WeeklyShiftFields from './WeeklyShiftFields';
import { billingFields, EnrollmentBillingFields } from '../tuition/EnrollmentBillingFields';
import { useEffect, useMemo, useState } from 'react';
import {
  Modal, Form, Button, Alert, Spinner, Row, Col,
} from 'react-bootstrap';
import { useAuth } from '../../context/AuthContext';
import { classService, studentService, tuitionService } from '../../services';
import {
  SUBJECT_OPTIONS, CODE_PREFIX_OPTIONS, calcEndDate, formatDateVi, todayDateValue,
} from './studentConstants';
import { applyTuitionFieldChange, isFeeAfterAutoCalculated } from '../tuition/tuitionDiscountCalc';
import { lockedCodePrefix, isScopedUser } from '../../utils/adminScope';

const emptyTuition = {
  planned_sessions:'', weekly_selection:[],
  ...billingFields,
  enrichment_class: '',
  current_class: '',
  base_fee: '',
  fee_before_discount: '',
  fee_after_discount: '',
  book_fee: '',
  discount_id: '',
  discount_reason: '',
};

const emptyForm = {
  subject: 'english',
  code_prefix: 'HG',
  class_id: '',
  course_id: '',
  start_date: todayDateValue(),
  code: '',
  fullname: '',
  phone: '',
  zalo: '',
  ...emptyTuition,
};

export default function AddEnrollmentModal({
  show,
  onHide,
  onSuccess,
  classes,
  courses,
  editStudent,
}) {
  const { user } = useAuth();
  const forcedPrefix = lockedCodePrefix(user);
  const prefixLocked = isScopedUser(user);

  const [form, setForm] = useState(emptyForm);
  const [discounts, setDiscounts] = useState([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isEdit = !!editStudent;

  const currentClass=classes.find(item=>String(item.id)===String(form.class_id));
  const classTerm=!isEdit&&currentClass?.management_type==='center'&&classTermValue(currentClass.class_term);
  const freeClass=!isEdit&&currentClass?.class_kind==='enrichment';
  const priced=!isEdit&&currentClass?.management_type==='center'&&(Boolean(classTerm)||currentClass?.class_fee!=null);
  const automatic=priced||freeClass;
  const [quote,setQuote]=useState(null),[quoteError,setQuoteError]=useState('');
  useEffect(()=>{
    setQuote(null);setQuoteError('');
    if(!show||!priced||!form.start_date)return;
    let active=true;
    classService.quoteEnrollment(form.class_id,form.start_date).then(({data})=>{if(active)setQuote(data);})
      .catch(err=>{if(active)setQuoteError(err.response?.data?.message||'Không thể tính học phí.');});
    return()=>{active=false;};
  },[show,priced,currentClass?.class_fee,classTerm?.startDate,classTerm?.endDate,form.class_id,form.start_date]);

  const filteredClasses = useMemo(
    () => classes.filter((c) => !form.subject || c.subject === form.subject),
    [classes, form.subject],
  );

  const filteredCourses = useMemo(
    () => courses.filter((c) => c.subject === form.subject && c.is_active),
    [courses, form.subject],
  );

  const selectedCourse = useMemo(
    () => filteredCourses.find((c) => String(c.id) === String(form.course_id)),
    [filteredCourses, form.course_id],
  );

  const endDatePreview = useMemo(
    () => calcEndDate(form.start_date, selectedCourse?.duration_months),
    [form.start_date, selectedCourse],
  );

  useEffect(() => {
    if (!show) return;

    setError('');
    if (editStudent) {
      setForm({
        subject: editStudent.subject,
        code_prefix: editStudent.student_code?.toUpperCase().startsWith('EG') ? 'EG' : 'HG',
        class_id: editStudent.class_id || '',
        course_id: editStudent.course_id || '',
        start_date: editStudent.start_date?.slice(0, 10) || todayDateValue(),
        code: editStudent.student_code,
        fullname: editStudent.fullname,
        phone: editStudent.phone || '',
        zalo: editStudent.zalo || '',
        enrichment_class: editStudent.enrichment_class || '',
        enrichment_class_id: classes.find(c=>c.name===editStudent.enrichment_class&&c.subject===editStudent.subject&&c.class_kind==='enrichment')?.id || '',
        enrichment_dirty: false,
        planned_sessions:editStudent.planned_sessions||'',
        enrichment_effective_month:todayDateValue().slice(0,7),
        main_sessions:'',enrichment_sessions:'',
        current_class: editStudent.current_class || '',
        base_fee: editStudent.base_fee ?? '',
        fee_before_discount: editStudent.fee_before_discount ?? '',
        fee_after_discount: editStudent.fee_after_discount ?? '',
        book_fee: editStudent.book_fee ?? '',
        discount_id: editStudent.discount_id || '',
        discount_reason: editStudent.discount_reason || '',
      });
      tuitionService.getDiscounts().then((res) => setDiscounts(res.data));
      return;
    }

    setForm({ ...emptyForm, code_prefix: forcedPrefix || 'HG' });
    setLoadingMeta(true);
    const initialPrefix = forcedPrefix || 'HG';
    Promise.all([
      tuitionService.getDiscounts(),
      studentService.getNextCode('english', initialPrefix),
    ])
      .then(([discountRes, codeRes]) => {
        setDiscounts(discountRes.data);
        setForm((prev) => ({
          ...prev,
          code: codeRes.data.next_code,
          subject: codeRes.data.subject,
          code_prefix: initialPrefix,
        }));
      })
      .catch(() => setError('Không thể tải dữ liệu ban đầu'))
      .finally(() => setLoadingMeta(false));
  }, [show, editStudent, forcedPrefix]);

  const loadNextCode = async (subject, codePrefix = form.code_prefix) => {
    try {
      const res = await studentService.getNextCode(subject, codePrefix);
      setForm((prev) => ({ ...prev, code: res.data.next_code, subject, code_prefix: codePrefix }));
    } catch {
      setError('Không thể lấy mã học viên tiếp theo');
    }
  };

  const handleSubjectChange = (subject) => {
    setForm((prev) => ({
      ...prev,
      subject,
      class_id: '',
      enrichment_class_id:'',
      course_id: '',
    }));
    if (!isEdit) loadNextCode(subject, form.code_prefix);
  };

  const handlePrefixChange = (codePrefix) => {
    setForm((prev) => ({ ...prev, code_prefix: codePrefix }));
    if (!isEdit) loadNextCode(form.subject, codePrefix);
  };

  const handleChange = (field, value) => {
    setForm((prev) => applyTuitionFieldChange(field==='class_id'?{...prev,enrichment_class_id:'',enrichment_dirty:true,weekly_selection:[]}:field==='enrichment_class_id'?{...prev,enrichment_dirty:true,weekly_selection:(prev.weekly_selection||[]).filter(r=>Number(r.classId)===Number(prev.class_id))}:field==='main_sessions'||field==='enrichment_sessions'?{...prev,enrichment_dirty:true}:prev, field, value, discounts));
  };

  const feeAfterAuto = isFeeAfterAutoCalculated(form.discount_id);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const tuition = {
        ...(!isEdit?{billing_mode:form.billing_mode,enrichment_class_id:form.enrichment_class_id,main_sessions:form.main_sessions,enrichment_sessions:form.enrichment_sessions}:{}),
        ...(isEdit&&form.enrichment_dirty?{enrichment_class_id:form.enrichment_class_id,enrichment_effective_month:form.enrichment_effective_month,main_sessions:form.main_sessions,enrichment_sessions:form.enrichment_sessions}:{}),
        planned_sessions:form.planned_sessions,
        ...(!isEdit&&form.weekly_selection?.length?{weekly_selection:form.weekly_selection}:{}),
        enrichment_class: form.enrichment_class,
        current_class: form.current_class,
        base_fee: form.base_fee,
        fee_before_discount: form.fee_before_discount,
        fee_after_discount: form.fee_after_discount,
        book_fee: form.book_fee,
        discount_id: form.discount_id || null,
        discount_reason: form.discount_reason,
      };

      if (isEdit) {
        await studentService.updateEnrollment(editStudent.id, {
          class_id: form.class_id || null,
          course_id: form.course_id,
          start_date: form.start_date,
          fullname: form.fullname,
          phone: form.phone,
          zalo: form.zalo,
          student_code: form.code.trim().toUpperCase(),
          tuition,
        });
      } else {
        await studentService.createEnrollment({
          subject: form.subject,
          class_id: parseInt(form.class_id, 10),
          course_id: parseInt(form.course_id, 10),
          start_date: form.start_date,
          code: form.code,
          fullname: form.fullname,
          phone: form.phone,
          zalo: form.zalo,
          tuition,
        });
      }
      onSuccess();
      onHide();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu học viên');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide} size="lg" className="scrollable-form-modal">
      <Modal.Header closeButton>
        <Modal.Title>{isEdit ? 'Cập nhật học viên' : 'Thêm học viên mới'}</Modal.Title>
      </Modal.Header>
      <Form onSubmit={handleSubmit}>
        <Modal.Body>
          {error && <Alert variant="danger" className="py-2">{error}</Alert>}
          {!isEdit && (
            <Alert variant="light" className="py-2 small mb-3">
              Học viên học thêm môn mới: nhập <strong>SĐT trùng</strong> với hồ sơ cũ để gộp vào
              cùng một tài khoản đăng nhập. Mỗi môn vẫn có mã riêng (VD: HGTA0001, HGTIN0001).
            </Alert>
          )}
          {loadingMeta ? (
            <div className="text-center py-4"><Spinner animation="border" /></div>
          ) : (
            <>
              <Row className="g-3 mb-3">
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Môn học <span className="text-danger">*</span></Form.Label>
                    <Form.Select
                      value={form.subject}
                      onChange={(e) => handleSubjectChange(e.target.value)}
                      disabled={isEdit}
                      required
                    >
                      {SUBJECT_OPTIONS.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Lớp học <span className="text-danger">*</span></Form.Label>
                    <Form.Select
                      value={form.class_id}
                      onChange={(e) => handleChange('class_id', e.target.value)}
                      required
                    >
                      <option value="">— Chọn lớp —</option>
                      {filteredClasses.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Khóa học <span className="text-danger">*</span></Form.Label>
                    <Form.Select
                      value={form.course_id}
                      onChange={(e) => handleChange('course_id', e.target.value)}
                      required={!automatic}
                    >
                      <option value="">— Chọn khóa —</option>
                      {filteredCourses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.duration_months} tháng)
                        </option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Ngày bắt đầu <span className="text-danger">*</span></Form.Label>
                    <Form.Control
                      type="date"
                      value={form.start_date}
                      onChange={(e) => handleChange('start_date', e.target.value)}
                      required
                    />
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Ngày kết thúc (tự tính)</Form.Label>
                    <Form.Control
                      value={endDatePreview ? formatDateVi(endDatePreview) : '—'}
                      readOnly
                      className="bg-light"
                    />
                  </Form.Group>
                </Col>
              </Row>

              <hr />
              <h6 className="fw-bold mb-3">Thông tin học viên</h6>
              <Row className="g-3">
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Tiền tố mã</Form.Label>
                    <Form.Select
                      value={form.code_prefix}
                      onChange={(e) => handlePrefixChange(e.target.value)}
                      disabled={isEdit || prefixLocked}
                    >
                      {CODE_PREFIX_OPTIONS.filter((p) => p.value).map((p) => (
                        <option key={p.value} value={p.value}>{p.label}</option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Mã học viên <span className="text-danger">*</span></Form.Label>
                    <Form.Control
                      value={form.code}
                      onChange={(e) => handleChange('code', e.target.value.toUpperCase())}
                      placeholder="Để trống để tự cấp mã"
                      required={isEdit}
                    />
                    {!isEdit && (
                      <Form.Text className="text-muted">
                        Dùng mã gợi ý, nhập mã khác hoặc để trống để tự cấp.
                      </Form.Text>
                    )}
                  </Form.Group>
                </Col>
                <Col md={4}>
                  <Form.Group>
                    <Form.Label>Họ tên <span className="text-danger">*</span></Form.Label>
                    <Form.Control
                      value={form.fullname}
                      onChange={(e) => handleChange('fullname', e.target.value)}
                      required
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Số điện thoại</Form.Label>
                    <Form.Control
                      value={form.phone}
                      onChange={(e) => handleChange('phone', e.target.value)}
                      placeholder="Dùng để gộp nhiều môn vào 1 tài khoản"
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Zalo</Form.Label>
                    <Form.Control
                      value={form.zalo}
                      onChange={(e) => handleChange('zalo', e.target.value)}
                    />
                  </Form.Group>
                </Col>
              </Row>

              <hr className="my-4" />
              <h6 className="fw-bold mb-3">Thông tin học phí</h6>
              {!automatic&&<Form.Group className="border rounded p-3 mb-3"><Form.Label>Số buổi dự kiến toàn khóa (chính + tăng cường)</Form.Label><Form.Control type="number" required={!!form.weekly_selection?.length} min="1" max="520" step="1" value={form.planned_sessions||''} onChange={e=>handleChange('planned_sessions',e.target.value)}/>{Number(form.planned_sessions)>0&&<Form.Text className="text-success">Đơn giá phân bổ: {Math.round(Number(form.fee_after_discount||0)/Number(form.planned_sessions)).toLocaleString('vi-VN')} đ/buổi. Lịch tuần thiết lập tại Lịch học & tiến độ.</Form.Text>}</Form.Group>}
              {!isEdit&&<EnrollmentBillingFields form={form} onChange={handleChange} classes={classes} mainClassId={form.class_id}/>}
              {automatic&&<Alert variant="info">
                {freeClass?'Lớp tăng cường miễn phí.':quote?`${quote.total?`Còn ${quote.remaining}/${quote.total} buổi · `:''}Học phí theo lớp ${quote.fee.toLocaleString('vi-VN')} đ${quote.endDate?' · Kết thúc '+quote.endDate:''}`:'Học phí được tính theo số buổi còn lại.'}
              </Alert>}
              {quoteError&&<Alert variant="danger">{quoteError}</Alert>}
              {!isEdit&&!automatic&&<WeeklyShiftFields mainId={form.class_id} extraId={form.enrichment_class_id} classes={classes} value={form.weekly_selection||[]} onChange={v=>handleChange("weekly_selection",v)}/>}
              {isEdit&&editStudent.session_billing&&form.enrichment_dirty&&<div className="border rounded p-3 mb-3">
                <Form.Label>Tháng áp dụng đơn giá/liên kết</Form.Label><Form.Control type="month" min={todayDateValue().slice(0,7)} required value={form.enrichment_effective_month} onChange={e=>handleChange('enrichment_effective_month',e.target.value)}/>
                <Form.Text>Giữ đơn giá hiện có nếu để trống số buổi. Nhập số buổi để chia lại học phí sau giảm cho cả hai lớp.</Form.Text>
                <Row className="mt-2"><Col><Form.Label>Buổi chính/tháng</Form.Label><Form.Control type="number" min="1" max="1000" value={form.main_sessions} onChange={e=>handleChange('main_sessions',e.target.value)}/></Col></Row>
              </div>}
              <Row className="g-3">
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Lớp tăng cường</Form.Label>
                    {isEdit ? <><Form.Select value={form.enrichment_class_id||''} onChange={e=>handleChange('enrichment_class_id',e.target.value)}>
                      <option value="">Không chọn lớp tăng cường</option>
                      {classes.filter(c=>c.subject===form.subject&&c.class_kind==='enrichment'&&String(c.id)!==String(form.class_id)&&c.management_type===classes.find(m=>String(m.id)===String(form.class_id))?.management_type).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                    </Form.Select><Form.Text>Học viên được thêm vào lớp đã chọn khi lưu. Không tạo thêm hồ sơ học phí.</Form.Text>{form.enrichment_class&&!form.enrichment_class_id&&!form.enrichment_dirty&&<Form.Text className="d-block text-warning">Tên lớp cũ: {form.enrichment_class}. Chọn lớp thực tế để liên kết.</Form.Text>}</> : <Form.Control value={form.enrichment_class} readOnly placeholder="Chọn lớp ở phần cách tính học phí phía trên"/>}
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Đang học lớp</Form.Label>
                    <Form.Control
                      value={form.current_class}
                      onChange={(e) => handleChange('current_class', e.target.value)}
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
                      onChange={(e) => handleChange('base_fee', e.target.value)}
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
                      onChange={(e) => handleChange('fee_before_discount', e.target.value)}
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
                      onChange={(e) => handleChange('fee_after_discount', e.target.value)}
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
                      onChange={(e) => handleChange('book_fee', e.target.value)}
                      required
                    />
                  </Form.Group>
                </Col>
                <Col md={6}>
                  <Form.Group>
                    <Form.Label>Mức giảm</Form.Label>
                    <Form.Select
                      value={form.discount_id}
                      onChange={(e) => handleChange('discount_id', e.target.value)}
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
                      onChange={(e) => handleChange('discount_reason', e.target.value)}
                      required={!!form.discount_id}
                    />
                  </Form.Group>
                </Col>
              </Row>
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={onHide}>Hủy</Button>
          <Button type="submit" variant="primary" disabled={saving || loadingMeta || (priced&&!quote)}>
            {saving ? <><Spinner size="sm" className="me-2" />Đang lưu...</> : isEdit ? 'Cập nhật' : 'Thêm học viên'}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
