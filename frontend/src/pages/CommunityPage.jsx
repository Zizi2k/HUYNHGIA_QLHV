import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Form } from 'react-bootstrap';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getAvatarUrl, getInitials } from '../utils/avatar';
import './community.css';

const date = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
});
const messageError = (error, fallback) => error.response?.data?.message || fallback;
const recallMs = 24 * 60 * 60 * 1000;

function MessageFile({ message, path }) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');
  const filePath = path + '/' + message.id + '/file';
  useEffect(() => {
    if (!message.image_mime) return;
    const controller = new AbortController();
    let url;
    api.get(filePath, { responseType: 'blob', signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setImage(url);
      })
      .catch(() => { if (!controller.signal.aborted) setError('Không tải được ảnh.'); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [filePath, message.image_mime]);

  async function download() {
    setError('');
    try {
      const { data } = await api.get(filePath, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = message.file_name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { setError('Tệp đính kèm không còn khả dụng.'); }
  }

  return <div className="mt-2">
    {image && <img className="community-image" src={image} alt={message.file_name} />}
    <Button variant="outline-secondary" size="sm" onClick={download}>
      <i className="bi bi-download me-1" aria-hidden="true" />{message.file_name}
    </Button>
    {error && <div role="alert" className="small text-danger">{error}</div>}
  </div>;
}

function CommunityRoom({ branch, config, user }) {
  const path = '/community/' + branch + '/messages';
  const [feed, setFeed] = useState({ messages: [], now: 0, hasMore: false });
  const [limit, setLimit] = useState(50);
  const [text, setText] = useState('');
  const [sticker, setSticker] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedError, setFeedError] = useState('');
  const list = useRef(null);
  const picker = useRef(null);
  const stickToEnd = useRef(true);
  const older = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function load() {
      try {
        const { data } = await api.get(path, { params: { limit }, signal: controller.signal });
        if (!controller.signal.aborted) { setFeed(data); setFeedError(''); }
      } catch {
        if (!controller.signal.aborted) setFeedError('Đang kết nối lại với cộng đồng.');
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 3500);
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, limit]);

  useLayoutEffect(() => {
    const node = list.current;
    if (older.current !== null) {
      node.scrollTop += node.scrollHeight - older.current;
      older.current = null;
    } else if (stickToEnd.current) node.scrollTop = node.scrollHeight;
  }, [feed]);

  async function refresh() {
    const { data } = await api.get(path, { params: { limit } });
    setFeed(data);
  }

  async function send(event) {
    event.preventDefault();
    if (busy || (!text.trim() && !file && !sticker)) return;
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.append('text', text);
      form.append('sticker', sticker);
      if (file) form.append('file', file);
      await api.post(path, form);
      setText(''); setSticker(''); setFile(null);
      picker.current.value = '';
      stickToEnd.current = true;
      await refresh();
    } catch (err) { setError(messageError(err, 'Không thể cập nhật tin nhắn.')); }
    finally { setBusy(false); }
  }

  async function remove(id, mode) {
    if (!window.confirm(mode === 'moderate' ? 'Xóa tin nhắn này khỏi cộng đồng?' : 'Thu hồi tin nhắn này?')) return;
    setError('');
    try {
      await api.delete(path + '/' + id, { params: { mode } });
      setFeed(previous => ({ ...previous, messages: previous.messages.map(item => item.id === id
        ? { ...item, removal: mode === 'moderate' ? 'moderated' : 'recalled' } : item) }));
      await refresh();
    } catch (err) { setError(messageError(err, 'Không thể cập nhật tin nhắn.')); }
  }

  return <Card className="community-room">
    <Card.Header className="community-room-header">
      <span className="community-room-mark" aria-hidden="true">{branch}</span>
      <div className="community-room-heading">
        <h2>Cộng đồng {branch}</h2>
        <span>Phòng chung của chi nhánh {branch}</span>
      </div>
      <i className="bi bi-people community-room-icon" aria-hidden="true" />
    </Card.Header>
    <div ref={list} className="community-feed" role="region" aria-label="Tin nhắn cộng đồng"
      onScroll={() => { const node = list.current; stickToEnd.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60; }}>
      {feed.hasMore && limit < 500 && <Button size="sm" variant="outline-secondary" className="mb-3" onClick={() => {
        older.current = list.current.scrollHeight;
        setLimit(value => Math.min(500, value + 50));
      }}>Xem tin cũ hơn</Button>}
      {feedError && <Alert variant="warning">{feedError}</Alert>}
      {!feed.messages.length && <p className="text-body-secondary mb-0">{feed.now ? 'Chưa có tin nhắn.' : 'Đang tải tin nhắn…'}</p>}
      {feed.messages.map(item => {
        const mine = Number(item.sender_id) === Number(user.id);
        const canRecall = mine && feed.now - Number(item.created_ms) <= recallMs;
        const name = item.fullname || 'Tài khoản đã xóa';
        return <article className={`community-message${mine ? ' community-message-own' : ''}`} key={item.id}>
          <div className="community-avatar" aria-hidden="true">
            {item.avatar_url ? <img src={getAvatarUrl(item.avatar_url)} alt="" loading="lazy" /> : getInitials(name)}
          </div>
          <div className="community-bubble">
            <header className="d-flex flex-wrap gap-2 align-items-baseline">
              <strong>{name}</strong>{mine && <Badge bg="secondary">Bạn</Badge>}
              <time className="small text-body-secondary" dateTime={new Date(Number(item.created_ms)).toISOString()}>{date.format(Number(item.created_ms))}</time>
            </header>
            {item.removal ? <p className="mb-0 mt-1 small text-body-secondary">{item.removal === 'recalled' ? 'Tin nhắn đã được thu hồi.' : 'Tin nhắn đã bị quản trị viên gỡ.'}</p> : <>
              {item.body && <p className="community-text mb-0 mt-1">{item.body}</p>}
              {item.sticker && <div className="community-sticker">{item.sticker}</div>}
              {item.file_name && <MessageFile message={item} path={path} />}
              {(canRecall || config.canModerate) && <div className="d-flex flex-wrap gap-2 mt-1">
                {canRecall && <Button variant="link" size="sm" className="px-0" onClick={() => remove(item.id, 'recall')}>Thu hồi</Button>}
                {config.canModerate && <Button variant="link" size="sm" className="px-0 text-danger" onClick={() => remove(item.id, 'moderate')}>Xóa tin</Button>}
              </div>}
            </>}
          </div>
        </article>;
      })}
    </div>
    <Form className="community-composer" onSubmit={send}>
      {error && <Alert variant="warning" dismissible onClose={() => setError('')}>{error}</Alert>}
      <div className="community-composer-tools">

        <Button type="button" variant="outline-secondary" size="sm" disabled={busy} onClick={() => picker.current.click()}>
          <i className="bi bi-paperclip me-1" aria-hidden="true" />Ảnh hoặc tệp
        </Button>
        <input ref={picker} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
          onChange={event => {
            const next = event.target.files[0];
            if (!next) return;
            if (next.size > 8 * 1024 * 1024) { setFile(null); setError('Tệp tối đa 8 MB.'); event.target.value = ''; return; }
            setFile(next); setError('');
          }} />
        {file && <Button type="button" variant="outline-secondary" size="sm" disabled={busy} onClick={() => { setFile(null); picker.current.value = ''; }}>
          Bỏ tệp: {file.name}
        </Button>}
        <Form.Select size="sm" className="w-auto" aria-label="Chọn sticker" value={sticker} disabled={busy} onChange={event => setSticker(event.target.value)}>
          <option value="">Sticker</option>
          {config.stickers.map(value => <option value={value} key={value}>{value}</option>)}
        </Form.Select>
      </div>
      <div className="community-composer-entry">
        <Form.Control as="textarea" rows={2} maxLength={4000} value={text} disabled={busy}
          onChange={event => setText(event.target.value)} aria-label="Tin nhắn" placeholder={`Nhắn vào phòng ${branch}…`} />
        <Button type="submit" disabled={busy || (!text.trim() && !sticker && !file)}>
          <i className="bi bi-send me-1" aria-hidden="true" />{busy ? 'Đang gửi…' : 'Gửi'}
        </Button>
      </div>
    </Form>
  </Card>;
}

export default function CommunityPage() {
  const { user } = useAuth();
  const [config, setConfig] = useState(null);
  const [branch, setBranch] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api.get('/community', { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setConfig(data);
      setBranch(data.branches[0] || '');
    }).catch(err => {
      if (!controller.signal.aborted) setError(messageError(err, 'Không thể mở cộng đồng.'));
    });
    return () => controller.abort();
  }, []);

  return <div className="community-page">
    <h1 className="h3 mb-3">Cộng đồng chia sẻ</h1>
    {error && <Alert variant="warning">{error}</Alert>}
    {!config && !error && <p role="status">Đang tải cộng đồng…</p>}
    {config && !branch && <Alert variant="info">Tài khoản chưa được gán chi nhánh HG hoặc EG.</Alert>}
    {branch && user && <div className="community-layout">
      <nav className="community-rooms" aria-label="Phòng cộng đồng">
        <h2>Phòng trò chuyện</h2>
        {config.branches.map(value => <button type="button" className="community-room-button" key={value}
          aria-pressed={branch === value} onClick={() => setBranch(value)}>
          <span className="community-room-mark" aria-hidden="true">{value}</span>
          <span>Cộng đồng {value}</span>
          <i className="bi bi-chevron-right" aria-hidden="true" />
        </button>)}
      </nav>
      <CommunityRoom key={branch} branch={branch} config={config} user={user} />
    </div>}
  </div>;
}
