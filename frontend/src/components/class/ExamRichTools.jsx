import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import api from '../../services/api';
import katex from 'katex';
export const ExamClassContext=createContext(null);
const shapeKinds=['line','triangle','rightTriangle','circle','rectangle','pen','label'];
const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1000);
function validShape(s){
  return s&&shapeKinds.includes(s.kind)&&Array.isArray(s.points)&&s.points.length>=2&&s.points.length<=150&&s.points.every(validPoint)&&(s.kind!=='label'||(typeof s.text==='string'&&s.text.length<=24));
}
export function Geometry({shapes=[],pointerHandlers={},draft=null}){
  return <svg className="exam-geometry" viewBox="0 0 600 400" role="img" aria-label="Hình vẽ hình học" {...pointerHandlers}>
    <rect width="600" height="400" fill="#fff"/>
    {Array.from({length:19},(_,i)=><path key={i} d={`M ${i*32} 0 V 400`} stroke="#eef2f7"/>)}
    {Array.from({length:13},(_,i)=><path key={i} d={`M 0 ${i*32} H 600`} stroke="#eef2f7"/>)}
    {[...shapes,...(draft?[draft]:[])].filter(validShape).map((s,i)=>{
      const [a,b]=[s.points[0],s.points.at(-1)], [x,y]=a,[u,v]=b;
      const style={stroke:'#133769',strokeWidth:2.5,fill:'none',strokeLinejoin:'round',strokeLinecap:'round'};
      if(s.kind==='circle')return <circle key={i} cx={(x+u)/2} cy={(y+v)/2} r={Math.min(Math.abs(u-x),Math.abs(v-y))/2} {...style}/>;
      if(s.kind==='rectangle')return <rect key={i} x={Math.min(x,u)} y={Math.min(y,v)} width={Math.abs(x-u)} height={Math.abs(y-v)} {...style}/>;
      if(s.kind==='label')return <text key={i} x={x} y={y} fontSize="16" fontWeight="600" fill="#133769">{s.text}</text>;
      if(s.kind==='rightTriangle')return <polygon key={i} points={`${x},${y} ${x},${v} ${u},${v}`} {...style}/>;
      if(s.kind==='triangle')return <polygon key={i} points={`${x},${v} ${(x+u)/2},${y} ${u},${v}`} {...style}/>;
      return <polyline key={i} points={s.points.map(p=>p.join(',')).join(' ')} {...style}/>;
    })}
  </svg>;
}
export function GeometryBlock({source}){
  try{const shapes=JSON.parse(source);if(!Array.isArray(shapes)||shapes.length>30||!shapes.every(validShape))throw Error();return <Geometry shapes={shapes}/>;}
  catch{return <small>Hình vẽ không hợp lệ.</small>}
}
export function ExamImage({id}){
  const classId=useContext(ExamClassContext);
  const [src,setSrc]=useState(''),[error,setError]=useState(false);
  const mimeExtension=useRef('png');
  useEffect(()=>{
    if(!classId||!/^[-0-9a-f]{36}$/i.test(id)){setError(true);return;}
    const controller=new AbortController();let url;
    api.get('/classes/'+classId+'/live-exam/assets/'+id,{responseType:'blob',signal:controller.signal,skipGlobalLogout:true}).then(({data})=>{
      if(controller.signal.aborted)return;mimeExtension.current=({'image/jpeg':'jpg','image/webp':'webp','image/png':'png'})[data.type]||'png';url=URL.createObjectURL(data);setSrc(url);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[classId,id]);
  return error?<small>Không tải được ảnh.</small>:src?<figure className="exam-image-figure"><img className="exam-attached-image" src={src} alt="Hình minh họa bài toán"/><a className="btn btn-sm btn-outline-secondary" href={src} download={'anh-'+id+'.'+(mimeExtension.current||'png')}><i className="bi bi-download me-1"/>Tải ảnh</a></figure>:<small>Đang tải ảnh…</small>;
}
export function GeometryDialog({onClose,onInsert}){
  const [kind,setKind]=useState('triangle'),[shapes,setShapes]=useState([]),[draft,setDraft]=useState(null);
  const drawing=useRef(null);
  const [label,setLabel]=useState('A');
  function point(e){const svg=e.currentTarget, p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const r=p.matrixTransform(svg.getScreenCTM().inverse());return [Math.round(Math.max(0,Math.min(600,r.x))),Math.round(Math.max(0,Math.min(400,r.y)))];}
  function move(e){if(!drawing.current)return;const p=point(e),s=drawing.current;const points=s.kind==='pen'?[...s.points.slice(0,149),p]:[s.points[0],p];drawing.current={...s,points};setDraft(drawing.current);}
  // Keep the pointer state separate from the updater, which may execute later.
  function end(e){if(!drawing.current)return;move(e);const done=drawing.current;drawing.current=null;setDraft(null);setShapes(old=>[...old,done].slice(0,30));}
  return <section className="border rounded p-3 mb-3 bg-body">
    <h3 className="h6">Bảng trắng hình học</h3>
    <div>
      <div className="d-flex gap-2 flex-wrap mb-2">{[['triangle','△ Tam giác'],['rightTriangle','◿ Tam giác vuông'],['circle','○ Hình tròn'],['line','╱ Đoạn thẳng'],['rectangle','▭ Hình chữ nhật'],['pen','✎ Vẽ tự do'],['label','A Nhãn điểm']].map(([id,label])=><Button type="button" key={id} size="sm" variant={kind===id?'primary':'outline-secondary'} onClick={()=>setKind(id)}>{label}</Button>)}</div>
      {kind==='label'&&<Form.Control className="mb-2" maxLength={24} value={label} onChange={e=>setLabel(e.target.value)} aria-label="Tên điểm hoặc số đo"/>}
      <Geometry shapes={shapes} draft={draft} pointerHandlers={{onPointerDown:e=>{if(shapes.length>=30)return;e.currentTarget.setPointerCapture(e.pointerId);const p=point(e);drawing.current={kind,points:[p,p],...(kind==='label'?{text:label}: {})};setDraft(drawing.current);},onPointerMove:move,onPointerUp:end,onPointerCancel:()=>{drawing.current=null;setDraft(null);}}}/>
      <small>Kéo để vẽ. Tối đa 30 nét/hình trên một bảng; có thể thêm nhiều bảng.</small>
      <div className="d-flex gap-2 mt-2"><Button type="button" size="sm" variant="outline-secondary" onClick={()=>setShapes(s=>s.slice(0,-1))} disabled={!shapes.length}>Hoàn tác</Button><Button type="button" size="sm" variant="outline-danger" onClick={()=>setShapes([])} disabled={!shapes.length}>Xóa bảng</Button></div>
    </div><div className="d-flex flex-wrap gap-2 mt-3"><Button type="button" variant="secondary" onClick={onClose}>Hủy</Button><Button type="button" disabled={!shapes.length} onClick={()=>onInsert('\n\n```hg-geometry\n'+JSON.stringify(shapes)+'\n```\n\n')}>Chèn hình vào nội dung</Button></div>
  </section>;
}
const symbols=[['Phân số','\\frac{a}{b}'],['Căn bậc hai','\\sqrt{x}'],['Lũy thừa','x^{2}'],['Chỉ số','x_{1}'],['Tích phân','\\int_{a}^{b} f(x)\\,dx'],['Tổng','\\sum_{i=1}^{n}'],['Hệ phương trình','\\begin{cases}x+y=1\\\\x-y=2\\end{cases}'],['Góc','\\angle ABC'],['Pi','\\pi'],['Tam giác','\\triangle ABC'],['Véc-tơ','\\overrightarrow{AB}'],['Vuông góc','\\perp'],['Song song','\\parallel'],['Lớn hơn hoặc bằng','\\ge'],['Nhỏ hơn hoặc bằng','\\le']];
export function FormulaDialog({onClose,onInsert}){
  const [latex,setLatex]=useState(''),[display,setDisplay]=useState(false);
  let html='',valid=false;try{html=katex.renderToString(latex,{trust:false,throwOnError:true,displayMode:display,maxExpand:100,maxSize:10});valid=Boolean(latex.trim())&&!/(?<!\\)\$/.test(latex);}catch{}
  return <section className="border rounded p-3 mb-3 bg-body"><h3 className="h6">Soạn công thức toán học</h3><div>
    <div className="d-flex flex-wrap gap-1 mb-3">{symbols.map(([label,code])=><Button type="button" size="sm" variant="outline-secondary" key={label} onClick={()=>setLatex(v=>v+code)}>{label}</Button>)}</div>
    <Form.Label>Công thức LaTeX (có thể dán từ MathType xuất LaTeX)</Form.Label><Form.Control as="textarea" rows={4} value={latex} maxLength={3000} onChange={e=>setLatex(e.target.value)}/>
    <Form.Check className="mt-2" label="Hiển thị riêng một dòng" checked={display} onChange={e=>setDisplay(e.target.checked)}/>
    <div className="border rounded p-3 mt-3 overflow-auto">{valid?<div dangerouslySetInnerHTML={{__html:html}}/>:<small>Nhập công thức hợp lệ để xem trước.</small>}</div>
  </div><div className="d-flex flex-wrap gap-2 mt-3"><Button type="button" variant="secondary" onClick={onClose}>Hủy</Button><Button type="button" disabled={!valid} onClick={()=>onInsert(display?'\n\n$$\n'+latex+'\n$$\n\n':'$'+latex+'$')}>Chèn công thức</Button></div></section>;
}
export async function uploadExamImage(classId,file,staffOnly=false){
  if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>1024*1024)throw Error('Chọn ảnh PNG, JPEG hoặc WebP tối đa 1 MB.');
  const form=new FormData();form.append('file',file);
  const {data}=await api.post('/classes/'+classId+'/live-exam/'+(staffOnly?'solution-assets':'assets'),form,{timeout:20000});
  return '\n\n```hg-image\n'+data.id+'\n```\n\n';
}

export function examImageIds(value){
  return [...new Set([...String(value||'').matchAll(/```hg-image\s+([-0-9a-f]{36})\s+```/gi)].map(m=>m[1]))];
}
export function ExamImageExport({value}){
  const classId=useContext(ExamClassContext);
  const ids=examImageIds(value);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  if(!classId||ids.length<2)return null;
  async function download(){
    setBusy(true);setError('');
    try{
      for(let i=0;i<ids.length;i+=30){
        const {data}=await api.post('/classes/'+classId+'/live-exam/assets/export',{ids:ids.slice(i,i+30)},{responseType:'blob',timeout:45000});
        const url=URL.createObjectURL(data),a=document.createElement('a');a.href=url;a.download='hinh-anh-tu-luan'+(ids.length>30?'-'+(i/30+1):'')+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
      }
    }catch{setError('Không thể xuất ảnh. Vui lòng thử lại.');}
    finally{setBusy(false);}
  }
  return <div className="my-2"><Button type="button" size="sm" variant="outline-primary" disabled={busy} onClick={download}><i className="bi bi-file-earmark-zip me-1"/>{busy?'Đang xuất…':'Tải tất cả '+ids.length+' ảnh (ZIP)'}</Button>{error&&<div role="alert" className="small text-danger">{error}</div>}</div>;
}
