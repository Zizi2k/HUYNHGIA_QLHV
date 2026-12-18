import { DashboardClock } from '../components/common/TwilightClock';
import DashboardClassPrices from '../components/class/DashboardClassPrices';
import { useEffect, useMemo, useState } from 'react';
import { Spinner } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import { dashboardService, classService } from '../services';
import { BrandLogo, useBranding } from '../context/BrandingContext';
import { useAuth } from '../context/AuthContext';
import '../styles/dashboard-analytics.css';
import '../styles/dashboard-paper.css';

const roleName = { admin: 'Quản trị viên', teacher: 'Giáo viên', student: 'Học viên' };

function Panel({ title, subtitle, children, className = '' }) {
  return (
    <section className={`analytics-panel ${className}`}>
      <header className="analytics-panel-head">
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      </header>
      <div className="analytics-panel-body">{children}</div>
    </section>
  );
}

function ClassSizeChart({ classes, maximum }) {
  const points = classes.map((item, index) => ({
    x: classes.length === 1 ? 300 : 32 + index * 536 / (classes.length - 1),
    y: 144 - 118 * (Number(item.member_count) || 0) / maximum,
    item,
  }));
  const coordinates = points.map(({ x, y }) => `${x},${y}`).join(' ');
  return (
    <figure className="studio-class-chart">
      <svg viewBox="0 0 600 160" role="img" aria-label="Số thành viên từng lớp gần đây">
        {[26, 65, 105, 144].map((y) => <line key={y} x1="24" x2="576" y1={y} y2={y} className="studio-chart-grid" />)}
        <polygon points={`${points[0].x},144 ${coordinates} ${points.at(-1).x},144`} className="studio-chart-area" />
        <polyline points={coordinates} className="studio-chart-line" />
        {points.map(({ x, y, item }) => <g key={item.id}><title>{item.name} · {item.member_count ?? 0} thành viên</title>
          <circle cx={x} cy={y} r="5" className="studio-chart-point" />
          <text x={x} y={y - 9} textAnchor="middle">{item.member_count ?? 0}</text>
        </g>)}
      </svg>
      <figcaption style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
        {classes.map((item) => <Link key={item.id} to={`/classes/${item.id}`} title={item.name}>{item.name}</Link>)}
      </figcaption>
    </figure>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const studio = useBranding().systemAppearance.dashboard === 'studio';
  const [appearance, setAppearance] = useState('default');
  const paper = user?.role === 'admin' && appearance === 'paper';
  const [stats, setStats] = useState(null);
  const [allClasses,setAllClasses]=useState([]);
  const classes=useMemo(()=>allClasses.slice(0,8),[allClasses]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([dashboardService.getStats(), classService.getAll()])
      .then(([statsRes, classesRes]) => {
        setStats(statsRes.data || {});
        setAllClasses(classesRes.data || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const maxMembers = useMemo(() => Math.max(1, ...classes.map((item) => Number(item.member_count) || 0)), [classes]);
  const totalMembers = useMemo(() => classes.reduce((sum, item) => sum + (Number(item.member_count) || 0), 0), [classes]);
  const submitted = Number(stats?.submittedCount) || 0;
  const missing = Number(stats?.missingCount) || 0;
  const submissionTotal = submitted + missing;
  const submittedRate = submissionTotal ? Math.round((submitted / submissionTotal) * 100) : 0;

  if (loading) return <div className="analytics-loading"><Spinner animation="border" variant="primary" /></div>;

  return (
    <div className={`analytics-dashboard${paper ? ' dashboard-paper' : ''}`}>
      <section className="hg-mobile-context">
        <BrandLogo alt="" className="hg-mobile-context-logo" />
        <div><small>{roleName[user?.role] || 'Tài khoản Huỳnh Gia'}</small>
          <strong>Trung tâm Ngoại ngữ - Tin học Huỳnh Gia</strong>
        </div>
      </section>
      <header className="analytics-titlebar">
        <div>
          <span className="analytics-eyebrow">{paper ? 'Trung tâm Ngoại ngữ – Tin học Huỳnh Gia' : 'HUỲNH GIA • DASHBOARD'}</span>
          <h1><span className="hg-desktop-dashboard-title">{studio ? 'Tổng quan hệ thống' : 'Tổng quan hoạt động'}</span>
            <span className="hg-mobile-greeting">Xin chào, {user?.fullname}</span></h1>
          <p className="hg-desktop-dashboard-title">Xin chào <strong>{user?.fullname}</strong> · {roleName[user?.role] || user?.role}</p>
        </div>
        <div className="d-flex flex-wrap align-items-center gap-2">
          {user?.role === 'admin' && <select className="form-select form-select-sm w-auto"
            aria-label="Giao diện Tổng quan" value={appearance} onChange={event => setAppearance(event.target.value)}>
            <option value="default">Giao diện hiện tại</option>
            <option value="paper">Thử giao diện nền giấy</option>
          </select>}
          <Link to="/classes" className="analytics-primary-action"><i className="bi bi-grid" /> Xem lớp học</Link>
        </div>
      </header>

      <div className="analytics-overview">
        <div className="analytics-clock-row"><DashboardClock /></div>
        <Panel title="Mật độ lớp học" subtitle={paper ? 'Số thành viên theo lớp gần đây' : 'So sánh nhanh quy mô các lớp'}>
          {classes.length ? <div className="analytics-column-chart">
            {classes.slice(0, 7).map((cls) => {
              const count = Number(cls.member_count) || 0;
              return <div className="analytics-column-item" key={cls.id} title={`${cls.name}: ${count} thành viên`}>
                <span className="analytics-column-value">{count}</span>
                <div className="analytics-column"><i style={{ height: `${Math.max(8, (count / maxMembers) * 100)}%` }} /></div>
                <small>{cls.name}</small>
              </div>;
            })}
          </div> : <div className="analytics-empty">Chưa có dữ liệu lớp học.</div>}
        </Panel>
        <Panel title="Chỉ số nhanh" subtitle={paper ? undefined : "Tổng hợp dữ liệu hiện có"}>
          {paper ? (
          <dl className="dashboard-paper-metrics">
            <div><dt>Lớp học</dt><dd>{stats?.classCount ?? classes.length}</dd></div>
            <div><dt>Thành viên lớp gần đây</dt><dd>{totalMembers}</dd></div>
            <div><dt>Bài tập</dt><dd>{stats?.assignmentCount ?? 0}</dd></div>
            <div><dt>Bài kiểm tra</dt><dd>{stats?.quizCount ?? 0}</dd></div>
            {user?.role === 'student' && <div><dt>Điểm trung bình</dt><dd>{stats?.avgScore ?? '—'}</dd></div>}
          </dl>
          ) : (
          <div className="analytics-score-list">
            <div><span>Lớp học</span><strong>{stats?.classCount ?? classes.length}</strong></div>
            <div><span>Thành viên lớp gần đây</span><strong>{totalMembers}</strong></div>
            <div><span>Bài tập / Kiểm tra</span><strong>{stats?.assignmentCount ?? 0} / {stats?.quizCount ?? 0}</strong></div>
            {user?.role === 'student' && <div><span>Điểm trung bình</span><strong>{stats?.avgScore || '0'}</strong></div>}
          </div>
          )}
        </Panel>
      </div>

      <section className="hg-mobile-classes">
        <div className="hg-mobile-class-heading">
          <span className="hg-mobile-context-icon"><i className="bi bi-collection" aria-hidden="true" /></span>
          <div><h2>Lớp học gần đây</h2><small>{stats?.classCount ?? classes.length} lớp</small></div>
          <Link to="/classes">Xem tất cả</Link>
        </div>
        {classes.length ? <ul>{classes.slice(0, 3).map((item) => (
          <li key={item.id}><Link to={`/classes/${item.id}`}>{item.name}<i className="bi bi-chevron-right" aria-hidden="true" /></Link></li>
        ))}</ul> : <p className="mb-0 mt-2">Chưa có lớp học.</p>}
      </section>

      <DashboardClassPrices classes={allClasses} user={user} onChanged={async()=>{
        const [newClasses,newStats]=await Promise.all([classService.getAll(),dashboardService.getStats()]);
        setAllClasses(newClasses.data||[]);setStats(newStats.data||{});
      }}/>
      <div className="analytics-grid analytics-grid-top">
        <Panel title="Quy mô lớp học" subtitle="Số thành viên của các lớp gần đây" className="analytics-span-2">
          {classes.length === 0 ? <div className="analytics-empty">Chưa có dữ liệu lớp học.</div> : studio ? <ClassSizeChart classes={classes} maximum={maxMembers} /> : (
            <div className="analytics-bars">
              {classes.slice(0, 6).map((cls) => {
                const count = Number(cls.member_count) || 0;
                return <div className="analytics-bar-row" key={cls.id}>
                  <Link to={`/classes/${cls.id}`} title={cls.name}>{cls.name}</Link>
                  <div className="analytics-bar-track"><span style={{ width: `${Math.max(4, (count / maxMembers) * 100)}%` }} /></div>
                  <strong>{count}</strong>
                </div>;
              })}
            </div>
          )}
        </Panel>

        <Panel title="Cơ cấu nội dung" subtitle="Bài tập và bài kiểm tra">
          <div className="analytics-donut-wrap">
            <div className="analytics-donut" style={{ '--assignment': `${Math.round(((Number(stats?.assignmentCount) || 0) / Math.max(1, (Number(stats?.assignmentCount) || 0) + (Number(stats?.quizCount) || 0))) * 100)}%` }}>
              <div><strong>{(Number(stats?.assignmentCount) || 0) + (Number(stats?.quizCount) || 0)}</strong><span>Nội dung</span></div>
            </div>
            <div className="analytics-legend">
              <span><i className="legend-blue" /> Bài tập <strong>{stats?.assignmentCount ?? 0}</strong></span>
              <span><i className="legend-cyan" /> Kiểm tra <strong>{stats?.quizCount ?? 0}</strong></span>
            </div>
          </div>
        </Panel>
      </div>

      {user?.role === 'student' && (
          <Panel title="Tiến độ nộp bài" subtitle="Theo dữ liệu bài tập hiện tại">
            <div className="analytics-progress-summary"><strong>{submittedRate}%</strong><span>đã hoàn thành</span></div>
            <div className="analytics-progress"><span style={{ width: `${submittedRate}%` }} /></div>
            <div className="analytics-mini-stats"><span><b>{submitted}</b> Đã nộp</span><span><b>{missing}</b> Còn thiếu</span></div>
          </Panel>
      )}

      <Panel title="Lớp học gần đây" subtitle={paper ? undefined : "Truy cập nhanh các lớp thuộc phạm vi tài khoản"} className="analytics-table-panel">
        {classes.length === 0 ? <div className="analytics-empty">Chưa có lớp học nào.</div> : (
          <div className="table-responsive">
            <table className="analytics-table">
              <thead><tr><th>#</th><th>Tên lớp</th><th>Mô tả</th><th>Thành viên</th><th></th></tr></thead>
              <tbody>{classes.map((cls, index) => <tr key={cls.id}>
                <td>{String(index + 1).padStart(2, '0')}</td>
                <td><Link to={`/classes/${cls.id}`}>{cls.name}</Link></td>
                <td>{cls.description || '—'}</td>
                <td><span className="analytics-member"><i className="bi bi-people" /> {cls.member_count ?? 0}</span></td>
                <td><Link className="analytics-view" to={`/classes/${cls.id}`}>Xem <i className="bi bi-arrow-right" /></Link></td>
              </tr>)}</tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
