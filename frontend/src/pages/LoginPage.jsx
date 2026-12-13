import { BrandLogo, useBranding } from '../context/BrandingContext';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import './LoginPage.css';

const roles=[
  {label:'Học viên',icon:'mortarboard',placeholder:'Tên đăng nhập hoặc mã học viên'},
  {label:'Giảng viên',icon:'person-video3',placeholder:'Tên đăng nhập giảng viên'},
  {label:'Quản trị',icon:'shield-lock',placeholder:'Tên đăng nhập Admin'},
];
const REMEMBER_KEY='hg-login-remember';
function readRemembered(){try{return JSON.parse(localStorage.getItem(REMEMBER_KEY)||'null')||{};}catch{return {};}}
export default function LoginPage(){
  const {watermark,systemAppearance}=useBranding();
  const [username,setUsername]=useState(()=>readRemembered().username||'');
  const [role,setRole]=useState(()=>Math.max(0,Math.min(2,Number(readRemembered().role)||0)));
  const [remember,setRemember]=useState(()=>!!readRemembered().username);
  const [code,setCode]=useState(''),[error,setError]=useState(''),[attempted,setAttempted]=useState(false),[loading,setLoading]=useState(false);
  const [showCode,setShowCode]=useState(false),[recovery,setRecovery]=useState(null);
  const {login}=useAuth(),navigate=useNavigate();
  async function recoverCode(event){
    event.preventDefault();
    if(!recovery||recovery.busy||recovery.sent||!recovery.username.trim())return;
    setRecovery({...recovery,busy:true,message:''});
    try{const {data}=await api.post('/auth/forgot-code',{username:recovery.username.trim()});setRecovery(old=>old&&({...old,busy:false,sent:true,message:data.message}));}
    catch(err){setRecovery(old=>old&&({...old,busy:false,message:err.response?.data?.message||'Không gửi được yêu cầu. Vui lòng liên hệ trung tâm.'}));}
  }
  async function handleSubmit(e){
    e.preventDefault();if(loading)return;setError('');setAttempted(true);
    if(!username.trim()||!code.trim())return;
    setLoading(true);
    try{
      await login(username.trim(),code);
      try{if(remember)localStorage.setItem(REMEMBER_KEY,JSON.stringify({username:username.trim(),role}));else localStorage.removeItem(REMEMBER_KEY);}catch{}
      navigate('/',{replace:true});
    }catch(err){
      const status=err.response?.status;
      setError(!err.response?'Không kết nối được máy chủ. Vui lòng thử lại sau vài giây.':[502,503,504].includes(status)?'Máy chủ đang bận. Vui lòng thử lại sau 1–2 phút.':err.response?.data?.message||'Đăng nhập thất bại.');
    }finally{setLoading(false);}
  }
  return <main className={`hg-login${systemAppearance.login==='cinematic'?' hg-login--cinematic':''}`} style={{'--hg-login-photo':`url(${JSON.stringify(watermark)})`}}>
    <section className="hg-brand">
      <div className="hg-orb one"/><div className="hg-orb two"/>
      <header className="hg-logo-line hg-reveal"><div className="hg-logo-frame"><BrandLogo alt="Logo Trung tâm Huỳnh Gia"/></div><div>Trung tâm Ngoại ngữ - Tin học<strong>Huỳnh Gia</strong></div></header>
      <div>
        <div className="hg-hero hg-reveal" style={{'--delay':'.1s'}}><span className="hg-eyebrow"><span/> HUỲNH GIA EDUCATION PORTAL</span>
          <h1>Khởi đầu hành trình<br/>chinh phục <em>Tri thức</em><br/>&amp; Công nghệ.</h1>
          <p>Mỗi bước tiến nhỏ hôm nay mở ra một tương lai lớn. Cùng Huỳnh Gia xây dựng năng lực ngoại ngữ và công nghệ, tự tin vươn xa trong thế giới số.</p>
        </div>
        <div className="hg-visual hg-reveal" style={{'--delay':'.2s'}}>
          <div className="hg-orbit"/><div className="hg-center-art"><i className="bi bi-mortarboard-fill"/></div>
          <div className="hg-float first"><span className="hg-mark"><i className="bi bi-globe2"/></span><div><small>01 / LANGUAGE</small><b>Đào tạo Anh ngữ</b><span>IELTS • TOEIC • Giao tiếp</span></div></div>
          <div className="hg-float second"><span className="hg-mark"><i className="bi bi-laptop"/></span><div><small>02 / TECHNOLOGY</small><b>Tin học chuẩn Quốc tế</b><span>MOS • IC3 • Lập trình</span></div></div>
        </div>
      </div>
      <footer className="hg-brand-footer hg-reveal" style={{'--delay':'.3s'}}><div><i className="bi bi-book"/><b>Học tập</b><span>Chủ động mỗi ngày</span></div><div><i className="bi bi-graph-up-arrow"/><b>Tiến bộ</b><span>Theo dõi kết quả</span></div><div><i className="bi bi-people"/><b>Kết nối</b><span>Đồng hành cùng bạn</span></div></footer>
    </section>
    <section className="hg-login-right">
      <div className="hg-login-content">
        <div className="hg-reveal"><span className="hg-secure"><i className="bi bi-shield-check"/> CỔNG HỌC TẬP & QUẢN LÝ</span></div>
        <div className="hg-intro hg-reveal" style={{'--delay':'.08s'}}><h2>Chào mừng trở lại!</h2><p>Đăng nhập vào không gian học tập và quản lý Huỳnh Gia của bạn.</p></div>
        <div className="hg-roles hg-reveal" role="tablist" aria-label="Vai trò" style={{'--delay':'.16s'}}>
          <span className="hg-pill" style={{transform:'translateX('+role*100+'%)'}}/>
          {roles.map((r,i)=><button key={r.label} type="button" role="tab" aria-selected={role===i} disabled={loading} onClick={()=>{setRole(i);setAttempted(false);setError('');}}><i className={'bi bi-'+r.icon}/> {r.label}</button>)}
        </div>
        {error&&<Alert variant="danger" role="alert">{error}</Alert>}
        <form noValidate onSubmit={handleSubmit} className="hg-reveal" style={{'--delay':'.24s'}}>
          <div className={'hg-field '+(attempted&&!username.trim()?'invalid':'')}><label htmlFor="hg-user">Tài khoản</label><div className="hg-input"><i className="bi bi-person"/><input id="hg-user" autoComplete="username" placeholder={roles[role].placeholder} value={username} onChange={e=>setUsername(e.target.value)} required aria-invalid={attempted&&!username.trim()}/></div>{attempted&&!username.trim()&&<p>Vui lòng nhập tài khoản.</p>}</div>
          <div className={'hg-field '+(attempted&&!code.trim()?'invalid':'')}><label htmlFor="hg-code">Mã đăng nhập / Mật khẩu</label><div className="hg-input"><i className="bi bi-lock"/><input id="hg-code" type={showCode?'text':'password'} autoComplete="current-password" placeholder="Nhập mã người dùng" value={code} onChange={e=>setCode(e.target.value)} required aria-invalid={attempted&&!code.trim()}/><button type="button" aria-label={showCode?'Ẩn mã':'Hiện mã'} aria-pressed={showCode} onClick={()=>setShowCode(v=>!v)}><i className={'bi bi-eye'+(showCode?'-slash':'')}/></button></div>{attempted&&!code.trim()&&<p>Vui lòng nhập mã đăng nhập.</p>}</div>
          <div className="hg-options"><label><input type="checkbox" checked={remember} onChange={e=>{setRemember(e.target.checked);if(!e.target.checked)try{localStorage.removeItem(REMEMBER_KEY);}catch{}}}/> Ghi nhớ tài khoản</label><button type="button" onClick={()=>setRecovery({username:username.trim(),busy:false,sent:false,message:''})}>Quên mã đăng nhập?</button></div>
          <button className="hg-submit" type="submit" disabled={loading}>{loading?<><span className="spinner-border spinner-border-sm" aria-hidden="true"/> Đang xác thực…</>:<>Đăng nhập <i className="bi bi-arrow-right"/></>}</button>
          <p className="hg-help"><i className="bi bi-info-circle"/> Vai trò thực tế được xác định tự động theo tài khoản của bạn.</p>
        </form>
        <div className="hg-bottom">© {new Date().getFullYear()} <b>Trung tâm Ngoại ngữ - Tin học Huỳnh Gia</b><br/>Hệ thống quản lý học tập</div>
      </div>
    </section>
    <Modal dialogClassName={systemAppearance.login==='cinematic'?'hg-cinematic-modal':undefined} centered show={recovery!==null} onHide={()=>{if(!recovery?.busy)setRecovery(null);}}>
      <Form onSubmit={recoverCode}><Modal.Header closeButton={!recovery?.busy}><Modal.Title>Khôi phục mã đăng nhập</Modal.Title></Modal.Header><Modal.Body>
        {recovery?.message&&<Alert variant={recovery.sent?'success':'danger'}>{recovery.message}</Alert>}
        {!recovery?.sent&&<><p>Nhập tên đăng nhập để gửi yêu cầu cấp lại mã. Quản trị viên sẽ xác minh danh tính trước khi hỗ trợ.</p><Form.Group controlId="hg-recovery"><Form.Label>Tên đăng nhập</Form.Label><Form.Control required autoFocus autoComplete="username" maxLength={100} disabled={recovery?.busy} value={recovery?.username||''} onChange={e=>setRecovery({...recovery,username:e.target.value})}/></Form.Group></>}
      </Modal.Body><Modal.Footer><Button variant="secondary" disabled={recovery?.busy} onClick={()=>setRecovery(null)}>Đóng</Button>{!recovery?.sent&&<Button type="submit" disabled={recovery?.busy}>{recovery?.busy?'Đang gửi…':'Gửi yêu cầu'}</Button>}</Modal.Footer></Form>
    </Modal>
  </main>;
}
