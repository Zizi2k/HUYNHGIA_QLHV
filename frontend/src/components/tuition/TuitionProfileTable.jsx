import { Link } from 'react-router-dom';
import { Badge, Button, Form } from 'react-bootstrap';
import DataTable, { DataTableEmpty } from '../common/DataTable';
import { formatMoney, STATUS_LABELS, subjectLabel } from './tuitionConstants';

export default function TuitionProfileTable({
  profiles, onEdit, onPay, onDelete, onViewReceipts, selected, onToggle, onToggleAll,
}) {
  if (profiles.length === 0) {
    return (
      <DataTable title="Danh sách học phí" icon="bi-list-ul">
        <tbody>
          <DataTableEmpty message="Không có dữ liệu học phí" />
        </tbody>
      </DataTable>
    );
  }

  return (
    <DataTable
      title="Danh sách học phí"
      icon="bi-list-ul"
      count={profiles.length}
    >
      <thead>
        <tr>
          <th><Form.Check type="checkbox" aria-label="Chọn hồ sơ trong kết quả lọc"
            checked={profiles.slice(0, 200).every((p) => selected.has(p.id))} onChange={onToggleAll} /></th>
          <th>Mã HV</th>
          <th>Họ tên</th>
          <th>Môn</th>
          <th>Lớp học</th>
          <th>Lớp TC</th>
          <th>Đang học</th>
          <th>SĐT</th>
          <th className="text-end">HP ban đầu</th>
          <th className="text-end">HP sau giảm</th>
          <th className="text-end">Phí sách</th>
          <th className="text-end">Đã đóng HP</th>
          <th className="text-end">Đã đóng sách</th>
          <th className="text-end">Công nợ</th>
          <th>TT</th>
          <th style={{ minWidth: 140 }}>Thao tác</th>
        </tr>
      </thead>
      <tbody>
        {profiles.map((p) => {
          const st = STATUS_LABELS[p.status] || STATUS_LABELS.unpaid;
          const hasReceipts = p.payments?.length > 0;
          return (
            <tr key={p.id}>
              <td><Form.Check type="checkbox" aria-label={`Chọn ${p.fullname} (${p.student_code})`}
                checked={selected.has(p.id)} onChange={() => onToggle(p.id)} /></td>
              <td><span className="pro-badge-code">{p.student_code}</span></td>
              <td className="fw-semibold">{p.fullname}</td>
              <td><Badge bg="info" className="bg-opacity-10 text-info">{subjectLabel(p.subject)}</Badge></td>
              <td>{p.class_label || p.linked_class_name || '—'}</td>
              <td>{p.enrichment_class || '—'}</td>
              <td>{p.current_class || '—'}</td>
              <td>{p.phone || '—'}</td>
              <td className="text-end">{formatMoney(p.base_fee)}</td>
              <td className="text-end">{formatMoney(p.fee_after_discount)}{p.session_billing&&<div className="small text-primary">{p.session_billing.sessions} buổi · {p.session_billing.month}</div>}</td>
              <td className="text-end">{formatMoney(p.book_fee)}</td>
              <td className="text-end">{formatMoney(p.tuition_paid)}</td>
              <td className="text-end">{formatMoney(p.book_paid)}</td>
              <td className="text-end fw-semibold text-danger">{formatMoney(p.total_debt)}{!!p.course_debts?.length && <div className="small fw-normal">{p.course_debts.map((c,i)=><div key={i}>{c.class_label} · {c.course_ref}: {formatMoney(c.total_debt)}</div>)}<div>Khóa mới: {formatMoney(p.current_course_debt)}</div></div>}</td>
              <td className="text-nowrap">
                <Badge bg={st.bg}>{st.label}</Badge>
                {hasReceipts && (
                  <Button
                    variant="link"
                    size="sm"
                    className="p-0 ms-1 align-baseline"
                    title="Xem phiếu thu"
                    onClick={() => onViewReceipts(p)}
                  >
                    <i className="bi bi-receipt text-primary" />
                  </Button>
                )}
              </td>
              <td className="text-nowrap">
                <Button variant="outline-primary" size="sm" className="me-1" onClick={() => onEdit(p.session_billing?{...p,...p.session_billing.original}:p)}>
                  Sửa
                </Button>
                {(p.session_billing||p.course_debts?.length)?<Link className="btn btn-outline-success btn-sm me-1" to={'/tuition-receipts?profile='+p.id+'&month='+(p.session_billing?.month||'')}>Thu</Link>:<Button variant="outline-success" size="sm" className="me-1" onClick={() => onPay(p)}>Thu</Button>}
                <Button variant="outline-danger" size="sm" onClick={() => onDelete(p.id)}>
                  Xóa
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </DataTable>
  );
}
