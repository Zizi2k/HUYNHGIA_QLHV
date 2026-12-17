import { useEffect, useState } from 'react';
import { tuitionService } from '../../services';
import { Modal, Table, Button, Badge, Alert, Row, Col, Form } from 'react-bootstrap';
import { formatMoney, PAYMENT_TYPE_LABELS, displayBookNo, displayReceiptNo } from './tuitionConstants';

const receiptFields = [
  ['unitName', 'Đơn vị', 150], ['unitAddress', 'Địa chỉ đơn vị', 250],
  ['payerName', 'Họ và tên người nộp tiền', 150], ['studentCode', 'Mã học sinh trên phiếu', 50],
  ['studentClass', 'Lớp', 120], ['courseName', 'Khóa học', 150],
  ['courseStart', 'Từ ngày', 30], ['courseEnd', 'Đến ngày', 30],
  ['payerAddress', 'Địa chỉ người nộp', 250], ['reason', 'Lý do nộp', 300],
  ['attachments', 'Kèm theo', 200], ['originalDocuments', 'Chứng từ gốc', 80],
  ['directorName', 'Giám đốc', 150], ['accountantName', 'Kế toán trưởng', 150],
  ['payerSignatureName', 'Tên dưới ô Người nộp tiền', 150], ['treasurerName', 'Thủ quỹ', 150],
];

export default function ReceiptListModal({
  show, onHide, payments, profileId, onViewReceipt, onEditPayment, onDeletePayment,
}) {
  const [sending,setSending]=useState(null);
  const [notice,setNotice]=useState(null);
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState('');
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  function closeDraft() {
    setDraft(null);
    setPreview('');
    setNotice(null);
  }
  async function editBeforeSending(payment) {
    setSending(payment.id);
    setNotice(null);
    try {
      const { data } = await tuitionService.getReceiptDraft(profileId, payment.id);
      const fields = { ...data, ...data.org };
      const details = Object.fromEntries(receiptFields.map(([key]) => [key, fields[key] || '']));
      setDraft({ payment, details });
    } catch (error) {
      setNotice({ message: error.response?.data?.message || 'Không thể tải nội dung phiếu thu.', variant: 'danger' });
    } finally {
      setSending(null);
    }
  }
  async function previewDraft() {
    setSending(draft.payment.id);
    setNotice(null);
    try {
      const { data } = await tuitionService.previewReceiptDraft(profileId, draft.payment.id, draft.details);
      setPreview(URL.createObjectURL(data));
    } catch {
      setNotice({ message: 'Không thể xem trước phiếu thu. Vui lòng kiểm tra nội dung đã nhập.', variant: 'danger' });
    } finally {
      setSending(null);
    }
  }
  if (!payments?.length) return null;
  async function send(id, details){
    setSending(id);setNotice(null);
    try{const {data}=await tuitionService.sendReceipt(profileId,id,details);closeDraft();setNotice({message:data.message,variant:'success'});}
    catch(error){setNotice({message:error.response?.data?.message||'Không thể gửi phiếu thu.',variant:'danger'});}
    finally{setSending(null);}
  }

  return (
    <Modal show={show} onHide={sending == null ? () => { closeDraft(); onHide(); } : undefined} size="xl" scrollable>
      <Modal.Header closeButton={sending == null}>
        <Modal.Title>{draft ? 'Sửa phiếu thu trước khi gửi' : 'Phiếu thu'}</Modal.Title>
      </Modal.Header>
      <Modal.Body className="p-0">
        {notice&&<Alert className="m-2" variant={notice.variant}>{notice.message}</Alert>}
        {draft ? <div className="p-3">
          <p className="mb-2">Các chỉnh sửa dưới đây áp dụng cho bản PDF. Người nhận vẫn là tài khoản học viên đã liên kết với hồ sơ.</p>
          <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
            <strong>{displayBookNo(draft.payment)} / {displayReceiptNo(draft.payment)} · {formatMoney(draft.payment.amount)} đ</strong>
            <Button size="sm" variant="outline-secondary" disabled={sending != null}
              onClick={() => { const payment = draft.payment; closeDraft(); onEditPayment(payment); }}>Sửa thông tin khoản thu</Button>
          </div>
          <Row className="g-3">
            {receiptFields.map(([key, label, max]) => <Col xs={12} md={6} key={key}>
              <Form.Group controlId={`receipt-draft-${key}`}>
                <Form.Label>{label}</Form.Label>
                <Form.Control value={draft.details[key]} maxLength={max} disabled={sending != null}
                  onChange={event => {
                    const value = event.target.value;
                    setPreview('');
                    setDraft(previous => ({ ...previous, details: { ...previous.details, [key]: value } }));
                  }} />
              </Form.Group>
            </Col>)}
          </Row>
          {preview && <iframe className="w-100 border rounded mt-3" style={{ height: '60vh' }} src={preview} title="Xem trước phiếu thu PDF" />}
        </div> : <Table responsive hover className="mb-0">
          <thead className="table-light">
            <tr>
              <th>Quyển số</th>
              <th>Số</th>
              <th>Ngày thu</th>
              <th>Tháng</th>
              <th>Loại</th>
              <th className="text-end">Số tiền</th>
              <th style={{ minWidth: 180 }}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td>{displayBookNo(p)}</td>
                <td>{displayReceiptNo(p)}</td>
                <td>{new Date(p.payment_date).toLocaleDateString('vi-VN')}</td>
                <td>{String(p.period_month || '').slice(0, 7)}</td>
                <td>
                  <Badge bg="light" text="dark">
                    {PAYMENT_TYPE_LABELS[p.payment_type] || p.payment_type}
                  </Badge>
                </td>
                <td className="text-end">{formatMoney(p.amount)} đ</td>
                <td className="text-nowrap">
                  <Button size="sm" variant="outline-primary" className="me-1" onClick={() => onViewReceipt(p.id)}>
                    <i className="bi bi-file-earmark-pdf me-1" />
                    Xem
                  </Button>
                  {profileId&&<Button size="sm" variant="outline-success" className="me-1" disabled={sending!=null} onClick={() => editBeforeSending(p)}>Sửa và gửi</Button>}
                  <Button size="sm" variant="outline-secondary" className="me-1" onClick={() => onEditPayment(p)}>
                    Sửa
                  </Button>
                  <Button size="sm" variant="outline-danger" onClick={() => onDeletePayment(p)}>
                    Xóa
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>}
      </Modal.Body>
      {draft && <Modal.Footer>
        <Button variant="secondary" disabled={sending != null} onClick={closeDraft}>Quay lại</Button>
        <Button variant="outline-primary" disabled={sending != null} onClick={previewDraft}>Xem trước PDF</Button>
        <Button variant="success" disabled={sending != null}
          onClick={() => send(draft.payment.id, draft.details)}>Lưu và gửi học viên</Button>
      </Modal.Footer>}
    </Modal>
  );
}
