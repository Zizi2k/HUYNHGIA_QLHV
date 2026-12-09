import { useEffect, useState } from 'react';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import api from '../../services/api';

const DEFAULT = '/logo.png';
export default function LoginBrandingModal({show,onHide}) {
  const [current,setCurrent]=useState(DEFAULT),[preview,setPreview]=useState(''),[file,setFile]=useState(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    if(!show)return;
    let cancelled=false;setFile(null);setError('');setMessage('');setCurrent(DEFAULT);
    api.get('/auth/login-branding').then(({data})=>{if(!cancelled)setCurrent(data.logo||DEFAULT);}).catch(()=>{if(!cancelled)setError('Không tải được logo hiện tại.');});
    return()=>{cancelled=true;};
  },[show]);
  useEffect(()=>{
    if(!file){setPreview('');return;}
    const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);
  },[file]);
  async function select(e){
    const next=e.target.files?.[0];setFile(null);setError('');setMessage('');
    if(!next)return;
    if(!['image/png','image/jpeg','image/webp'].includes(next.type)||next.size>1024*1024){setError('Chọn PNG, JPG hoặc WebP tối đa 1 MB.');return;}
    const url=URL.createObjectURL(next);
    try { const img=new Image();img.src=url;await img.decode();if(img.naturalWidth>4096||img.naturalHeight>4096)throw Error();setFile(next); }
    catch{setError('Ảnh không hợp lệ hoặc kích thước vượt 4096 px.');}
    finally{URL.revokeObjectURL(url);}
  }
  async function save(reset=false){
    setBusy(true);setError('');setMessage('');
    try{
      if(reset)await api.delete('/auth/login-branding');
      else {const body=new FormData();body.append('logo',file);await api.put('/auth/login-branding',body);}
      const {data}=await api.get('/auth/login-branding');setCurrent(data.logo||DEFAULT);setFile(null);
      setMessage(reset?'Đã khôi phục logo mặc định.':'Đã lưu logo mới. Trang đăng nhập sẽ sử dụng logo này.');
    }catch(err){setError(err.response?.data?.message||'Không thể cập nhật logo.');}
    finally{setBusy(false);}
  }
  return <Modal centered show={show} onHide={()=>!busy&&onHide()}>
    <Modal.Header closeButton={!busy}><Modal.Title>Logo trang đăng nhập</Modal.Title></Modal.Header>
    <Modal.Body>
      {error&&<Alert variant="danger">{error}</Alert>}{message&&<Alert variant="success">{message}</Alert>}
      <div className="rounded border bg-white p-3 text-center mb-3"><img src={preview||current} alt="Xem trước logo Huỳnh Gia" style={{width:'100%',height:145,objectFit:'contain'}}/></div>
      <Form.Group controlId="hg-login-logo-file"><Form.Label>Tải logo trung tâm</Form.Label><Form.Control type="file" accept="image/png,image/jpeg,image/webp" onChange={select} disabled={busy}/><Form.Text>PNG, JPG, WebP • tối đa 1 MB • ảnh nền trong suốt được khuyến nghị. Thay đổi áp dụng cho trang đăng nhập của mọi tài khoản.</Form.Text></Form.Group>
    </Modal.Body>
    <Modal.Footer><Button variant="outline-secondary" disabled={busy} onClick={()=>save(true)}>Về mặc định</Button><Button variant="secondary" disabled={busy} onClick={onHide}>Đóng</Button><Button disabled={busy||!file} onClick={()=>save()}>{busy?'Đang lưu…':'Lưu logo'}</Button></Modal.Footer>
  </Modal>;
}
