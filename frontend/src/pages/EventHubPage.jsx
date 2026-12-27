import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Form, Modal } from 'react-bootstrap';
import api from '../services/api';
import './eventHub.css';

const zone = 'Asia/Ho_Chi_Minh';
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dateFormatter = new Intl.DateTimeFormat('vi-VN', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
const timeFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateKey = value => dayFormatter.format(Number(value));
const prettyDate = value => dateFormatter.format(Number(value));
const inputDate = value => value ? dateKey(value) + 'T' + timeFormatter.format(Number(value)) : '';
const phases = [['all','Tất cả'],['upcoming','Sắp diễn ra'],['active','Đang diễn ra'],['ended','Đã kết thúc']];
const phase = (item, now) => Number(item.ends_ms) <= now ? 'ended' : Number(item.starts_ms) <= now ? 'active' : 'upcoming';
const canRegister = (item, now) => Boolean(item.registration_open) && phase(item, now) !== 'ended';
const errorText = error => error.response?.data?.message || 'Không thể kết nối. Vui lòng thử lại.';

function Cover({ item, variant = '', revision, position, alt = '' }) {
  const [image,setImage] = useState('');
  useEffect(() => {
    setImage('');
    if (!position && !item?.cover_mime) return;
    const controller = new AbortController();
    let url;
    api.get('/event-hub/' + item.id + (position ? '/photos/' + position : '/cover'), {responseType:'blob',signal:controller.signal})
      .then(({data}) => {
        if (controller.signal.aborted) return;
        url=URL.createObjectURL(data);
        setImage(url);
      }).catch(()=>{});
    return ()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  }, [item?.id,item?.cover_mime,revision,position]);

  return <div className={`hub-cover hub-cover-${variant}`} aria-hidden={alt ? undefined : true}>
    {image ? <img src={image} alt={alt} /> : variant === 'hero'
      ? <img src="/event-hub-cover.webp" alt="" />
      : <i className={`bi ${item?.kind === 'news' ? 'bi-journal-text' : 'bi-calendar-event'}`} />}
  </div>;
}

function EventCalendar({ month, setMonth, days, selected, onSelect, now }) {
  const { y, m } = month;
  const offset = (new Date(Date.UTC(y,m,1)).getUTCDay()+6)%7;
  const count = new Date(Date.UTC(y,m+1,0)).getUTCDate();
  const prefix = y + '-' + String(m+1).padStart(2,'0') + '-';
  const today = dateKey(now);
  const move = direction => {
    const next = new Date(Date.UTC(y,m+direction,1));
    setMonth({ y:next.getUTCFullYear(),m:next.getUTCMonth() });
  };

  return <div>
    <h2><i className="bi bi-calendar-week" aria-hidden="true" /> Lịch sự kiện</h2>
    <div className="hub-calendar-nav">
      <button type="button" onClick={()=>move(-1)} aria-label="Tháng trước"><i className="bi bi-chevron-left" /></button>
      <strong>Tháng {String(m+1).padStart(2,'0')}/{y}</strong>
      <button type="button" onClick={()=>move(1)} aria-label="Tháng sau"><i className="bi bi-chevron-right" /></button>
    </div>
    <div className="hub-calendar-grid">
      {['T2','T3','T4','T5','T6','T7','CN'].map(day=><span key={day}>{day}</span>)}
      {Array.from({length:offset},(_,i)=><span key={'empty'+i}/>)}
      {Array.from({length:count},(_,i)=>{
        const key=prefix+String(i+1).padStart(2,'0');
        return <button type="button" key={key} aria-label={key+(days.has(key)?', có sự kiện':'')}
          aria-current={today===key?'date':undefined} aria-pressed={selected===key} data-event={days.has(key)}
          onClick={()=>onSelect(selected===key?'':key)}>{i+1}</button>;
      })}
    </div>
  </div>;
}

function PostEditor({ item, categories, close, save, busy, error }) {
  const [draft,setDraft] = useState(()=>({
    kind:item?.kind || 'event',category:item?.category || categories[0],title:item?.title || '',
    summary:item?.summary || '',body:item?.body || '', location:item?.location || '',
    start:inputDate(item?.starts_ms),end:inputDate(item?.ends_ms),
    featured:Boolean(item?.featured),registration:item ? Boolean(item.registration_open) : true,
  }));
  const [file,setFile] = useState(null);
  const [photos,setPhotos] = useState([]);
  const [photoError,setPhotoError] = useState('');
  const [removeCover,setRemoveCover] = useState(false);
  const event = draft.kind==='event';
  const change = (key,value) => setDraft(previous=>({...previous,[key]:value}));
  const field = (key,label,props={}) => <Form.Group controlId={'hub-'+key}>
    <Form.Label>{label}</Form.Label>
    <Form.Control {...props} value={draft[key]} onChange={e=>change(key,e.target.value)} />
  </Form.Group>;

  return <Modal show onHide={busy?undefined:close} size="lg" scrollable aria-labelledby="hub-editor-title">
    <Modal.Header closeButton={!busy}><Modal.Title id="hub-editor-title">{item?'Sửa bài đăng':'Tạo bài đăng'}</Modal.Title></Modal.Header>
    <Modal.Body>
      {error && <Alert variant="warning">{error}</Alert>}
      <Form id="hub-post-form" onSubmit={e=>{
        e.preventDefault();
        const form=new FormData();
        for (const [key,value] of Object.entries(draft)) {
          if (key==='start'||key==='end') {
            if (event) form.set(key,String(Date.parse(value+':00+07:00')));
          } else form.set(key,typeof value==='boolean'?(value?'1':'0'):value);
        }
        if (file) form.set('cover',file);
        if (!event) photos.forEach(photo=>form.append('photos',photo));
        if (removeCover) form.set('removeCover','1');
        save(form);
      }}>
        <fieldset disabled={busy} className="hub-editor-fields">
          <div className="hub-editor-row">
            <Form.Group controlId="hub-kind"><Form.Label>Loại bài</Form.Label>
              <Form.Select value={draft.kind} disabled={Boolean(item)} onChange={e=>{change('kind',e.target.value);setFile(null);setPhotos([]);setPhotoError('');}}>
                <option value="event">Sự kiện</option><option value="news">Tin tức học tập</option>
              </Form.Select>
            </Form.Group>
            <Form.Group controlId="hub-category"><Form.Label>Danh mục</Form.Label>
              <Form.Select value={draft.category} onChange={e=>change('category',e.target.value)}>
                {categories.map(category=><option key={category}>{category}</option>)}
              </Form.Select>
            </Form.Group>
          </div>
          {field('title','Tiêu đề',{required:true,maxLength:160})}
          {field('summary','Mô tả ngắn',{maxLength:350})}
          {field('body','Nội dung',{as:'textarea',rows:6,required:true,maxLength:12000})}
          {event&&<>
            <div className="hub-editor-row">
              {field('start','Bắt đầu (giờ Việt Nam)',{type:'datetime-local',required:true})}
              {field('end','Kết thúc (giờ Việt Nam)',{type:'datetime-local',required:true})}
            </div>
            {field('location','Địa điểm',{maxLength:160})}
            <Form.Check id="hub-registration" label="Mở đăng ký tham gia" checked={draft.registration} onChange={e=>change('registration',e.target.checked)} />
            <Form.Check id="hub-featured" label="Ưu tiên hiển thị trên banner" checked={draft.featured} onChange={e=>change('featured',e.target.checked)} />
          </>}
          {event&&<Form.Group controlId="hub-cover"><Form.Label>Ảnh bìa</Form.Label>
            <Form.Control type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files[0]||null)} />
            <Form.Text>PNG, JPEG hoặc WebP, tối đa 4 MB.</Form.Text>
          </Form.Group>}
          {!event&&<Form.Group controlId="hub-news-photos">
            <Form.Label>Ảnh tin tức</Form.Label>
            <Form.Control type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{
              const picked=Array.from(e.target.files);
              e.target.value='';
              const next=[...photos,...picked];
              const existing=Number(item?.photo_count||0)+Number(Boolean(item?.cover_mime));
              if(next.length+existing>6 || next.reduce((total,photo)=>total+photo.size,0)>4*1024*1024){
                setPhotoError('Mỗi tin có tối đa 6 ảnh. Tổng dung lượng mỗi lần tải tối đa 4 MB.');
                return;
              }
              setPhotoError('');
              setPhotos(next);
            }} />
            <Form.Text>PNG, JPEG hoặc WebP. Tối đa 6 ảnh, tổng dung lượng mỗi lần tải tối đa 4 MB. Ảnh đầu tiên làm ảnh đại diện.</Form.Text>
            {photoError&&<Alert variant="warning" className="mt-2">{photoError}</Alert>}
            {photos.length>0&&<ul className="list-unstyled mb-0 mt-2">
              {photos.map((photo,index)=><li className="d-flex align-items-center gap-2 mb-1" key={index}>
                <span className="text-break">{photo.name}</span>
                <Button type="button" size="sm" variant="outline-secondary" onClick={()=>{
                  setPhotos(photos.filter((_,i)=>i!==index));setPhotoError('');
                }}>Bỏ ảnh</Button>
              </li>)}
            </ul>}
          </Form.Group>}
          {event&&item?.cover_mime&&!file&&<Form.Check id="hub-remove-cover" label="Gỡ ảnh bìa hiện tại" checked={removeCover} onChange={e=>setRemoveCover(e.target.checked)} />}
        </fieldset>
      </Form>
    </Modal.Body>
    <Modal.Footer><Button variant="outline-secondary" disabled={busy} onClick={close}>Hủy</Button>
      <Button type="submit" form="hub-post-form" disabled={busy}>{busy?'Đang lưu…':item?'Lưu thay đổi':'Đăng bài'}</Button>
    </Modal.Footer>
  </Modal>;
}

