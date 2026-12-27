import { NavLink } from 'react-router-dom';

export default function MobileNavigation({ staff, open, onMore }) {
  const items = [
    { to: '/dashboard', icon: 'grid', label: 'Tổng quan' },
    { to: '/classes', icon: 'collection', label: 'Lớp học' },
    staff
      ? { to: '/staff-clock', icon: 'camera', label: 'Chấm công', primary: true }
      : { to: '/course-study-plans', icon: 'calendar-week', label: 'Lịch học', primary: true },
    staff
      ? { to: '/staff-rota', icon: 'calendar-check', label: 'Lịch làm' }
      : { to: '/my-receipts', icon: 'receipt', label: 'Phiếu thu' },
  ];
  return (
    <nav className="hg-mobile-nav" aria-label="Điều hướng nhanh">
      {items.map(({ to, icon, label, primary }) => (
        <NavLink key={to} to={to} end={to === '/'} className={primary ? 'hg-mobile-nav-primary' : undefined}>
          <span className="hg-mobile-nav-icon"><i className={'bi bi-' + icon} aria-hidden="true" /></span>
          <span>{label}</span>
        </NavLink>
      ))}
      <button type="button" onClick={onMore} aria-expanded={open} aria-controls="hg-mobile-more">
        <span className="hg-mobile-nav-icon"><i className="bi bi-three-dots" aria-hidden="true" /></span>
        <span>Thêm</span>
      </button>
    </nav>
  );
}
