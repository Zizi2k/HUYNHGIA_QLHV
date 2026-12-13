import { useEffect, useState } from 'react';
import { Modal, Button, Alert, Spinner } from 'react-bootstrap';
import { useAuth } from '../../context/AuthContext';
import { attendanceService } from '../../services';
import { getAttendanceStatusLabel } from '../../constants/attendanceStatus';

function formatSessionDate(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('vi-VN');
}

const STATUS_ICON = {
  present: 'bi-check-lg',
  absent: 'bi-x-lg',
  late: 'bi-clock',
  excused: 'bi-info-lg',
  dropped: 'bi-dash-lg',
};

function exportDetailList(detail) {
  if (!detail?.records?.length) {
    alert('Chưa có dữ liệu để xuất');
    return;
  }

  const header = ['STT', 'Học viên', 'Mã học viên', 'Trạng thái', 'Nhận xét'];
  const rows = detail.records.map((record, index) => [
    String(index + 1),
    record.fullname || '',
    record.code || '',
    getAttendanceStatusLabel(record.status),
    record.remark || '',
  ]);

  const escapeCell = (value) => {
    const raw = String(value ?? '');
    const text = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  };

  const csv = [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const classPart = (detail.class_name || 'lop').replace(/[^\w\-]+/g, '_');
  const datePart = formatSessionDate(detail.session_date).replace(/\//g, '-');
  link.href = url;
  link.download = `diem-danh-${classPart}-${datePart}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export default function AttendanceDetailModal({ show, onHide, detail }) {
  const { user } = useAuth();
  const canExportPdf = ['admin', 'teacher'].includes(user?.role);
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState('pdf');
  const [preview, setPreview] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const sessionId = detail?.id;
  const activePreview = preview?.sessionId === sessionId ? preview : null;
  const showPdf = canExportPdf && view === 'pdf' && !!sessionId;

  useEffect(() => {
    if (!show) {
      setExpanded(false);
      setView('pdf');
    }
  }, [show]);

  useEffect(() => {
    if (!show || !canExportPdf || !sessionId) return;
    const controller = new AbortController();
    let objectUrl;
    setPreview(null);

    attendanceService.exportDetailPdf(sessionId, controller.signal)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(data);
        setPreview({ sessionId, url: objectUrl });
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreview({ sessionId, failed: true });
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [show, canExportPdf, sessionId, attempt]);

  function downloadPdf() {
    if (!activePreview?.url) return;
    const link = document.createElement('a');
    link.href = activePreview.url;
    link.download = `chi-tiet-diem-danh-${formatSessionDate(detail.session_date).replace(/\//g, '-')}.pdf`;
    link.click();
  }

  return (
    <Modal
      show={show}
      onHide={onHide}
      size={expanded ? undefined : 'lg'}
      centered={!expanded}
      dialogClassName={expanded ? 'attendance-detail-dialog attendance-detail-dialog--expanded' : 'attendance-detail-dialog'}
      className={`attendance-detail-modal${expanded ? ' is-expanded' : ''}`}
    >
      <Modal.Header className="attendance-detail-header">
        <Modal.Title>
          <span className="attendance-detail-title-icon" aria-hidden="true">
            <i className="bi bi-file-earmark-text-fill" />
          </span>
          Chi tiết điểm danh
        </Modal.Title>
        <div className="attendance-detail-header-actions">
          <button
            type="button"
            className="attendance-detail-icon-btn"
            title={expanded ? 'Thu nhỏ' : 'Phóng to'}
            aria-label={expanded ? 'Thu nhỏ' : 'Phóng to'}
            onClick={() => setExpanded((prev) => !prev)}
          >
            <i className={`bi ${expanded ? 'bi-fullscreen-exit' : 'bi-arrows-fullscreen'}`} />
          </button>
          <button
            type="button"
            className="attendance-detail-icon-btn"
            title="Đóng"
            aria-label="Đóng"
            onClick={onHide}
          >
            <i className="bi bi-x-lg" />
          </button>
        </div>
      </Modal.Header>

      <Modal.Body className="attendance-detail-body">
        {showPdf && (
          activePreview?.url ? (
            <iframe
              title="Bản xem trước PDF chi tiết điểm danh"
              src={activePreview.url}
              className="attendance-pdf-preview"
            />
          ) : activePreview?.failed ? (
            <Alert variant="warning" className="m-3">
              Không tải được bản xem trước PDF.
              <Button variant="link" size="sm" onClick={() => setAttempt((value) => value + 1)}>
                Thử lại
              </Button>
            </Alert>
          ) : (
            <div className="d-flex align-items-center justify-content-center gap-2 p-5" role="status">
              <Spinner animation="border" size="sm" aria-hidden="true" /> Đang tải bản xem trước…
            </div>
          )
        )}
        {detail && !showPdf && (
          <>
            <div className="attendance-detail-meta">
              <div className="attendance-detail-meta-card">
                <span className="attendance-detail-meta-icon">
                  <i className="bi bi-mortarboard-fill" />
                </span>
                <div>
                  <span className="attendance-detail-meta-label">Lớp học</span>
                  <strong className="attendance-detail-meta-value">{detail.class_name || '—'}</strong>
                </div>
              </div>
              <div className="attendance-detail-meta-card">
                <span className="attendance-detail-meta-icon">
                  <i className="bi bi-calendar3" />
                </span>
                <div>
                  <span className="attendance-detail-meta-label">Ngày điểm danh</span>
                  <strong className="attendance-detail-meta-value">
                    {formatSessionDate(detail.session_date) || '—'}
                  </strong>
                </div>
              </div>
              <div className="attendance-detail-meta-card">
                <span className="attendance-detail-meta-icon">
                  <i className="bi bi-person-fill" />
                </span>
                <div>
                  <span className="attendance-detail-meta-label">Giáo viên</span>
                  <strong className="attendance-detail-meta-value">{detail.teacher_name || '—'}</strong>
                </div>
              </div>
            </div>

            {detail.note && (
              <div className="attendance-detail-note">{detail.note}</div>
            )}

            <div className="attendance-detail-table-wrap">
              <table className="attendance-detail-table">
                <thead>
                  <tr>
                    <th className="col-stt">STT</th>
                    <th>Học viên</th>
                    <th>Mã học viên</th>
                    <th className="col-status">Trạng thái</th>
                    <th>Nhận xét</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.records?.length ? (
                    detail.records.map((record, index) => (
                      <tr key={record.id || `${record.code}-${index}`}>
                        <td className="col-stt">
                          <span className="attendance-detail-stt">{index + 1}</span>
                        </td>
                        <td className="attendance-detail-name">{record.fullname}</td>
                        <td className="attendance-detail-code">{record.code || '—'}</td>
                        <td className="col-status">
                          <span className={`attendance-detail-badge status-${record.status}`}>
                            <span className="attendance-detail-badge-icon">
                              <i className={`bi ${STATUS_ICON[record.status] || 'bi-circle'}`} />
                            </span>
                            {getAttendanceStatusLabel(record.status)}
                          </span>
                        </td>
                        <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{record.remark || '—'}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="attendance-detail-empty">
                        Chưa có dữ liệu học viên
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Modal.Body>

      {detail && (
        <Modal.Footer className="attendance-detail-footer">
          {canExportPdf && (
            <>
              <Button variant="outline-primary" onClick={() => setView(showPdf ? 'table' : 'pdf')}>
                {showPdf ? 'Xem dạng bảng' : 'Xem trước PDF'}
              </Button>
              <Button onClick={downloadPdf} disabled={!activePreview?.url}>
                Tải PDF theo mẫu
              </Button>
            </>
          )}
          <Button
            variant="outline-primary"
            className="attendance-detail-export-btn"
            onClick={() => exportDetailList(detail)}
            disabled={!detail.records?.length}
          >
            <i className="bi bi-download" />
            Xuất CSV
          </Button>
        </Modal.Footer>
      )}
    </Modal>
  );
}
