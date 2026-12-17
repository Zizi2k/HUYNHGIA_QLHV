import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal, Table } from 'react-bootstrap';
import { userService } from '../services';
import { getUserScope, scopeLabel } from '../utils/adminScope';

const labels = { admin: 'Quản trị viên', teacher: 'Giáo viên', student: 'Học viên' };

function codeBranch(code) {
  const prefix = String(code || '').trim().slice(0, 2).toUpperCase();
  return ['HG', 'EG'].includes(prefix) ? prefix : null;
}

function membershipBranch(membership) {
  if (membership.management_type === 'external') return 'Ngoài trung tâm';
  const scope = membership.branch || codeBranch(membership.student_code);
  return scope ? scopeLabel(scope) : 'Chưa xác định';
}

export default function BulkUserDeleteModal({ currentUserId, onClose, onDeleted }) {
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    userService.getBulkCandidates().then(({ data }) => {
      if (active) setUsers(data.filter((item) => Number(item.id) !== Number(currentUserId)));
    }).catch(() => {
      if (active) setError('Không tải được danh sách tài khoản.');
    });
    return () => { active = false; };
  }, [currentUserId]);

  const keyword = search.trim().toLocaleLowerCase('vi-VN');
  const matching = (users || []).filter((item) => (!role || item.role === role) &&
    [item.fullname, item.username, item.code, getUserScope(item),
      ...(item.classes || []).flatMap(entry => [entry.name, entry.student_code, membershipBranch(entry)])].some((value) => String(value || '').toLocaleLowerCase('vi-VN').includes(keyword)));
  const rows = confirming ? users.filter((item) => selected.has(item.id)) : matching;
  const selectable = matching.slice(0, 100);
  function toggle(id) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < 100) next.add(id);
      return next;
    });
  }
  async function remove() {
    setBusy(true);
    setError('');
    try {
      const { data } = await userService.deleteBulk([...selected].map(Number));
      onDeleted(data.count);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xác nhận kết quả. Hãy mở lại danh sách để kiểm tra.');
      setBusy(false);
    }
  }

  return <Modal show size="xl" scrollable onHide={busy ? undefined : onClose}>
    <Modal.Header closeButton={!busy}><Modal.Title>{confirming ? 'Xác nhận xóa tài khoản' : 'Xóa tài khoản hàng loạt'}</Modal.Title></Modal.Header>
    <Modal.Body>
      {error && <Alert variant="danger">{error}</Alert>}
      {confirming ? <Alert variant="warning">
        Bạn sắp xóa vĩnh viễn {selected.size} tài khoản dưới đây. Mỗi dòng là một tài khoản. Việc xóa áp dụng cho tài khoản ở tất cả các lớp liên kết.
      </Alert> : <div className="d-flex flex-wrap gap-2 mb-3">
        <Form.Control className="flex-grow-1 w-auto" type="search" aria-label="Tìm tài khoản"
          placeholder="Tìm tên, tài khoản, mã, lớp hoặc nhánh" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Form.Select className="w-auto" aria-label="Lọc vai trò" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Mọi vai trò</option>
          {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Form.Select>
        <Button variant="outline-secondary" disabled={!selectable.length}
          onClick={() => setSelected(new Set(selectable.map((item) => item.id)))}>
          Chọn tối đa 100 kết quả
        </Button>
        <Button variant="outline-secondary" disabled={!selected.size} onClick={() => setSelected(new Set())}>Bỏ chọn hết</Button>
      </div>}
      {!users && !error && <p role="status">Đang tải tài khoản…</p>}
      {users && <Table responsive hover size="sm">
        <thead><tr>{!confirming && <th scope="col">Chọn</th>}<th scope="col">Họ tên</th><th scope="col">Tài khoản / Mã</th><th scope="col">Vai trò</th><th scope="col">Lớp, mã học viên và nhánh</th></tr></thead>
        <tbody>
          {rows.map((item) => <tr key={item.id}>
            {!confirming && <td><Form.Check type="checkbox" checked={selected.has(item.id)}
              disabled={selected.size >= 100 && !selected.has(item.id)} aria-label={`Chọn ${item.fullname} (${item.username})`}
              onChange={() => toggle(item.id)} /></td>}
            <td>{item.fullname}</td><td>{item.username} / {item.code || '—'}</td><td>{labels[item.role] || item.role}</td>
            <td className="p-0">
              {(item.classes || []).length ? <div className="d-table w-100">
                {item.classes.map(entry => <div className="d-table-row" key={JSON.stringify([entry.class_id, entry.student_code])}>
                  <div className="d-table-cell px-2 py-1">
                    {entry.name}{entry.student_code && <small className="d-block text-body-secondary">{entry.student_code}</small>}
                  </div>
                  <div className="d-table-cell px-2 py-1 text-nowrap">{membershipBranch(entry)}</div>
                </div>)}
              </div> : <div className="px-2 py-1">Chưa có lớp · {(getUserScope(item) || codeBranch(item.code))
                ? scopeLabel(getUserScope(item) || codeBranch(item.code)) : 'Chưa xác định nhánh'}</div>}
            </td>
          </tr>)}
          {!rows.length && <tr><td colSpan={confirming ? 4 : 5}>Không tìm thấy tài khoản.</td></tr>}
        </tbody>
      </Table>}
    </Modal.Body>
    <Modal.Footer>
      <Button variant="secondary" disabled={busy} onClick={confirming ? () => { setConfirming(false); setError(''); } : onClose}>
        {confirming ? 'Quay lại' : 'Hủy'}
      </Button>
      <Button variant="danger" disabled={!selected.size || busy} onClick={confirming ? remove : () => setConfirming(true)}>
        {busy ? 'Đang xóa…' : confirming ? 'Xác nhận xóa' : `Xem lại ${selected.size} tài khoản`}
      </Button>
    </Modal.Footer>
  </Modal>;
}
