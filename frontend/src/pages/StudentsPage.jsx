import { useBranding } from '../context/BrandingContext';
import { useEffect, useState } from 'react';
import {
  Row, Col, Form, Button, Spinner, Badge, Alert, Modal,
} from 'react-bootstrap';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/layout/PageHeader';
import FilterPanel from '../components/layout/FilterPanel';
import { StatCard, StatCardGrid } from '../components/layout/StatCard';
import { studentService, classService } from '../services';
import EnrollmentOverviewTable from '../components/students/EnrollmentOverviewTable';
import AddEnrollmentModal from '../components/students/AddEnrollmentModal';
import TransferClassModal from '../components/students/TransferClassModal';
import CourseManager from '../components/students/CourseManager';
import {
  SUBJECT_OPTIONS, ENROLLMENT_STATUS_LABELS, CODE_PREFIX_OPTIONS, subjectLabel,
} from '../components/students/studentConstants';
import { isScopedUser, lockedCodePrefix, scopeLabel } from '../utils/adminScope';
import LoadingOverlay from '../components/common/LoadingOverlay';
import { useSoftLoading } from '../hooks/useSoftLoading';
import { preserveScrollDuring } from '../utils/scrollPreserve';

const emptySummary = { total: 0, active: 0, expiring: 0, expired: 0 };

