import { memo, useContext, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, Form, Stack, Table } from 'react-bootstrap';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import api from '../../services/api';
import ClassLiveExam from './ClassLiveExam';
import { ExamCountdown } from '../common/TwilightClock';
import { readFormulaClipboard } from './formulaPaste';
import { ExamClassContext, GeometryBlock, ExamImage, GeometryDialog, FormulaDialog, uploadExamImage, ExamImageExport } from './ExamRichTools';

const blank = { kind: 'choice', prompt: '', options: ['', '', '', ''], correct: 0, durationSeconds: 0, maxPoints: 10 };
const labels = { open: 'Đang mở', submitted: 'Đã nộp · chờ chữa', reviewed: 'Đã chữa', closed: 'Đã kết thúc' };
const mathOptions = { trust: false, maxExpand: 100, maxSize: 10 };
const markdownPlugins = [remarkMath];
const renderPlugins = [[rehypeKatex, mathOptions]];
const disallowed = ['img', 'a'];

const documentComponents = {pre:({node,children,...props})=>{
  const code=node?.children?.[0];
  const language=code?.properties?.className?.[0];
  const source=code?.children?.map(x=>x.value||'').join('').trim();
  if(language==='language-hg-geometry')return <GeometryBlock source={source}/>;
  if(language==='language-hg-image')return <ExamImage id={source}/>;
  return <pre {...props}>{children}</pre>;
}};
const Document = memo(function Document({ children, onRemoveImage, imageControlsDisabled }) {
  const components = onRemoveImage ? {
    ...documentComponents,
    pre: props => {
      const code = props.node?.children?.[0];
      const { start, end } = props.node?.position || {};
      const content = documentComponents.pre(props);
      if (code?.properties?.className?.[0] !== 'language-hg-image' ||
          !Number.isInteger(start?.offset) || !Number.isInteger(end?.offset)) return content;
      return <div className="mb-3">
        {content}
        <Button type="button" size="sm" variant="outline-danger" disabled={imageControlsDisabled}
          onClick={()=>onRemoveImage(start.offset,end.offset)}>Xóa ảnh này</Button>
      </div>;
    },
  } : documentComponents;
  return <div className="text-break overflow-auto exam-rich-document">
    <ReactMarkdown skipHtml disallowedElements={disallowed} unwrapDisallowed
      remarkPlugins={markdownPlugins} rehypePlugins={renderPlugins}
      components={components}>{children}</ReactMarkdown>
    <ExamImageExport value={children}/>
  </div>;
});

