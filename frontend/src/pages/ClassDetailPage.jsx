import { classDays, classTermValue } from '../components/class/ClassTermFields';
import { getAdminScope } from '../utils/adminScope';
import { lazy, Suspense, useEffect, useState, useMemo } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Tab, Card, Button, Form, Modal, Spinner, Badge, ListGroup, Alert,
} from 'react-bootstrap';
import {
  classService, lessonService, assignmentService, quizService, discussionService,
} from '../services';
import { useAuth } from '../context/AuthContext';
import {
  LESSON_IMAGE_ACCEPT,
  isLessonImageAllowed,
  getLessonIcon, getLessonResourceUrl, getLessonBadge, isImageLesson,
} from '../utils/fileTypes';
import {
  emptyAttachmentDraft, hasAttachmentDraftContent,
  appendAttachmentsToFormData, buildAttachmentJsonPayload,
  shouldUseMultipartForAttachments, getItemAttachments,
} from '../utils/attachmentHelpers';
import ClassMembersTab from '../components/class/ClassMembersTab';
import ClassAttendanceTab from '../components/class/ClassAttendanceTab';
import ClassTeachingPeriodsTab from '../components/class/ClassTeachingPeriodsTab';
import ClassAssignmentsTab from '../components/class/ClassAssignmentsTab';
import ClassQuizzesTab from '../components/class/ClassQuizzesTab';
import ClassOnlineTab from '../components/class/ClassOnlineTab';
import ClassDiscussionsTab from '../components/class/ClassDiscussionsTab';
import ClassGradeTools from '../components/class/ClassGradeTools';
import ShareContentModal from '../components/class/ShareContentModal';
import AttachmentManager from '../components/common/AttachmentManager';
import AttachmentList from '../components/common/AttachmentList';
import { notifyDeleteResult } from '../utils/deleteHelpers';
import { ClassMediaTile } from '../components/class/ClassCard';
import ModuleTabs from '../components/layout/ModuleTabs';
import { canActAsClassTeacher } from '../utils/roles';

import { API_BASE } from '../config/apiBase';
import LoadingOverlay from '../components/common/LoadingOverlay';
import { preserveScrollDuring } from '../utils/scrollPreserve';

const ClassLiveExercise = lazy(() => import('../components/class/ClassLiveExercise'));

