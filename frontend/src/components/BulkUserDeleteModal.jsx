import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal, Table } from 'react-bootstrap';
import { userService } from '../services';

const labels = { admin: 'Quản trị viên', teacher: 'Giáo viên', student: 'Học viên' };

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
    [item.fullname, item.username, item.code].some((value) => String(value || '').toLocaleLowerCase('vi-VN').includes(keyword)));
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

  return <Modal show size="lg" scrollable onHide={busy ? undefined : onClose}>
    <Modal.Header closeButton={!busy}><Modal.Title>{confirming ? 'Xác nhận xóa tài khoản' : 'Xóa tài khoản hàng loạt'}</Modal.Title></Modal.Header>
    <Modal.Body>
      {error && <Alert variant="danger">{error}</Alert>}
      {confirming ? <Alert variant="warning">
        Bạn sắp xóa vĩnh viễn {selected.size} tài khoản dưới đây. Quyền đăng nhập và dữ liệu gắn với tài khoản có thể bị xóa.
      </Alert> : <div className="d-flex flex-wrap gap-2 mb-3">
        <Form.Control className="flex-grow-1 w-auto" type="search" aria-label="Tìm tài khoản"
          placeholder="Tìm theo tên, tên đăng nhập hoặc mã" value={search} onChange={(e) => setSearch(e.target.value)} />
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
        <thead><tr>{!confirming && <th scope="col">Chọn</th>}<th scope="col">Họ tên</th><th scope="col">Tài khoản / Mã</th><th scope="col">Vai trò</th></tr></thead>
        <tbody>
          {rows.map((item) => <tr key={item.id}>
            {!confirming && <td><Form.Check type="checkbox" checked={selected.has(item.id)}
              disabled={selected.size >= 100 && !selected.has(item.id)} aria-label={`Chọn ${item.fullname} (${item.username})`}
              onChange={() => toggle(item.id)} /></td>}
            <td>{item.fullname}</td><td>{item.username} / {item.code || '—'}</td><td>{labels[item.role] || item.role}</td>
          </tr>)}
          {!rows.length && <tr><td colSpan={confirming ? 3 : 4}>Không tìm thấy tài khoản.</td></tr>}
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