function Editor({ label, value, onChange, maxLength = 8000, essay = false, onUploadChange, staffOnly = false }) {
  const area = useRef(null);
  const imagePicker = useRef(null);
  const classId=useContext(ExamClassContext);
  const [tool,setTool]=useState('');
  const [uploading,setUploading]=useState(false);
  function insertContent(text){
    const start=area.current?.selectionStart??value.length,end=area.current?.selectionEnd??value.length;
    const next=value.slice(0,start)+text+value.slice(end);
    if(next.length>maxLength){setPasteMessage('Nội dung vượt giới hạn ký tự.');return false;}
    onChange(next);setTool('');setPasteMessage('');
    requestAnimationFrame(()=>{area.current?.focus();area.current?.setSelectionRange(start+text.length,start+text.length);});
    return true;
  }
  const uploadLock=useRef(false),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  async function uploadImages(files){
    const items=[...files].filter(Boolean);
    if(!items.length||!classId||uploadLock.current)return;
    if(items.length>10){setPasteMessage('Chọn tối đa 10 ảnh mỗi lần.');return;}
    if(staffOnly&&[...value.matchAll(/\x60\x60\x60hg-image\s+[0-9a-f-]{36}\s+\x60\x60\x60/gi)].length+items.length>10){
      setPasteMessage('Mỗi lời giải mẫu có tối đa 10 ảnh. Hãy xóa ảnh thừa trước khi thêm.');
      return;
    }
    if(items.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>1024*1024)){setPasteMessage('Mỗi ảnh phải là PNG, JPEG hoặc WebP, tối đa 1 MB.');return;}
    if(value.length+items.length*60>maxLength){setPasteMessage('Nội dung vượt giới hạn ký tự.');return;}
    uploadLock.current=true;setUploading(true);onUploadChange?.(true);setPasteMessage('');
    let refs='';
    const start=staffOnly?value.length:(area.current?.selectionStart??value.length);
    const end=staffOnly?value.length:(area.current?.selectionEnd??value.length);
    try{
      for(const file of items){
        refs+=await uploadExamImage(classId,file,staffOnly);
        if(!mounted.current)break;
        // Commit each completed upload into the existing draft, even if a later upload fails.
        onChange(value.slice(0,start)+refs+value.slice(end));
      }
      if(mounted.current){setTool('');setPasteMessage('Đã chèn ảnh thành công.');}
    }catch(err){
      if(mounted.current)setPasteMessage((refs?'Đã lưu các ảnh tải thành công. ':'')+(err.response?.data?.message||err.message));

    }finally{uploadLock.current=false;if(mounted.current){setUploading(false);onUploadChange?.(false);}}
  }
  const [pasteMessage, setPasteMessage] = useState('');
  function paste(event) {
    setPasteMessage('');
    const files=[...event.clipboardData.items].filter(item=>item.type.startsWith('image/')).map(item=>item.getAsFile()).filter(Boolean);
    if(files.length&&classId&&!event.clipboardData.getData('application/mathml+xml')&&!/<(?:math\b|m:omath)/i.test(event.clipboardData.getData('text/html'))){event.preventDefault();void uploadImages(files);return;}
    const pasted = readFormulaClipboard(event.clipboardData);
    if (!pasted) return;
    if (pasted.unsupported) {
      if (event.clipboardData.getData('text/plain')) {
        setPasteMessage('Không giữ được định dạng công thức này. Hãy thử sao chép dưới dạng LaTeX hoặc MathML.');
      } else {
        event.preventDefault();
        setPasteMessage('Clipboard không có công thức đọc được. Hãy thử sao chép dưới dạng LaTeX hoặc MathML.');
      }
      return;
    }
    event.preventDefault();
    const { selectionStart: start, selectionEnd: end } = event.currentTarget;
    const left = value.slice(0, start);
    const right = value.slice(end);
    const text = pasted.latex && /\$\s*$/.test(left) && /^\s*\$/.test(right) ? pasted.latex : pasted.text;
    const next = left + text + right;
    if (next.length > maxLength) {
      setPasteMessage('Nội dung sau khi dán vượt giới hạn ký tự.');
      return;
    }
    onChange(next);
    requestAnimationFrame(() => area.current?.setSelectionRange(start + text.length, start + text.length));
  }
  function insert(before, after, example) {
    const { selectionStart: start, selectionEnd: end } = area.current;
    const replacement = value.slice(start, end) || example;
    const next = value.slice(0, start) + before + replacement + after + value.slice(end);
    if (next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(start + before.length, start + before.length + replacement.length);
    });
  }
  const formatting = [
    ['Đậm', '**', '**', 'văn bản'],
    ['Nghiêng', '*', '*', 'văn bản'],
    ['Tiêu đề', '\n## ', '\n', 'Tiêu đề'],
    ['Danh sách', '\n- ', '\n', 'Nội dung'],
    ['Công thức ∑', '$', '$', String.raw`\frac{a}{b}`],
    ['Công thức riêng dòng', '\n$$\n', '\n$$\n', String.raw`\sqrt{x^2+1}`],
  ];
  if (essay) formatting.push(
    ['Phân số', '$', '$', String.raw`\frac{a}{b}`],
    ['Căn bậc hai', '$', '$', String.raw`\sqrt{x}`],
    ['Lũy thừa', '$', '$', String.raw`x^{2}`],
    ['Chỉ số dưới', '$', '$', String.raw`x_{1}`],
  );
  return <Form.Group className={essay?'live-essay-editor mb-3':'mb-3'}>
    <div className="d-flex align-items-center justify-content-between gap-2">
      <Form.Label className={essay?'fw-semibold mb-2':undefined}>{label}</Form.Label>
      {essay&&<small className="text-body-secondary">{value.length.toLocaleString('vi-VN')}/{maxLength.toLocaleString('vi-VN')} ký tự</small>}
    </div>
    <Stack direction="horizontal" gap={1} className="flex-wrap mb-2" role="group" aria-label="Định dạng văn bản">
      {formatting.map(([name, before, after, example]) =>
        <Button key={name} type="button" size="sm" variant="outline-secondary"
          disabled={uploading} onClick={() => insert(before, after, example)}>{name}</Button>)}
      <Button type="button" size="sm" variant="outline-primary" disabled={uploading} onClick={()=>setTool('formula')}>∑ Soạn công thức</Button>
      <Button type="button" size="sm" variant="outline-primary" disabled={uploading} onClick={()=>setTool('geometry')}>△ Bảng trắng hình học</Button>
      {classId&&<>
        <Button type="button" size="sm" variant="outline-primary" disabled={uploading} onClick={()=>imagePicker.current?.click()}>
          {uploading?'Đang tải ảnh…':staffOnly?'Thêm ảnh':'Chèn nhiều ảnh'}
        </Button>
        <input ref={imagePicker} type="file" multiple accept="image/png,image/jpeg,image/webp" hidden disabled={uploading}
          onChange={e=>{void uploadImages(e.target.files||[]);e.target.value='';}}/>
      </>}
    </Stack>
    {!uploading&&tool==='formula'&&<FormulaDialog onClose={()=>setTool('')} onInsert={insertContent}/>}
    {!uploading&&tool==='geometry'&&<GeometryDialog onClose={()=>setTool('')} onInsert={insertContent}/>}
    <div className={essay?'live-essay-columns':''}>
      <div>
        <Form.Control ref={area} as="textarea" disabled={uploading} rows={essay?14:5} maxLength={maxLength} aria-label={label}
          placeholder={essay?'Nhập bài giải hoặc câu trả lời của bạn tại đây…':undefined}
          value={value} onPaste={paste} onChange={(e) => onChange(e.target.value)} />
        <Form.Text>{essay?'Có thể nhập chữ hoặc chỉ tải ảnh bài giải. Tối đa 10 ảnh/lần, 1 MB/ảnh. Ảnh được giữ cùng nội dung bài.':'Dán công thức LaTeX hoặc MathML bằng Ctrl+V. Một số công thức Word cũng được hỗ trợ nếu clipboard chứa công thức có thể chỉnh sửa.'}</Form.Text>
        {pasteMessage && <div className="small text-danger mt-1" role="status">{pasteMessage}</div>}
      </div>
      {(essay||value) && <div className={essay?'live-essay-preview border rounded p-3':'bg-body-tertiary border rounded p-3 mt-2'}>
        <div className="small text-body-secondary fw-semibold mb-2">Xem trước bài làm</div>
        {value?<Document imageControlsDisabled={uploading} onRemoveImage={staffOnly?(start,end)=>{
          onChange(value.slice(0,start)+value.slice(end));
          setPasteMessage('');
        }:undefined}>{value}</Document>:<p className="text-body-secondary small">Nội dung bạn nhập sẽ hiển thị ở đây.</p>}
      </div>}
    </div>
  </Form.Group>;
}