export default function ClassDetailPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const [classData, setClassData] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [discussions, setDiscussions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState('lessons');
  const [showLessonModal, setShowLessonModal] = useState(false);
  const [lessonForm, setLessonForm] = useState({
    title: '', description: '', attachments: emptyAttachmentDraft(),
  });
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [accessError, setAccessError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [feeReminderStudent, setFeeReminderStudent] = useState(null);
  const [feeReminderNote, setFeeReminderNote] = useState('');
  const [feeReminderError, setFeeReminderError] = useState('');
  const [savingFeeReminder, setSavingFeeReminder] = useState(false);
  const [shareLessonTarget, setShareLessonTarget] = useState(null);

  const isAdmin = user?.role === 'admin';
  const isClassTeacher = canActAsClassTeacher(user, classData?.members);
  const canManageClass = isAdmin || isClassTeacher;
  const canSeeTeachingPeriods = (user?.role === 'teacher' && isClassTeacher)
    || (isAdmin && !['HG', 'EG'].includes(user?.admin_scope));
  const isStudent = user?.role === 'student';
  const classStudents = useMemo(
    () => classData?.members?.filter((member) => member.role === 'student') || [],
    [classData?.members],
  );
  const primaryTeacher = useMemo(() => {
    const staff = classData?.members?.filter((m) => m.role === 'teacher' || m.role === 'admin') || [];
    return staff.find((m) => m.avatar_url) || staff[0] || null;
  }, [classData?.members]);

  const handleClassAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isLessonImageAllowed(file)) {
      alert('Chỉ chấp nhận ảnh JPG, PNG, GIF hoặc WEBP');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      await classService.uploadAvatar(id, fd);
      await refreshData();
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể tải ảnh lớp');
    }
  };

  const fetchClassData = async () => {
    setAccessError('');
    setLoadError('');

    const classRes = await classService.getById(id);
    setClassData(classRes.data);

    const results = await Promise.allSettled([
      lessonService.getByClass(id),
      assignmentService.getAll(id),
      quizService.getAll(id),
      discussionService.getByClass(id),
    ]);

    const [lessonRes, assignRes, quizRes, discRes] = results;

    if (lessonRes.status === 'fulfilled') setLessons(lessonRes.value.data);
    else setLessons([]);

    if (assignRes.status === 'fulfilled') setAssignments(assignRes.value.data);
    else setAssignments([]);

    if (quizRes.status === 'fulfilled') setQuizzes(quizRes.value.data);
    else setQuizzes([]);

    if (discRes.status === 'fulfilled') setDiscussions(discRes.value.data);
    else setDiscussions([]);

    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length > 0) {
      console.error('Một số dữ liệu lớp học không tải được:', failed);
    }
  };

  const loadData = async () => {
    setLoading(true);
    setAccessError('');
    setLoadError('');

    try {
      await fetchClassData();
    } catch (err) {
      if (err.response?.status === 403) {
        setAccessError(err.response?.data?.message || 'Bạn không có quyền truy cập lớp học này');
      } else {
        setLoadError(err.response?.data?.message || 'Không thể tải thông tin lớp học. Vui lòng thử lại.');
      }
      setClassData(null);
    } finally {
      setLoading(false);
    }
  };

  const refreshData = async () => {
    setRefreshing(true);
    try {
      await preserveScrollDuring(fetchClassData);
    } catch (err) {
      console.error('Không thể cập nhật dữ liệu lớp:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const openFeeReminder = (student) => {
    setFeeReminderStudent(student);
    setFeeReminderNote(student.fee_renewal_note || '');
    setFeeReminderError('');
  };

  const saveFeeReminder = async (enabled) => {
    setSavingFeeReminder(true);
    setFeeReminderError('');
    try {
      await classService.setFeeRenewal(id, feeReminderStudent.id, {
        needs_fee_renewal: enabled,
        note: enabled ? feeReminderNote : '',
      });
      await refreshData();
      setFeeReminderStudent(null);
    } catch (err) {
      setFeeReminderError(err.response?.data?.message || 'Không thể lưu nhắc thu học phí.');
    } finally {
      setSavingFeeReminder(false);
    }
  };

  useEffect(() => {
    const tab = searchParams.get('tab') || (searchParams.get('user_id') ? 'members' : 'lessons');
    setActiveTab(tab);
    loadData();
  }, [id]);

  const selectClassTab = (key) => {
    const tab = key || 'lessons';
    setActiveTab(tab);
    if (tab === 'live-exercise' || searchParams.get('tab') === 'live-exercise') {
      const next = new URLSearchParams(searchParams);
      next.set('tab', tab);
      setSearchParams(next, { replace: true, preventScrollReset: true });
    }
  };

  const resetLessonForm = () => {
    setLessonForm({ title: '', description: '', attachments: emptyAttachmentDraft() });
    setUploadError('');
  };

  const handleUploadLesson = async (e) => {
    e.preventDefault();
    setUploadError('');

    if (!hasAttachmentDraftContent(lessonForm.attachments)) {
      setUploadError('Vui lòng chọn ít nhất một tệp tin hoặc thêm link');
      return;
    }

    setUploading(true);
    try {
      const draft = lessonForm.attachments;
      if (shouldUseMultipartForAttachments(draft)) {
        const formData = new FormData();
        formData.append('title', lessonForm.title);
        formData.append('description', lessonForm.description || '');
        appendAttachmentsToFormData(formData, draft);
        await lessonService.create(id, formData);
      } else {
        await lessonService.create(id, {
          title: lessonForm.title,
          description: lessonForm.description || '',
          ...buildAttachmentJsonPayload(draft),
        });
      }
      setShowLessonModal(false);
      resetLessonForm();
      refreshData();
    } catch (err) {
      setUploadError(err.response?.data?.message || 'Không thể đăng tài liệu');
    } finally {
      setUploading(false);
    }
  };

  const handlePasteImage = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          setUploadError('');
          setLessonForm((prev) => ({
            ...prev,
            attachments: {
              ...prev.attachments,
              newFiles: [...prev.attachments.newFiles, file],
            },
          }));
        }
        return;
      }
    }
  };

  const handleDeleteLesson = async (lessonId) => {
    if (!window.confirm('Xóa bài giảng này?')) return;
    try {
      const res = await lessonService.delete(lessonId);
      if (!notifyDeleteResult(res)) refreshData();
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa bài giảng');
    }
  };

  const handleShareLesson = async (targetClassIds) => {
    const res = await lessonService.share(shareLessonTarget.id, targetClassIds);
    alert(res.data?.message || 'Chia sẻ thành công');
    refreshData();
  };

  const getLessonFileUrl = (fileUrl) => getLessonResourceUrl(fileUrl, API_BASE);

  if (loading && !classData) {
    return (
      <div className="page-container module-page">
        <LoadingOverlay loading minHeight={420}>
          <div style={{ minHeight: 420 }} aria-hidden="true" />
        </LoadingOverlay>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="page-container py-5">
        <Alert variant="warning">{accessError}</Alert>
      </div>
    );
  }

  if (loadError || !classData) {
    return (
      <div className="page-container py-5">
        <Alert variant="danger">{loadError || 'Không thể tải thông tin lớp học.'}</Alert>
        <Button variant="primary" className="mt-3" onClick={loadData}>
          Thử lại
        </Button>
      </div>
    );
  }

  return (
    <div className="page-container module-page">
      <div className="class-detail-header mb-4">
        <div className="class-detail-header-text">
          <h2 className="mb-1 text-break">
            {classData.name}
            {refreshing && (
              <Spinner animation="border" size="sm" className="ms-2 align-middle" />
            )}
          </h2>
          <p className="text-muted mb-0 text-break">{classData.description}</p>
        </div>
        <div className="class-detail-header-visual-wrap">
          <div className="class-card-right class-detail-header-visual">
            <ClassMediaTile
              variant="class"
              src={classData.avatar_url}
              alt={classData.name}
              icon="mortarboard"
              label="Lớp học"
            />
            {primaryTeacher && (
              <ClassMediaTile
                variant="teacher"
                src={primaryTeacher.avatar_url}
                alt={primaryTeacher.fullname}
                initials={primaryTeacher.fullname?.charAt(0) || 'G'}
                icon="person-fill"
                label="Giáo viên"
              />
            )}
          </div>
          {canManageClass && (
            <>
              <input
                id="class-avatar-upload"
                type="file"
                accept={LESSON_IMAGE_ACCEPT}
                className="d-none"
                onChange={handleClassAvatarUpload}
              />
              <Button
                as="label"
                htmlFor="class-avatar-upload"
                variant="link"
                size="sm"
                className="class-detail-change-avatar"
              >
                Đổi ảnh lớp
              </Button>
            </>
          )}
        </div>
      </div>

      {classTermValue(classData?.class_term)?.weekly?.length>0&&<section className="card p-3 mb-3">
        <h2 className="h6">Lịch học hằng tuần</h2>
        <div className="d-flex flex-wrap gap-2">
          {classTermValue(classData.class_term).weekly.map(slot=><span className="badge text-bg-light border" key={slot.day}>
            {classDays[slot.day]} · {slot.shiftName} · {slot.start}–{slot.end}
          </span>)}
        </div>
      </section>}
      {canManageClass && (
        <ClassGradeTools classId={id} className={classData.name} />
      )}

      {activeTab !== 'live-exercise' && (
        <Suspense fallback={null}>
          <ClassLiveExercise key={id} classId={id} studentId={user?.id} active={false} onOpen={() => selectClassTab('live-exercise')} />
        </Suspense>
      )}
      <ModuleTabs
        activeKey={activeTab}
        onSelect={selectClassTab}
        tabs={[
          { key: 'lessons', label: 'Bài giảng', icon: 'bi-journal-text' },
          { key: 'assignments', label: 'Bài tập', icon: 'bi-clipboard-check' },
          { key: 'live-exercise', label: 'Bài tập trực tiếp', icon: 'bi-lightning-charge' },
          { key: 'quizzes', label: 'Bài kiểm tra', icon: 'bi-patch-question' },
          { key: 'discussions', label: 'Thảo luận', icon: 'bi-chat-dots' },
          { key: 'online', label: 'Lớp online', icon: 'bi-camera-video' },
          { key: 'members', label: 'Thành viên', icon: 'bi-people' },
          { key: 'attendance', label: 'Điểm danh', icon: 'bi-calendar-check' },
          ...(canSeeTeachingPeriods ? [{ key: 'teaching-periods', label: 'Chấm công theo tiết', icon: 'bi-clock-history' }] : []),
        ]}
      >
          <Tab.Pane eventKey="lessons">
            {canManageClass && (
              <Button className="mb-3" onClick={() => { resetLessonForm(); setShowLessonModal(true); }}>
                <i className="bi bi-upload me-1" />Đăng tài liệu
              </Button>
            )}
            {lessons.length === 0 ? (
              <Alert variant="light">Chưa có bài giảng nào.</Alert>
            ) : (
              <ListGroup>
                {lessons.map((lesson) => {
                  const attachments = getItemAttachments(lesson);
                  const primary = attachments[0];
                  const badge = primary ? getLessonBadge(primary) : getLessonBadge(lesson);
                  const resourceUrl = primary ? getLessonFileUrl(primary.file_url) : '';
                  const showThumb = primary && isImageLesson(primary);
                  return (
                  <ListGroup.Item key={lesson.id} className="d-flex justify-content-between align-items-center gap-3">
                    <div className="d-flex align-items-center gap-3">
                      {showThumb ? (
                        <img
                          src={resourceUrl}
                          alt={lesson.title}
                          className="rounded border"
                          style={{ width: 52, height: 52, objectFit: 'cover' }}
                          onError={(e) => { e.target.style.display = 'none'; }}
                        />
                      ) : (
                        <i className={`bi ${getLessonIcon(primary || lesson)} fs-3 text-primary`} />
                      )}
                      <div>
                        <strong>{lesson.title}</strong>
                        {lesson.description && (
                          <div className="text-muted small">{lesson.description}</div>
                        )}
                        {attachments.length > 1 && (
                          <Badge bg="secondary" className="mt-1">{attachments.length} tài liệu</Badge>
                        )}
                        {badge && (
                          <Badge bg={badge.variant} className="mt-1 ms-1">{badge.text}</Badge>
                        )}
                        {!attachments.length && (
                          <Badge bg="warning" text="dark" className="mt-1">
                            Chưa có tệp — vui lòng tải lên lại
                          </Badge>
                        )}
                        <AttachmentList item={lesson} apiBase={API_BASE} defaultExpanded={false} />
                      </div>
                    </div>
                    <div className="d-flex gap-2 flex-shrink-0">
                      {canManageClass && (
                        <>
                          <Button
                            variant="outline-secondary"
                            size="sm"
                            title="Chia sẻ sang lớp khác"
                            onClick={() => setShareLessonTarget({ id: lesson.id, title: lesson.title })}
                          >
                            <i className="bi bi-share" />
                          </Button>
                          <Button
                            variant="outline-danger"
                            size="sm"
                            onClick={() => handleDeleteLesson(lesson.id)}
                            title="Xóa bài giảng"
                          >
                            <i className="bi bi-trash" />
                          </Button>
                        </>
                      )}
                    </div>
                  </ListGroup.Item>
                  );
                })}
              </ListGroup>
            )}
          </Tab.Pane>

          <Tab.Pane eventKey="assignments">
            <ClassAssignmentsTab
              classId={id}
              assignments={assignments}
              isTeacher={canManageClass}
              isStudent={isStudent}
              onUpdated={refreshData}
            />
          </Tab.Pane>

          <Tab.Pane eventKey="quizzes">
            <ClassQuizzesTab
              classId={id}
              quizzes={quizzes}
              isTeacher={canManageClass}
              isStudent={isStudent}
              onUpdated={refreshData}
            />
          </Tab.Pane>

          <Tab.Pane eventKey="discussions">
            <ClassDiscussionsTab
              classId={id}
              discussions={discussions}
              canCreate
              isAdmin={isAdmin}
              onUpdated={refreshData}
            />
          </Tab.Pane>

          <Tab.Pane eventKey="live-exercise">
            <Suspense fallback={<p role="status">Đang tải phòng…</p>}>
              <ClassLiveExercise key={id} classId={id} studentId={user?.id} active />
            </Suspense>
          </Tab.Pane>

          <Tab.Pane eventKey="online">
            <ClassOnlineTab
              classId={id}
              className={classData?.name}
              canManageClass={canManageClass}
              user={user}
            />
          </Tab.Pane>

          <Tab.Pane eventKey="members">
            <ClassMembersTab
              classId={id}
              className={classData?.name}
              classCode={classData?.code}
              classKind={classData?.class_kind}
              classTerm={classTermValue(classData?.class_term)}
              classFee={classData?.class_fee}
              managementType={classData?.management_type}
              members={classData.members}
              isTeacher={canManageClass}
              isAdmin={isAdmin}
              isStudent={isStudent}
              onUpdated={refreshData}
              canIssueTuitionReceipt={classData.can_issue_tuition_receipt}
              isSuperAdmin={isAdmin && !getAdminScope(user)}
              onMarkFeeRenewal={openFeeReminder}
            />
          </Tab.Pane>

          {canSeeTeachingPeriods && <Tab.Pane eventKey="teaching-periods">
            <ClassTeachingPeriodsTab key={id} classId={id} />
          </Tab.Pane>}
          <Tab.Pane eventKey="attendance">
            <ClassAttendanceTab
              classId={id}
              students={classStudents}
              isTeacher={canManageClass}
              isStudent={isStudent}
              currentUserId={user?.id}
              onMarkFeeRenewal={openFeeReminder}
            />
          </Tab.Pane>
      </ModuleTabs>

      <Modal show={Boolean(feeReminderStudent)} onHide={savingFeeReminder ? undefined : () => setFeeReminderStudent(null)}
        aria-labelledby="fee-reminder-title">
        <Modal.Header closeButton={!savingFeeReminder}>
          <Modal.Title id="fee-reminder-title">Nhắc nợ học phí</Modal.Title>
        </Modal.Header>
        <Form onSubmit={(event) => { event.preventDefault(); void saveFeeReminder(true); }}>
          <Modal.Body>
            {feeReminderError && <Alert variant="danger">{feeReminderError}</Alert>}
            <p><strong>{feeReminderStudent?.fullname}</strong></p>
            <Form.Group controlId="fee-reminder-note">
              <Form.Label>Ghi chú</Form.Label>
              <Form.Control as="textarea" rows={3} maxLength={500} value={feeReminderNote}
                disabled={savingFeeReminder} onChange={(event) => setFeeReminderNote(event.target.value)}
                placeholder="Ví dụ: Học hết tháng 11, hẹn thu vào buổi học sau" />
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            {feeReminderStudent?.needs_fee_renewal && (
              <Button variant="outline-danger" type="button" disabled={savingFeeReminder} onClick={() => saveFeeReminder(false)}>
                Bỏ đánh dấu
              </Button>
            )}
            <Button type="submit" disabled={savingFeeReminder}>Lưu nhắc nợ</Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <Modal show={showLessonModal} onHide={() => setShowLessonModal(false)} size="lg">
        <Modal.Header closeButton><Modal.Title>Đăng tài liệu</Modal.Title></Modal.Header>
        <Form onSubmit={handleUploadLesson} onPaste={handlePasteImage}>
          <Modal.Body>
            {uploadError && <Alert variant="danger" className="py-2">{uploadError}</Alert>}
            <Form.Group className="mb-3">
              <Form.Label>Tiêu đề</Form.Label>
              <Form.Control
                value={lessonForm.title}
                onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                required
              />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Mô tả</Form.Label>
              <Form.Control
                as="textarea"
                rows={2}
                value={lessonForm.description}
                onChange={(e) => setLessonForm({ ...lessonForm, description: e.target.value })}
              />
            </Form.Group>

            <Form.Text className="text-muted d-block mb-2">
              Có thể đính kèm nhiều tệp (bao gồm HTML) và link trong cùng một bài giảng. Dán ảnh bằng <strong>Ctrl+V</strong>.
            </Form.Text>
            <AttachmentManager
              value={lessonForm.attachments}
              allowHtml
              onChange={(attachments) => setLessonForm({ ...lessonForm, attachments })}
              apiBase={API_BASE}
              required
            />

          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShowLessonModal(false)}>Hủy</Button>
            <Button type="submit" variant="primary" disabled={uploading}>
              {uploading ? 'Đang lưu...' : 'Đăng tài liệu'}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <ShareContentModal
        show={!!shareLessonTarget}
        onHide={() => setShareLessonTarget(null)}
        contentType="lesson"
        contentTitle={shareLessonTarget?.title}
        sourceClassId={Number(id)}
        onShare={handleShareLesson}
      />
    </div>
  );
}
