import { useBranding } from '../context/BrandingContext';
import { useEffect, useMemo, useState } from 'react';
import {
  Tab, Row, Col, Form, Button, Spinner, Alert, Badge, Modal,
} from 'react-bootstrap';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/layout/PageHeader';
import ModuleTabs from '../components/layout/ModuleTabs';
import FilterPanel from '../components/layout/FilterPanel';
import ModuleSection from '../components/layout/ModuleSection';
import { StatCard, StatCardGrid } from '../components/layout/StatCard';
import api from '../services/api';
import { tuitionService, classService } from '../services';
import ArchivedTuitionProfiles from '../components/tuition/ArchivedTuitionProfiles';
import SessionBilling from '../components/tuition/SessionBilling';
import TuitionProfileTable from '../components/tuition/TuitionProfileTable';
import DiscountManager from '../components/tuition/DiscountManager';
import PaymentModal from '../components/tuition/PaymentModal';
import ProfileEditModal from '../components/tuition/ProfileEditModal';
import ImportTuitionModal from '../components/tuition/ImportTuitionModal';
import ImportPaymentsModal from '../components/tuition/ImportPaymentsModal';
import ReceiptListModal from '../components/tuition/ReceiptListModal';
import { openPaymentReceipt } from '../utils/tuitionReceipt';
import LoadingOverlay from '../components/common/LoadingOverlay';
import { useSoftLoading } from '../hooks/useSoftLoading';
import { preserveScrollDuring } from '../utils/scrollPreserve';
import {
  SUBJECT_OPTIONS, STATUS_LABELS, currentMonthValue, formatMoney, subjectLabel,
} from '../components/tuition/tuitionConstants';
import { CODE_PREFIX_OPTIONS } from '../components/students/studentConstants';
import { isScopedUser, lockedCodePrefix, scopeLabel } from '../utils/adminScope';