function QuestionForm({ initial = blank, edit, busy, send, onCancel }) {
  const [draft, setDraft] = useState(initial);
  function set(key, value) { setDraft((old) => ({ ...old, [key]: value })); }
  return <Form onSubmit={async (e) => {
    e.preventDefault();
    if (await send(edit ? 'edit' : 'publish', { kind: draft.kind, prompt: draft.prompt, options: draft.options,
      correct: draft.correct, durationSeconds: Number(draft.durationSeconds || 0), maxPoints: Number(draft.maxPoints ?? 10) })) {
      setDraft(blank);
      onCancel?.();
    }
  }}>
    <Form.Label>Loại câu hỏi</Form.Label>
    <Form.Select className="mb-3" aria-label="Loại câu hỏi" value={draft.kind} onChange={(e) => set('kind', e.target.value)}>
      <option value="choice">Trắc nghiệm một đáp án</option><option value="essay">Tự luận</option>
    </Form.Select>
    <Form.Group className="mb-3" controlId="live-duration">
      <Form.Label>Thời gian trả lời (giây)</Form.Label>
      <Form.Control type="number" min={0} max={3600} step={1} className="w-auto"
        value={draft.durationSeconds ?? 0} disabled={Boolean(initial.student)}
        onChange={(e) => set('durationSeconds', e.target.value)} />
      <Form.Text>{initial.student
        ? 'Không đổi thời lượng sau khi đã gọi học sinh.'
        : 'Nhập 5–3.600 giây hoặc 0 để không giới hạn. Đồng hồ chạy khi giáo viên gọi học sinh.'}</Form.Text>
    </Form.Group>
    <Form.Group className="mb-3" controlId="live-points">
      <Form.Label>Điểm tối đa của câu</Form.Label>
      <Form.Control required type="number" min="0.01" max={1000} step="0.01" className="w-auto"
        value={draft.maxPoints ?? 10} onChange={(e) => set('maxPoints', e.target.value)} />
    </Form.Group>
    <Editor label="Nội dung câu hỏi" value={draft.prompt} onChange={(value) => set('prompt', value)} />
    {draft.kind === 'choice' && <fieldset className="mb-3">
      <legend className="fs-6">Các lựa chọn · đánh dấu đáp án đúng</legend>
      {draft.options.map((option, i) => <Stack key={i} direction="horizontal" gap={2} className="mb-2">
        <Form.Check type="radio" name="live-correct" checked={draft.correct === i} onChange={() => set('correct', i)}
          aria-label={`Đáp án ${i + 1} là đáp án đúng`} />
        <Form.Control aria-label={`Nội dung lựa chọn ${i + 1}`} maxLength={500} required value={option}
          onChange={(e) => set('options', draft.options.map((v, j) => i === j ? e.target.value : v))} />
      </Stack>)}
      <Stack direction="horizontal" gap={2} className="flex-wrap">
        <Button type="button" size="sm" variant="outline-secondary" disabled={draft.options.length >= 6}
          onClick={() => set('options', [...draft.options, ''])}>Thêm lựa chọn</Button>
        <Button type="button" size="sm" variant="outline-secondary" disabled={draft.options.length <= 2}
          onClick={() => setDraft({ ...draft, options: draft.options.slice(0, -1), correct: Math.min(draft.correct, draft.options.length - 2) })}>Bỏ lựa chọn cuối</Button>
      </Stack>
    </fieldset>}
    <Button type="submit" disabled={busy || !draft.prompt.trim()}>{edit ? 'Lưu câu hỏi' : 'Giao câu hỏi cho lớp'}</Button>
    {onCancel && <Button variant="link" type="button" onClick={onCancel}>Hủy sửa</Button>}
  </Form>;
}