export default function EventHubPage() {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [editorError,setEditorError]=useState('');
  const [revision,setRevision]=useState(0);
  const [status,setStatus]=useState('all');
  const [category,setCategory]=useState('');
  const [query,setQuery]=useState('');
  const [selectedDay,setSelectedDay]=useState('');
  const [myEvents,setMyEvents]=useState(false);
  const [allNews,setAllNews]=useState(false);
  const [detailId,setDetailId]=useState(null);
  const [editor,setEditor]=useState(null);
  const [busy,setBusy]=useState(false);
  const [now,setNow]=useState(Date.now);
  const [month,setMonth]=useState(()=>{
    const [y,m]=dateKey(Date.now()).split('-').map(Number);
    return { y,m:m-1 };
  });

  async function load() {
    const {data:result}=await api.get('/event-hub');
    setData(result);
  }
  useEffect(()=>{
    load().catch(err=>setError(errorText(err)));
    const timer=setInterval(()=>setNow(Date.now()),30000);
    return ()=>clearInterval(timer);
  },[]);

  const all=data?.items || [];
  const events=all.filter(item=>item.kind==='event').sort((a,b)=>Number(a.starts_ms)-Number(b.starts_ms));
  const upcoming=events.filter(item=>phase(item,now)==='upcoming');
  const available=events.filter(item=>phase(item,now)!=='ended');
  const featured=available.find(item=>item.featured)||available[0];
  const needle=query.trim().toLocaleLowerCase('vi-VN');
  const filtered=events.filter(item=>(!myEvents || item.registered)
    && (status==='all' || status===phase(item,now))
    && (!category || item.category===category)
    && (!selectedDay || dateKey(item.starts_ms)===selectedDay)
    && (!needle || [item.title,item.summary,item.location].some(text=>text?.toLocaleLowerCase('vi-VN').includes(needle))));
  const news=all.filter(item=>item.kind==='news');
  const detail=all.find(item=>item.id===detailId);

  async function register(item) {
    if (busy) return;
    setBusy(true);setError('');
    try {
      const path='/event-hub/'+item.id+'/registration';
      if(item.registered) await api.delete(path); else await api.put(path);
      await load();
    } catch(err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }

  async function save(form) {
    if (busy) return;
    setBusy(true);setEditorError('');
    try {
      if(editor.item) await api.put('/event-hub/'+editor.item.id,form);
      else await api.post('/event-hub',form);
      setEditor(null);
      setRevision(value=>value+1);
      await load();
    } catch(err) { setEditorError(errorText(err)); }
    finally { setBusy(false); }
  }

  function registrationButton(item, label) {
    return <Button className="hub-gold" size="sm" disabled={busy||(!item.registered&&!canRegister(item,now))} onClick={()=>register(item)}>
      {item.registered?'Hủy đăng ký':canRegister(item,now)?label:'Đóng đăng ký'}
    </Button>;
  }

  return <div className="hub-page">
    <header className="hub-top">
      <div><h1><span><i className="bi bi-calendar2-check" aria-hidden="true" /></span>Bảng tin &amp; Sự kiện</h1>
        <p>Cập nhật hoạt động học tập và sự kiện tại Huỳnh Gia.</p></div>
      <div className="hub-top-actions">
        {data?.canPublish&&<Button size="sm" variant="outline-primary" onClick={()=>{setEditorError('');setEditor({});}}><i className="bi bi-plus-lg me-1" />Đăng bài</Button>}
        <Button size="sm" className="hub-gold" aria-pressed={myEvents} onClick={()=>{setMyEvents(value=>!value);setStatus('all');setSelectedDay('');setCategory('');setQuery('');}}>
          <i className="bi bi-calendar-check me-1" />{myEvents?'Tất cả sự kiện':'Sự kiện của tôi'}
        </Button>
      </div>
    </header>
    {error&&<Alert variant="warning" dismissible onClose={()=>setError('')}>{error}</Alert>}
    <div className="hub-layout">
      <main>
        {!myEvents&&<section className="hub-hero" aria-label="Sự kiện nổi bật">
          <Cover item={featured} variant="hero" revision={revision} />
          <div className="hub-hero-content">
            <span className="hub-featured"><i className="bi bi-megaphone me-1" />{featured?'Sự kiện nổi bật':'Huỳnh Gia Education'}</span>
            <h2>{featured?.title || 'Học tập cùng Huỳnh Gia'}</h2>
            {featured?.summary&&<p>{featured.summary}</p>}
            {featured&&<>
              <div className="hub-hero-meta"><span><i className="bi bi-calendar3 me-1" />{prettyDate(featured.starts_ms)}</span>
                {featured.location&&<span><i className="bi bi-geo-alt me-1" />{featured.location}</span>}</div>
              <div className="d-flex flex-wrap gap-2 mt-2">
                {registrationButton(featured,'Đăng ký tham gia →')}
                <Button variant="outline-light" size="sm" onClick={()=>setDetailId(featured.id)}>Xem chi tiết</Button>
              </div>
            </>}
          </div>
        </section>}
        <section aria-labelledby="hub-explore">
          <div className="hub-filters">
            <h2 id="hub-explore"><i className="bi bi-star" aria-hidden="true" />{myEvents?'Sự kiện của tôi':'Khám phá sự kiện'}</h2>
            <div className="hub-phases" role="group" aria-label="Trạng thái">
              {phases.map(([value,label])=><button type="button" key={value} aria-pressed={status===value} onClick={()=>setStatus(value)}>{label}</button>)}
            </div>
            <Form.Select size="sm" aria-label="Danh mục sự kiện" value={category} onChange={e=>setCategory(e.target.value)}>
              <option value="">Tất cả danh mục</option>{data?.categories.map(item=><option key={item}>{item}</option>)}
            </Form.Select>
            <Form.Control size="sm" type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Tìm sự kiện" placeholder="Tìm sự kiện…" />
          </div>
          {selectedDay&&<Button variant="outline-secondary" size="sm" className="mb-2" onClick={()=>setSelectedDay('')}>{selectedDay.split('-').reverse().join('/')} · Bỏ lọc ngày</Button>}
          <div className="hub-event-grid">
            {filtered.map(item=><article className="hub-event" key={item.id}>
              <Cover item={item} variant="event" revision={revision} />
              <div className="hub-event-body">
                <Badge className="hub-category">{item.category}</Badge><h3>{item.title}</h3>
                {item.summary&&<p>{item.summary}</p>}
                <div className="hub-event-meta"><span><i className="bi bi-calendar3 me-1" />{prettyDate(item.starts_ms)}</span>
                  <span className={canRegister(item,now)?'hub-open':''}>{item.registered?'Đã đăng ký':canRegister(item,now)?'Đang mở đăng ký':phases.find(([value])=>value===phase(item,now))[1]}</span></div>
                <div className="hub-event-buttons">
                  <Button variant="outline-secondary" size="sm" onClick={()=>setDetailId(item.id)}>Xem chi tiết</Button>
                  {registrationButton(item,'Đăng ký')}
                </div>
              </div>
            </article>)}
          </div>
          {!filtered.length&&<p className="hub-empty" role="status">{data?(myEvents?'Chưa có sự kiện đã đăng ký phù hợp.':'Chưa có sự kiện phù hợp.'):'Đang tải sự kiện…'}</p>}
        </section>
      </main>
      <aside className="hub-side">
        <EventCalendar month={month} setMonth={setMonth} days={new Set(events.map(item=>dateKey(item.starts_ms)))}
          selected={selectedDay} onSelect={day=>{setSelectedDay(day);setStatus('all');}} now={now}/>
        <div className="hub-upcoming">
          <h2><i className="bi bi-lightning-charge" aria-hidden="true" /> Sự kiện sắp tới</h2>
          {upcoming.slice(0,5).map(item=>{
            const [,monthNumber,day]=dateKey(item.starts_ms).split('-');
            return <button key={item.id} type="button" onClick={()=>setDetailId(item.id)}>
              <span className="hub-date-chip"><strong>{day}</strong><small>Th{monthNumber}</small></span>
              <span><strong>{item.title}</strong><small>{prettyDate(item.starts_ms)}</small></span><i className="bi bi-chevron-right" aria-hidden="true" />
            </button>;
          })}
          {!upcoming.length&&<p className="text-body-secondary small mb-0">Chưa có sự kiện sắp tới.</p>}
        </div>
      </aside>
    </div>
    {!myEvents&&<section className="hub-news">
      <div className="hub-news-heading"><h2><i className="bi bi-book" aria-hidden="true" /> Tin tức học tập</h2>
        {news.length>3&&<button type="button" aria-expanded={allNews} onClick={()=>setAllNews(value=>!value)}>{allNews?'Thu gọn':'Xem tất cả →'}</button>}
      </div>
      <div className="hub-news-grid">{(allNews?news:news.slice(0,3)).map(item=><article key={item.id}>
        <Cover item={item} variant="news" revision={revision} />
        <div><button type="button" onClick={()=>setDetailId(item.id)}>{item.title}</button>
          {item.summary&&<p>{item.summary}</p>}<small>{prettyDate(item.created_ms)} · {item.category}</small>
        </div>
      </article>)}</div>
      {!news.length&&<p className="hub-empty">Chưa có tin tức học tập.</p>}
    </section>}
    {detail&&!editor&&<Modal show onHide={()=>setDetailId(null)} size="lg" scrollable aria-labelledby="hub-detail-title">
      <Modal.Header closeButton><Modal.Title id="hub-detail-title">{detail.title}</Modal.Title></Modal.Header>
      <Modal.Body>
        {error&&<Alert variant="warning">{error}</Alert>}
        {detail.cover_mime&&<Cover item={detail} variant={detail.kind === 'news' ? 'news-detail' : 'detail'} revision={revision} />}
        <Badge className="hub-category">{detail.category}</Badge>
        {detail.kind==='event'&&<p className="mt-2"><strong>{prettyDate(detail.starts_ms)} – {prettyDate(detail.ends_ms)}</strong>{detail.location&&<><br/>{detail.location}</>}</p>}
        {detail.summary&&<p className="fw-semibold">{detail.summary}</p>}
        <p className="hub-detail-text mb-0">{detail.body}</p>
        {detail.kind==='news'&&Number(detail.photo_count)>0&&<div className="hub-news-photos mt-3">
          {Array.from({length:Number(detail.photo_count)},(_,index)=><Cover key={index} item={detail}
            variant="news-detail" position={index+1} revision={revision} alt={'Ảnh '+(index+2)+' của '+detail.title} />)}
        </div>}
      </Modal.Body>
      <Modal.Footer>
        {detail.canEdit&&<Button variant="outline-primary" disabled={busy} onClick={()=>{setEditorError('');setEditor({item:detail});}}>Sửa bài</Button>}
        {detail.kind==='event'&&registrationButton(detail,'Đăng ký tham gia')}
      </Modal.Footer>
    </Modal>}
    {editor&&<PostEditor item={editor.item} categories={data.categories} busy={busy} error={editorError} save={save} close={()=>setEditor(null)} />}
  </div>;
}
