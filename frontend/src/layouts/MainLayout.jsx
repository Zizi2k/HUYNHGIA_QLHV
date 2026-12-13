import { useState, useEffect } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { Offcanvas, Spinner } from 'react-bootstrap';
import { useAuth } from '../context/AuthContext';
import { notificationService } from '../services';
import Sidebar from '../components/layout/Sidebar';
import MobileNavigation from '../components/layout/MobileNavigation';
import Topbar from '../components/layout/Topbar';
import ScrollRestoration from '../components/common/ScrollRestoration';
import LoginNotificationModal from '../components/notifications/LoginNotificationModal';
import './appearance.css';
import './midnight.css';
import './contrast.css';
import './studio.css';
import './mobile-layout.css';
import { useBranding } from '../context/BrandingContext';
import { accountThemes, isDarkTheme } from './themes';

const themes = accountThemes.map(([id]) => id);
const layouts = ['standard', 'compact', 'focused'];
function readAppearance(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; }
  catch { return {}; }
}

export default function MainLayout() {
  const { user, loading } = useAuth();
  const { systemAppearance } = useBranding();
  const design = systemAppearance.dashboard;
  const midnight = design === "midnight";
  const studio = design === "studio";
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loginNotifications, setLoginNotifications] = useState([]);
  const [showLoginNotifications, setShowLoginNotifications] = useState(false);
  const [preference, setPreference] = useState(null);
  const key = user?.id == null ? null : `hg-appearance:${user.id}`;
  const saved = key ? (preference?.key === key ? preference.value : readAppearance(key)) : {};
  const theme = themes.includes(saved.theme) ? saved.theme : 'blue';
  const layout = user?.role === 'admin' && layouts.includes(saved.layout) ? saved.layout : 'standard';
  const studioDark = saved.studioDark === true;
  function setAppearance(next) {
    if (!key) return;
    const value = { studioDark: next.studioDark ?? studioDark, theme: themes.includes(next.theme) ? next.theme : theme,
      layout: user.role === 'admin' && layouts.includes(next.layout) ? next.layout : 'standard' };
    setPreference({ key, value });
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep changes for this session */ }
  }
  useEffect(() => {
    if (!key) return;
    const root = document.documentElement;
    root.dataset.hgTheme = midnight || (studio && studioDark) ? "dark" : studio ? "blue" : theme;
    root.dataset.hgDesign = design;
    root.dataset.bsTheme = (midnight || (studio ? studioDark : isDarkTheme(theme))) ? 'dark' : 'light';
    return () => {
      delete root.dataset.hgTheme;
      delete root.dataset.hgDesign;
      delete root.dataset.bsTheme;
    };
  }, [key, theme, midnight, studio, studioDark, design]);

  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 1199.98px), (max-width: 1366px) and (pointer: coarse)');
    const closeOnDesktop = (event) => { if (!event.matches) setMobileOpen(false); };
    breakpoint.addEventListener('change', closeOnDesktop);
    return () => breakpoint.removeEventListener('change', closeOnDesktop);
  }, []);

  useEffect(() => {
    if (!user || user.role !== 'student') return;
    notificationService.getUnread()
      .then((res) => {
        const items = res.data || [];
        if (items.length) {
          setLoginNotifications(items);
          setShowLoginNotifications(true);
        }
      })
      .catch(() => {});
  }, [user]);

  if (loading) {
    return (
      <div className="app-loading">
        <Spinner animation="border" variant="primary" />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  return (
    <div
      data-hg-layout={layout}
      className={`app-shell${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}
    >
      <div className="hg-desktop-sidebar">
        <Sidebar collapsed={sidebarCollapsed} />
      </div>
      <div className="app-main">
        <Topbar
          appearance={{ theme, layout, studioDark }}
          onAppearanceChange={setAppearance}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        />
        <div className="app-content">
          <ScrollRestoration />
          <Outlet />
        </div>
      </div>

      <MobileNavigation staff={user.role !== 'student'} open={mobileOpen} onMore={() => setMobileOpen(true)} />
      <Offcanvas id="hg-mobile-more" className="hg-mobile-more" placement="bottom" show={mobileOpen}
        onHide={() => setMobileOpen(false)} aria-labelledby="hg-mobile-more-title">
        <Offcanvas.Header closeButton>
          <Offcanvas.Title id="hg-mobile-more-title">Thêm</Offcanvas.Title>
        </Offcanvas.Header>
        <Offcanvas.Body>
          <Sidebar inMobileMenu onNavigate={() => setMobileOpen(false)} />
        </Offcanvas.Body>
      </Offcanvas>

      <LoginNotificationModal
        show={showLoginNotifications}
        notifications={loginNotifications}
        onHide={() => setShowLoginNotifications(false)}
        onRead={() => setLoginNotifications([])}
      />
    </div>
  );
}