function StudentAnswer({ question, send, busy }) {
  const [answer, setAnswer] = useState(question.kind === 'choice' ? null : '');
  return <Form onSubmit={(e) => { e.preventDefault(); void send('submit', { answer }); }}>
    {question.kind === 'choice' ? <fieldset>
      <legend className="fs-6">Chọn một đáp án</legend>
      {question.options.map((option, i) => <Form.Check className="mb-2" key={i} type="radio"
        name="live-answer" id={`live-answer-${i}`} label={option} checked={i === answer} onChange={() => setAnswer(i)} />)}
    </fieldset> : <Editor essay label="Bài làm tự luận" maxLength={20000} value={answer} onChange={setAnswer} />}
    <Button type="submit" disabled={busy || answer === null || (typeof answer === 'string' && !answer.trim())}>Nộp bài</Button>
  </Form>;
}

function Review({ question: q, send, busy }) {
  const [solution, setSolution] = useState(q.review?.solution ?? (q.kind === 'essay' ? q.response : ''));
  const [feedback, setFeedback] = useState(q.review?.feedback || '');
  const [shared, setShared] = useState(q.review?.shared ?? false);
  const [score, setScore] = useState(q.score ?? '');
  return <Form onSubmit={(e) => { e.preventDefault(); void send('review', { solution, feedback, shared,
    studentId: q.student.id, score: score === '' ? null : Number(score) }); }}>
    <h3 className="fs-6">Bài nộp gốc · {q.student?.fullname}</h3>
    {q.kind === 'essay' ? <><Document>{q.response}</Document>
      <Editor label="Bản giáo viên chữa" maxLength={20000} value={solution} onChange={setSolution} />
    </> : <p>Học sinh chọn: {q.options[q.response]} · Đáp án đúng: {q.options[q.correct]}</p>}
    <Editor label="Nhận xét" value={feedback} onChange={setFeedback} />
    {q.entries ? (q.kind === 'essay' ? <Form.Group className="mb-3">
      <Form.Label>Điểm (tối đa {q.maxPoints})</Form.Label>
      <Form.Control aria-label="Điểm bài tự luận" type="number" required min={0} max={q.maxPoints} step="0.01"
        value={score} onChange={(e) => setScore(e.target.value)} />
    </Form.Group> : <p>Điểm tự động: {q.score}/{q.maxPoints}</p>)
      : <Form.Check className="mb-3" label="Chia sẻ bản chữa cho cả lớp (không kèm tên hoặc bài gốc)"
        checked={shared} onChange={(e) => setShared(e.target.checked)} />}
    <Button type="submit" disabled={busy || (q.kind === 'essay' && !solution.trim())}>
      {q.entries ? 'Trả kết quả và điểm' : 'Lưu và gửi bản chữa'}
    </Button>
  </Form>;
}

