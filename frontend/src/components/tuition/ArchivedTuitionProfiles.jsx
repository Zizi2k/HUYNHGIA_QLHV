import { useEffect, useState } from 'react';
import { Alert, Button, Table } from 'react-bootstrap';
import { downloadExcel } from '../../utils/downloadExcel';
import { tuitionService } from '../../services';
import { subjectLabel } from './tuitionConstants';

export default function ArchivedTuitionProfiles() {
  const [rows, setRows] = useState([]);
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  async function exportRows() {
    setExporting(true);
    setError('');
    try {
      await downloadExcel(tuitionService.exportArchivedProfiles, 'hoc-vien-da-xoa.xlsx');
    } catch {
      setError('Không thể xuất danh sách học viên đã xóa.');
    } finally {
      setExporting(false);
    }
  }
  async function load(before) {
    setBusy(true);
    setError('');
    try {
      const { data } = await tuitionService.getArchivedProfiles(before);
      setRows((previous) => before ? [...previous, ...data.rows] : data.rows);
      setNext(data.next);
    } catch {
      setError('Không tải được danh sách đã xóa.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, []);

  return <section className="mt-3">
    <h2 className="h5">Học viên đã xóa khỏi học phí</h2>
    <p className="text-muted">Danh sách chỉ dùng để rà soát. Các hồ sơ này đã được loại khỏi số liệu học phí hiện tại.</p>
    <Button className="mb-3" variant="outline-primary" disabled={exporting} onClick={exportRows}>
      {exporting ? 'Đang xuất…' : 'Xuất Excel'}
    </Button>
    {error && <Alert variant="danger">{error} <Button variant="link" onClick={() => load()}>Thử lại</Button></Alert>}
    <Table responsive bordered>
      <thead><tr><th>Mã học viên</th><th>Họ tên</th><th>Môn</th><th>Lớp</th><th>Ngày xóa</th><th>Người xóa</th></tr></thead>
      <tbody>
        {rows.map((row) => <tr key={row.id}>
          <td>{row.student_code}</td><td>{row.fullname}</td><td>{subjectLabel(row.subject)}</td>
          <td>{row.class_label || '—'}</td><td>{new Date(row.deleted_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</td>
          <td>{row.deleted_by_name || '—'}</td>
        </tr>)}
        {!rows.length && <tr><td colSpan={6}>{busy ? 'Đang tải…' : 'Chưa có hồ sơ đã xóa.'}</td></tr>}
      </tbody>
    </Table>
    {next && <Button variant="outline-primary" disabled={busy} onClick={() => load(next)}>Xem thêm</Button>}
  </section>;
}
