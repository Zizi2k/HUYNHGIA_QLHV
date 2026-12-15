import { useAuth } from '../context/AuthContext';
import PaymentChannelFields, { channelLabel, paymentChannel } from '../components/tuition/PaymentChannelFields';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Modal } from 'react-bootstrap';
import api from '../services/api';

const base = '/tuition/receipt-desk';
const today = () => new Date(Date.now() + 25200000).toISOString().slice(0, 10);
const vnd = (value) => Number(value || 0).toLocaleString('vi-VN') + ' ₫';
const label = { tuition: 'Học phí', book: 'Sách', both: 'Học phí và sách' };
const details = [['student_code', 'Mã học sinh'], ['fullname', 'Họ tên'], ['phone', 'Điện thoại'],
  ['zalo', 'Zalo'], ['class_label', 'Lớp tại trung tâm'], ['current_class', 'Lớp hiện tại'],
  ['enrichment_class', 'Lớp bổ trợ'], ['course_name', 'Khóa học'], ['class_subject', 'Môn của lớp'],
  ['start_date', 'Bắt đầu khóa'], ['end_date', 'Kết thúc khóa'], ['discount_name', 'Ưu đãi'],
  ['discount_reason', 'Lý do ưu đãi']];
const amountDue = (p, type) => ({ tuition: p.tuition_debt, book: p.book_debt, both: p.total_debt })[type];
const fresh = (p) => ({ payment_type: p.tuition_debt > 0 ? 'tuition' : 'book', amount: String(p.tuition_debt || p.book_debt || ''),
  method: 'cash', payment_channel:'cash', payment_date: today(), period_month: p.session_billing?.month || today().slice(0, 7), note: '', book_no: '', receipt_no: '' });
const issue = (e) => e.response?.data?.message || 'Không thể xử lý phiếu thu.';

