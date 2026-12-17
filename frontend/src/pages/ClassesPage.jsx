import { useEffect, useState, useCallback, useRef } from 'react';
import { Row, Col, Button, Modal, Form, Spinner, Alert, InputGroup, ButtonGroup } from 'react-bootstrap';
import { classService } from '../services';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/layout/PageHeader';
import FilterPanel from '../components/layout/FilterPanel';
import ClassTermFields, { classTermValue } from '../components/class/ClassTermFields';
import ClassBranchField from '../components/class/ClassBranchField';
import ClassTeacherField from '../components/class/ClassTeacherField';
import ClassCard, { ClassMediaTile } from '../components/class/ClassCard';
import { SUBJECT_OPTIONS } from '../components/tuition/tuitionConstants';
import { getUserScope, isSuperAdmin } from '../utils/adminScope';
import { getAvatarUrl } from '../utils/avatar';
import { LESSON_IMAGE_ACCEPT, isLessonImageAllowed } from '../utils/fileTypes';
import LoadingOverlay from '../components/common/LoadingOverlay';
import { useSoftLoading } from '../hooks/useSoftLoading';
import { preserveScrollDuring } from '../utils/scrollPreserve';

const emptyForm = { name: '', code: '', description: '', subject: '', management_type: 'center', class_kind:'main', class_term: null, class_fee:'', avatarFile: null, teacher_id: '', branch: '' };

const PREFIX_OPTIONS = [
  { value: '', label: 'Tất cả' },
  { value: 'HG', label: 'LHG (HG)' },
  { value: 'EG', label: 'EGC (EG)' },
];

