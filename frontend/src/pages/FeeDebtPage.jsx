import { useEffect, useState } from 'react';
import { Button, Badge, Spinner, Alert } from 'react-bootstrap';
import { downloadExcel } from '../utils/downloadExcel';
import { feeDebtService } from '../services';
import WithdrawnStudentsTable from '../components/tuition/WithdrawnStudentsTable';
import PageHeader from '../components/layout/PageHeader';
import DataTable, { DataTableEmpty } from '../components/common/DataTable';

function formatMoney(value) {
  return Number(value || 0).toLocaleString('vi-VN');
}

const sources = {
  attendance_dropped: 'Nghỉ luôn',
  tuition_archived: 'Xóa hồ sơ học phí',
  user_deleted: 'Xóa tài khoản',
};

export default function FeeDebtPage() {
  const [showWithdrawn, setShowWithdrawn] = useState(false);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [settlingId, setSettlingId] = useState(null);

  const load = () => {
    setLoading(true);
    setError('');
    feeDebtService.getAll()
      .then((res) => setRecords(res.data || []))
      .catch((err) => {
        setError(err.response?.data?.message || 'Không thể tải danh sách nợ phí');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const [exporting, setExporting] = useState(false);
  const exportRows = async () => {
    setExporting(true);
    setError('');
    try {
      await downloadExcel(feeDebtService.exportExcel, 'danh-sach-no-phi.xlsx');
    } catch {
      setError('Không thể xuất danh sách nợ phí.');
    } finally {
      setExporting(false);
    }
  };

  const handleSettle = async (record) => {
    const msg = `Xác nhận "${record.fullname}" đã đóng đủ ${formatMoney(record.total_debt)} đ và bỏ khoản này khỏi danh sách nợ phí?`;
    if (!window.confirm(msg)) return;

    setSettlingId(record.id);
    try {
      await feeDebtService.settle(record.id);
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể cập nhật khoản nợ phí.');
    } finally {
      setSettlingId(null);
    }
  };

  return (
    <div className="page-container module-page">
      <PageHeader
        icon="bi-exclamation-triangle"
        title="Nợ phí"
        subtitle="Học viên nghỉ luôn hoặc đã xóa hồ sơ mà còn nợ học phí hoặc tiền sách"
      />

      <div className="d-flex flex-wrap gap-2 mb-3">
        <Button variant={showWithdrawn ? 'outline-primary' : 'primary'} onClick={() => setShowWithdrawn(false)}>Danh sách nợ phí</Button>
        <Button variant={showWithdrawn ? 'primary' : 'outline-primary'} onClick={() => setShowWithdrawn(true)}>Học viên đã nghỉ</Button>
      </div>
      {showWithdrawn ? <WithdrawnStudentsTable /> : <>
      {error && <Alert variant="danger">{error}</Alert>}

      <div className="module-info-banner">
        <i className="bi bi-info-circle-fill" />
        <div>
          Hồ sơ được tạo tự động khi điểm danh <strong>Nghỉ luôn</strong> và còn nợ, hoặc khi admin xóa học viên còn nợ.
          Chọn <strong>Đã đóng đủ</strong> sau khi đối chiếu khoản thu thực tế. Thao tác chỉ bỏ khoản khỏi danh sách nợ.
        </div>
      </div>

      <Button className="mb-3" variant="outline-primary" disabled={exporting} onClick={exportRows}>
        {exporting ? 'Đang xuất…' : 'Xuất Excel'}
      </Button>

      <DataTable
        title="Danh sách nợ phí"
        icon="bi-list-ul"
        count={records.length}
        loading={loading}
      >
        <thead>
          <tr>
            <th>Học viên</th>
            <th>Mã HV</th>
            <th>Lớp</th>
            <th>Môn</th>
            <th>Nợ học phí</th>
            <th>Nợ sách</th>
            <th>Tổng nợ</th>
            <th>Nguồn</th>
            <th>Tài khoản</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {records.length === 0 ? (
            <DataTableEmpty message="Chưa có hồ sơ nợ phí." />
          ) : records.map((r) => (
            <tr key={r.id}>
              <td>
                <div className="fw-semibold">{r.fullname}</div>
                {(r.phone || r.zalo) && (
                  <div className="text-muted small">
                    {r.phone && <span className="me-2">{r.phone}</span>}
                    {r.zalo && <span>Zalo: {r.zalo}</span>}
                  </div>
                )}
              </td>
              <td><span className="pro-badge-code">{r.student_code}</span></td>
              <td>{r.class_name || '—'}</td>
              <td>{r.subject_label || '—'}</td>
              <td className="text-danger">{formatMoney(r.tuition_debt)}</td>
              <td className="text-danger">{formatMoney(r.book_debt)}</td>
              <td className="fw-bold text-danger">{formatMoney(r.total_debt)}</td>
              <td>
                <Badge bg={r.source === 'attendance_dropped' ? 'warning' : 'secondary'} text="dark">
                  {sources[r.source] || r.source || '—'}
                </Badge>
              </td>
              <td>
                {r.user_id
                  ? <Badge bg="success">Còn tài khoản</Badge>
                  : <Badge bg="secondary">Đã xóa TK</Badge>}
              </td>
              <td>
                <Button
                  variant="outline-success"
                  size="sm"
                  disabled={settlingId === r.id}
                  onClick={() => handleSettle(r)}
                >
                  {settlingId === r.id ? <Spinner size="sm" /> : 'Đã đóng đủ'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
      </>}
    </div>
  );
}
