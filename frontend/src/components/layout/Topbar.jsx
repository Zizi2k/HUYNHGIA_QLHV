import { useState, useEffect } from 'react';
import { Dropdown, Badge, Modal, Form, Button } from 'react-bootstrap';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { useBranding } from '../../context/BrandingContext';
import { useAuth } from '../../context/AuthContext';
import { auditService } from '../../services';
import { isSuperAdmin, scopeLabel, getAdminScope } from '../../utils/adminScope';
import UserAvatar from '../UserAvatar';
import ProfileModal from '../ProfileModal';
import LoginBrandingModal from './LoginBrandingModal';
import SystemAppearanceModal from './SystemAppearanceModal';
import NotificationBell from '../notifications/NotificationBell';
import { accountThemes } from '../../layouts/themes';

export default function Topbar({ onToggleSidebar, appearance, onAppearanceChange }) {
  const { user, logout } = useAuth();
  const {systemAppearance}=useBranding();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState('');
  const studio = systemAppearance.dashboard === 'studio';
  const [showProfile, setShowProfile] = useState(false);
  const [showSystemAppearance,setShowSystemAppearance]=useState(false);
  const [showBranding,setShowBranding]=useState(false);
  const [appearanceDraft, setAppearanceDraft] = useState(null);
  const [pendingDeletes, setPendingDeletes] = useState(0);
  const isAdmin = user?.role === 'admin';
  const isSuper = isSuperAdmin(user);
  const adminScope = getAdminScope(user);
  const modules = [
    ['Tổng quan', '/'], ['Lớp học', '/classes'], ['Cộng đồng chia sẻ', '/community'], ['Bảng tin & Sự kiện', '/event-hub'], ['Lịch học và tiến độ', '/course-study-plans'],
    ['Khóa học', '/promo'], ['Bảng vinh danh', '/honor'],
    ...(isAdmin ? [['Học viên', '/students'], ['Học phí', '/tuition'], ['Phiếu thu', '/tuition-receipts'],
      ['Nợ phí', '/fee-debts'], ['Người dùng', '/users']] : []),
    ...(isAdmin || user?.role === 'teacher' ? [['Điểm danh', '/attendance'],
      ['Chấm công giáo viên', '/staff-clock'], ['Lương giáo viên', '/teaching-payroll'], ['Lịch làm theo tuần', '/staff-rota']] : []),
    ...(isSuper ? [['Phân quyền admin', '/admin-staff'], ['Phòng ban giảng dạy', '/staff-departments'], ['Nhật ký & duyệt', '/audit']] : []),
    ...(user?.role === 'student' ? [['Phiếu thu của tôi', '/my-receipts']] : []),
  ];
  const normalize = (value) => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');
  const matches = query.trim() ? modules.filter(([name]) => normalize(name).includes(normalize(query.trim()))) : [];
  const currentModule = modules.find(([, route]) => route === '/' ? pathname === route : pathname.startsWith(route + '/') || pathname === route);
  const pageLabel = currentModule?.[0] || (/^\/profile\//.test(pathname) ? 'Trang cá nhân' :
    /^\/quizzes\//.test(pathname) ? 'Bài kiểm tra' : 'Huỳnh Gia');
  const goToModule = (route) => {
    setQuery('');
    navigate(route);
  };

  useEffect(() => {
    if (!isSuper) return undefined;
    const load = () => {
      auditService.getPendingCount()
        .then((res) => setPendingDeletes(res.data.count || 0))
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [isSuper]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <>
      <header className="app-topbar">
        <div className="app-topbar-left">
          <span className="hg-mobile-page-label">{pageLabel}</span>
          <button
            type="button"
            className="app-topbar-btn hg-desktop-topbar"
            onClick={onToggleSidebar}
            aria-label="Thu gọn menu"
          >
            <i className="bi bi-layout-sidebar" />
          </button>
          {studio && <form className="studio-search" onSubmit={(event) => {
            event.preventDefault();
            if (matches.length) goToModule(matches[0][1]);
          }} onKeyDown={(event) => { if (event.key === 'Escape') setQuery(''); }}>
            <i className="bi bi-search" aria-hidden="true" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              aria-label="Tìm nhanh phân hệ" placeholder="Tìm nhanh phân hệ…" />
            {query.trim() && <div className="studio-search-results">
              {matches.length ? matches.map(([name, route]) => (
                <button key={route} type="button" onClick={() => goToModule(route)}>{name}</button>
              )) : <span>Không tìm thấy phân hệ</span>}
            </div>}
          </form>}
        </div>

        <div className="app-topbar-right">
          <button type="button" className="hg-mobile-appearance" onClick={() => setAppearanceDraft(appearance)}>
            <i className="bi bi-palette" aria-hidden="true" /> <span>Giao diện</span>
          </button>
          {studio && <button type="button" className="app-topbar-btn hg-desktop-topbar"
            onClick={() => onAppearanceChange({ ...appearance, studioDark: !appearance.studioDark })}
            aria-label={appearance.studioDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            title={appearance.studioDark ? 'Giao diện sáng' : 'Giao diện tối'}>
            <i className={appearance.studioDark ? 'bi bi-sun' : 'bi bi-moon-stars'} aria-hidden="true" />
          </button>}
          {adminScope && (
            <Badge bg={adminScope === 'HG' ? 'primary' : 'success'} className="me-2 hg-desktop-topbar">
              {scopeLabel(adminScope)}
            </Badge>
          )}
          {isSuper && (
            <Link
              to="/audit"
              className="app-topbar-btn hg-desktop-topbar position-relative text-decoration-none"
              title="Yêu cầu xóa chờ duyệt"
            >
              <i className="bi bi-shield-check" />
              {pendingDeletes > 0 && (
                <Badge
                  bg="danger"
                  pill
                  className="position-absolute top-0 start-100 translate-middle"
                  style={{ fontSize: '0.65rem' }}
                >
                  {pendingDeletes > 99 ? '99+' : pendingDeletes}
                </Badge>
              )}
            </Link>
          )}
          <NotificationBell />
          <Dropdown align="end">
            <Dropdown.Toggle as="button" className="app-topbar-user">
              <UserAvatar user={user} size={36} />
              <div className="app-topbar-user-info d-none d-sm-block">
                <span className="app-topbar-user-name">{user?.fullname}</span>
              </div>
              <i className="bi bi-chevron-down app-topbar-chevron d-none d-sm-inline" />
            </Dropdown.Toggle>
            <Dropdown.Menu className="app-dropdown-menu">
              <Dropdown.Item as={Link} to={`/profile/${user?.id}`}>
                <i className="bi bi-person-badge me-2" />
                Trang cá nhân
              </Dropdown.Item>
              <Dropdown.Item onClick={() => setShowProfile(true)}>
                <i className="bi bi-person-gear me-2" />
                Sửa thông tin cá nhân
              </Dropdown.Item>
              <Dropdown.Item onClick={() => setAppearanceDraft(appearance)}>
                <i className="bi bi-palette me-2" />Giao diện
              </Dropdown.Item>
              {isSuper && <Dropdown.Item onClick={()=>setShowSystemAppearance(true)}><i className="bi bi-palette me-2"/>Giao diện toàn hệ thống</Dropdown.Item>}
              {isSuper && <Dropdown.Item onClick={()=>setShowBranding(true)}><i className="bi bi-image me-2"/>Logo & watermark trung tâm</Dropdown.Item>}
              <Dropdown.Divider />
              <Dropdown.Item onClick={handleLogout} className="text-danger">
                <i className="bi bi-box-arrow-right me-2" />
                Đăng xuất
              </Dropdown.Item>
            </Dropdown.Menu>
          </Dropdown>
        </div>
      </header>
      {studio && currentModule && pathname !== '/' && <nav className="studio-breadcrumb" aria-label="Đường dẫn">
        <Link to="/">Tổng quan</Link><span aria-hidden="true">/</span><strong>{currentModule[0]}</strong>
      </nav>}

      {isSuper&&<SystemAppearanceModal show={showSystemAppearance} onHide={()=>setShowSystemAppearance(false)}/>}
      {isSuper&&<LoginBrandingModal show={showBranding} onHide={()=>setShowBranding(false)}/>}
      <ProfileModal show={showProfile} onHide={() => setShowProfile(false)} />
      <Modal centered show={appearanceDraft !== null} onHide={() => setAppearanceDraft(null)}>
        <Form onSubmit={(e) => { e.preventDefault(); onAppearanceChange(appearanceDraft); setAppearanceDraft(null); }}>
          <Modal.Header closeButton><Modal.Title>Cài đặt giao diện</Modal.Title></Modal.Header>
          <Modal.Body>
            <Form.Group controlId="account-theme" className="mb-3">
              <Form.Label>Chủ đề màu</Form.Label>
              <Form.Select value={appearanceDraft?.theme || 'blue'} onChange={(e) => setAppearanceDraft({ ...appearanceDraft, theme: e.target.value })}>
                {accountThemes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Form.Select>
            </Form.Group>
            {studio && <Form.Check className="mb-3" type="switch" id="account-studio-dark"
              label="Giao diện tối" checked={appearanceDraft?.studioDark ?? false}
              onChange={(event) => setAppearanceDraft({ ...appearanceDraft, studioDark: event.target.checked })}/>}
            {isAdmin && <Form.Group controlId="account-layout">
              <Form.Label>Bố cục quản trị</Form.Label>
              <Form.Select value={appearanceDraft?.layout || 'standard'} onChange={(e) => setAppearanceDraft({ ...appearanceDraft, layout: e.target.value })}>
                <option value="standard">Tiêu chuẩn</option>
                <option value="compact">Gọn: thanh bên hẹp, giảm khoảng cách</option>
                <option value="focused">Tập trung: căn giữa vùng làm việc</option>
              </Form.Select>
            </Form.Group>}
            <Form.Text>{systemAppearance.dashboard==='midnight'?'Màu cá nhân được giữ lại và áp dụng khi admin chuyển về Classic. Bố cục vẫn có hiệu lực ngay.':'Tùy chọn được lưu riêng cho tài khoản trên trình duyệt này.'}</Form.Text>
          </Modal.Body>
          <Modal.Footer><Button variant="secondary" onClick={() => setAppearanceDraft(null)}>Hủy</Button><Button type="submit">Lưu giao diện</Button></Modal.Footer>
        </Form>
      </Modal>
    </>
  );
}
