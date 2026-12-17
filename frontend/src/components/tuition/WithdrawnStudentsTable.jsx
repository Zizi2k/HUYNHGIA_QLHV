import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import { useNavigate } from 'react-router-dom';
import { feeDebtService } from '../../services';
import { SUBJECT_OPTIONS } from './tuitionConstants';
import DataTable, { DataTableEmpty } from '../common/DataTable';

const branches = { HG: 'LHG (HG)', EG: 'EGC (EG)' };

export default function WithdrawnStudentsTable() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subject, setSubject] = useState('');
  const [branch, setBranch] = useState('');
  const [returning, setReturning] = useState(null);
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    feeDebtService.listWithdrawn().then(({ data }) => setRows(data))
      .catch(() => setError('Không tải được danh sách học viên đã nghỉ.'))
      .finally(() => setLoading(false));
  }, []);

  const visible = rows.filter(row => (!subject || row.subject === subject) &&
    (!branch || (row.branch || 'unknown') === branch));

  async function openReturn(row) {
    setError('');
    setReturning(row);
    setClasses([]);
    setClassId('');
    setBusy(true);
    try {
      const { data } = await feeDebtService.getReturnClasses(row.id);
      setClasses(data);
    } catch (err) {
      setError(err.response?.data?.message || 'Không tải được lớp ghi danh.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Xóa vĩnh viễn hồ sơ đã nghỉ của ${row.fullname} (${row.student_code})? Danh sách này sẽ không còn giữ mã để ghi danh lại.`)) return;
    setError('');
    setBusy(true);
    try {
      await feeDebtService.deleteWithdrawn(row.id);
      setRows(previous => previous.filter(item => item.id !== row.id));
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xóa hồ sơ đã nghỉ.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    {!returning && error && <Alert variant="danger">{error}</Alert>}
    <div className="d-flex gap-2 flex-wrap mb-3">
      <Form.Select className="w-auto" aria-label="Lọc môn" value={subject} onChange={event => setSubject(event.target.value)}>
        <option value="">Tất cả môn</option>
        {SUBJECT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Form.Select>
      <Form.Select className="w-auto" aria-label="Lọc chi nhánh" value={branch} onChange={event => setBranch(event.target.value)}>
        <option value="">Tất cả chi nhánh</option>
        {Object.entries(branches).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        <option value="unknown">Chưa xác định</option>
      </Form.Select>
    </div>
    <DataTable title="Học viên đã nghỉ và hết nợ" count={visible.length} loading={loading}>
      <thead><tr><th>Học viên</th><th>Mã học viên</th><th>Môn</th><th>Chi nhánh</th><th>Lớp cũ</th><th>Thao tác</th></tr></thead>
      <tbody>
        {visible.map(row => <tr key={row.id}>
          <td>{row.fullname}</td><td>{row.student_code}</td>
          <td>{SUBJECT_OPTIONS.find(item => item.value === row.subject)?.label || row.subject}</td>
          <td>{branches[row.branch] || 'Chưa xác định'}</td><td>{row.class_name || '—'}</td>
          <td>
            <Button size="sm" className="me-2" variant="outline-primary" disabled={busy} onClick={() => openReturn(row)}>Quay lại học</Button>
            <Button size="sm" variant="outline-danger" disabled={busy} onClick={() => remove(row)}>Xóa vĩnh viễn</Button>
          </td>
        </tr>)}
        {!visible.length && <DataTableEmpty colSpan={6} message="Chưa có học viên đã nghỉ phù hợp." />}
      </tbody>
    </DataTable>
    {returning && <Modal show onHide={busy ? undefined : () => setReturning(null)}>
      <Form onSubmit={event => {
        event.preventDefault();
        if (classId) navigate(`/classes/${classId}?tab=members&withdrawn_id=${returning.id}`);
      }}>
        <Modal.Header closeButton={!busy}><Modal.Title>Quay lại học</Modal.Title></Modal.Header>
        <Modal.Body>
          {error && <Alert variant="danger">{error}</Alert>}
          <p>{returning.fullname} · <strong>{returning.student_code}</strong></p>
          <Form.Group controlId="withdrawn-return-class">
            <Form.Label>Lớp ghi danh</Form.Label>
            <Form.Select required disabled={busy} value={classId} onChange={event => setClassId(event.target.value)}>
              <option value="">{busy ? 'Đang tải lớp…' : 'Chọn lớp'}</option>
              {classes.map(row => <option key={row.id} value={row.id}>{row.name} {row.branch ? `· ${branches[row.branch]}` : ''}</option>)}
            </Form.Select>
            {!busy && !error && !classes.length && <Form.Text>Chưa có lớp chính phù hợp trong môn và chi nhánh này.</Form.Text>}
          </Form.Group>
        </Modal.Body>
        <Modal.Footer><Button type="submit" disabled={busy || !classId}>Tiếp tục ghi danh</Button></Modal.Footer>
      </Form>
    </Modal>}
  </>;
}