export default function TuitionPage() {
  const studio = useBranding().systemAppearance.dashboard === 'studio';
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('list');

  const [profiles, setProfiles] = useState([]);
  const [discounts, setDiscounts] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const { showInitialSpinner, showOverlay } = useSoftLoading(loading);

  const [subjectFilter, setSubjectFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [codePrefixFilter, setCodePrefixFilter] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [selected, setSelected] = useState(() => new Set());
  const [confirmIds, setConfirmIds] = useState([]);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  useEffect(() => setSelected(new Set()), [subjectFilter, classFilter, codePrefixFilter, search, statusFilter]);

  function toggleProfile(id) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else if (next.size < 200) next.add(id);
      return next;
    });
  }

  function confirmArchive(ids) {
    setArchiveError('');
    setConfirmIds(ids);
  }

  async function archiveSelected() {
    setArchiving(true);
    setArchiveError('');
    try {
      await tuitionService.archiveProfiles(confirmIds);
      setProfiles((previous) => previous.filter((item) => !confirmIds.includes(item.id)));
      setSelected(new Set());
      setConfirmIds([]);
      setReport(null);
      loadProfiles();
    } catch (error) {
      setArchiveError(error.response?.data?.message || 'Không thể xóa hồ sơ đã chọn.');
    } finally {
      setArchiving(false);
    }
  }

  const scopedPrefix = lockedCodePrefix(user);
  const scopeLocked = isScopedUser(user);

  const [showEdit, setShowEdit] = useState(false);
  const [showPay, setShowPay] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showImportPayments, setShowImportPayments] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [receiptProfile, setReceiptProfile] = useState(null);
  const [receiptPayments, setReceiptPayments] = useState([]);
  const [showReceipts, setShowReceipts] = useState(false);

  const [reportSubject, setReportSubject] = useState('english');
  const [reportMonth, setReportMonth] = useState(currentMonthValue());
  const [reportClassIds, setReportClassIds] = useState([]);
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [periodNote, setPeriodNote] = useState('');
  const [creatingPeriod, setCreatingPeriod] = useState(false);

  const loadProfiles = () => {
    const run = async () => {
      setLoading(true);
      const params = {};
      if (subjectFilter) params.subject = subjectFilter;
      if (classFilter) params.class_id = classFilter;
      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;
      if (codePrefixFilter) params.code_prefix = codePrefixFilter;
      else if (scopedPrefix) params.code_prefix = scopedPrefix;
      try {
        const res = await tuitionService.getProfiles(params);
        setProfiles(res.data);
      } finally {
        setLoading(false);
      }
    };

    if (profiles.length > 0) {
      preserveScrollDuring(run);
    } else {
      run();
    }
  };

  useEffect(() => {
    tuitionService.getDiscounts().then((res) => setDiscounts(res.data));
    classService.getAll().then((res) => setClasses(res.data));
  }, []);

  useEffect(() => {
    if (scopedPrefix) setCodePrefixFilter(scopedPrefix);
  }, [scopedPrefix]);

  useEffect(() => { loadProfiles(); }, [subjectFilter, classFilter, statusFilter, codePrefixFilter]);

  useEffect(() => {
    const timer = setTimeout(loadProfiles, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const reportClasses = useMemo(
    () => classes.filter((c) => !c.subject || c.subject === reportSubject),
    [classes, reportSubject]
  );

  const toggleReportClass = (classId) => {
    const id = String(classId);
    setReportClassIds((prev) => (
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    ));
  };

  const loadReport = () => {
    if (!reportSubject || !reportMonth) return;
    setReportLoading(true);
    tuitionService.getMonthlyReport(reportSubject, reportMonth, reportClassIds)
      .then((res) => setReport(res.data))
      .finally(() => setReportLoading(false));
  };

  useEffect(() => {
    setReportClassIds((prev) => prev.filter((id) => reportClasses.some((c) => String(c.id) === id)));
  }, [reportSubject, reportClasses]);

  useEffect(() => {
    if (activeTab === 'report') loadReport();
  }, [activeTab, reportSubject, reportMonth, reportClassIds]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const {data}=await api.get('/tuition/report/monthly/excel',{params:{subject:reportSubject,month:reportMonth,class_ids:reportClassIds.join(',')},responseType:'blob'});
      const url=URL.createObjectURL(data), link=document.createElement('a');
      link.href=url;link.download='hoc-phi-'+reportSubject+'-'+reportMonth+'.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch { alert('Không thể xuất Excel học phí'); }
    finally {setExporting(false);}
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const res = await tuitionService.exportMonthlyPdf(reportSubject, reportMonth, reportClassIds);
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `hoc-phi-${reportSubject}-${reportMonth}.pdf`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xuất PDF');
    } finally {
      setExporting(false);
    }
  };

  const handleCreatePeriod = async () => {
    setCreatingPeriod(true);
    try {
      await tuitionService.createPeriod({
        period_month: reportMonth,
        subject: reportSubject,
        title: `Báo cáo ${subjectLabel(reportSubject)} ${reportMonth}`,
        note: periodNote,
      });
      alert('Tạo kỳ báo cáo thành công');
      setPeriodNote('');
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể tạo kỳ báo cáo');
    } finally {
      setCreatingPeriod(false);
    }
  };

  const handleViewReceipts = (profile) => {
    setReceiptProfile(profile);
    setReceiptPayments(profile.payments || []);
    setShowReceipts(true);
  };

  const handleEditPayment = (payment) => {
    setSelectedProfile(receiptProfile);
    setEditingPayment(payment);
    setShowReceipts(false);
    setShowPay(true);
  };

  const handleDeletePayment = async (payment) => {
    if (!window.confirm(`Xóa phiếu thu #${String(payment.id).padStart(6, '0')}?`)) return;
    try {
      await tuitionService.deletePayment(payment.id);
      setReceiptPayments((prev) => {
        const next = prev.filter((p) => p.id !== payment.id);
        if (next.length === 0) setShowReceipts(false);
        return next;
      });
      loadProfiles();
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa phiếu thu');
    }
  };

  const handleViewReceipt = async (paymentId) => {
    try {
      await openPaymentReceipt(paymentId);
    } catch (err) {
      alert(err.message || 'Không thể mở phiếu thu');
    }
  };

  const tuitionStats = useMemo(() => {
    const totalStudents = profiles.length;
    const totalCollected = profiles.reduce(
      (sum, p) => sum + Number(p.tuition_paid || 0) + Number(p.book_paid || 0),
      0
    );
    const totalDiscount = profiles.reduce(
      (sum, p) => sum + Math.max(0, Number(p.base_fee || 0) - Number(p.fee_after_discount || 0)),
      0
    );
    const totalDue = profiles.reduce(
      (sum, p) => sum + Number(p.fee_after_discount || 0) + Number(p.book_fee || 0),
      0
    );
    const collectionRate = totalDue > 0
      ? `${((totalCollected / totalDue) * 100).toFixed(1)}%`
      : '—';

    return { totalStudents, totalCollected, totalDiscount, collectionRate };
  }, [profiles]);

  if (user?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="page-container module-page">
      <PageHeader
        icon="bi-cash-coin"
        title={studio ? 'Thu chi & học phí' : 'Quản lý học phí'}
        subtitle="Theo dõi học phí, mức giảm giá và báo cáo thu theo tháng."
      />

      <Link className={`btn ${studio ? 'btn-primary' : 'btn-outline-primary'} mb-3`} to="/tuition-receipts">Phiếu thu học phí</Link>
      {studio && <section className="module-stat-grid" aria-label="Tổng quan học phí">
        {[
          ['Hồ sơ học phí', tuitionStats.totalStudents, 'people'],
          ['Đã thu', formatMoney(tuitionStats.totalCollected) + ' đ', 'cash-coin'],
          ['Tổng giảm giá', formatMoney(tuitionStats.totalDiscount) + ' đ', 'tag'],
          ['Tỷ lệ đã thu', tuitionStats.collectionRate, 'pie-chart'],
        ].map(([label, value, icon]) => <article className="module-stat-card" key={label}>
          <span className="module-stat-icon tone-blue"><i className={`bi bi-${icon}`} /></span>
          <div><div className="module-stat-label">{label}</div><strong className="module-stat-value">{value}</strong></div>
        </article>)}
      </section>}
      <ModuleTabs
        activeKey={activeTab}
        onSelect={(k) => setActiveTab(k || 'list')}
        tabs={[
          { key: 'list', label: 'Danh sách học phí', icon: 'bi-list-ul' },
          { key: 'archived', label: 'Học viên đã xóa', icon: 'bi-archive' },
          { key: 'discounts', label: 'Mức giảm giá', icon: 'bi-percent' },
          { key: 'report', label: 'Báo cáo tháng', icon: 'bi-bar-chart-line' },
          { key: 'session-billing', label: 'Học phí theo buổi', icon: 'bi-calendar-check' },
        ]}
      >
        <Tab.Pane eventKey="list">
          <FilterPanel
            actions={(
              <>
                <Button variant="outline-primary" onClick={() => setShowImport(true)}>
                  <i className="bi bi-file-earmark-excel me-1" />Import hồ sơ
                </Button>
                <Button variant="outline-success" onClick={() => setShowImportPayments(true)}>
                  <i className="bi bi-cash-stack me-1" />Import thu tiền
                </Button>
                <Button variant="primary" onClick={() => { setSelectedProfile(null); setShowEdit(true); }}>
                  <i className="bi bi-plus-lg me-1" />Thêm hồ sơ
                </Button>
              </>
            )}
          >
            <Row className="g-2">
              <Col md={3} lg={2}>
                <Form.Select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)}>
                  <option value="">Tất cả môn</option>
                  {SUBJECT_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </Form.Select>
              </Col>
              <Col md={3} lg={2}>
                <Form.Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
                  <option value="">Tất cả lớp</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Form.Select>
              </Col>
              <Col md={3} lg={2}>
                <Form.Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">Tất cả TT</option>
                  {Object.entries(STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </Form.Select>
              </Col>
              <Col md={3} lg={2}>
                {scopeLocked ? (
                  <Form.Control
                    value={scopeLabel(scopedPrefix)}
                    readOnly
                    className="bg-light"
                    title="Phạm vi quản lý của tài khoản"
                  />
                ) : (
                  <Form.Select
                    value={codePrefixFilter}
                    onChange={(e) => setCodePrefixFilter(e.target.value)}
                    title="Lọc theo tiền tố mã học viên"
                  >
                    {CODE_PREFIX_OPTIONS.map((p) => (
                      <option key={p.value || 'all'} value={p.value}>{p.label}</option>
                    ))}
                  </Form.Select>
                )}
              </Col>
              <Col md={6} lg={4}>
                <Form.Control
                  type="search"
                  placeholder="Tìm mã HV, tên, SĐT..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </Col>
            </Row>
          </FilterPanel>

          {!studio && <StatCardGrid>
            <StatCard
              icon="people"
              tone="blue"
              label="Tổng số học sinh"
              value={tuitionStats.totalStudents}
              hint="Theo bộ lọc hiện tại"
            />
            <StatCard
              icon="wallet2"
              tone="green"
              label="Tổng thu học phí"
              value={`${formatMoney(tuitionStats.totalCollected)}đ`}
              hint="HP + sách đã đóng"
            />
            <StatCard
              icon="percent"
              tone="orange"
              label="Tổng giảm giá"
              value={`${formatMoney(tuitionStats.totalDiscount)}đ`}
              hint="Chênh lệch HP ban đầu"
            />
            <StatCard
              icon="graph-up-arrow"
              tone="purple"
              label="Tỉ lệ thu"
              value={tuitionStats.collectionRate}
              hint="So với tổng phí"
            />
          </StatCardGrid>}

          <div className="d-flex flex-wrap align-items-center gap-2 my-3">
            <Button variant="outline-danger" disabled={!selected.size || loading}
              onClick={() => confirmArchive([...selected].filter((id) => profiles.some((p) => p.id === id)))}>
              Xóa hồ sơ đã chọn ({selected.size})
            </Button>
            <small className="text-muted">Tối đa 200 hồ sơ mỗi lần.</small>
          </div>
          <Modal show={confirmIds.length > 0} onHide={() => { if (!archiving) setConfirmIds([]); }}>
            <Modal.Header closeButton={!archiving}><Modal.Title>Xác nhận xóa hồ sơ học phí</Modal.Title></Modal.Header>
            <Modal.Body>
              {archiveError && <Alert variant="danger">{archiveError}</Alert>}
              Chuyển {confirmIds.length} hồ sơ sang danh sách Học viên đã xóa để rà soát?
              Các hồ sơ và phiếu thu tương ứng sẽ rời khỏi số liệu học phí hiện tại. Tài khoản và lớp học của học viên vẫn được giữ.
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" disabled={archiving} onClick={() => setConfirmIds([])}>Hủy</Button>
              <Button variant="danger" disabled={archiving} onClick={archiveSelected}>{archiving ? 'Đang lưu…' : 'Xác nhận xóa'}</Button>
            </Modal.Footer>
          </Modal>
          <LoadingOverlay loading={showInitialSpinner} minHeight={320}>
            <LoadingOverlay loading={showOverlay}>
              <TuitionProfileTable
                profiles={profiles}
                onEdit={(p) => { setSelectedProfile(p); setShowEdit(true); }}
                onPay={(p) => { setSelectedProfile(p); setEditingPayment(null); setShowPay(true); }}
                selected={selected}
                onToggle={toggleProfile}
                onToggleAll={() => setSelected(profiles.slice(0, 200).every((p) => selected.has(p.id))
                  ? new Set() : new Set(profiles.slice(0, 200).map((p) => p.id)))}
                onDelete={(id) => confirmArchive([id])}
                onViewReceipts={handleViewReceipts}
              />
            </LoadingOverlay>
          </LoadingOverlay>
        </Tab.Pane>

          <Tab.Pane eventKey="archived">
            {activeTab === 'archived' && <ArchivedTuitionProfiles />}
          </Tab.Pane>
          <Tab.Pane eventKey="discounts">
            <DiscountManager />
          </Tab.Pane>

          <Tab.Pane eventKey="report">
            <FilterPanel title="Bộ lọc báo cáo">
              <Row className="g-3">
                <Col md={3}>
                  <Form.Group>
                    <Form.Label className="small fw-semibold">Môn học</Form.Label>
                    <Form.Select value={reportSubject} onChange={(e) => setReportSubject(e.target.value)}>
                      {SUBJECT_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </Form.Select>
                  </Form.Group>
                </Col>
                <Col md={3}>
                  <Form.Group>
                    <Form.Label className="small fw-semibold">Tháng</Form.Label>
                    <Form.Control type="month" value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} />
                  </Form.Group>
                </Col>
                <Col md={6} className="d-flex align-items-end gap-2 flex-wrap">
                  <Button variant="outline-primary" onClick={loadReport} disabled={reportLoading}>
                    {reportLoading ? 'Đang tải...' : 'Xem báo cáo'}
                  </Button>
                  <Button variant="outline-success" onClick={handleExportExcel} disabled={exporting}><i className="bi bi-file-earmark-excel me-1"/>Xuất Excel</Button>
                  <Button variant="success" onClick={handleExportPdf} disabled={exporting}>
                    {exporting ? 'Đang xuất...' : 'Xuất PDF'}
                  </Button>
                </Col>
              </Row>
            </FilterPanel>

            <Row className="g-3 mb-4">
              <Col md={8}>
                <Form.Group>
                  <div className="d-flex justify-content-between align-items-center mb-1">
                    <Form.Label className="mb-0">Lớp báo cáo</Form.Label>
                    <div className="d-flex gap-2">
                      <Button
                        variant="link"
                        size="sm"
                        className="p-0"
                        onClick={() => setReportClassIds(reportClasses.map((c) => String(c.id)))}
                      >
                        Chọn tất cả
                      </Button>
                      <Button
                        variant="link"
                        size="sm"
                        className="p-0 text-muted"
                        onClick={() => setReportClassIds([])}
                      >
                        Bỏ chọn
                      </Button>
                    </div>
                  </div>
                  <div className="border rounded p-2 bg-white report-class-picker">
                    {reportClasses.length === 0 ? (
                      <div className="text-muted small py-2">Không có lớp cho môn này</div>
                    ) : (
                      reportClasses.map((c) => (
                        <Form.Check
                          key={c.id}
                          type="checkbox"
                          id={`report-class-${c.id}`}
                          label={c.name}
                          checked={reportClassIds.includes(String(c.id))}
                          onChange={() => toggleReportClass(c.id)}
                          className="mb-1"
                        />
                      ))
                    )}
                  </div>
                  <Form.Text className="text-muted">
                    Không chọn lớp nào = báo cáo tất cả lớp của môn. Chọn một hoặc nhiều lớp để lọc.
                  </Form.Text>
                </Form.Group>
              </Col>
              <Col md={4}>
                <Form.Control
                  placeholder="Ghi chú kỳ báo cáo (tùy chọn)"
                  value={periodNote}
                  onChange={(e) => setPeriodNote(e.target.value)}
                />
                <Button
                  variant="outline-secondary"
                  className="mt-2"
                  onClick={handleCreatePeriod}
                  disabled={creatingPeriod}
                >
                  {creatingPeriod ? 'Đang tạo...' : 'Tạo kỳ báo cáo tháng'}
                </Button>
              </Col>
            </Row>

            {report && (
              <>
                <ModuleSection title="Tổng hợp" icon="bi-clipboard-data" className="mb-3">
                  <Alert variant="light" className="border mb-0">
                    <strong>{report.subject_label}</strong> — {report.month}
                    {report.class_labels?.length > 0 && (
                      <span className="ms-2 text-primary">
                        | Lớp: {report.class_labels.join(', ')}
                      </span>
                    )}
                    {(!report.class_labels || report.class_labels.length === 0) && (
                      <span className="ms-2 text-muted">| Tất cả lớp</span>
                    )}
                    <span className="ms-3">Tổng HV: {report.summary.total_students}</span>
                    <span className="ms-3">Đóng trong tháng: {report.summary.paid_in_month}</span>
                    <span className="ms-3">Còn nợ: {report.summary.still_in_debt}</span>
                    <span className="ms-3">Thu tháng: {formatMoney(report.summary.month_total)} đ</span>
                  </Alert>
                </ModuleSection>

                <ModuleSection title="Đã đóng trong tháng" icon="bi-check-circle" flush className="mb-3">
                  <div className="pro-table-wrap">
                    <table className="pro-table">
                      <thead>
                        <tr>
                          <th>Mã HV</th><th>Họ tên</th><th>Lớp</th><th>Khóa học</th><th>Ngày vào học</th><th>Ngày kết thúc</th>
                          <th className="text-end">Đóng tháng</th><th className="text-end">Còn nợ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.students.filter((s) => s.month_paid.total > 0).map((s) => (
                          <tr key={s.id}>
                            <td>{s.student_code}</td>
                            <td>{s.fullname}</td>
                            <td>{s.class_label || '—'}</td>
                            <td>{s.course_name || '—'}</td>
                            <td>{s.start_date?s.start_date.split('-').reverse().join('/'):'—'}</td>
                            <td>{s.end_date?s.end_date.split('-').reverse().join('/'):'—'}</td>
                            <td className="text-end text-success">{formatMoney(s.month_paid.total)}</td>
                            <td className="text-end">{formatMoney(s.total_debt)}</td>
                          </tr>
                        ))}
                        {report.students.filter((s) => s.month_paid.total > 0).length === 0 && (
                          <tr><td colSpan={8} className="text-center text-muted">Chưa có học viên đóng trong tháng</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </ModuleSection>

                <ModuleSection title="Còn công nợ" icon="bi-exclamation-triangle" flush>
                  <div className="pro-table-wrap">
                    <table className="pro-table">
                      <thead>
                        <tr>
                          <th>Mã HV</th><th>Họ tên</th><th>Lớp</th><th>Khóa học</th><th>Ngày vào học</th><th>Ngày kết thúc</th>
                          <th className="text-end">HP sau giảm</th><th className="text-end">Phí sách</th>
                          <th className="text-end">Còn nợ</th><th>TT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.students.filter((s) => s.total_debt > 0).map((s) => {
                          const st = STATUS_LABELS[s.status] || STATUS_LABELS.unpaid;
                          return (
                            <tr key={s.id}>
                              <td>{s.student_code}</td>
                              <td>{s.fullname}</td>
                              <td>{s.class_label || '—'}</td>
                            <td>{s.course_name || '—'}</td>
                            <td>{s.start_date?s.start_date.split('-').reverse().join('/'):'—'}</td>
                            <td>{s.end_date?s.end_date.split('-').reverse().join('/'):'—'}</td>
                              <td className="text-end">{formatMoney(s.fee_after_discount)}</td>
                              <td className="text-end">{formatMoney(s.book_fee)}</td>
                              <td className="text-end text-danger fw-semibold">{formatMoney(s.total_debt)}</td>
                              <td><Badge bg={st.bg}>{st.label}</Badge></td>
                            </tr>
                          );
                        })}
                        {report.students.filter((s) => s.total_debt > 0).length === 0 && (
                          <tr><td colSpan={10} className="text-center text-muted">Không còn công nợ</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </ModuleSection>
              </>
            )}
          </Tab.Pane>
        <Tab.Pane eventKey="session-billing">{activeTab==='session-billing'&&<SessionBilling/>}</Tab.Pane>
      </ModuleTabs>

      <ProfileEditModal
        show={showEdit}
        onHide={() => setShowEdit(false)}
        profile={selectedProfile}
        discounts={discounts}
        onSuccess={loadProfiles}
      />
      <PaymentModal
        show={showPay}
        onHide={() => { setShowPay(false); setEditingPayment(null); }}
        profile={selectedProfile}
        payment={editingPayment}
        onSuccess={loadProfiles}
      />
      <ImportTuitionModal
        show={showImport}
        onHide={() => setShowImport(false)}
        onSuccess={loadProfiles}
      />
      <ImportPaymentsModal
        show={showImportPayments}
        onHide={() => setShowImportPayments(false)}
        onSuccess={loadProfiles}
      />
      <ReceiptListModal
        show={showReceipts}
        onHide={() => setShowReceipts(false)}
        profileId={receiptProfile?.id}
        payments={receiptPayments}
        onViewReceipt={handleViewReceipt}
        onEditPayment={handleEditPayment}
        onDeletePayment={handleDeletePayment}
      />
    </div>
  );
}
