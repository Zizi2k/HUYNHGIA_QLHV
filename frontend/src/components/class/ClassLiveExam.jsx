import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Form, Modal, Table, Stack } from 'react-bootstrap';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import './liveExam.css';
import { ExamCountdown } from '../common/TwilightClock';
import { ExamImageExport } from './ExamRichTools';

const Workbook = lazy(() => import('./LiveExamWorkbook'));
function Spreadsheet({ workbook, value, onChange }) {
  return <Suspense fallback={<p role="status">Đang mở bảng tính…</p>}>
    <Workbook workbook={workbook} value={value} onChange={onChange}/>
  </Suspense>;
}
function ExamCopyDialog({base,classId,source,mode,onClose,onCopied}) {
  const [target,setTarget]=useState(mode==='retry'?String(classId):'');
  const [classes,setClasses]=useState([]);
  const [loading,setLoading]=useState(mode==='share');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const request=useRef(null);
  useEffect(()=>{
    if(mode!=='share')return;
    const controller=new AbortController();
    api.get('/classes/share-targets',{params:{exclude_class_id:classId},signal:controller.signal})
      .then(({data})=>{if(!controller.signal.aborted)setClasses(data);})
      .catch(err=>{if(!controller.signal.aborted)setError(errorText(err));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[classId,mode]);

  async function copy(event){
    event.preventDefault();
    if(busy||!target)return;
    setBusy(true);setError('');
    if(request.current?.target!==target)request.current={target,id:crypto.randomUUID()};
    try{
      const {data}=await api.post(base+'/'+source.id+'/copy',{targetClassId:Number(target),requestId:request.current.id});
      onCopied(data.id,mode);
    }catch(err){setError(errorText(err));}
    finally{setBusy(false);}
  }

  return <Modal show onHide={busy?undefined:onClose} aria-labelledby="live-exam-copy-title">
    <Form onSubmit={copy}>
      <Modal.Header closeButton={!busy}><Modal.Title id="live-exam-copy-title">
        {mode==='retry'?'Mở lượt làm lại':'Chia sẻ đề sang lớp khác'}
      </Modal.Title></Modal.Header>
      <Modal.Body>
        <p className="fw-semibold">{source.title}</p>
        <p className="small text-body-secondary">{mode==='retry'
          ? 'Lượt mới mở ngay cho học viên của đề gốc còn trong lớp. Bài làm và thời gian được đặt lại. Lượt cũ vẫn lưu trong lịch sử.'
          : 'Đề sẽ mở ngay cho học viên của lớp nhận, với cùng nội dung, cách tính giờ và thang điểm.'}</p>
        {error&&<Alert variant="warning">{error}</Alert>}
        {mode==='share'&&<Form.Group controlId="live-exam-copy-target">
          <Form.Label>Lớp nhận đề</Form.Label>
          <Form.Select required value={target} disabled={busy||loading} onChange={event=>setTarget(event.target.value)}>
            <option value="">{loading?'Đang tải lớp…':classes.length?'Chọn lớp':'Không có lớp nhận phù hợp'}</option>
            {classes.map(item=><option key={item.id} value={item.id}>{item.name}{item.code?' · '+item.code:''}</option>)}
          </Form.Select>
        </Form.Group>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" type="button" disabled={busy} onClick={onClose}>Hủy</Button>
        <Button type="submit" disabled={busy||!target}>{busy?'Đang xử lý…':mode==='retry'?'Mở lượt mới':'Chia sẻ và mở đề'}</Button>
      </Modal.Footer>
    </Form>
  </Modal>;
}

function ExamPanel({title,icon,defaultOpen=false,children}) {
  const [open,setOpen]=useState(defaultOpen);
  const id=useId();
  return <section className="live-exam-panel">
    <button type="button" className="live-exam-panel-trigger" aria-expanded={open} aria-controls={id}
      onClick={()=>setOpen(value=>!value)}>
      <i className={`bi ${icon} live-exam-panel-icon`} aria-hidden="true"/>
      <span>{title}</span>
      <i className="bi bi-chevron-down live-exam-panel-chevron" aria-hidden="true"/>
    </button>
    <div id={id} className="live-exam-panel-body" hidden={!open}>{children}</div>
  </section>;
}

function EssayContent({ q, answer, Document }) {
  return q.workbook ? <Spreadsheet workbook={q.workbook} value={answer}/> : <Document>{answer}</Document>;
}
function submissionStatus(attempt, count) {
  if (attempt.index < count) return attempt.waitingToStart ? 'Chưa bắt đầu' : 'Đang làm';
  if (attempt.submitMethod === 'timeout') return 'Tự nộp khi hết giờ';
  if (attempt.submitMethod === 'teacher') return 'Đã nộp khi kết thúc đề';
  return 'Đã nộp';
}

const question = (kind = 'choice') => ({kind,prompt:'',options:['','','',''],correct:null,maxPoints:1,seconds:60});
const errorText = err => err.response?.data?.message || 'Không thể kết nối. Vui lòng thử lại.';
const number = n => Number(n).toLocaleString('vi-VN');
const vnDateTime = value => new Date(value).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'});
const vnInput = value => new Date(value + 7 * 3600000).toISOString().slice(0,16);
const scheduleMillis = value => value ? Date.parse(value + '+07:00') : NaN;
const examPhaseLabel = {
  scheduled: 'Hẹn giờ', open: 'Đang mở', grading: 'Đang chấm',
  published: 'Đã công bố', cancelled: 'Đã hủy',
};

function StudentExamPicker({ base, selected, onChange, excluded = [], disabled }) {
  const [students, setStudents] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api.get(base + '/students', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setStudents(data); })
      .catch((err) => { if (!controller.signal.aborted) setError(errorText(err)); });
    return () => controller.abort();
  }, [base, retry]);
  if (error) return <Alert variant="warning">{error} <Button variant="link" onClick={() => setRetry(retry + 1)}>Thử lại</Button></Alert>;
  if (!students) return <p role="status">Đang tải học viên…</p>;
  const available = students.filter(({ id }) => !excluded.includes(Number(id)));
  return <fieldset disabled={disabled} className="border rounded p-2">
    <legend className="float-none w-auto px-1 fs-6">Học viên được làm bài ({selected.length})</legend>
    {!available.length && <p className="text-muted mb-0">Không còn học viên để chọn.</p>}
    <div style={{ maxHeight: 210, overflowY: 'auto' }}>
      {available.map(({ id, fullname }) => {
        const key = Number(id);
        return <label className="d-flex gap-2 align-items-center py-1" key={key}>
          <input className="form-check-input mt-0" type="checkbox" checked={selected.includes(key)}
            onChange={(event) => onChange(event.target.checked ? [...selected, key] : selected.filter((item) => item !== key))} />
          {fullname}
        </label>;
      })}
    </div>
  </fieldset>;
}

function GrantExamStudents({ base, exam, busy, onClose, onGrant }) {
  const [selected, setSelected] = useState([]);
  return <Modal show onHide={busy ? undefined : onClose}>
    <Modal.Header closeButton={!busy}><Modal.Title>Cấp quyền làm bài</Modal.Title></Modal.Header>
    <Modal.Body>
      <p>Đề: <strong>{exam.title}</strong></p>
      <StudentExamPicker base={base} selected={selected} onChange={setSelected} disabled={busy}
        excluded={exam.attempts.map(({ student }) => Number(student.id))} />
    </Modal.Body>
    <Modal.Footer>
      <Button variant="secondary" disabled={busy} onClick={onClose}>Hủy</Button>
      <Button disabled={busy || !selected.length} onClick={() => onGrant(selected)}>Cấp quyền</Button>
    </Modal.Footer>
  </Modal>;
}

function ExamBuilder({base,onClose,onStart,Document,Editor,busy,appendTo=null}) {
  const [title,setTitle]=useState(appendTo?.title || 'Kiểm tra trực tuyến');
  const [questions,setQuestions]=useState([question(appendTo?'essay':'choice')]);
  const [requestId]=useState(()=>crypto.randomUUID());
  const limit=100-(appendTo?.questions.length||0);
  const [error,setError]=useState('');
  const [importing,setImporting]=useState(false);
  const [imageUploading,setImageUploading]=useState(false);
  const [active,setActive]=useState(0);
  const [startMode,setStartMode]=useState('now');
  const [audience, setAudience] = useState('class');
  const [studentIds, setStudentIds] = useState([]);
  const [timing,setTiming]=useState('perQuestion');
  const [minutes,setMinutes]=useState('45');
  const shared=timing==='shared';
  const validDuration=!shared||(Number.isInteger(Number(minutes))&&Number(minutes)>=1&&Number(minutes)<=240);
  const [startTime,setStartTime]=useState('');
  const [bulkSeconds,setBulkSeconds]=useState('60');
  const [bulkPoints,setBulkPoints]=useState('0.25');
  const [bulkScope,setBulkScope]=useState('all');
  const [rangeStart,setRangeStart]=useState('1');
  const [rangeEnd,setRangeEnd]=useState('1');
  const [bulkNotice,setBulkNotice]=useState('');
  const scheduledAt = startMode==='later' ? scheduleMillis(startTime) : null;
  const validSchedule = startMode==='now'||(Number.isFinite(scheduledAt)&&scheduledAt>Date.now());

  const q=questions[active];
  const choiceCount=questions.filter(q=>q.kind==='choice').length;
  const essayCount=questions.length-choiceCount;
  function add(kind){
    setQuestions([...questions,question(kind)]);
    setActive(questions.length);
  }
  function applyBulk(field, value, unit) {
    const ordered = [
      ...questions.map((q,i)=>({q,i})).filter(row=>row.q.kind==='choice'),
      ...questions.map((q,i)=>({q,i})).filter(row=>row.q.kind==='essay'),
    ];
    let indices;
    if(bulkScope==='range'){
      const from=Number(rangeStart),to=Number(rangeEnd);
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>ordered.length){setBulkNotice('Khoảng câu không hợp lệ.');return;}
      indices=ordered.slice(from-1,to).map(row=>row.i);
    }else indices=ordered.filter(row=>bulkScope==='all'||row.q.kind===bulkScope).map(row=>row.i);
    if(!indices.length){setBulkNotice('Không có câu hỏi trong phạm vi này.');return;}
    setQuestions(old=>old.map((q,i)=>indices.includes(i)?{...q,[field]:value}:q));
    setBulkNotice('Đã đặt '+number(value)+' '+unit+' cho '+indices.length+' câu.');
  }
  function applyDuration(){
    const seconds=Number(bulkSeconds);
    if(!Number.isInteger(seconds)||seconds<5||seconds>3600){setBulkNotice('Nhập thời gian từ 5 đến 3.600 giây.');return;}
    applyBulk('seconds',seconds,'giây');
  }
  function applyPoints(){
    const points=Number(bulkPoints);
    const cents=Math.round(points*100);
    if(!Number.isFinite(points)||points<=0||points>10||Math.abs(points*100-cents)>1e-6){
      setBulkNotice('Nhập điểm từ 0,01 đến 10, tối đa 2 chữ số thập phân.');return;
    }
    applyBulk('maxPoints',cents/100,'điểm');
  }
  const update=patch=>setQuestions(old=>old.map((item,i)=>i===active?{...item,...patch}:item));
  async function download(){
    try{
      const {data}=await api.get(base+'/template',{responseType:'blob'});
      const url=URL.createObjectURL(data), link=document.createElement('a');
      link.href=url;link.download='Mau_de_kiem_tra_Huynh_Gia.docx';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(err){setError(errorText(err));}
  }
  async function importDocx(file){
    if(!file)return;
    setImporting(true);setError('');
    try{
      const form=new FormData();form.append('file',file);
      const {data}=await api.post(base+'/import',form);
      if(appendTo&&data.some(item=>item.kind!=='essay'))throw Error('File bổ sung chỉ được chứa các câu [Tự luận].');
      const existing=questions.filter(item=>item.prompt.trim()||!data.some(q=>q.kind===item.kind));
      if(existing.length+data.length>limit)throw Error('Đề có tối đa 100 câu.');
      setQuestions([...existing,...data]);setActive(existing.length);
    }catch(err){setError(err.response?.data?.message||err.message);}finally{setImporting(false);}
  }
  const allQuestions=[...(appendTo?.questions||[]),...questions];
  const pointCents=kind=>allQuestions.filter(q=>!kind||q.kind===kind).reduce((sum,q)=>sum+Math.round(Number(q.maxPoints||0)*100),0);
  const totalPoints=pointCents();
  const validTotal=totalPoints===1000;
  const valid=questions.every(q=>q.prompt.trim()&&Number(q.maxPoints)>0&&Number(q.maxPoints)<=10&&Math.abs(Number(q.maxPoints)*100-Math.round(Number(q.maxPoints)*100))<1e-6&&(shared||(Number(q.seconds)>=5&&Number(q.seconds)<=3600))&&
    (q.kind==='essay'||(q.options.every(o=>o.trim())&&Number.isInteger(q.correct)&&q.correct>=0&&q.correct<q.options.length)));
  return <Modal show onHide={busy||importing||imageUploading?undefined:onClose} size="xl" scrollable dialogClassName="live-exam-builder-dialog">
    <Modal.Header closeButton={!imageUploading}><Modal.Title>{appendTo?'Bổ sung phần tự luận':'Tạo đề kiểm tra trực tuyến'}</Modal.Title></Modal.Header>
    <Modal.Body><fieldset disabled={imageUploading}>
      {error&&<Alert variant="danger">{error}</Alert>}
      <Form.Label>Tên đề kiểm tra</Form.Label>
      <Form.Control className="mb-3" readOnly={Boolean(appendTo)} maxLength={150} value={title} onChange={e=>setTitle(e.target.value)}/>
      {!appendTo && <div className="border rounded p-3 mb-3">
        <Form.Label htmlFor="exam-audience">Đối tượng làm bài</Form.Label>
        <Form.Select id="exam-audience" className="mb-2" value={audience} onChange={(event) => setAudience(event.target.value)}>
          <option value="class">Tất cả học viên trong lớp</option>
          <option value="selected">Chỉ học viên được chọn</option>
        </Form.Select>
        {audience === 'selected' && <StudentExamPicker base={base} selected={studentIds} onChange={setStudentIds} disabled={busy} />}
      </div>}
      {!appendTo&&<div className="border rounded p-3 mb-3">
        <Form.Label className="fw-semibold">Thời gian mở đề</Form.Label>
        <Form.Select value={startMode} onChange={e=>{
          const mode=e.target.value;
          if(mode==='later'&&!(scheduleMillis(startTime)>Date.now()))setStartTime(vnInput(Date.now()+15*60000));
          setStartMode(mode);
        }} aria-label="Thời gian mở đề">
          <option value="now">Mở ngay</option><option value="later">Hẹn giờ mở đề</option>
        </Form.Select>
        {startMode==='later'&&<Form.Group className="mt-2" controlId="live-exam-start-time"><Form.Label>Ngày và giờ bắt đầu (giờ Việt Nam)</Form.Label>
          <Form.Control type="datetime-local" min={vnInput(Date.now()+60000)} value={startTime}
            isInvalid={!validSchedule} aria-describedby="live-exam-start-hint" onChange={e=>setStartTime(e.target.value)} />
          <Form.Text id="live-exam-start-hint">
            {validSchedule ? 'Đề sẽ tự mở lúc '+vnDateTime(scheduledAt)+' (giờ Việt Nam).' : 'Chọn ngày và giờ trong tương lai để lưu lịch mở đề.'}
          </Form.Text>
        </Form.Group>}
      </div>}
      {!appendTo&&<div className="border rounded p-3 mb-3">
        <Form.Label className="fw-semibold">Cách tính thời gian làm bài</Form.Label>
        <Form.Select value={timing} onChange={e=>setTiming(e.target.value)}>
          <option value="perQuestion">Thời gian riêng từng câu (làm tuần tự)</option>
          <option value="shared">Một thời gian chung cho cả đề (tự do chuyển câu)</option>
        </Form.Select>
        {shared&&<Form.Group className="mt-2"><Form.Label>Thời lượng toàn đề (phút)</Form.Label>
          <Form.Control type="number" min={1} max={240} step={1} value={minutes} onChange={e=>setMinutes(e.target.value)}/>
          <Form.Text>Mọi học viên dùng cùng một hạn kết thúc; có thể bỏ qua, quay lại và sửa câu. Hệ thống tự nộp bản đã lưu khi hết giờ.</Form.Text>
        </Form.Group>}
      </div>}
      <Stack direction="horizontal" gap={2} className="flex-wrap mb-3">
        <Button variant="outline-primary" onClick={download}><i className="bi bi-file-earmark-word me-2"/>Tải mẫu DOCX</Button>
        <label className="btn btn-outline-primary mb-0">
          {importing?'Đang đọc file…':'Import DOCX nhiều câu'}
          <input type="file" accept=".docx" className="visually-hidden" disabled={importing||busy}
            onChange={e=>{void importDocx(e.target.files?.[0]);e.target.value='';}}/>
        </label>
        <small className="text-body-secondary">{questions.length} câu · {number(questions.reduce((sum,q)=>sum+Number(q.maxPoints||0),0))} điểm · {shared?minutes:Math.ceil(questions.reduce((sum,q)=>sum+Number(q.seconds||0),0)/60)} phút tối đa</small>
      </Stack>
      <Alert variant={validTotal?'success':'warning'} className="py-2" role="status">
        <strong>Tổng điểm: {number(totalPoints/100)}/10</strong> · Trắc nghiệm {number(pointCents('choice')/100)} · Tự luận {number(pointCents('essay')/100)}.
        {!validTotal&&<div>{totalPoints<1000?'Còn thiếu '+number((1000-totalPoints)/100)+' điểm.':'Vượt '+number((totalPoints-1000)/100)+' điểm.'} Hãy chỉnh điểm từng câu để tổng bằng 10 trước khi mở đề.</div>}
      </Alert>
      <p className="small text-body-secondary">Mỗi câu trong DOCX bắt đầu “Câu 1: …”, đáp án A–D mỗi dòng; tô vàng đáp án đúng. Dùng [Tự luận] cho câu tự luận. Công thức Word Equation được chuyển sang ký hiệu toán hiển thị trực tiếp. Có thể nhúng tối đa 500 ảnh PNG, JPEG hoặc WebP. Giới hạn 1 MB mỗi ảnh, 30 MB cho file DOCX và tổng dung lượng ảnh nhúng. Kiểm tra lại nội dung và đáp án trước khi mở đề.</p>
      {appendTo&&<Alert variant="info">Các câu trắc nghiệm và điểm đã ghi nhận được giữ nguyên. Học viên làm xong phần hiện tại sẽ được chuyển tới câu tự luận mới.</Alert>}
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        {!appendTo&&<Button type="button" variant="outline-primary" disabled={busy||importing||questions.length>=limit} onClick={()=>add('choice')}>
          + Thêm câu trắc nghiệm
        </Button>}
        <Button type="button" variant="outline-success" disabled={busy||importing||questions.length>=limit} onClick={()=>add('essay')}>
          + Thêm câu tự luận
        </Button>
        <Badge bg="primary">Phần I · {choiceCount} câu trắc nghiệm</Badge>
        <Badge bg="success">Phần II · {essayCount} câu tự luận</Badge>
      </div>
      <div className="border rounded p-3 mb-3">
        <h3 className="h6">Thiết lập thời gian và điểm nhiều câu</h3>
        <div className="row g-2 align-items-end">
          <Form.Group className="col-sm-4"><Form.Label>Áp dụng cho</Form.Label><Form.Select value={bulkScope} onChange={e=>{setBulkScope(e.target.value);setBulkNotice('');}}>
            <option value="all">Tất cả câu hỏi</option><option value="choice">Phần trắc nghiệm</option><option value="essay">Phần tự luận</option><option value="range">Khoảng câu</option>
          </Form.Select></Form.Group>
          {bulkScope==='range'&&<><Form.Group className="col-sm-2"><Form.Label>Từ câu</Form.Label><Form.Control type="number" min={1} max={questions.length} value={rangeStart} onChange={e=>setRangeStart(e.target.value)}/></Form.Group>
            <Form.Group className="col-sm-2"><Form.Label>Đến câu</Form.Label><Form.Control type="number" min={1} max={questions.length} value={rangeEnd} onChange={e=>setRangeEnd(e.target.value)}/></Form.Group></>}
          <Form.Group className="col-sm-2"><Form.Label>Giây mỗi câu</Form.Label><Form.Control type="number" disabled={shared} min={5} max={3600} value={bulkSeconds} onChange={e=>setBulkSeconds(e.target.value)}/></Form.Group>
          <div className="col-auto"><Button type="button" variant="outline-primary" disabled={busy||importing||shared} onClick={applyDuration}>Áp dụng thời gian</Button></div>
        </div>
        <div className="d-flex gap-2 align-items-end flex-wrap mt-3">
          <Form.Group><Form.Label>Điểm mỗi câu</Form.Label><Form.Control type="number" min={0.01} max={10} step="0.01"
            value={bulkPoints} onChange={e=>setBulkPoints(e.target.value)}/></Form.Group>
          <Button type="button" variant="outline-success" disabled={busy||importing||imageUploading} onClick={applyPoints}>Áp dụng điểm hàng loạt</Button>
        </div>
        {bulkNotice&&<small role="status" className="d-block mt-2">{bulkNotice}</small>}
      </div>
      <div className="live-exam-builder">
        <aside className="live-exam-nav">
          {['choice','essay'].map(kind=>{
            const rows=questions.map((item,i)=>({item,i})).filter(row=>row.item.kind===kind);
            return rows.length>0&&<div key={kind} className="live-exam-nav-section">
              <small className="fw-bold">{kind==='choice'?'I. Trắc nghiệm':'II. Tự luận'}</small>
              {rows.map(({item,i},ordinal)=><button type="button" key={i} className={i===active?'active':''} onClick={()=>setActive(i)}>
                <strong>Câu {kind==='essay'?choiceCount+ordinal+1:ordinal+1}</strong>
                <small>{item.maxPoints}đ · {shared?"Thời gian chung":item.seconds+"s"}</small>
              </button>)}
            </div>;
          })}
        </aside>
        <section className="live-exam-question">
          <Stack direction="horizontal" className="justify-content-between mb-3"><h3 className="h5 mb-0">{q.kind==='choice'?'Câu trắc nghiệm':'Câu tự luận'}</h3>
            <Button size="sm" variant="outline-danger" disabled={questions.length===1} onClick={()=>{setQuestions(questions.filter((_,i)=>i!==active));setActive(Math.max(0,active-1));}}>Xóa câu</Button></Stack>
          <div className="row g-2 mb-3">
            <Form.Group className="col-md-4"><Form.Label>Loại câu</Form.Label><Form.Select disabled={Boolean(appendTo)} value={q.kind} onChange={e=>update({kind:e.target.value,workbook:null,correct:null,options:q.options?.length?q.options:['','','','']})}><option value="choice">Trắc nghiệm</option><option value="essay">Tự luận</option></Form.Select></Form.Group>
            <Form.Group className="col-md-4"><Form.Label>Thời gian (giây)</Form.Label><Form.Control type="number" disabled={shared} min={5} max={3600} value={q.seconds} onChange={e=>update({seconds:e.target.value})}/></Form.Group>
            <Form.Group className="col-md-4"><Form.Label>Điểm tối đa</Form.Label><Form.Control type="number" min={0.01} max={10} step="0.01" value={q.maxPoints} onChange={e=>update({maxPoints:e.target.value})}/></Form.Group>
          </div>
          <Editor key={active} essay={q.kind==='essay'} onUploadChange={setImageUploading} label="Nội dung câu hỏi" value={q.prompt} onChange={prompt=>update({prompt})}/>
          {q.kind==='essay'&&<details key={'solution:'+active} className="border rounded p-3 mb-3">
            <summary className="fw-semibold">{q.solution ? 'Sửa lời giải mẫu cho AI' : 'Thêm lời giải mẫu cho AI'}</summary>
            <div className="mt-2">
              <Editor staffOnly essay label="Lời giải mẫu" value={q.solution||''}
                onChange={solution=>update({solution})} onUploadChange={setImageUploading}/>
              <Form.Text>Dán lời giải hoặc chèn ảnh. Chỉ người quản lý lớp được xem.</Form.Text>
            </div>
          </details>}
          {q.kind==='essay'&&<div className="border rounded p-2 mb-3">
            <Form.Label>Đính kèm mẫu bảng tính XLSX (tùy chọn)</Form.Label>
            <Form.Control type="file" accept=".xlsx" disabled={importing||busy} onChange={async event=>{
              const file=event.target.files?.[0];
              event.target.value='';
              if(!file)return;
              setImporting(true);setError('');
              const form=new FormData();
              form.append('file',file);
              try{
                const {data}=await api.post(base+'/workbook/import',form);
                update({workbook:data,workbookName:file.name});
              }catch(err){setError(errorText(err));}
              finally{setImporting(false);}
            }}/>
            <Form.Text>Bảng tính tối đa 5 trang, mỗi trang tối đa 100 dòng × 26 cột. Học viên điền trực tiếp trong đề.</Form.Text>
            {q.workbook&&<div className="mt-2">
              <Button type="button" variant="outline-danger" size="sm" disabled={importing} onClick={()=>update({workbook:null,workbookName:null})}>Gỡ mẫu XLSX</Button>
              <details className="mt-2"><summary>Xem mẫu {q.workbookName}</summary><Spreadsheet key={active} workbook={q.workbook}/></details>
            </div>}
          </div>}
          {q.kind==='choice'&&q.options.map((option,i)=><div className="live-exam-option mb-2" key={i}>
            <Form.Check type="radio" name="exam-correct" aria-label={'Đáp án đúng '+String.fromCharCode(65+i)} checked={q.correct===i} onChange={()=>update({correct:i})}/>
            <div className="flex-grow-1"><Form.Control aria-label={'Đáp án '+String.fromCharCode(65+i)} value={option} onChange={e=>update({options:q.options.map((o,j)=>j===i?e.target.value:o)})}/>
              <details className="small mt-1"><summary>Định dạng đáp án (công thức, hình ảnh, hình học)</summary>
                <Editor onUploadChange={setImageUploading} label={'Soạn đáp án '+String.fromCharCode(65+i)} value={option} maxLength={2000} onChange={value=>update({options:q.options.map((o,j)=>j===i?value:o)})}/>
              </details>
              {option&&<div className="small mt-1"><Document>{option}</Document></div>}
            </div>
          </div>)}
        </section>
      </div>
    </fieldset></Modal.Body>
    <Modal.Footer>
      <Button variant="secondary" onClick={onClose} disabled={busy||importing||imageUploading}>Hủy</Button>
      <Button disabled={busy||importing||imageUploading||!valid||!validTotal||!title.trim()||!validSchedule||!validDuration||(!appendTo&&audience==='selected'&&!studentIds.length)} onClick={async()=>{
        if(startMode==='later'&&!(scheduledAt>Date.now())){setError('Giờ mở đề phải ở trong tương lai.');return;}
        if(!window.confirm(appendTo?'Bổ sung tự luận vào đề đang mở? Học viên đã hoàn thành sẽ nhận thêm thời gian cho phần mới.':startMode==='later'?'Hẹn giờ mở đề lúc '+vnDateTime(scheduledAt)+'?':'Mở đề ngay cho '+(audience==='class'?'cả lớp':studentIds.length+' học viên đã chọn')+'?'))return;
        setError('');
        try{await onStart({title,requestId,scheduledAt,timing,...(!appendTo&&audience==='selected'?{studentIds}:{}),totalSeconds:shared?Number(minutes)*60:null,questions:questions.map(q=>({...q,seconds:shared?60:Number(q.seconds),maxPoints:Number(q.maxPoints)}))});}
        catch(err){setError(errorText(err));}
      }}>{appendTo?'Lưu và giao phần tự luận':startMode==='later'?'Lưu lịch mở đề':'Mở đề'}</Button>
    </Modal.Footer>
  </Modal>;
}
function Answer({q,examId,classId,studentId,remaining,submit,busy,Document,Editor,base,draft}){
  const key='live-exam-draft:'+studentId+':'+classId+':'+examId+':'+q.id;
  const [item,setItem]=useState(()=>{
    try{
      const stored=JSON.parse(localStorage.getItem(key));
      if(stored?.version && stored.version>(draft?.version||0))return stored;
      if(draft)return draft;
      if(stored!=null && (typeof stored==='string'||Number.isInteger(stored)))return {answer:stored,version:Date.now()};
    }catch{/* use server draft */}
    return draft||{answer:q.kind==='essay'&&!q.workbook?'':null,version:0};
  });
  const answer=item.answer, latest=useRef(item), sent=useRef(draft?.version||0);
  const [saveStatus,setSaveStatus]=useState('');
  const [imageUploading,setImageUploading]=useState(false);
  const update=value=>{
    latest.current={answer:value,version:Math.max(Date.now(),latest.current.version+1)};
    setItem(latest.current);setSaveStatus('Đang lưu bản nháp…');
    try{localStorage.setItem(key,JSON.stringify(latest.current));}catch{/* server autosave remains available */}
  };
  useEffect(()=>{
    let current=true, saving=false;
    async function sync(){
      const pending=latest.current;
      if(saving||pending.version<=sent.current)return;
      saving=true;
      try{
        const {data}=await api.post(base+'/'+examId+'/action',
          {action:'saveDraft',updates:[{questionId:q.id,...pending}]},{timeout:10000,skipGlobalLogout:true});
        sent.current=Math.max(sent.current,data.exam?.draft?.version||0);
        if(current&&sent.current>=latest.current.version)setSaveStatus('Đã lưu trên máy chủ');
      }catch{if(current)setSaveStatus('Bản nháp chưa được máy chủ xác nhận. Đang thử lại…');}
      finally{saving=false;}
    }
    void sync();
    const timer=setInterval(sync,600);
    window.addEventListener('online',sync);
    return()=>{current=false;clearInterval(timer);window.removeEventListener('online',sync);};
  },[base,examId,q.id]);
  const valid=answer!==null&&(typeof answer!=='string'||answer.trim());
  return <Form onSubmit={async e=>{e.preventDefault();if(busy||imageUploading||!remaining||!valid)return;try{await submit(answer);try{localStorage.removeItem(key);}catch{/* already submitted */}}catch{/* parent displays error */}}}>
    <fieldset disabled={busy||remaining===0}>
      <div key={q.id} className="live-exam-question-text live-exam-question-enter"><Document>{q.prompt}</Document></div>
      {q.kind==='choice'?q.options.map((option,i)=><label className={'live-exam-answer '+(answer===i?'selected':'')} key={i}>
        <input type="radio" name="exam-answer" checked={answer===i} onChange={()=>update(i)}/>
        <strong>{String.fromCharCode(65+i)}.</strong><div><Document>{option}</Document></div>
      </label>):q.workbook?<Spreadsheet workbook={q.workbook} value={answer} onChange={update}/>:<Editor essay onUploadChange={setImageUploading} label="Bài làm tự luận" value={answer} onChange={update} maxLength={20000}/>}
      <Button type="submit" disabled={!valid||imageUploading}>Nộp câu và chuyển tiếp</Button>
      <small className="d-block mt-2">{saveStatus||'Hệ thống tự nộp bản đã lưu khi hết giờ.'}</small>
    </fieldset>
  </Form>;
}
function SharedExamAnswer({exam,base,classId,userId,remaining,busy,Document,Editor,submitAll}) {
  const storageKey='live-exam-shared:'+userId+':'+classId+':'+exam.id;
  const [index,setIndex]=useState(0);
  const [imageUploading,setImageUploading]=useState(false);
  const [drafts,setDrafts]=useState(()=>{
    let local={};try{local=JSON.parse(localStorage.getItem(storageKey))||{};}catch{}
    const result={...exam.drafts};
    for(const [id,item] of Object.entries(local))if(item?.version>(result[id]?.version||0))result[id]=item;
    return result;
  });
  const latest=useRef(drafts), sent=useRef({...exam.drafts}), syncing=useRef(false);
  const [syncStatus,setSyncStatus]=useState('Đang lưu bản nháp…');
  const [localError,setLocalError]=useState(false);
  const [submitError,setSubmitError]=useState('');
  const q=exam.questions[index], current=drafts[q.id]?.answer ?? (q.kind==='essay'&&!q.workbook?'':null);
  const answered=exam.questions.filter(item=>{const a=drafts[item.id]?.answer;return a!=null&&(typeof a!=='string'||a.trim());}).length;
  const updates=()=>Object.entries(latest.current).map(([questionId,item])=>({questionId,...item}));
  function setAnswer(answer){
    const version=Math.max(Date.now(),(latest.current[q.id]?.version||0)+1);
    latest.current={...latest.current,[q.id]:{answer,version}};
    setDrafts(latest.current);setSyncStatus('Đang lưu bản nháp…');
    try{localStorage.setItem(storageKey,JSON.stringify(latest.current));setLocalError(false);}catch{setLocalError(true);}
  }
  useEffect(()=>{
    let cancelled=false;
    async function sync(){
      if(syncing.current)return;
      const pending=updates().filter(item=>item.version>(sent.current[item.questionId]?.version||0));
      if(!pending.length){if(!cancelled)setSyncStatus('Đã lưu trên máy chủ');return;}
      syncing.current=true;
      try{
        const {data}=await api.post(base+'/'+exam.id+'/action',{action:'saveDraft',updates:pending},{timeout:12000,skipGlobalLogout:true});
        if(data.exam?.drafts){
          for(const item of pending)if(data.exam.drafts[item.questionId]?.version>=item.version)sent.current[item.questionId]=data.exam.drafts[item.questionId];
          if(!cancelled)setSyncStatus(updates().every(item=>item.version<=(sent.current[item.questionId]?.version||0))?'Đã lưu trên máy chủ':'Đang lưu bản nháp…');
        }else if(!cancelled)setSyncStatus('Đề đã kết thúc; chỉ bản máy chủ nhận trước hạn được tính.');
      }catch{if(!cancelled)setSyncStatus('Mất kết nối · giữ bản nháp trên thiết bị, đang thử lại…');}
      finally{syncing.current=false;}
    }
    void sync();
    const timer=setInterval(sync,900);
    const onVisibility=()=>{if(document.hidden)void sync();};
    document.addEventListener('visibilitychange',onVisibility);window.addEventListener('online',sync);
    return()=>{cancelled=true;clearInterval(timer);document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('online',sync);void sync();};
  },[base,exam.id]);
  useEffect(()=>{
    let changed=false;const merged={...latest.current};
    for(const [id,item] of Object.entries(exam.drafts||{})){
      if(item.version>(sent.current[id]?.version||0))sent.current[id]=item;
      if(item.version>(merged[id]?.version||0)){merged[id]=item;changed=true;}
    }
    if(changed){latest.current=merged;setDrafts(merged);try{localStorage.setItem(storageKey,JSON.stringify(merged));}catch{setLocalError(true);}}
  },[exam.drafts,storageKey]);
  const move=i=>{if(!imageUploading)setIndex(i);};
  return <div className="live-exam-taking">
    <div className="live-exam-taking-header">
      <div><Badge bg="primary">Câu {index+1}/{exam.count}</Badge> <Badge bg="success">{answered}/{exam.count} đã trả lời</Badge>
        <p className="mt-2 mb-0">Thời gian chung toàn đề · được chuyển và sửa câu tự do</p></div>
      <ExamCountdown remaining={remaining} duration={exam.totalSeconds}/>
    </div>
    <div className="live-exam-palette my-3" aria-label="Chuyển câu hỏi">
      {exam.questions.map((item,i)=><Button size="sm" key={item.id} type="button" disabled={imageUploading} variant={i===index?'primary':drafts[item.id]?.answer!=null&&drafts[item.id].answer!==''?'outline-success':'outline-secondary'} onClick={()=>move(i)} aria-current={i===index?'step':undefined}>{i+1}</Button>)}
    </div>
    <fieldset disabled={busy||!remaining}>
      <Badge bg="secondary">{q.kind==='choice'?'Trắc nghiệm':'Tự luận'} · {q.maxPoints} điểm</Badge>
      <div key={q.id} className="live-exam-question-text live-exam-question-enter"><Document>{q.prompt}</Document></div>
      {q.kind==='choice'?q.options.map((option,i)=><label className={'live-exam-answer '+(current===i?'selected':'')} key={i}>
        <input type="radio" name="shared-answer" checked={current===i} onChange={()=>setAnswer(i)}/><strong>{String.fromCharCode(65+i)}.</strong><div><Document>{option}</Document></div>
      </label>):q.workbook?<Spreadsheet key={q.id} workbook={q.workbook} value={current} onChange={setAnswer}/>:<Editor key={q.id} essay onUploadChange={setImageUploading} label="Bài làm tự luận" value={current} onChange={setAnswer} maxLength={20000}/>}
      <div className="d-flex flex-wrap gap-2">
        <Button variant="outline-secondary" disabled={imageUploading||index===0} onClick={()=>move(index-1)}>Câu trước</Button>
        <Button variant="outline-secondary" disabled={imageUploading||index===exam.count-1} onClick={()=>move(index+1)}>Câu sau / bỏ qua</Button>
        <Button variant="outline-danger" disabled={imageUploading||current==null||current===''} onClick={()=>setAnswer(q.kind==='essay'&&!q.workbook?'':null)}>Xóa câu trả lời</Button>
      </div>
    </fieldset>
    <div role="status" className="small my-2">{syncStatus}{localError&&' · Không lưu được bản trên thiết bị.'}</div>
    {submitError&&<Alert variant="warning">{submitError}</Alert>}
    <Button disabled={busy||imageUploading||!remaining} variant="success" onClick={async()=>{
      if(!window.confirm('Nộp toàn bộ bài? Đã trả lời '+answered+'/'+exam.count+' câu. Sau khi nộp không thể sửa.'))return;
      setSubmitError('');
      try{const result=await submitAll(updates());if(result.exam?.index===exam.count){/* Keep local recovery copy until successful receipt. */ try{localStorage.removeItem(storageKey);}catch{}}}
      catch{setSubmitError('Chưa xác nhận nộp bài. Bản nháp vẫn được giữ; thử nộp lại khi có mạng.');}
    }}>Nộp toàn bộ bài</Button>
  </div>;
}
function DraftRecovery({exam,classId,userId}) {
  const [local,setLocal]=useState(null);
  useEffect(()=>{try{setLocal(JSON.parse(localStorage.getItem('live-exam-shared:'+userId+':'+classId+':'+exam.id)));}catch{setLocal(null);}},[exam.id,classId,userId]);
  if(!local||!Object.keys(local).length)return null;
  return <Alert variant="info">Thiết bị còn bản nháp dự phòng. Nếu mạng mất lúc hết giờ, phần chưa đồng bộ không được tính điểm.
    <Button size="sm" variant="outline-primary" className="ms-2" onClick={()=>{
      const text=JSON.stringify({examId:exam.id,title:exam.title,drafts:local},null,2);
      const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='ban-nhap-'+exam.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }}>Tải bản nháp dự phòng</Button></Alert>;
}
function ExamSolutionEditor({exam,Editor,Document,save,busy}){
  const [editing,setEditing]=useState(null);
  const [draft,setDraft]=useState('');
  const [uploading,setUploading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const questions=exam.questions.filter(q=>q.kind==='essay');
  if(!questions.length)return null;

  return <ExamPanel title="Lời giải mẫu cho AI" icon="bi-lightbulb">
    <ul className="list-unstyled mb-0 mt-2">
      {questions.map(q=><li key={q.id} className="d-flex gap-2 align-items-center mb-2">
        <span>Câu {exam.questions.indexOf(q)+1} · {q.maxPoints} điểm</span>
        <Button type="button" size="sm" variant="outline-primary" disabled={busy}
          onClick={()=>{setError('');setDraft(q.solution||'');setEditing(q);}}>
          {q.solution?'Sửa lời giải':'Bổ sung lời giải'}
        </Button>
      </li>)}
    </ul>
    {editing&&<Modal show onHide={uploading||saving?undefined:()=>setEditing(null)} size="lg" scrollable>
      <Modal.Header closeButton={!uploading&&!saving}><Modal.Title>Lời giải mẫu · Câu {exam.questions.findIndex(q=>q.id===editing.id)+1}</Modal.Title></Modal.Header>
      <Modal.Body>
        <Document>{editing.prompt}</Document>
        {error&&<Alert variant="danger">{error}</Alert>}
        <fieldset disabled={saving}>
          <Editor staffOnly essay label="Lời giải mẫu" value={draft} onChange={setDraft} onUploadChange={setUploading}/>
        </fieldset>
        <Form.Text>Dán lời giải hoặc chèn tối đa 10 ảnh (1 MB/ảnh). Chỉ người quản lý lớp được xem.</Form.Text>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" disabled={saving||uploading} onClick={()=>setEditing(null)}>Hủy</Button>
        <Button disabled={busy||saving||uploading} onClick={async()=>{
          setSaving(true);setError('');
          try{await save(editing.id,draft);setEditing(null);}
          catch(err){setError(errorText(err));}
          finally{setSaving(false);}
        }}>{saving?'Đang lưu…':'Lưu lời giải'}</Button>
      </Modal.Footer>
    </Modal>}
  </ExamPanel>;
}
function EssayGrade({record,q,student,grade,suggest,busy,Document}){
  const [score,setScore]=useState(record.score??'');
  const [feedback,setFeedback]=useState(record.feedback??'');
  const [rubric,setRubric]=useState('');
  const [suggestion,setSuggestion]=useState(null);
  const [aiBusy,setAiBusy]=useState(false);
  const [aiError,setAiError]=useState('');

  async function requestSuggestion(){
    setAiBusy(true);
    setAiError('');
    setSuggestion(null);
    try {
      setSuggestion(await suggest(student.id,q.id,rubric));
    } catch (error) {
      setAiError(error.response?.data?.message || 'Không thể lấy gợi ý từ AI. Vui lòng thử lại.');
    } finally {
      setAiBusy(false);
    }
  }

  return <div className="border rounded p-3 mb-2">
    <strong>{student.fullname} · {q.maxPoints} điểm</strong><Document>{q.prompt}</Document>
    <div className="border rounded p-3 mb-3 live-exam-essay-text"><EssayContent q={q} answer={record.answer} Document={Document}/></div>
    <div className="border rounded p-3 mb-3">
      <Form.Group controlId={'essay-rubric-'+q.id} className="mb-2">
        <Form.Label>Tiêu chí chấm cho AI (tùy chọn)</Form.Label>
        <Form.Control as="textarea" rows={2} maxLength={3000} value={rubric} disabled={aiBusy}
          onChange={e=>{setRubric(e.target.value);setSuggestion(null);}}/>
        <Form.Text>Gửi đề bài, lời giải mẫu (nếu có), bài làm và ảnh đính kèm đến Gemini để lấy gợi ý.</Form.Text>
      </Form.Group>
      <Button type="button" variant="outline-primary" disabled={busy||aiBusy} onClick={()=>void requestSuggestion()}>
        {aiBusy?'AI đang phân tích…':'Chấm bằng AI'}
      </Button>
      {aiError&&<Alert variant="warning" className="mt-2 mb-0">{aiError}</Alert>}
      {suggestion&&<Alert variant="info" className="mt-2 mb-0">
        <strong>{suggestion.score===null?'AI cần giáo viên kiểm tra bài làm':`AI đề xuất ${suggestion.score}/${q.maxPoints} điểm`}</strong>
        <p className="my-2" style={{whiteSpace:'pre-wrap'}}>{suggestion.feedback}</p>
        <Button type="button" size="sm" variant="outline-primary" disabled={busy} onClick={()=>{
          if(suggestion.score!==null)setScore(suggestion.score);
          setFeedback(suggestion.feedback);
        }}>Đưa gợi ý vào bản chấm</Button>
      </Alert>}
    </div>
    <Form onSubmit={e=>{e.preventDefault();void grade(student.id,q.id,Number(score),feedback);}}>
      <Form.Group controlId={'essay-feedback-'+q.id} className="mb-2">
        <Form.Label>Nhận xét của giáo viên</Form.Label>
        <Form.Control as="textarea" rows={2} maxLength={3000} value={feedback} onChange={e=>setFeedback(e.target.value)}/>
      </Form.Group>
      <div className="d-flex flex-wrap gap-2 align-items-end">
        <Form.Group controlId={'essay-score-'+q.id}><Form.Label>Điểm tự luận</Form.Label><Form.Control required type="number" min={0} max={q.maxPoints} step="0.01" value={score} onChange={e=>setScore(e.target.value)}/></Form.Group>
        <Button type="submit" disabled={busy}>Duyệt và lưu điểm</Button>
        {record.score!=null&&<Badge bg="success">Đã chấm {record.score}</Badge>}
      </div>
    </Form>
  </div>;
}
function EssayGradingPanel({exam,busy,Document,grade,suggest}) {
  const [studentId,setStudentId]=useState('');
  const submissions=exam.attempts.map(attempt=>({
    ...attempt, essays:attempt.answers.flatMap((record,index)=>exam.questions[index]?.kind==='essay'&&record.answer!=null?[{record,index}]:[]),
  })).filter(attempt=>attempt.index===exam.questions.length||attempt.essays.length);
  const selected=submissions.find(attempt=>String(attempt.student.id)===studentId);
  const pending=submissions.reduce((sum,attempt)=>sum+attempt.essays.filter(item=>item.record.score==null).length,0);
  return <ExamPanel title="Chấm bài tự luận" icon="bi-pencil-square">
    <div className="mb-2">
      <Badge bg={pending?'warning':'success'} text={pending?'dark':undefined}>{pending} câu chờ chấm</Badge>
    </div>
    <Form.Group>
      <Form.Label>Chọn học viên để xem và chấm</Form.Label>
      <Form.Select value={studentId} onChange={e=>setStudentId(e.target.value)} disabled={busy}>
        <option value="">— Chọn học viên —</option>
        {submissions.map(attempt=><option key={attempt.student.id} value={attempt.student.id}>
          {attempt.student.fullname} · {submissionStatus(attempt,exam.questions.length)} · {attempt.essays.filter(item=>item.record.score!=null).length}/{attempt.essays.length} câu đã chấm
        </option>)}
      </Form.Select>
    </Form.Group>
    {!submissions.length&&<p className="text-body-secondary small mt-2 mb-0">Chưa có bài tự luận được nộp.</p>}
    {selected&&!selected.essays.length&&<p className="small mt-2">Học viên chưa có câu tự luận để chấm.</p>}
    {selected&&<div className="mt-3">{selected.essays.map(({record,index})=><EssayGrade
      key={selected.student.id+':'+index} record={record} q={exam.questions[index]} student={selected.student}
      busy={busy} Document={Document} grade={grade} suggest={suggest}/>)}</div>}
  </ExamPanel>;
}
function ExamReview({questions,Document,manage}) {
  return <div className="mt-3">
    <ExamImageExport value={questions.filter(q=>q.kind==='essay').flatMap(q=>[q.prompt,...(!manage?[q.answer]:[])]).join('\n')}/>
    {questions.map((q,i)=><section key={q.id} className="border rounded p-3 mb-2">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <strong>Câu {i+1} · {q.kind==='choice'?'Trắc nghiệm':'Tự luận'}</strong>
        {manage?<Badge bg="secondary">{number(q.maxPoints)} điểm</Badge>:
          <Badge bg={q.score==null?'secondary':q.score===q.maxPoints?'success':'secondary'}>
            {q.score==null?'Chờ chấm':number(q.score)+'/'+number(q.maxPoints)+' điểm'}
          </Badge>}
      </div>
      <Document>{q.prompt}</Document>
      {q.kind==='choice' ? <>
        {q.options.map((option,index)=><div key={index} className={'d-flex gap-2 align-items-start rounded p-2 mb-1 '+(q.correct===index?'bg-success-subtle border border-success':!manage&&q.answer===index?'bg-danger-subtle border border-danger':'')}>
          <strong>{String.fromCharCode(65+index)}.</strong>
          <div className="flex-grow-1"><Document>{option}</Document>
            {q.correct===index&&<Badge bg="success">Đáp án đúng</Badge>}
            {!manage&&q.answer===index&&<Badge bg={q.correct===index?'success':'danger'} className="ms-1">Bạn đã chọn</Badge>}
          </div>
        </div>)}
        {!manage&&q.answer==null&&<small className="text-body-secondary">Bạn chưa nộp câu này.</small>}
      </>:!manage&&<>
        <strong>Bài làm của bạn</strong>
        {q.answer==null?<p className="text-body-secondary mb-0">Chưa nộp.</p>:<div className="live-exam-essay-text"><EssayContent q={q} answer={q.answer} Document={Document}/></div>}
        {q.feedback&&<p className="mt-2 mb-0" style={{whiteSpace:'pre-wrap'}}><strong>Nhận xét:</strong> {q.feedback}</p>}
      </>}
    </section>)}
  </div>;
}
// Mount rich answer content only on explicit request; keep the toggle stable during polling.
function ReviewDisclosure({exam,Document,manage}) {
  const [open,setOpen]=useState(false);
  return <section className="border rounded p-3 mt-3">
    <Button type="button" variant="outline-primary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      <i className={'bi me-2 '+(open?'bi-chevron-up':'bi-chevron-down')}/>
      {open?'Thu gọn đáp án':manage?'Mở đáp án đề kiểm tra':'Mở đáp án và xem lại bài làm'}
    </Button>
    {open&&<ExamReview questions={manage?exam.questions:exam.review} Document={Document} manage={manage}/>}
  </section>;
}
function SubmissionList({exam,Document}) {
  const studentFieldId=useId();
  const [studentId,setStudentId]=useState('');
  const selected=exam.attempts.find(a=>String(a.student.id)===studentId);
  return <ExamPanel title="Danh sách bài làm học viên" icon="bi-file-earmark-text">
    <Form.Label htmlFor={studentFieldId}>Chọn học viên</Form.Label>
    <Form.Select id={studentFieldId} value={studentId} onChange={e=>setStudentId(e.target.value)}>
      <option value="">— Chọn học viên để xem bài —</option>
      {exam.attempts.map(a=><option key={a.student.id} value={a.student.id}>{a.student.fullname} · {submissionStatus(a,exam.questions.length)}</option>)}
    </Form.Select>
    {selected&&<ExamReview questions={exam.questions.map((q,i)=>({...q,answer:selected.answers[i]?.answer??null,score:selected.answers[i]?.score??null,feedback:selected.answers[i]?.feedback}))} Document={Document} manage={false}/>}

  </ExamPanel>;
}
function attemptQuestionProgress(attempt, question, index) {
  const submitted = attempt.answers[index];
  const draft = attempt.drafts?.[question.id]?.answer;
  const answer = submitted ? submitted.answer : draft;
  if (answer == null || answer === '') return { answer: null, status: submitted ? 'Bỏ trống khi nộp' : 'Chưa có bài làm' };
  return { answer, status: submitted ? 'Đã nộp' : 'Bản nháp đã đồng bộ' };
}

function AttemptProgressModal({exam,attempt,remaining,connectionError,Document,onClose}) {
  const [selectedIndex,setSelectedIndex]=useState(null);
  const progress=exam.questions.map((q,index)=>attemptQuestionProgress(attempt,q,index));
  const answered=progress.filter(item=>item.answer!==null).length;
  const firstAnswered=progress.findIndex(item=>item.answer!==null);
  const currentIndex=exam.timing!=='shared'&&attempt.index<exam.questions.length ? attempt.index : Math.max(firstAnswered,0);
  const index=selectedIndex??currentIndex;
  const question=exam.questions[index];
  const current=progress[index];

  return <Modal show onHide={onClose} size="lg" scrollable aria-labelledby="attempt-progress-title">
    <Modal.Header closeButton>
      <Modal.Title id="attempt-progress-title">Tiến độ làm bài · {attempt.student.fullname}</Modal.Title>
    </Modal.Header>
    <Modal.Body>
      <div className="d-flex flex-wrap gap-2 mb-2">
        <Badge bg="primary">{answered}/{exam.questions.length} câu có bài làm</Badge>
        <Badge bg="secondary">{submissionStatus(attempt,exam.questions.length)}</Badge>

      </div>
      {remaining!==null&&<div className="live-exam-progress-clock">
        <ExamCountdown remaining={remaining} duration={exam.timing==='shared'?exam.totalSeconds:exam.questions[attempt.index]?.seconds}/>
      </div>}
      <p className="small text-body-secondary">
        Dữ liệu tự cập nhật khi hệ thống nhận bài nộp hoặc bản nháp từ học viên.
      </p>
      {connectionError&&<Alert variant="warning">Đang hiển thị dữ liệu từ lần đồng bộ gần nhất.</Alert>}
      <Form.Group controlId="attempt-progress-question">
        <Form.Label>Chọn câu để xem</Form.Label>
        <Form.Select value={index} onChange={event=>setSelectedIndex(Number(event.target.value))}>
          {exam.questions.map((q,i)=><option key={q.id} value={i}>Câu {i+1} · {q.kind==='choice'?'Trắc nghiệm':'Tự luận'} · {progress[i].status}</option>)}
        </Form.Select>
      </Form.Group>
      {question&&<section className="border rounded p-3 mt-3">
        <strong>Câu {index+1}</strong>
        <Document>{question.prompt}</Document>
        <div className="fw-semibold mt-3 mb-1">{current.status}</div>
        {current.answer!==null&&(question.kind==='choice'?
          <div className="d-flex gap-2"><strong>{String.fromCharCode(65+current.answer)}.</strong>
            <Document>{question.options[current.answer]}</Document>
          </div>:<EssayContent q={question} answer={current.answer} Document={Document}/>)}
      </section>}
    </Modal.Body>
    <Modal.Footer><Button variant="secondary" onClick={onClose}>Đóng</Button></Modal.Footer>
  </Modal>;
}
function Ranking({rows}){
  return <Table responsive hover className="live-exam-ranking"><thead><tr><th>Hạng</th><th>Học viên</th><th>Trắc nghiệm</th><th>Tự luận</th><th>Điểm tổng</th></tr></thead>
    <tbody>{rows.map((r,i)=><tr key={i}><td><span className={'live-exam-rank rank-'+r.rank}>{r.rank}</span></td><td>{r.name}</td><td>{number(r.choice)}</td><td>{number(r.essay)}</td><td><strong>{number(r.total)}/{number(r.max)}</strong></td></tr>)}</tbody></Table>;
}
export default function ClassLiveExam({classId,userId,Document,Editor,active=true,onOpen}){
  const base='/classes/'+classId+'/live-exam';
  const {user}=useAuth();
  const [state,setState]=useState(null),[builder,setBuilder]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[clock,setClock]=useState(Date.now()),[history,setHistory]=useState(null),[connectionError,setConnectionError]=useState('');
  const [newSchedule,setNewSchedule]=useState('');
  const [selectedExamId, setSelectedExamId] = useState('');
  const [progressTarget,setProgressTarget]=useState(null);
  const [granting, setGranting] = useState(false);
  const [copyAction,setCopyAction]=useState(null);
  const [copyNotice,setCopyNotice]=useState('');
  const [past,setPast]=useState(null),[pastId,setPastId]=useState('');
  const [historyBusy,setHistoryBusy]=useState(false);
  const [archivedIds,setArchivedIds]=useState([]);
  const historyRequest=useRef(0);
  const locked=useRef(false),generation=useRef(0);
  const exam=selectedExamId && state?.exam?.id !== selectedExamId ? null : state?.exam;
  const progressAttempt=state?.manage&&progressTarget&&progressTarget.examId===exam?.id
    ? exam.attempts.find(attempt=>attempt.student.id===progressTarget.studentId) : null;
  const q=exam?.question;
  const exams=state?.exams || [];
  const availableExamIds = exams.map((item) => item.id);
  function receive(data){const now=Date.now();setClock(now);setState(previous=>({...data,exams:data.exams ?? previous?.exams ?? [],offset:data.serverNow-now}));setConnectionError('');}
  useEffect(()=>{
    let timer;const controller=new AbortController();
    async function poll(){
      const rev=generation.current;
      try{if(!locked.current){const {data}=await api.get(base,{params:selectedExamId?{examId:selectedExamId}:{},signal:controller.signal,timeout:10000});if(!controller.signal.aborted&&rev===generation.current&&!locked.current){receive(data);if(data.exam?.id!==selectedExamId)setSelectedExamId(data.exam?.id||'');}}}
      catch(err){if(!controller.signal.aborted)setConnectionError(errorText(err));}
      finally{if(!controller.signal.aborted)timer=setTimeout(poll,active?2500:8000);}
    }
    void poll();return()=>{controller.abort();clearTimeout(timer);};
  },[base,active,selectedExamId]);
  useEffect(()=>{if(!active||!['open','scheduled'].includes(exam?.phase))return;const timer=setInterval(()=>setClock(Date.now()),250);return()=>clearInterval(timer);},[active,exam?.phase]);
  async function post(path,payload){
    if(locked.current)throw Error('Đang xử lý');
    locked.current=true;generation.current++;setBusy(true);setError('');
    try{const {data}=await api.post(base+path,payload,{timeout:15000});receive(data);return data;}
    catch(err){setError(errorText(err));throw err;}
    finally{locked.current=false;setBusy(false);}
  }
  async function archiveReview(item){
    if(historyBusy||!item||!window.confirm('Xóa mục đề “'+item.title+'” khỏi danh sách? Điểm và bài làm học viên vẫn được giữ.'))return;
    setHistoryBusy(true);setError('');
    try{
      await api.post(base+'/history/'+item.id+'/archive',{});
      setArchivedIds(old=>[...old,item.id]);
      setHistory(old=>old?.filter(entry=>entry.id!==item.id)??null);
      historyRequest.current++;
      setPast(null);setPastId('');
    }catch(err){setError(errorText(err));}
    finally{setHistoryBusy(false);}
  }
  const hiddenReview=state?.manage&&(exam?.reviewArchivedAt||archivedIds.includes(exam?.id));
  const oldExams=history?.filter(item=>item.id!==exam?.id&&!archivedIds.includes(item.id));
  const act=(action,fields={})=>post('/'+exam.id+'/action',{action,...fields});
  const safeAct=(action,fields)=>act(action,fields).catch(()=>{});
  const remaining=exam?.deadline?Math.max(0,Math.ceil((exam.deadline-clock-(state.offset||0))/1000)):0;
  useEffect(()=>{
    if(state?.manage||!exam?.completed)return;
    for(const item of exam.completed)if(item.submitted){try{localStorage.removeItem('live-exam-draft:'+userId+':'+classId+':'+exam.id+':'+item.id);}catch{/* unavailable */}}
  },[exam,userId,classId,state?.manage]);
  if(!active)return state?.exam&&!state.manage&&(state.exam.waitingToStart||state.exam.question||state.exam.questions?.length||['scheduled','grading','published'].includes(state.exam.phase))?<Alert variant="info" className="d-flex align-items-center justify-content-between gap-2">
    <span>{state.exam.phase==='scheduled'?'Đề hẹn giờ: ':['grading','published'].includes(state.exam.phase)?'Đề đã kết thúc: ':'Đề kiểm tra trực tuyến đang mở: '}<strong>{state.exam.title}</strong>{state.exam.phase==='scheduled'&&' · '+vnDateTime(state.exam.startedAt)}</span>
    <Button size="sm" onClick={onOpen}>{state.exam.phase==='scheduled'?'Xem lịch thi':['grading','published'].includes(state.exam.phase)?'Xem đáp án':'Vào làm bài'}</Button>
  </Alert>:null;
  if(!state)return <p className="small text-body-secondary">{connectionError||error||'Đang tải đề kiểm tra…'}</p>;
  if(!state.manage&&!exam&&!exams.length)return null;
  return <Card className="live-exam-card mb-3">
    <Card.Body>
      <div className="live-exam-header"><div><h2 className="h4 mb-1">Kiểm tra trực tuyến</h2><p className="mb-0">{exam?.title||'Trắc nghiệm và tự luận'}</p></div>
        {state.manage&&<Button disabled={busy} onClick={()=>setBuilder('new')}><i className="bi bi-plus-circle me-2"/>Tạo đề kiểm tra trực tuyến</Button>}
        {state.manage&&['open','scheduled'].includes(exam?.phase)&&exam.timing!=='shared'&&exam.questions.length<100&&exam.questions.reduce((sum,q)=>sum+Math.round(q.maxPoints*100),0)<1000&&<Button onClick={()=>setBuilder(exam.id)} disabled={busy}>
          <i className="bi bi-plus-circle me-2"/>Bổ sung phần tự luận
        </Button>}
      </div>
      {(exams.length > 0 || exam) && <Form.Group className="my-3" controlId="live-exam-selection">
        <Form.Label>{state.manage ? 'Chọn đề để quản lý' : 'Chọn bài kiểm tra được giao'}</Form.Label>
        <Form.Select disabled={busy || Boolean(builder) || granting} value={selectedExamId || exam?.id || ''}
          onChange={(event) => {
            setSelectedExamId(event.target.value);
            setNewSchedule('');
            setError('');
          }}>
          {!exam && !selectedExamId && <option value="" disabled>Chọn đề</option>}
          {selectedExamId && !exam && !availableExamIds.includes(selectedExamId) && <option value={selectedExamId}>Đang tải đề…</option>}
          {exam && !exams.some((item) => item.id === exam.id) && <option value={exam.id}>{exam.title}</option>}
          {exams.map((item) => <option key={item.id} value={item.id}>{item.title} · {examPhaseLabel[item.phase] || item.phase}</option>)}
        </Form.Select>
        {!exam && selectedExamId && <small className="text-muted">Đang tải đề đã chọn…</small>}
      </Form.Group>}
      {state.manage && ['scheduled', 'open'].includes(exam?.phase) &&
        <Button size="sm" variant="outline-primary" disabled={busy} onClick={() => setGranting(true)}>Cấp quyền cho học viên</Button>}
      {granting && exam && <GrantExamStudents base={base} exam={exam} busy={busy}
        onClose={() => setGranting(false)}
        onGrant={async (studentIds) => {
          try { await act('grantStudents', { studentIds }); setGranting(false); }
          catch { setGranting(false); }
        }} />}
      {state.manage&&exam&&<div className="d-flex flex-wrap gap-2 my-2">
        {['grading','published'].includes(exam.phase)&&<Button size="sm" variant="outline-primary" disabled={busy}
          onClick={()=>setCopyAction({source:exam,mode:'retry'})}>Cho làm lại</Button>}
        <Button size="sm" variant="outline-secondary" disabled={busy}
          onClick={()=>setCopyAction({source:exam,mode:'share'})}>Chia sẻ đề</Button>
      </div>}
      {copyNotice&&<Alert variant="success" dismissible onClose={()=>setCopyNotice('')}>{copyNotice}</Alert>}
      {state.manage&&copyAction&&<ExamCopyDialog key={copyAction.mode+':'+copyAction.source.id}
        base={base} classId={classId} source={copyAction.source} mode={copyAction.mode} onClose={()=>setCopyAction(null)}
        onCopied={(id,mode)=>{
          generation.current++;
          if(mode==='retry')setSelectedExamId(id);
          setCopyNotice(mode==='retry'?'Đã mở lượt làm lại.':'Đã chia sẻ và mở đề ở lớp nhận.');
          setCopyAction(null);
        }}/>}
      {connectionError&&<Alert variant="warning">{connectionError} Đang kết nối lại…</Alert>}
      {error&&<Alert variant="warning" dismissible onClose={()=>setError('')}>{error}</Alert>}
      {builder&&<ExamBuilder base={base} Document={Document} Editor={Editor} busy={busy}
        appendTo={builder==='new'?null:exam} onClose={()=>setBuilder(false)}
        onStart={async payload=>{if(builder!=='new')await post('/'+builder+'/action',{action:'appendEssays',...payload});else {const data=await post('/start',payload);setSelectedExamId(data.exam.id);}setBuilder(false);}}/>}
      {exam?.phase==='scheduled'&&<Alert variant="info" className="mt-3">
        <h3 className="h6">Đã hẹn giờ mở đề</h3>
        <p className="mb-2">Bắt đầu: <strong>{vnDateTime(exam.startedAt)}</strong> (giờ Việt Nam). Đề tự mở khi đến giờ.</p>
        {state.manage&&<div className="d-flex flex-wrap gap-2 align-items-end">
          <Form.Group><Form.Label>Đổi lịch mở đề</Form.Label><Form.Control type="datetime-local" value={newSchedule} onChange={e=>setNewSchedule(e.target.value)}/></Form.Group>
          <Button disabled={busy||!(scheduleMillis(newSchedule)>Date.now())} onClick={()=>void safeAct('reschedule',{scheduledAt:scheduleMillis(newSchedule)})}>Lưu lịch mới</Button>
          <Button variant="outline-danger" disabled={busy} onClick={()=>{if(window.confirm('Hủy lịch mở đề này?'))void safeAct('cancelSchedule');}}>Hủy lịch</Button>
        </div>}
      </Alert>}
      {state.manage&&exam?.phase==='cancelled'&&<Alert variant="secondary" className="mt-3">Lịch mở đề đã hủy.</Alert>}
      {state.manage&&exam&&['open','grading','scheduled'].includes(exam.phase)&&<>
        <div className="d-flex flex-wrap gap-3 my-3">
          <Badge bg="primary">{exam.questions.filter(q=>q.kind==='choice').length} trắc nghiệm</Badge>
          <Badge bg="success">{exam.questions.filter(q=>q.kind==='essay').length} tự luận</Badge>
          <Badge bg="success">{exam.attempts.filter(a=>a.index===exam.questions.length).length}/{exam.attempts.length} hoàn thành</Badge>
          <Badge bg="secondary">{exam.phase==='scheduled'?'Chờ đến giờ':exam.phase==='open'?'Đang làm bài':'Đang chấm điểm'}</Badge>
        </div>
        <ExamPanel key={exam.id} title="Theo dõi tiến độ" icon="bi-activity" defaultOpen>
        <Table responsive hover className="live-exam-monitor-table"><thead><tr><th>Học viên</th><th>Tiến độ</th><th>Phần đang làm</th><th>Còn lại</th><th>Trắc nghiệm</th><th>Chờ chấm</th><th>Xem bài</th></tr></thead><tbody>{exam.attempts.map(a=><tr key={a.student.id}><td>{a.student.fullname}</td><td>{exam.timing==='shared'&&a.deadline!=null?Object.values(a.drafts||{}).filter(x=>x.answer!=null&&x.answer!=='').length:a.index}/{exam.questions.length}</td><td>{exam.timing==='shared'&&a.deadline!=null?'Tự do chuyển câu':a.waitingToStart&&a.index===0?'Chưa bắt đầu':exam.questions[a.index]?.kind==='essay'?'Tự luận':exam.questions[a.index]?'Trắc nghiệm':submissionStatus(a,exam.questions.length)}</td><td>{a.deadline==null?'—':Math.max(0,Math.ceil((a.deadline-clock-(state.offset||0))/1000))+' giây'}</td><td>{number(a.answers.reduce((s,r,i)=>s+(exam.questions[i].kind==='choice'?(r.score||0):0),0))}</td><td>{a.answers.filter(r=>r.score==null).length}</td><td>
          <Button type="button" size="sm" variant="outline-primary" onClick={()=>setProgressTarget({examId:exam.id,studentId:a.student.id})}
            aria-label={'Xem tiến độ của '+a.student.fullname}>Xem tiến độ</Button>
        </td></tr>)}</tbody></Table>
        </ExamPanel>
        <div className="live-exam-actions">
        {exam.phase==='open'&&<Button variant="outline-danger" disabled={busy} onClick={()=>{if(window.confirm('Kết thúc đề cho tất cả học viên? Bản nháp đã lưu của đề thời gian chung sẽ được tự nộp; câu trống tính 0 điểm.'))void safeAct('close');}}>Kết thúc đề</Button>}
        {exam.phase==='grading'&&<Button disabled={busy||exam.attempts.some(a=>a.answers.some(r=>r.score==null))} onClick={()=>void safeAct('publish')}>Công bố điểm tổng và xếp hạng</Button>}
        </div>
        {exam.questions.some(q=>q.kind==='essay')&&<EssayGradingPanel key={exam.id}
          exam={exam} busy={busy} Document={Document} grade={(studentId,questionId,score,feedback)=>safeAct('grade',{studentId,questionId,score,feedback})}
          suggest={async(studentId,questionId,rubric)=>(await api.post(base+'/'+exam.id+'/essay-suggestion',{studentId,questionId,rubric})).data}/>}
      </>}
      {!state.manage&&exam&&['open','grading'].includes(exam.phase)&&(exam.waitingToStart ? <Alert variant="info" className="mt-3"><p>Thời gian từng câu bắt đầu khi bạn vào làm bài.</p><Button disabled={busy} onClick={()=>void safeAct('startAttempt')}>Bắt đầu làm bài</Button></Alert> : exam.timing==='shared'&&exam.questions?.length?<SharedExamAnswer key={exam.id} exam={exam} base={base} classId={classId} userId={userId} remaining={remaining} busy={busy} Document={Document} Editor={Editor} submitAll={updates=>act('submitAll',{updates})}/>:q?<div className="live-exam-taking">
        <div className="live-exam-taking-header"><div><Badge bg="primary">Câu {exam.index+1}/{exam.count}</Badge> <Badge bg="secondary">{q.kind==='choice'?'Phần I · Trắc nghiệm':'Phần II · Tự luận'} · {q.maxPoints} điểm</Badge></div><ExamCountdown remaining={remaining} duration={q.seconds}/></div>
        <Answer key={exam.id+q.id} base={base} draft={exam.draft} q={q} examId={exam.id} classId={classId} studentId={userId} remaining={remaining} busy={busy} Document={Document} Editor={Editor} submit={answer=>act('submit',{questionId:q.id,answer})}/>
      </div>:<Alert variant="success" className="mt-3">{exam.submitMethod==='timeout'?'Hết giờ. Hệ thống đã nộp bản làm đã lưu.':'Đã hoàn tất lượt làm bài.'} Vui lòng chờ giáo viên công bố điểm.</Alert>)}
      {!state.manage&&exam?.timing==='shared'&&!exam.questions?.length&&<DraftRecovery exam={exam} classId={classId} userId={userId}/>}
      {progressAttempt&&<AttemptProgressModal key={exam.id+':'+progressAttempt.student.id}
        exam={exam} attempt={progressAttempt} Document={Document} connectionError={connectionError}
        remaining={progressAttempt.deadline==null?null:Math.max(0,Math.ceil((progressAttempt.deadline-clock-(state.offset||0))/1000))}
        onClose={()=>setProgressTarget(null)}/>}
      {state.manage&&exam&&!hiddenReview&&<ExamSolutionEditor key={'solutions:'+exam.id}
        exam={exam} busy={busy} Editor={Editor} Document={Document}
        save={(questionId,solution)=>act('updateSolution',{questionId,solution})}/>}
      {exam&&!hiddenReview&&['grading','published'].includes(exam.phase)&&(state.manage||exam.review)&&
        <ReviewDisclosure key={'current-review:'+exam.id} exam={exam} Document={Document} manage={state.manage}/>}
      {state.manage&&exam&&!hiddenReview&&['open','grading','published'].includes(exam.phase)&&<SubmissionList key={'current-submissions:'+exam.id} exam={exam} Document={Document}/>}
      {exam?.phase==='published'&&!hiddenReview&&<section className="mt-3"><h3 className="h5">Bảng xếp hạng buổi kiểm tra</h3><Ranking rows={exam.ranking}/></section>}
      {state.manage&&user?.role==='admin'&&exam&&!hiddenReview&&['published','cancelled'].includes(exam.phase)&&
        <Button variant="outline-danger" size="sm" className="mt-3 me-2" disabled={historyBusy} onClick={()=>void archiveReview(exam)}><i className="bi bi-trash me-1"/>Xóa mục đề này</Button>}
      {state.manage&&<Button className="live-exam-panel-trigger live-exam-history-trigger" variant="outline-secondary" disabled={historyBusy}
        aria-expanded={history!==null} onClick={async()=>{if(history){historyRequest.current++;setHistory(null);setPast(null);setPastId('');return;}setHistoryBusy(true);try{setHistory((await api.get(base+'/history')).data);}catch(err){setError(errorText(err));}finally{setHistoryBusy(false);}}}>
        <i className="bi bi-clock-history live-exam-panel-icon" aria-hidden="true"/><span>Lịch sử đáp án và đề kiểm tra{history&&' ('+oldExams.length+')'}</span><i className="bi bi-chevron-down live-exam-panel-chevron" aria-hidden="true"/>
      </Button>}
      {history&&<section className="border rounded p-3 mt-2">
        <Form.Group><Form.Label>Chọn đề kiểm tra đã làm</Form.Label>
          <Form.Select value={pastId} disabled={historyBusy} onChange={async e=>{
            const id=e.target.value,request=++historyRequest.current;setPastId(id);setPast(null);
            if(id)try{const {data}=await api.get(base+'/history/'+id);if(request===historyRequest.current)setPast(data);}catch(err){if(request===historyRequest.current)setError(errorText(err));}
          }}>
            <option value="">— Chọn đề —</option>{oldExams.map(item=><option key={item.id} value={item.id}>{item.title} · {vnDateTime(Number(item.startedAt))}</option>)}
          </Form.Select>
        </Form.Group>
        {past&&past.id===pastId&&past.id!==exam?.id&&<>
          {['grading','published'].includes(past.phase)&&<ReviewDisclosure key={'history-review:'+past.id} exam={past} Document={Document} manage/>}
          <div className="d-flex flex-wrap gap-2 mt-2">
            {['grading','published'].includes(past.phase)&&<Button size="sm" variant="outline-primary"
              onClick={()=>setCopyAction({source:past,mode:'retry'})}>Cho làm lại</Button>}
            <Button size="sm" variant="outline-secondary" onClick={()=>setCopyAction({source:past,mode:'share'})}>Chia sẻ đề</Button>
          </div>
          <ExamSolutionEditor key={'history-solutions:'+past.id} exam={past} busy={historyBusy} Editor={Editor} Document={Document}
            save={async(questionId,solution)=>{
              const id=past.id;
              const {data}=await api.post(base+'/'+id+'/action',{action:'updateSolution',questionId,solution});
              setPast(current=>current?.id===id?data.exam:current);
            }}/>
          <SubmissionList key={'history-submissions:'+past.id} exam={past} Document={Document}/>
          {past.ranking&&<Ranking rows={past.ranking}/>}
        </>}
        {!oldExams.length&&<p className="small text-body-secondary mt-2 mb-0">Chưa có đề cũ trong lịch sử.</p>}
        {user?.role==='admin'&&oldExams.some(item=>item.id===pastId&&['published','cancelled'].includes(item.phase))&&
          <Button className="mt-3" size="sm" variant="outline-danger" disabled={historyBusy} onClick={()=>void archiveReview(oldExams.find(item=>item.id===pastId))}><i className="bi bi-trash me-1"/>Xóa đề đã chọn khỏi lịch sử</Button>}
      </section>}
    </Card.Body>
  </Card>;
}
