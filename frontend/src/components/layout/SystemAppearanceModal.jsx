import { useEffect, useState } from 'react';
import { Modal, Button, Alert, Form } from 'react-bootstrap';
import { useBranding } from '../../context/BrandingContext';
import api from '../../services/api';
const groups=[
  {key:'login',title:'Trang đăng nhập',options:[['classic','Huỳnh Gia Classic','Giao diện xanh sáng hiện tại'],['cinematic','Huỳnh Gia Horizon','Ảnh nền giáo dục, kính tối và nút vàng – ngọc']]},
  {key:'dashboard',title:'Toàn bộ khu vực quản lý',options:[['classic','Huỳnh Gia Classic','Giữ giao diện và màu cá nhân hiện tại'],['midnight','Huỳnh Gia Midnight','Navy – teal, bảng biểu tối và điểm nhấn hổ phách'],['studio','Huỳnh Gia Studio','Bố cục quản trị gọn, có chế độ sáng và tối'],['paper','Huỳnh Gia Nền giấy','Trang Tổng quan với nền giấy và điểm nhấn xanh cổ vịt']]}
];
export default function SystemAppearanceModal({show,onHide}){
  const {systemAppearance,setSystemAppearance}=useBranding();
  const [draft,setDraft]=useState(systemAppearance),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{if(show){setDraft(systemAppearance);setError('');}},[show,systemAppearance]);
  async function save(e){e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{const {data}=await api.put('/auth/system-appearance',draft);setSystemAppearance(data);onHide();}
    catch(err){setError(err.response?.data?.message||'Không lưu được giao diện. Vui lòng thử lại.');}
    finally{setBusy(false);}
  }
  return <Modal centered show={show} onHide={()=>{if(!busy)onHide();}} size="lg">
    <Form onSubmit={save}><Modal.Header closeButton={!busy}><Modal.Title>Giao diện toàn hệ thống</Modal.Title></Modal.Header>
    <Modal.Body>{error&&<Alert variant="danger">{error}</Alert>}<p className="text-muted">Hai lựa chọn độc lập, áp dụng cho mọi tài khoản sau khi tải lại trang. Không thay đổi dữ liệu hay quyền truy cập.</p>
    {groups.map(group=><fieldset key={group.key} disabled={busy} className="mb-4"><legend className="h6 mb-3">{group.title}</legend><div className="row g-3">{group.options.map(([value,title,desc])=><div className="col-12 col-sm-6" key={value}><label className={'hg-design-option '+(draft[group.key]===value?'selected':'')}><input type="radio" name={group.key} checked={draft[group.key]===value} onChange={()=>setDraft(d=>({...d,[group.key]:value}))}/><span className={'hg-design-swatch '+value} aria-hidden="true"><i/><i/><i/></span><strong>{title}</strong><small>{desc}</small></label></div>)}</div></fieldset>)}
    </Modal.Body><Modal.Footer><Button variant="secondary" disabled={busy} onClick={onHide}>Hủy</Button><Button type="submit" disabled={busy}>{busy?'Đang lưu…':'Lưu áp dụng toàn hệ thống'}</Button></Modal.Footer></Form>
  </Modal>;
}