export default function TuitionReceiptDeskPage() {
  const {user}=useAuth();
  const [params] = useSearchParams();
  const linkedProfileId = params.get('profile');
  const linkedMonth = params.get('month');
  const [month,setMonth]=useState(/^20\d{2}-(0[1-9]|1[0-2])$/.test(linkedMonth||'')?linkedMonth:today().slice(0,7));
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(null);
  const [next, setNext] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function find(value) {
    try { setRows((await api.get(base + '/profiles', { params: { search: value } })).data); }
    catch (e) { setError(issue(e)); }
  }
  useEffect(() => { void find(''); }, []);
  useEffect(() => {
    if (!linkedProfileId || !/^[1-9]\d*$/.test(linkedProfileId)) return;
    const controller = new AbortController();
    setBusy(true);
    setProfile(null);
    closeForm();
    setError('');
    setNotice('');
    api.get(base + '/profiles/' + linkedProfileId, { signal: controller.signal,params:{month} })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setProfile(data);
        if (!data.reservation && data.total_debt > 0) setDraft(fresh(data));
      })
      .catch((err) => { if (!controller.signal.aborted) setError(issue(err)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [linkedProfileId,month]);
  async function load(id) {
    const { data } = await api.get(base + '/profiles/' + id,{params:{month}});
    setProfile(data); closeForm();
  }
  async function select(id) {
    setError(''); setNotice(''); setBusy(true);
    try { await load(id); } catch (e) { setError(issue(e)); }
    finally { setBusy(false); }
  }
  function closeForm() {
    setDraft(null);
    setEditing(null);
    setNext(null);
  }
  function openForm(values, paymentId = null) {
    setError('');
    setNotice('');
    setDraft(values);
    setEditing(paymentId);
    setNext(null);
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setError(''); setNotice(''); setBusy(true);
    const exportAfterSave = event.nativeEvent.submitter?.value === 'export';
    const payload = { ...draft, amount: Number(draft.amount),
      cycle: Number(profile.cycle_after_payment_id), paid_cents: Math.round(profile.total_paid * 100),
      ...(next ? { next: { ...next, tuition: Number(next.tuition), books: Number(next.books) } } : {}) };
    const path = base + '/profiles/' + profile.id + '/payments';
    try {
      const { data } = editing ? await api.put(path + '/' + editing, payload) : await api.post(path, payload);
      setNotice(data.renewed ? 'Đã thu đủ và mở khóa mới. Phiếu khóa cũ vẫn được lưu.' : 'Đã lưu phiếu và cập nhật học phí.');
      closeForm();
      try {
        await load(profile.id);
      } catch {
        setProfile(null);
        setError('Phiếu đã lưu. Chọn lại học sinh để tải thông tin học phí mới nhất.');
      }
      if (exportAfterSave) await exportPdf(profile.id, data.id);
    } catch (e) { setError(issue(e)); }
    finally { setBusy(false); }
  }
  async function exportPdf(profileId, paymentId) {
    try {
      const { data } = await api.get(base + '/profiles/' + profileId + '/payments/' + paymentId + '/pdf', { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Phieu_thu_hoc_phi_' + paymentId + '.pdf';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      setError('Không thể tải PDF. Vui lòng thử xuất lại phiếu từ lịch sử.');
    }
  }
  const bind = (key) => ({ value: draft[key], onChange: (e) => setDraft({ ...draft, [key]: e.target.value }) });
  return <main className="page-container">
    <h1 className="h3">Phiếu thu học phí</h1>
    {error && !draft && <div className="alert alert-danger" role="alert">{error}</div>}
    {notice && <div className="alert alert-success" role="status">{notice}</div>}
    <form className="d-flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); setError(''); void find(search.trim()); }}>
      <input className="form-control" aria-label="Tên hoặc mã học sinh" placeholder="Tìm theo tên hoặc mã học sinh" maxLength={100}
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <button className="btn btn-outline-primary" type="submit">Tìm</button>
    </form>
    <label className="form-label">Tháng tính học phí<input className="form-control" type="month" value={month} disabled={busy||!!draft} onChange={async e=>{const m=e.target.value;if(!m)return;setMonth(m);if(profile&&!linkedProfileId){setBusy(true);try{setProfile((await api.get(base+'/profiles/'+profile.id,{params:{month:m}})).data);}catch(err){setError(issue(err));setProfile(null);}finally{setBusy(false);}}}}/></label>
    <label className="form-label w-100">Học sinh
      <select className="form-select" disabled={busy} value={profile?.id ?? ''} onChange={(e) => { if (e.target.value) void select(e.target.value); }}>
        <option value="">Chọn hồ sơ học phí</option>
        {profile && !rows.some((row) => row.id === profile.id) && <option value={profile.id}>{profile.fullname} · {profile.student_code}</option>}
        {rows.map((row) => <option key={row.id} value={row.id}>{row.fullname} · {row.student_code} · {row.class_label || row.subject}{Boolean(row.external_class) && ' · Lớp ngoài trung tâm'}</option>)}
      </select>
    </label>
    {profile && <section className="border rounded p-3 mt-3">
      <h2 className="h5">Thông tin học sinh và học phí</h2>
      {Boolean(profile.external_class) && <p className="badge bg-warning text-dark">Lớp ngoài trung tâm</p>}
      <dl className="row mb-1">{details.map(([key, title]) => <div className="col-md-4 mb-2" key={key}>
        <dt>{title}</dt><dd>{profile[key] ? String(profile[key]).slice(0, key.endsWith('_date') ? 10 : undefined) : '—'}</dd>
      </div>)}</dl>
      {profile.session_billing&&<p className="badge bg-info">Học phí theo buổi · {profile.session_billing.month} · {profile.session_billing.sessions} buổi</p>}
      <p>Học phí sau ưu đãi: <strong>{vnd(profile.fee_after_discount)}</strong> · Sách: {vnd(profile.book_fee)} · Đã thu: {vnd(profile.total_paid)} · Còn thu: <strong>{vnd(profile.total_debt)}</strong></p>
      {!!profile.course_debts?.length && <div className="table-responsive mb-3"><table className="table table-sm table-bordered align-middle">
        <thead className="table-light"><tr><th>Mã HV / lượt khóa</th><th>Lớp / khóa</th><th>Thời gian</th><th className="text-end">Nợ HP</th><th className="text-end">Nợ sách</th><th className="text-end">Còn thu</th></tr></thead>
        <tbody>{profile.course_debts.map((c,i)=><tr key={i}><td>{c.course_ref}</td><td>{c.class_label} · {c.course_name||'Khóa cũ'}</td><td>{String(c.start_date||'').slice(0,10)} – {String(c.end_date||'').slice(0,10)}</td><td className="text-end">{vnd(c.tuition_debt)}</td><td className="text-end">{vnd(c.book_debt)}</td><td className="text-end">{vnd(c.total_debt)}</td></tr>)}
        <tr className="table-primary"><td>{profile.student_code} / {profile.course_debts.length+1}</td><td>{profile.class_label} · Khóa mới</td><td>{String(profile.start_date||'').slice(0,10)} – {String(profile.end_date||'').slice(0,10)}</td><td className="text-end">{vnd(profile.current_tuition_debt)}</td><td className="text-end">{vnd(profile.current_book_debt)}</td><td className="text-end">{vnd(profile.current_course_debt)}</td></tr></tbody>
      </table><small>Phiếu thu tự động đối trừ khoản nợ cũ trước, theo loại học phí hoặc sách.</small></div>}
      <button type="button" className="btn btn-sm btn-outline-secondary mb-3" disabled={busy} onClick={() => select(profile.id)}>Tải lại học phí</button>
      <button type="button" className="btn btn-primary mb-3 ms-2" disabled={busy || profile.total_debt <= 0}
        onClick={() => openForm(fresh(profile))}>Lập phiếu thu</button>
      {profile?.reservation&&<div className="alert alert-warning">Hồ sơ đang bảo lưu. Số ngày còn lại được giữ đến khi học lại.</div>}
      <Modal show={Boolean(draft)} onHide={busy ? undefined : closeForm} size="lg"
        backdrop={busy ? 'static' : true} keyboard={!busy} aria-labelledby="tuition-receipt-title">
        {draft && <form onSubmit={save}>
          <Modal.Header closeButton={!busy}>
            <Modal.Title id="tuition-receipt-title">{editing ? 'Sửa phiếu #' + editing : 'Lập phiếu thu học phí'}</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {error && <div className="alert alert-danger" role="alert">{error}</div>}
            <p><strong>{profile.fullname}</strong> · {profile.student_code} · Còn thu: {vnd(profile.total_debt)}</p>
            <fieldset disabled={busy}>
              <div className="row g-2">
                <label className="col-md-4">Khoản thu<select className="form-select" value={draft.payment_type} onChange={(e) => {
                  const type = e.target.value;
                  setDraft({ ...draft, payment_type: type, amount: editing ? draft.amount : String(amountDue(profile, type) || '') });
                }}>{Object.entries(label).filter(([key])=>!profile.session_billing||key!=='both').map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label>
                <label className="col-md-4">Số tiền thực thu (VND)<input className="form-control" type="number" min="1" step="1" required {...bind('amount')} /></label>
                <PaymentChannelFields value={draft} onChange={setDraft} editableSerial={user?.role==='admin'}/>
                <label className="col-md-3">Ngày thu<input className="form-control" type="date" max={today()} required {...bind('payment_date')} /></label>
                <label className="col-md-3">Tháng áp dụng<input className="form-control" type="month" required disabled={!!profile.session_billing} {...bind('period_month')} /></label>
                <label className="col-12">Ghi chú<textarea className="form-control" maxLength={500} {...bind('note')} /></label>
              </div>
              {!editing && !profile.session_billing && <label className="d-block my-3"><input type="checkbox" className="form-check-input me-2" checked={Boolean(next)}
                onChange={(e) => setNext(e.target.checked ? { tuition: profile.fee_after_discount ?? 0, books: profile.book_fee ?? 0,
                  start_date: today(), end_date: '' } : null)} /> Bắt đầu khóa mới sau khi xác nhận thu đủ</label>}
              {next && <div className="row g-2 mb-3">
                {[['tuition', 'Học phí khóa mới (VND)', 'number'], ['books', 'Tiền sách khóa mới (VND)', 'number'],
                  ['start_date', 'Ngày bắt đầu', 'date'], ['end_date', 'Ngày kết thúc', 'date']].map(([key, name, type]) =>
                  <label className="col-md-3" key={key}>{name}<input className="form-control" type={type} min={type === 'number' ? '0' : undefined}
                    step={type === 'number' ? '1' : undefined} required value={next[key]} onChange={(e) => setNext({ ...next, [key]: e.target.value })} /></label>)}
              </div>}
            </fieldset>
          </Modal.Body>
          <Modal.Footer>
            <button className="btn btn-outline-secondary" type="button" disabled={busy} onClick={closeForm}>Hủy</button>
            <button className="btn btn-outline-primary" type="submit" disabled={busy}>{editing ? 'Lưu thay đổi' : 'Xác nhận đã thu tiền'}</button>
            <button className="btn btn-primary" type="submit" value="export" disabled={busy}>Xuất phiếu thu học phí (PDF)</button>
            <small className="text-body-secondary w-100 text-end">Nút xuất sẽ lưu phiếu và tải PDF.</small>
          </Modal.Footer>
        </form>}
      </Modal>
      <h2 className="h5 mt-4">Lịch sử phiếu thu</h2>
      {!profile.payments.length && <p>Chưa có phiếu thu.</p>}
      <ul className="list-group">{profile.payments.map((p) => <li key={p.id} className="list-group-item d-flex flex-wrap gap-2 align-items-center">
        <span className="me-auto">#{p.receipt_no || p.id} · {p.paid_date} · {label[p.payment_type]} · {channelLabel(p)} · <strong>{vnd(p.amount)}</strong>
          {p.id <= profile.cycle_after_payment_id && ' · Khóa đã kết thúc'}{profile.payment_allocations?.[p.id]?.map((a,i)=><small className="d-block" key={i}>{a.course_ref} · {a.class_label} · {vnd(a.amount)}</small>)}</span>
        <button className="btn btn-sm btn-outline-primary" type="button" disabled={busy} onClick={() => exportPdf(profile.id, p.id)}>Xuất PDF</button>
        <button className="btn btn-sm btn-outline-success" type="button" disabled={busy||!profile.user_id} onClick={async()=>{
          setBusy(true);setError('');setNotice('');
          try{const {data}=await api.post(base+'/profiles/'+profile.id+'/payments/'+p.id+'/send');setNotice(data.message);}
          catch(error){setError(issue(error));}
          finally{setBusy(false);}
        }}>Gửi cho học viên</button>
        {p.id > profile.cycle_after_payment_id && (!profile.session_billing||(p.period_month===profile.session_billing.month&&p.payment_type!=='both')) && <button className="btn btn-sm btn-outline-secondary" disabled={busy} type="button" onClick={() => {
          openForm({ payment_type: p.payment_type, amount: String(Math.round(Number(p.amount))), method: p.method, payment_channel:paymentChannel(p),
            payment_date: p.paid_date, period_month: p.period_month, note: p.note || '', book_no: p.book_no || '', receipt_no: p.receipt_no || '' }, p.id);
        }}>Sửa</button>}
      </li>)}</ul>
    </section>}
  </main>;
}
