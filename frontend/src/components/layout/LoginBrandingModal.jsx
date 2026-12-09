import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import api from '../../services/api';
import { useBranding } from '../../context/BrandingContext';

const endpoints={logo:'/auth/login-branding',watermark:'/auth/sidebar-watermark'};
export default function LoginBrandingModal({show,onHide}){
  const {logo,watermark,refresh}=useBranding();
  const [kind,setKind]=useState('logo'),[preview,setPreview]=useState(''),[file,setFile]=useState(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const selection=useRef(0);
  useEffect(()=>{if(show){setKind('logo');setFile(null);setError('');setMessage('');void refresh();}return()=>{selection.current++;};},[show,refresh]);
  useEffect(()=>{if(!file){setPreview('');return;}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
  function changeKind(next){selection.current++;setKind(next);setFile(null);setError('');setMessage('');}
  async function select(e){
    const next=e.target.files?.[0],rev=++selection.current;setFile(null);setError('');setMessage('');
    if(!next)return;
    if(!['image/png','image/jpeg','image/webp'].includes(next.type)||next.size>1024*1024){setError('Chọn PNG, JPG hoặc WebP tối đa 1 MB.');return;}
    const url=URL.createObjectURL(next);
    try{const img=new Image();img.src=url;await img.decode();if(img.naturalWidth>4096||img.naturalHeight>4096)throw Error();if(rev===selection.current)setFile(next);}
    catch{if(rev===selection.current)setError('Ảnh không hợp lệ hoặc kích thước vượt 4096 px.');}
    finally{URL.revokeObjectURL(url);}
  }
  async function save(reset=false){
    setBusy(true);setError('');setMessage('');
    try{
      if(reset)await api.delete(endpoints[kind]);
      else{const body=new FormData();body.append('logo',file);await api.put(endpoints[kind],body);}
      await refresh();setFile(null);setMessage(reset?'Đã khôi phục ảnh mặc định.':'Đã lưu ảnh mới cho toàn hệ thống.');
    }catch(err){setError(err.response?.data?.message||'Không thể cập nhật ảnh.');}
    finally{setBusy(false);}
  }
  return <Modal centered show={show} onHide={()=>!busy&&onHide()}>
    <Modal.Header closeButton={!busy}><Modal.Title>Thương hiệu trung tâm</Modal.Title></Modal.Header>
    <Modal.Body>
      <div className="d-flex gap-2 mb-3"><Button disabled={busy} variant={kind==='logo'?'primary':'outline-primary'} onClick={()=>changeKind('logo')}>Logo toàn web</Button><Button disabled={busy} variant={kind==='watermark'?'primary':'outline-primary'} onClick={()=>changeKind('watermark')}>Watermark menu</Button></div>
      {error&&<Alert variant="danger">{error}</Alert>}{message&&<Alert variant="success">{message}</Alert>}
      <div className="rounded border bg-white p-3 text-center mb-3"><img src={preview||(kind==='logo'?logo:watermark)} alt="Xem trước ảnh thương hiệu" style={{width:'100%',height:160,objectFit:'contain'}}/></div>
      <Form.Group controlId="hg-brand-file"><Form.Label>{kind==='logo'?'Tải logo trung tâm':'Tải ảnh watermark'}</Form.Label><Form.Control key={kind} type="file" accept="image/png,image/jpeg,image/webp" onChange={select} disabled={busy}/><Form.Text>PNG, JPG, WebP • tối đa 1 MB. {kind==='logo'?'Nên dùng PNG nền trong suốt. Logo thay trên toàn giao diện.':'Ảnh được làm mờ phía sau menu, không che các mục điều hướng.'}</Form.Text></Form.Group>
    </Modal.Body>
    <Modal.Footer><Button variant="outline-secondary" disabled={busy} onClick={()=>save(true)}>Về mặc định</Button><Button variant="secondary" disabled={busy} onClick={onHide}>Đóng</Button><Button disabled={busy||!file} onClick={()=>save()}>{busy?'Đang lưu…':'Lưu ảnh'}</Button></Modal.Footer>
  </Modal>;
}