const message = (err) => err.response?.data?.message || 'Không kết nối được với phòng bài tập';

function Countdown({ remaining, duration }) {
  if (remaining === null) return duration > 0
    ? <span className="text-body-secondary">Thời lượng: {duration} giây · Chưa bắt đầu</span>
    : null;
  return <ExamCountdown remaining={remaining} duration={duration} />;
}

export default function ClassLiveExercise({ classId, active, onOpen, studentId }) {
  const [state, setState] = useState(null);
  const [exerciseSelection, setExerciseSelection] = useState('');
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [focus, setFocus] = useState(null);
  const [selected, setSelected] = useState([]);
  const [history, setHistory] = useState(null);
  const [clock, setClock] = useState(() => Date.now());
  const generation = useRef(0);
  const locked = useRef(false);
  const base = `/classes/${classId}/live-exercise`;
  const q = state?.question;
  const changingQuestion = Boolean(focus && q?.id !== focus && state?.questions?.some((item) => item.id === focus));
  const otherOpen = state?.questions?.some((item) => item.phase !== 'closed');
  const ranking = state?.ranking ?? q?.ranking;
  const availableStudents = state?.students?.filter((s) => !state.busyStudentIds?.includes(s.id)) ?? [];
  const deadline = active && q?.phase === 'open' ? q.deadlineAt : null;
  const remaining = deadline == null ? null : Math.max(0, Math.ceil((deadline - clock - (state?.clockOffset || 0)) / 1000));

  useEffect(() => {
    if (deadline == null) return;
    const tick = () => setClock(Date.now());
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [deadline]);

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function sync() {
      const started = generation.current;
      try {
        if (!locked.current && !document.hidden) {
          const { data } = await api.post(base + '/sync', { present: active, preferredId: focus }, { signal: controller.signal, timeout: 12000 });
          if (!controller.signal.aborted && started === generation.current && !locked.current) {
            const receivedAt = Date.now();
            setClock(receivedAt);
            setState({ ...data, clockOffset: typeof data.serverNow === 'number' ? data.serverNow - receivedAt : 0 });
            setConnectionError('');
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) setConnectionError(message(err));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(sync, active ? 3000 : 8000);
      }
    }
    void sync();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [base, active, focus]);

  async function send(action, fields = {}) {
    if (locked.current || changingQuestion) return false;
    locked.current = true;
    generation.current++;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(base + '/action', {
        ...fields, action, questionId: q?.id ?? null, revision: q?.revision ?? 0,
      }, { timeout: 12000 });
      const receivedAt = Date.now();
      setClock(receivedAt);
      setState((old) => ({ ...old, ...data,
        clockOffset: typeof data.serverNow === 'number' ? data.serverNow - receivedAt : old?.clockOffset ?? 0 }));
      if (action === 'publish' || action === 'publishParallel') {
        setFocus(data.question.id);
        setSelected([]);
        setHistory(null);
      }
      return true;
    } catch (err) {
      setError(message(err));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  if (!active) return <>
    <ExamClassContext.Provider value={classId}><ClassLiveExam classId={classId} userId={studentId} Document={Document} Editor={Editor} active={false} onOpen={onOpen} /></ExamClassContext.Provider>
    {q && ['open', 'submitted', 'reviewed'].includes(q.phase) && (
      <Alert variant="info" className="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>{q.assignedToMe ? 'Giáo viên đã gọi bạn làm bài.' : 'Lớp đang có câu hỏi trực tiếp.'}</span>
        <Button size="sm" onClick={onOpen}>Vào làm bài trực tiếp</Button>
      </Alert>
    )}
  </>;

  return <>
  <ExamClassContext.Provider value={classId}><ClassLiveExam classId={classId} userId={studentId} Document={Document} Editor={Editor} /></ExamClassContext.Provider>
  {state?.manage && <Form.Group className="mb-3" controlId={'live-exercise-selection-' + classId}>
    <Form.Label className="fw-semibold">Trả bài trực tiếp</Form.Label>
    <Form.Select value={exerciseSelection} onChange={(event) => setExerciseSelection(event.target.value)}>
      <option value="">— Chọn chức năng —</option>
      <option value="exercise">Bài tập trực tiếp · Giao câu hỏi và vinh danh</option>
    </Form.Select>
  </Form.Group>}
  <div hidden={!state || (state.manage && exerciseSelection !== 'exercise')}>
  <Card className="shadow-sm mb-3">
    <Card.Body>
      <h2 className="h5">Bài tập trực tiếp</h2>
      <p className="text-body-secondary">{state?.manage
        ? 'Giao câu hỏi, gọi một hoặc nhiều học viên đang mở phòng và chấm bài ngay tại đây.'
        : 'Cả lớp cùng xem câu hỏi. Chỉ học sinh được gọi mới có thể nộp bài.'}</p>
      {connectionError && <Alert variant="warning">{connectionError}. Đang thử kết nối lại.</Alert>}
      {error && <Alert variant="danger" dismissible onClose={() => setError('')}>{error}</Alert>}
      {!state && !connectionError && <p role="status">Đang vào phòng…</p>}
      {state?.manage && state.questions?.length > 1 && <Stack direction="horizontal" gap={2} className="flex-wrap mb-3">
        {state.questions.map((item, index) => <Button key={item.id} type="button" size="sm" title={item.prompt}
          disabled={busy} variant={(changingQuestion ? focus : q?.id) === item.id ? 'primary' : 'outline-primary'}
          onClick={() => { setFocus(item.id); setEditing(false); setAdding(false); setSelected([]); setError(''); }}>
          Câu {index + 1} · {labels[item.phase]}
        </Button>)}
      </Stack>}
      {changingQuestion && <p role="status">Đang tải câu hỏi…</p>}
      {q && !changingQuestion && <section className="border rounded p-3 mb-3">
        <Stack direction="horizontal" gap={2} className="flex-wrap mb-3">
          <Badge bg="secondary">{labels[q.phase]}</Badge>
          {q.maxPoints != null && <Badge bg="primary">{q.maxPoints} điểm</Badge>}
          {q.phase === 'open' && <Countdown remaining={remaining} duration={q.durationSeconds} />}
        </Stack>
        <Document>{q.prompt}</Document>
        {q.kind === 'choice' && (state.manage || !q.assignedToMe || q.phase !== 'open') &&
          <ol type="A">{q.options.map((option, i) => <li key={i}>{option}</li>)}</ol>}
        {q.assignedToMe && q.phase === 'open' && q.response == null &&
          <StudentAnswer key={q.id} question={q} send={send} busy={busy || remaining === 0} />}
        {!state.manage && q.assignedToMe && q.response != null && <><h3 className="fs-6">Bài đã nộp</h3>
          {q.kind === 'essay' ? <Document>{q.response}</Document> : <p>{q.options[q.response]}</p>}
        </>}
        {!state.manage && q.review && <>
          <h3 className="fs-6">Giáo viên chữa bài</h3>
          {q.kind === 'essay' ? <Document>{q.review.solution}</Document> : <p>Đáp án đúng: {q.options[q.correct]}</p>}
          {q.review.feedback && <Document>{q.review.feedback}</Document>}
        </>}
        {!state.manage && q.score != null && <Alert variant="success" role="status">
          Điểm của bạn: <strong>{q.score}/{q.maxPoints}</strong>
        </Alert>}
        {state.manage && q.phase === 'open' && !q.entries?.length && <>
          <fieldset className="mb-3">
            <legend className="fs-6">Học viên đang trong phòng ({state.students.length})</legend>
            {q.student && <p>Đang gọi: {q.student.fullname}</p>}
            {state.students.map((s) => <Form.Check key={s.id} id={`live-call-${s.id}`} type={q.entries ? 'checkbox' : 'radio'}
              name="live-call" label={s.fullname} checked={selected.includes(s.id)}
              disabled={q.student?.id !== s.id && !availableStudents.some((item) => item.id === s.id)}
              onChange={(e) => setSelected((old) => q.entries
                ? (e.target.checked ? [...old, s.id] : old.filter((id) => id !== s.id)) : [s.id])} />)}
            <Button type="button" className="mt-2" disabled={busy || !selected.some((id) => availableStudents.some((s) => s.id === id))}
              onClick={() => {
                const ids = selected.filter((id) => availableStudents.some((s) => s.id === id));
                if (!q.entries && q.student && !window.confirm('Chuyển lượt và đặt lại đồng hồ?')) return;
                void send('assign', q.entries ? { studentIds: ids } : { studentId: ids[0] });
              }}>Gọi làm bài</Button>
          </fieldset>
          {editing ? <QuestionForm key={q.id} initial={{ ...q, options: q.kind === 'essay' ? blank.options : q.options,
            correct: q.correct ?? 0 }} edit busy={busy} send={send} onCancel={() => setEditing(false)} /> :
            <Button variant="outline-primary" disabled={busy} onClick={() => setEditing(true)}>Sửa câu hỏi</Button>}
        </>}
        {state.manage && q.entries?.length > 0 && <div className="mt-3">
          <h3 className="h6">Học viên được gọi ({q.entries.length})</h3>
          {q.entries.map((entry) => <details key={entry.student.id} className="border rounded p-2 mb-2">
            <summary>{entry.student.fullname} · {entry.response == null ? 'Chưa nộp' : entry.score == null ? 'Chờ chấm' : `${entry.score}/${q.maxPoints} điểm`}</summary>
            {entry.response != null && q.phase === 'open' && <Review question={{ ...q, ...entry }} send={send} busy={busy} />}
          </details>)}
        </div>}
        {state.manage && ['submitted', 'reviewed'].includes(q.phase) &&
          <Review key={`${q.id}:${q.revision}`} question={q} send={send} busy={busy} />}
        {state.manage && ['open', 'reviewed'].includes(q.phase) &&
          <Button className="mt-3 d-block" variant="outline-secondary" disabled={busy} onClick={async () => {
            if (q.phase === 'open' && (!q.entries || !q.entries.length || q.entries.some((row) => row.response == null))
              && !window.confirm('Còn lượt chưa nộp bài. Bạn vẫn muốn kết thúc?')) return;
            if (await send('close')) { setEditing(false); setSelected([]); }
          }}>Kết thúc câu</Button>}
      </section>}
      {state?.myResults?.some((item) => item.id !== q?.id) && <section className="border rounded p-3 mb-3" aria-live="polite">
        <h3 className="h6">Điểm các câu khác của bạn</h3>
        <ul className="mb-0">{state.myResults.filter((item) => item.id !== q?.id).map((item) =>
          <li key={item.id}>{item.prompt} — <strong>{item.score}/{item.maxPoints}</strong></li>)}</ul>
      </section>}
      {state?.manage && !changingQuestion && q?.sessionId && otherOpen && (state.questions?.length ?? 0) < 10 && <>
        <Button variant="outline-primary" className="mb-3" disabled={busy} onClick={() => setAdding((value) => !value)}>
          {adding ? 'Hủy giao song song' : 'Giao câu khác song song'}
        </Button>
        {adding && <section className="border rounded p-3 mb-3">
          <h3 className="h6">Câu hỏi song song</h3>
          <p>Nhóm đang làm vẫn giữ câu hỏi và đồng hồ của mình.</p>
          <QuestionForm busy={busy} send={async (_action, fields) => {
            const ok = await send('publishParallel', fields);
            if (ok) { setAdding(false); setEditing(false); }
            return ok;
          }} />
        </section>}
      </>}
      {state?.manage && !changingQuestion && !otherOpen && q?.phase === 'closed' && q.sessionId && !ranking &&
        <Button className="mb-3" disabled={busy} onClick={() => {
          if (window.confirm('Kết thúc buổi trả bài và công bố bảng vinh danh cho cả lớp?')) void send('finish');
        }}>Điểm tổng · Công bố bảng vinh danh</Button>}
      {ranking && <section className="border rounded p-3 mb-3">
        <h3 className="h5">Bảng vinh danh buổi trả bài</h3>
        {!ranking.length ? <p>Buổi này chưa có học viên được gọi.</p> : <Table responsive striped size="sm">
          <thead><tr><th>Hạng</th><th>Học viên</th><th>Điểm tổng</th><th>Điểm tối đa được giao</th></tr></thead>
          <tbody>{ranking.map((row, index) => <tr key={index} className={row.rank <= 3 ? 'fw-bold' : ''}>
            <td>{row.rank}</td><td>{row.name}</td><td>{row.score}</td><td>{row.maxPoints}</td>
          </tr>)}</tbody>
        </Table>}
      </section>}
      {state && !state.manage && !q && <p role="status">Đang chờ giáo viên giao câu hỏi.</p>}
      {state?.manage && !changingQuestion && !otherOpen && (!q || q.phase === 'closed') && <QuestionForm busy={busy} send={send} />}
      {state?.manage && <div className="mt-3">
        <Button size="sm" variant="outline-secondary" onClick={async () => {
          if (history) { setHistory(null); return; }
          try { setHistory((await api.get(base + '/history', { timeout: 12000 })).data); }
          catch (err) { setError(message(err)); }
        }}>{history ? 'Ẩn lịch sử' : 'Xem lịch sử câu hỏi'}</Button>
        {history?.length === 0 && <p className="mt-2">Chưa có câu nào được lưu vào lịch sử.</p>}
        {history?.map((item) => <details className="border rounded p-2 mt-2" key={item.id}>
          <summary>{item.kind === 'essay' ? 'Tự luận' : 'Trắc nghiệm'} · {item.entries ? `${item.entries.length} học viên` : item.student?.fullname || 'Không có học sinh'} · {new Date(item.publishedAt).toLocaleString('vi-VN')}</summary>
          <Document>{item.prompt}</Document>
          {item.entries ? <ul>{item.entries.map((entry) => <li key={entry.student.id}>
            {entry.student.fullname} · {entry.response == null ? 'Chưa nộp' : `${entry.score}/${item.maxPoints} điểm`}
            {entry.response != null && (item.kind === 'essay' ? <Document>{entry.response}</Document> : <p>{item.options[entry.response]}</p>)}
            {entry.review?.feedback && <Document>{entry.review.feedback}</Document>}
          </li>)}</ul> : item.kind === 'essay' ? <><Document>{item.response ?? 'Chưa nộp'}</Document>
            {item.review && <Document>{item.review.solution}</Document>}</> :
            <p>Đáp án đúng: {item.options[item.correct]} · Đã chọn: {item.options[item.response] ?? 'Chưa nộp'}</p>}
          {item.review?.feedback && <Document>{item.review.feedback}</Document>}
        </details>)}
      </div>}
    </Card.Body>
  </Card>
  </div>
  {!state && <p className="small text-body-secondary" role="status">{connectionError || 'Đang vào phòng…'}</p>}
  </>;
}