export default function StudentsPage() {
  const { user } = useAuth();
  const studio = useBranding().systemAppearance.dashboard === 'studio';
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState([]);
  const [summary, setSummary] = useState(emptySummary);
  const [classes, setClasses] = useState([]);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const { showInitialSpinner, showOverlay } = useSoftLoading(loading);

  const [subjectFilter, setSubjectFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [enrollmentFilter, setEnrollmentFilter] = useState('');
  const [codePrefixFilter, setCodePrefixFilter] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => setPage(1), [subjectFilter, classFilter, enrollmentFilter, codePrefixFilter, search]);
  const pages = Math.max(1, Math.ceil(students.length / 10));
  const currentPage = Math.min(page, pages);
  const offset = (currentPage - 1) * 10;

  const [showExport, setShowExport] = useState(false);
  const [exportBranch, setExportBranch] = useState('all');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [showCourses, setShowCourses] = useState(false);
  const [editStudent, setEditStudent] = useState(null);
  const [transferStudent, setTransferStudent] = useState(null);

  const scopedPrefix = lockedCodePrefix(user);
  const scopeLocked = isScopedUser(user);

  const loadMeta = () => {
    classService.getAll().then((res) => setClasses(res.data));
    studentService.getCourses({ active_only: '1' }).then((res) => setCourses(res.data));
  };

  const loadOverview = () => {
    const run = async () => {
      setLoading(true);
      const params = {};
      if (subjectFilter) params.subject = subjectFilter;
      if (classFilter) params.class_id = classFilter;
      if (enrollmentFilter) params.enrollment_status = enrollmentFilter;
      if (search.trim()) params.search = search.trim();
      if (codePrefixFilter) params.code_prefix = codePrefixFilter;
      else if (scopedPrefix) params.code_prefix = scopedPrefix;

      try {
        const res = await studentService.getOverview(params);
        setStudents(res.data.students);
        setSummary(res.data.summary || emptySummary);
      } catch {
        setStudents([]);
        setSummary(emptySummary);
      } finally {
        setLoading(false);
      }
    };

    if (students.length > 0) {
      preserveScrollDuring(run);
    } else {
      run();
    }
  };

  useEffect(() => {
    if (scopedPrefix) setCodePrefixFilter(scopedPrefix);
  }, [scopedPrefix]);

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadOverview();
  }, [subjectFilter, classFilter, enrollmentFilter, codePrefixFilter]);

  useEffect(() => {
    const timer = setTimeout(loadOverview, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const handleCenterExport = async () => {
    setExporting(true);
    setExportError('');
    try {
      const branch = scopedPrefix || exportBranch;
      const { data } = await studentService.exportCenterExcel(branch);
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `du-lieu-${branch === 'all' ? 'toan-trung-tam' : branch.toLowerCase()}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setShowExport(false);
    } catch {
      setExportError('Không thể xuất Excel. Vui lòng thử lại.');
    } finally {
      setExporting(false);
    }
  };

  const handleTransfer = (student) => {
    setTransferStudent(student);
  };

  const handleOpenAdd = () => {
    setEditStudent(null);
    setShowAdd(true);
  };

  const handleEdit = (student) => {
    setEditStudent(student);
    setShowAdd(true);
  };

  const subjectCounts = SUBJECT_OPTIONS.map((s) => ({
    ...s,
    count: students.filter((st) => st.subject === s.value).length,
  }));

  const prefixCounts = CODE_PREFIX_OPTIONS.filter((p) => p.value).map((p) => ({
    ...p,
    count: students.filter((st) => st.student_code?.toUpperCase().startsWith(p.value)).length,
  }));

  if (user?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="page-container module-page">
      <PageHeader
        icon="bi-people"
        title={studio ? 'Danh sách học viên' : 'Quản lý học viên'}
        subtitle="Tổng quan học viên theo môn, khóa học, lớp và học phí."
        actions={(
          <div className="d-flex gap-2 flex-wrap">
            <Button variant="outline-success" size="sm" onClick={() => { setExportError(''); setShowExport(true); }} disabled={exporting}>
              <i className="bi bi-file-earmark-excel me-1" aria-hidden="true" />
              {exporting ? 'Đang xuất Excel…' : scopeLocked ? 'Xuất Excel chi nhánh' : 'Xuất Excel toàn trung tâm'}
            </Button>
            <Button variant="outline-primary" size="sm" onClick={() => setShowCourses(true)}>
              <i className="bi bi-journal-bookmark me-1" />
              Khóa học
            </Button>
            <Button variant="primary" size="sm" onClick={handleOpenAdd}>
              <i className="bi bi-person-plus me-1" />
              Thêm học viên
            </Button>
          </div>
        )}
      />
      <Modal show={showExport} onHide={() => setShowExport(false)} centered
        backdrop={exporting ? 'static' : true} keyboard={!exporting} aria-labelledby="student-export-title">
        <Form onSubmit={(event) => { event.preventDefault(); handleCenterExport(); }}>
          <Modal.Header closeButton={!exporting}>
            <Modal.Title id="student-export-title">Xuất Excel hồ sơ học viên</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {exportError && <Alert variant="danger">{exportError}</Alert>}
            <Form.Group controlId="student-export-branch">
              <Form.Label>Chi nhánh</Form.Label>
              <Form.Select value={scopedPrefix || exportBranch} disabled={scopeLocked || exporting}
                onChange={(event) => setExportBranch(event.target.value)}>
                <option value="all">Cả hai chi nhánh (HG và EG)</option>
                <option value="HG">LHG (HG)</option>
                <option value="EG">EGC (EG)</option>
              </Form.Select>
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button type="button" variant="secondary" disabled={exporting} onClick={() => setShowExport(false)}>Hủy</Button>
            <Button type="submit" variant="success" disabled={exporting}>
              {exporting ? 'Đang xuất…' : 'Tải file Excel'}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <StatCardGrid>
        <StatCard icon="people" tone="blue" label="Tổng học viên" value={summary.total} />
        <StatCard icon="person-check" tone="green" label="Đang học" value={summary.active} />
        <StatCard icon="hourglass-split" tone="orange" label="Sắp kết thúc" value={summary.expiring} />
        <StatCard icon="person-x" tone="red" label="Đã kết thúc" value={summary.expired} />
      </StatCardGrid>

      <div className="module-chip-row">
        {subjectCounts.map((s) => (
          <button
            key={s.value}
            type="button"
            className={`module-chip${subjectFilter === s.value ? ' active' : ''}`}
            onClick={() => setSubjectFilter(subjectFilter === s.value ? '' : s.value)}
          >
            {s.label}: {s.count}
          </button>
        ))}
      </div>

      {!scopeLocked && (
        <div className="module-chip-row">
          {prefixCounts.map((p) => (
            <button
              key={p.value}
              type="button"
              className={`module-chip${codePrefixFilter === p.value ? ' active' : ''}`}
              onClick={() => setCodePrefixFilter(codePrefixFilter === p.value ? '' : p.value)}
            >
              {p.label}: {p.count}
            </button>
          ))}
        </div>
      )}

      <FilterPanel>
        <Row className="g-2">
          <Col md={2}>
            {scopeLocked ? (
              <Form.Control value={scopeLabel(scopedPrefix)} readOnly className="bg-light" />
            ) : (
              <Form.Select value={codePrefixFilter} onChange={(e) => setCodePrefixFilter(e.target.value)}>
                {CODE_PREFIX_OPTIONS.map((p) => (
                  <option key={p.value || 'all'} value={p.value}>{p.label}</option>
                ))}
              </Form.Select>
            )}
          </Col>
          <Col md={2}>
            <Form.Select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)}>
              <option value="">Tất cả môn</option>
              {SUBJECT_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </Form.Select>
          </Col>
          <Col md={2}>
            <Form.Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
              <option value="">Tất cả lớp</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Form.Select>
          </Col>
          <Col md={2}>
            <Form.Select value={enrollmentFilter} onChange={(e) => setEnrollmentFilter(e.target.value)}>
              <option value="">Tất cả TT khóa</option>
              {Object.entries(ENROLLMENT_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </Form.Select>
          </Col>
          <Col md={3}>
            <Form.Control
              type="search"
              placeholder="Tìm mã HV, tên, SĐT..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </Col>
          <Col md={1} className="d-flex align-items-center">
            <small className="text-muted">
              {students.length} HV
            </small>
          </Col>
        </Row>
      </FilterPanel>

      <LoadingOverlay loading={showInitialSpinner} minHeight={320}>
        <LoadingOverlay loading={showOverlay}>
          <EnrollmentOverviewTable
            students={studio ? students.slice(offset, offset + 10) : students}
            rowOffset={studio ? offset : 0}
            totalCount={students.length}
            onEdit={handleEdit}
            onReservation={async student=>{
              const action=student.reservation?'resume':'pause';
              const message=student.reservation?
                `Cho ${student.fullname} học lại với ${student.reservation.remaining_days} ngày còn lại?`:
                `Bảo lưu học phí và số ngày còn lại của ${student.fullname}?`;
              if(!window.confirm(message))return;
              try{await studentService.changeReservation(student.id,action);loadOverview();}
              catch(error){window.alert(error.response?.data?.message||'Không thể cập nhật bảo lưu.');}
            }}
            onTransfer={handleTransfer}
          />
          {studio && students.length > 0 && <nav className="studio-pagination" aria-label="Phân trang học viên">
            <span>Hiển thị {offset + 1}–{Math.min(offset + 10, students.length)} / {students.length} học viên</span>
            <div className="d-flex align-items-center gap-2">
              <Button size="sm" variant="outline-secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Trước</Button>
              <span>Trang {currentPage}/{pages}</span>
              <Button size="sm" variant="outline-secondary" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Sau</Button>
            </div>
          </nav>}
        </LoadingOverlay>
      </LoadingOverlay>

      <AddEnrollmentModal
        show={showAdd}
        onHide={() => { setShowAdd(false); setEditStudent(null); }}
        onSuccess={() => { loadOverview(); loadMeta(); }}
        classes={classes}
        courses={courses}
        editStudent={editStudent}
      />

      <TransferClassModal
        show={!!transferStudent}
        onHide={() => setTransferStudent(null)}
        student={transferStudent}
        classes={classes}
        courses={courses}
        onSuccess={loadOverview}
      />

      <CourseManager
        show={showCourses}
        onHide={() => setShowCourses(false)}
        onChanged={loadMeta}
      />
    </div>
  );
}