export default function ClassesPage() {
  const { user } = useAuth();
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const { showInitialSpinner, showOverlay } = useSoftLoading(loading);
  const [search, setSearch] = useState('');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [prefixFilter, setPrefixFilter] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [debouncedTeacherSearch, setDebouncedTeacherSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const hasLoadedOnceRef = useRef(false);

  const isAdmin = user?.role === 'admin';
  const [manager,setManager]=useState(false);
  const canManage = isAdmin || manager;
  useEffect(()=>{
    if(user?.role!=='teacher')return;
    let active=true;
    classService.getManagementAccess().then(({data})=>{if(active)setManager(data.canManage);}).catch(()=>{});
    return()=>{active=false;};
  },[user?.id,user?.role]);
  const showSuperFilters = isSuperAdmin(user);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedTeacherSearch(teacherSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [teacherSearch]);

  const loadClasses = useCallback(() => {
    const run = async () => {
      setLoading(true);
      const params = {};
      if (debouncedSearch) params.search = debouncedSearch;
      if (showSuperFilters && debouncedTeacherSearch) params.teacher = debouncedTeacherSearch;
      if (showSuperFilters && prefixFilter) params.prefix = prefixFilter;
      try {
        const res = await classService.getAll(Object.keys(params).length ? params : {});
        setClasses(res.data);
        hasLoadedOnceRef.current = true;
      } finally {
        setLoading(false);
      }
    };

    if (hasLoadedOnceRef.current) {
      preserveScrollDuring(run);
    } else {
      run();
    }
  }, [debouncedSearch, debouncedTeacherSearch, prefixFilter, showSuperFilters]);

  useEffect(() => { loadClasses(); }, [loadClasses]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm({ ...emptyForm, branch: getUserScope(user) || prefixFilter });
    setAvatarPreview(null);
    setError('');
    setShowModal(true);
  };

  const openEditModal = (cls) => {
    setEditingId(cls.id);
    setForm({
      name: cls.name,
      code: cls.code || '',
      description: cls.description || '',
      subject: cls.subject || '',
      management_type: cls.management_type || 'center',
      branch: cls.branch || '',
      class_kind:cls.class_kind||'main',
      class_term:classTermValue(cls.class_term),
      class_fee:cls.class_fee??classTermValue(cls.class_term)?.fee??'',
      avatarFile: null,
    });
    setAvatarPreview(cls.avatar_url ? getAvatarUrl(cls.avatar_url) : null);
    setError('');
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setForm(emptyForm);
    setAvatarPreview(null);
    setError('');
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isLessonImageAllowed(file)) {
      setError('Chỉ chấp nhận ảnh JPG, PNG, GIF hoặc WEBP');
      return;
    }
    setError('');
    setForm({ ...form, avatarFile: file });
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await classService.update(editingId, {
          name: form.name,
          code: form.code,
          description: form.description,
          subject: form.subject,
          class_kind:form.class_kind,
          class_term:form.class_term,
          class_fee:form.class_fee,
          ...(showSuperFilters ? {
            management_type: form.management_type,
            branch: form.management_type === 'center' && form.branch ? form.branch : undefined,
          } : {}),
        });
        if (form.avatarFile) {
          const fd = new FormData();
          fd.append('avatar', form.avatarFile);
          await classService.uploadAvatar(editingId, fd);
        }
      } else {
        const res = await classService.create({
          name: form.name,
          teacher_id: form.teacher_id,
          branch: form.management_type === 'center' ? form.branch : undefined,
          code: form.code,
          description: form.description,
          subject: form.subject,
          class_kind:form.class_kind,
          class_term:form.class_term,
          class_fee:form.class_fee,
          ...(showSuperFilters ? { management_type: form.management_type } : {}),
        });
        if (form.avatarFile && res.data?.id) {
          const fd = new FormData();
          fd.append('avatar', form.avatarFile);
          await classService.uploadAvatar(res.data.id, fd);
        }
      }
      closeModal();
      loadClasses();
    } catch (err) {
      setError(err.response?.data?.message || 'Có lỗi xảy ra');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cls) => {
    if (!window.confirm(`Xóa lớp học "${cls.name}"? Lớp sẽ biến mất khỏi danh sách hoạt động. Lịch sử học phí, điểm danh và sổ công được giữ nguyên.`)) {
      return;
    }
    try {
      await classService.delete(cls.id);
      loadClasses();
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa lớp học');
    }
  };

  return (
    <div className="page-container module-page">
      <PageHeader
        icon="bi-collection"
        title="Lớp học"
        subtitle="Danh sách và quản lý các lớp học trên hệ thống."
        actions={
          canManage ? (
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <i className="bi bi-plus-lg me-1" />Tạo lớp học
            </Button>
          ) : null
        }
      />

      <FilterPanel>
        <Row className="g-3">
          <Col md={showSuperFilters ? 4 : 6} lg={showSuperFilters ? 4 : 5}>
            <InputGroup>
              <InputGroup.Text><i className="bi bi-search" /></InputGroup.Text>
              <Form.Control
                type="search"
                placeholder="Tìm theo tên, mã hoặc mô tả lớp..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <Button variant="outline-secondary" onClick={() => setSearch('')}>
                  <i className="bi bi-x-lg" />
                </Button>
              )}
            </InputGroup>
          </Col>
          {showSuperFilters && (
            <>
              <Col md={4} lg={3}>
                <InputGroup>
                  <InputGroup.Text><i className="bi bi-person-badge" /></InputGroup.Text>
                  <Form.Control
                    type="search"
                    placeholder="Tìm theo giáo viên đảm nhiệm..."
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                  />
                  {teacherSearch && (
                    <Button variant="outline-secondary" onClick={() => setTeacherSearch('')}>
                      <i className="bi bi-x-lg" />
                    </Button>
                  )}
                </InputGroup>
              </Col>
              <Col md={4} lg={5} className="d-flex align-items-center">
                <span className="text-muted small me-2 flex-shrink-0">Lọc nhánh:</span>
                <ButtonGroup size="sm" className="flex-wrap">
                  {PREFIX_OPTIONS.map((opt) => (
                    <Button
                      key={opt.value || 'all'}
                      variant={prefixFilter === opt.value ? 'primary' : 'outline-primary'}
                      onClick={() => setPrefixFilter(opt.value)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </ButtonGroup>
              </Col>
            </>
          )}
        </Row>
      </FilterPanel>

      <LoadingOverlay loading={showInitialSpinner} minHeight={320}>
        {classes.length === 0 && !loading ? (
          <Alert variant="light">
            {debouncedSearch || debouncedTeacherSearch || prefixFilter
              ? 'Không tìm thấy lớp nào khớp bộ lọc hiện tại.'
              : user?.role === 'teacher'
                ? 'Bạn chưa được admin phân công lớp học nào.'
                : 'Chưa có lớp học nào.'}
          </Alert>
        ) : (
          <LoadingOverlay loading={showOverlay}>
            <Row className="g-3">
              {classes.map((cls) => (
                <Col md={4} key={cls.id}>
                  <ClassCard
                    cls={cls}
                    canManage={canManage && (isAdmin || cls.management_type!=='external')}
                    onEdit={openEditModal}
                    onDelete={isAdmin ? handleDelete : undefined}
                    canTag={isAdmin||user?.role==='teacher'}
                    onTag={async (cls)=>{try{await classService.setKind(cls.id,cls.class_kind==='enrichment'?'main':'enrichment');loadClasses();}catch(e){alert(e.response?.data?.message||'Không thể cập nhật');}}}
                  />
                </Col>
              ))}
            </Row>
          </LoadingOverlay>
        )}
      </LoadingOverlay>

      <Modal show={showModal} onHide={closeModal} scrollable size="lg">
        <Modal.Header closeButton>
          <Modal.Title>{editingId ? 'Sửa lớp học' : 'Tạo lớp học mới'}</Modal.Title>
        </Modal.Header>
        <Form onSubmit={handleSubmit}>
          <Modal.Body>
            {error && <div className="alert alert-danger py-2">{error}</div>}
            {(!editingId || showSuperFilters) && form.management_type === 'center' && <ClassBranchField value={form.branch}
              scope={getUserScope(user)} disabled={saving} editing={!!editingId}
              onChange={branch => setForm(previous => ({ ...previous, branch, teacher_id: '' }))} />}
            {!editingId && showModal && <ClassTeacherField value={form.teacher_id} disabled={saving}
              branch={form.management_type === 'center' ? form.branch : undefined}
              onChange={teacher_id => setForm(previous => ({ ...previous, teacher_id }))} />}
            {showSuperFilters && <Form.Group className="mb-3" controlId="class-management-type">
              <Form.Label>Phân loại lớp</Form.Label>
              <Form.Select value={form.management_type} onChange={(e) => setForm({ ...form, management_type: e.target.value, teacher_id: '' })}>
                <option value="center">Lớp thuộc trung tâm</option>
                <option value="external">Lớp ngoài trung tâm</option>
              </Form.Select>
              <Form.Text>Lớp ngoài chỉ hiện với admin tối cao, giáo viên được phân công và học viên trong lớp. Học phí không gộp vào trung tâm.</Form.Text>
            </Form.Group>}
            <Form.Group className="mb-3"><Form.Label>Vai trò lớp</Form.Label><Form.Select value={form.class_kind} onChange={e=>setForm({...form,class_kind:e.target.value})}><option value="main">Lớp chính</option><option value="enrichment">Lớp tăng cường</option></Form.Select></Form.Group>
            {form.class_kind!=='enrichment'&&<Form.Group className="mb-3">
              <Form.Label>Học phí lớp (đ)</Form.Label>
              <Form.Control type="number" min="0" max="100000000" step="1" value={form.class_fee}
                onChange={event=>setForm({...form,class_fee:event.target.value})} />
              <Form.Text>Áp dụng cho học viên ghi danh mới và xuất hiện trên bảng giá Dashboard.</Form.Text>
            </Form.Group>}
            {showModal&&<ClassTermFields value={form.class_term} classFee={form.class_fee} free={form.class_kind==='enrichment'}
              onChange={class_term=>setForm(previous=>({...previous,class_term}))}/>}
            <Form.Group className="mb-3">
              <Form.Label>Tên lớp</Form.Label>
              <Form.Control
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Mã lớp học</Form.Label>
              <Form.Control
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="VD: HE2026-A1 (khớp mã trên khóa học quảng bá)"
              />
              <Form.Text className="text-muted">
                Nếu trùng mã khóa học quảng bá, học viên đã duyệt có thể Join và admin thêm HV đã duyệt vào lớp.
              </Form.Text>
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Môn học</Form.Label>
              <Form.Select
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                required
              >
                <option value="">-- Chọn môn học --</option>
                {SUBJECT_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </Form.Select>
              <Form.Text className="text-muted">
                Dùng để tự sinh mã học viên và liên kết học phí khi thêm học viên.
              </Form.Text>
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Ảnh đại diện lớp học</Form.Label>
              <div className="d-flex align-items-center gap-3">
                <ClassMediaTile
                  variant="class"
                  src={avatarPreview || undefined}
                  alt="Preview"
                  icon="mortarboard"
                  label="Lớp học"
                  className="class-card-preview-tile"
                />
                <Form.Control
                  type="file"
                  accept={LESSON_IMAGE_ACCEPT}
                  onChange={handleAvatarChange}
                />
              </div>
              <Form.Text className="text-muted">JPG, PNG, GIF hoặc WEBP — tối đa 3MB</Form.Text>
            </Form.Group>
            <Form.Group>
              <Form.Label>Mô tả</Form.Label>
              <Form.Control
                as="textarea"
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={closeModal}>Hủy</Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Đang lưu...' : editingId ? 'Cập nhật' : 'Tạo'}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </div>
  );
}
