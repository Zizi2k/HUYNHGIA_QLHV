import { BrandLogo, useBranding } from '../../context/BrandingContext';
import { NavLink } from 'react-router-dom';
import SidebarIcon from './SidebarIcon';
import { useAuth } from '../../context/AuthContext';
import { isSuperAdmin } from '../../utils/adminScope';
import './SidebarFloating.css';

function NavItem({ to, icon, label, end = false }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `app-sidebar-link${isActive ? ' active' : ''}`
      }
    >
      <SidebarIcon icon={icon} />
      <span>{label}</span>
    </NavLink>
  );
}

export default function Sidebar({ collapsed, inMobileMenu, onNavigate }) {
  const { user } = useAuth();
  const {watermark, systemAppearance}=useBranding();
  const studio = systemAppearance.dashboard === 'studio';
  const isAdmin = user?.role === 'admin';
  const isSuper = isSuperAdmin(user);
  const isTeacherOrAdmin = user?.role === 'admin' || user?.role === 'teacher';

  const handleClick = () => {
    if (onNavigate) onNavigate();
  };

  return (
    <aside
      style={{'--hg-sidebar-watermark':`url(${JSON.stringify(watermark)})`}}
      className={`app-sidebar hg-watermarked${collapsed ? ' collapsed' : ''}`}
    >
      <div className="app-sidebar-brand">
        <BrandLogo alt="LHG" className="app-sidebar-logo" />
        {!collapsed && <span className="app-sidebar-brand-text">{studio ? <>HUỲNH GIA<small>Ngoại ngữ · Tin học</small></> : 'LHG'}</span>}
      </div>

      <nav className="app-sidebar-nav" onClick={handleClick}>
        <div className="app-sidebar-section">
          {!collapsed && <div className="app-sidebar-section-label">Điều hướng chính</div>}
          <NavItem to="/dashboard" icon="speedometer2" label="Tổng quan" end />
          <NavItem to="/classes" icon="collection" label="Lớp học" />
          <NavItem to="/community" icon="chat-square-text" label="Cộng đồng chia sẻ" />
          <NavItem to="/event-hub" icon="calendar2-check" label="Bảng tin & Sự kiện" />
          <NavItem to="/course-study-plans" icon="calendar-week" label="Lịch học & tiến độ" />
          <NavItem to="/promo" icon="mortarboard" label="Khóa học" />
          <NavItem to="/honor" icon="trophy" label="Bảng vinh danh" />
          {user?.role === 'student' && (
            <NavItem to="/my-receipts" icon="receipt" label="Phiếu thu" />
          )}
        </div>

        {isTeacherOrAdmin && (
          <div className="app-sidebar-section">
            {!collapsed && <div className="app-sidebar-section-label">Giảng dạy</div>}
            <NavItem to="/attendance" icon="calendar-check" label="Điểm danh" />
            <NavItem to="/teaching-payroll" icon="cash-stack" label="Lương giáo viên" />
            <NavItem to="/staff-clock" icon="clock-history" label="Chấm công giáo viên" />
            <NavItem to="/staff-rota" icon="calendar-week" label="Lịch làm theo tuần" />
          </div>
        )}

        {isAdmin && (
          <div className="app-sidebar-section">
            {!collapsed && <div className="app-sidebar-section-label">Quản trị</div>}
            {isSuper && <NavItem to="/admin-staff" icon="shield-lock" label="Phân quyền admin" />}
            {isSuper && <NavItem to="/staff-departments" icon="diagram-3" label="Phòng ban giảng dạy" />}
            <NavItem to="/users" icon="people" label="Người dùng" />
            <NavItem to="/students" icon="person-lines-fill" label="Quản lý học viên" />
            {isSuper && <NavItem to="/audit" icon="journal-text" label="Nhật ký & duyệt" />}
            <NavItem to="/tuition" icon="cash-coin" label="Học phí" />
            {inMobileMenu && <NavItem to="/tuition-receipts" icon="receipt" label="Phiếu thu" />}
            <NavItem to="/fee-debts" icon="wallet2" label="Nợ phí" />
          </div>
        )}
      </nav>

      <div className="app-sidebar-footer">
        {!collapsed && !studio && (
          <div className="app-sidebar-promo" aria-hidden="true">
            <p className="app-sidebar-promo-tagline">
              Learn to develop
              <br />
              your future.
            </p>
            <div className="app-sidebar-promo-visual">
              <div className="app-sidebar-promo-monitor">
                <div className="app-sidebar-promo-screen">
                  <span className="app-sidebar-promo-screen-cap">
                    <i className="bi bi-mortarboard-fill" />
                  </span>
                  <span className="app-sidebar-promo-screen-bars" />
                </div>
                <div className="app-sidebar-promo-stand" />
              </div>
              <div className="app-sidebar-promo-cap-front">
                <i className="bi bi-mortarboard-fill" />
              </div>
              <div className="app-sidebar-promo-floor" />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
