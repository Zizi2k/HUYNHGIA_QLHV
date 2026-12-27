import { useEffect, useState } from 'react';
import {
  Button, Card, Modal, Form, Alert, Badge, Spinner, Table,
} from 'react-bootstrap';
import { assignmentService } from '../../services';
import { notifyDeleteResult } from '../../utils/deleteHelpers';
import { API_BASE } from '../../config/apiBase';
import {
  appendVisibilityFields, getContentVisibilityStatus, toDatetimeLocalValue,
} from '../../utils/contentVisibility';
import {
  emptyAttachmentDraft, attachmentDraftFromItem,
  appendAttachmentsToFormData, buildAttachmentJsonPayload,
  shouldUseMultipartForAttachments, getItemAttachments,
} from '../../utils/attachmentHelpers';
import StudentWorkSubmission from './StudentWorkSubmission';
import ShareContentModal from './ShareContentModal';
import StudentAccessModal from './StudentAccessModal';
import AttachmentManager from '../common/AttachmentManager';
import AttachmentList from '../common/AttachmentList';
import ContentAttachmentPreview from '../common/ContentAttachmentPreview';

const emptyForm = {
  title: '', description: '', deadline: '', group_id: '',
  visible_from: '', is_hidden: false,
  attachments: emptyAttachmentDraft(),
};

export default function ClassAssignmentsTab({
  classId, assignments, isTeacher, isStudent, onUpdated,
}) {
  const [showForm, setShowForm] = useState(false);
  const [showGrade, setShowGrade] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [submissions, setSubmissions] = useState([]);
  const [gradeAssignmentId, setGradeAssignmentId] = useState(null);
  const [gradeDrafts, setGradeDrafts] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [shareTarget, setShareTarget] = useState(null);
  const [accessTarget, setAccessTarget] = useState(null);
  const [groups, setGroups] = useState([]);
  const [openGroupId, setOpenGroupId] = useState(null);
  const [groupDraft, setGroupDraft] = useState(null);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    setGroups([]);
    setOpenGroupId(null);
    setGroupDraft(null);
    setGroupError('');
    assignmentService.getGroups(classId, request.signal).then(({ data }) => {
      if (!request.signal.aborted) setGroups(data);
    }).catch(() => { if (!request.signal.aborted) setGroupError('Không tải được nhóm bài tập.'); });
    return () => request.abort();
  }, [classId]);
  const known = new Set(groups.map((group) => String(group.id)));
  const groupOf = (item) => known.has(String(item.group_id)) ? String(item.group_id) : 'none';
  const sections = [...groups, { id: 'none', name: 'Chưa phân loại' }].map((group) => ({
    ...group, items: assignments.filter((item) => groupOf(item) === String(group.id)),
  }));
  const selectedGroup = groups.find((group) => String(group.id) === openGroupId);
  async function changeGroup(action, refreshAssignments = false) {
    setGroupBusy(true);
    setGroupError('');
    try {
      await action();
      if (refreshAssignments) await onUpdated();
    } catch (err) { setGroupError(err.response?.data?.message || 'Không thể cập nhật nhóm bài tập.'); }
    finally { setGroupBusy(false); }
  }

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm, group_id: selectedGroup ? String(selectedGroup.id) : '' });
    setError('');
    setShowForm(true);
  };

  const openEdit = (a) => {
    setEditingId(a.id);
    setForm({
      title: a.title,
      group_id: a.group_id == null ? '' : String(a.group_id),
      description: a.description || '',
      deadline: a.deadline ? a.deadline.slice(0, 16) : '',
      visible_from: toDatetimeLocalValue(a.visible_from),
      is_hidden: a.is_hidden === 1 || a.is_hidden === true,
      attachments: attachmentDraftFromItem(a),
    });
    setError('');
    setShowForm(true);
  };

  const openGrade = async (assignmentId) => {
    setError('');
    setGradeDrafts({});
    setGradeAssignmentId(assignmentId);
    try {
      const res = await assignmentService.getSubmissions(assignmentId);
      setSubmissions(res.data);
      setShowGrade(true);
    } catch {
      alert('Không thể tải danh sách bài nộp');
    }
  };

  const updateDraft = (submissionId, field, value) => {
    setGradeDrafts((prev) => ({
      ...prev,
      [submissionId]: { ...prev[submissionId], [field]: value },
    }));
  };

  const handleDeleteSubmission = async (submissionId, studentName) => {
    if (!window.confirm(`Xóa bài nộp của "${studentName}"? Học sinh có thể nộp lại.`)) return;
    setSaving(true);
    setError('');
    try {
      await assignmentService.deleteSubmission(submissionId);
      if (gradeAssignmentId) {
        const res = await assignmentService.getSubmissions(gradeAssignmentId);
        setSubmissions(res.data);
      }
      onUpdated();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể xóa bài nộp');
    } finally {
      setSaving(false);
    }
  };

  const handleGrade = async (submissionId) => {
    const draft = gradeDrafts[submissionId] || {};
    if (!draft.score) {
      setError('Vui lòng nhập điểm');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await assignmentService.grade(submissionId, {
        score: parseFloat(draft.score),
        feedback: draft.feedback || '',
      });
      if (gradeAssignmentId) {
        const res = await assignmentService.getSubmissions(gradeAssignmentId);
        setSubmissions(res.data);
      }
      onUpdated();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể chấm điểm');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const base = {
        title: form.title,
        description: form.description,
        deadline: form.deadline || null,
        group_id: form.group_id ? Number(form.group_id) : null,
      };
      appendVisibilityFields(base, form);

      const draft = form.attachments;
      const attachmentPayload = buildAttachmentJsonPayload(draft);

      if (shouldUseMultipartForAttachments(draft)) {
        const formData = new FormData();
        formData.append('title', form.title);
        formData.append('description', form.description || '');
        formData.append('deadline', form.deadline || '');
        formData.append('group_id', form.group_id);
        appendVisibilityFields(formData, form);
        appendAttachmentsToFormData(formData, draft);
        if (!editingId) formData.append('class_id', classId);
        if (editingId) {
          await assignmentService.update(editingId, formData);
        } else {
          await assignmentService.create(formData);
        }
      } else if (editingId) {
        await assignmentService.update(editingId, { ...base, ...attachmentPayload });
      } else {
        await assignmentService.create({
          ...base,
          ...attachmentPayload,
          class_id: parseInt(classId, 10),
        });
      }

      setShowForm(false);
      onUpdated();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu bài tập');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, title) => {
    if (!window.confirm(`Xóa bài tập "${title}"?`)) return;
    try {
      const res = await assignmentService.delete(id);
      if (!notifyDeleteResult(res)) onUpdated();
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa bài tập');
    }
  };

  const handleShare = async (targetClassIds) => {
    const res = await assignmentService.share(shareTarget.id, targetClassIds);
    alert(res.data?.message || 'Chia sẻ thành công');
    onUpdated();
  };

  const handleToggleHide = async (assignment) => {
    const hidden = Number(assignment.is_hidden) === 1 || assignment.is_hidden === true;
    try {
      await assignmentService.setVisibility(assignment.id, {
        is_hidden: !hidden,
      });
      onUpdated();
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể cập nhật trạng thái hiển thị');
    }
  };

  const renderVisibilityFields = () => (
    <>
      <Form.Group controlId="assignment-visible-from">
        <Form.Label>Thời điểm hiển thị cho học sinh</Form.Label>
        <Form.Control
          type="datetime-local"
          value={form.visible_from}
          onChange={(e) => setForm({ ...form, visible_from: e.target.value })}
        />
        <Form.Text className="text-muted">
          Để trống = hiển thị ngay (khi không bật ẩn). Học sinh chỉ thấy sau thời điểm này.
        </Form.Text>
      </Form.Group>
      <Form.Group className="hg-form-span">
        <Form.Check
          type="switch"
          id="assignment-hidden-switch"
          label="Ẩn bài tập với học sinh"
          checked={form.is_hidden}
          onChange={(e) => setForm({ ...form, is_hidden: e.target.checked })}
        />
      </Form.Group>
    </>
  );

  const handleSubmitWork = async (assignmentId, { files = [], links = [] }) => {
    if (!files.length && !links.length) return;
    setSubmittingId(assignmentId);
    try {
      if (files.length) {
        const formData = new FormData();
        formData.append('assignment_id', assignmentId);
        files.forEach((file) => formData.append('files', file));
        if (links.length) {
          formData.append('links', JSON.stringify(
            links.map((url) => ({ url, link_type: 'document' })),
          ));
        }
        await assignmentService.upload(formData);
      } else {
        await assignmentService.submitLink({
          assignment_id: assignmentId,
          links: links.map((url) => ({ url, link_type: 'document' })),
        });
      }
      onUpdated();
      alert('Nộp bài thành công!');
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể nộp bài');
      throw err;
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <>
      {isTeacher && (
        <Button className="mb-3" onClick={openCreate}>
          <i className="bi bi-plus-circle me-1" />
          Giao bài tập
        </Button>
      )}
      <div className="d-flex flex-wrap align-items-end gap-2 mb-3">
        <h3 className="h6 mb-0 me-auto align-self-center">Nhóm bài tập</h3>
        {isTeacher && <>
          <Button variant="outline-primary" disabled={groupBusy} onClick={() => { setGroupError(''); setGroupDraft({ name: '' }); }}>Tạo nhóm</Button>
          {selectedGroup && <>
            <Button variant="outline-secondary" disabled={groupBusy} onClick={() => { setGroupError(''); setGroupDraft(selectedGroup); }}>Đổi tên</Button>
            <Button variant="outline-danger" disabled={groupBusy} onClick={() => {
              if (!window.confirm('Xóa nhóm này? Bài tập và bài nộp vẫn giữ nguyên; các bài sẽ chuyển về Chưa phân loại.')) return;
              void changeGroup(async () => {
                await assignmentService.deleteGroup(classId, selectedGroup.id);
                setGroups((rows) => rows.filter((row) => row.id !== selectedGroup.id));
                setOpenGroupId(null);
              }, true);
            }}>Xóa nhóm</Button>
          </>}
        </>}
      </div>
      {groupError && !groupDraft && <Alert variant="danger">{groupError}</Alert>}

      {assignments.length === 0 && groups.length === 0 && <Alert variant="light">Chưa có bài tập nào.</Alert>}
      {sections.filter(section => section.items.length > 0 || (isTeacher && section.id !== 'none')).map(section => {
        const id = String(section.id);
        const expanded = openGroupId === id;
        const panelId = `assignment-group-${classId}-${id}`;
        return (
          <section key={id} className="mb-2">
            <Button type="button" variant={expanded ? 'primary' : 'outline-secondary'}
              className="w-100 d-flex align-items-center gap-2 text-start"
              aria-expanded={expanded} aria-controls={panelId}
              onClick={() => setOpenGroupId(expanded ? null : id)}>
              <i className={expanded ? 'bi bi-folder2-open' : 'bi bi-folder2'} aria-hidden="true" />
              <span className="flex-grow-1 text-break">{section.name}</span>
              <Badge bg={expanded ? 'light' : 'secondary'} text={expanded ? 'dark' : undefined}>{section.items.length}</Badge>
              <i className={expanded ? 'bi bi-chevron-up' : 'bi bi-chevron-down'} aria-hidden="true" />
            </Button>
            <div id={panelId} hidden={!expanded} className="pt-2">
              {expanded && <>
            {!section.items.length && <Alert variant="light">Nhóm này chưa có bài tập.</Alert>}
            {section.items.map((a) => {
          const visibility = getContentVisibilityStatus(a);
          return (
          <Card key={a.id} className="mb-3 border-0 shadow-sm">
            <Card.Body>
              <div className="d-flex justify-content-between align-items-start gap-3">
                <div className="flex-grow-1">
                  <h5 className="mb-1">{a.title}</h5>
                  {isTeacher && groups.length > 0 && <Form.Select size="sm" className="w-auto my-2"
                    aria-label={`Nhóm của bài tập ${a.title}`} disabled={groupBusy} value={groupOf(a)}
                    onChange={(e) => {
                      const next = e.target.value === 'none' ? null : Number(e.target.value);
                      void changeGroup(() => assignmentService.moveToGroup(a.id, next), true);
                    }}>
                    <option value="none">Chưa phân loại</option>
                    {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </Form.Select>}
                  {a.description && <p className="text-muted mb-2">{a.description}</p>}
                        <AttachmentList item={a} apiBase={API_BASE} defaultExpanded={false} />
                  {getItemAttachments(a).length > 1 && (
                    <Badge bg="secondary" className="mb-2">{getItemAttachments(a).length} tài liệu</Badge>
                  )}
                  <div className="d-flex flex-wrap gap-2 mt-2">
                    {isTeacher && (
                      <Badge bg={visibility.variant}>{visibility.label}</Badge>
                    )}
                    {a.deadline && (
                      <Badge bg="warning" text="dark">
                        Hạn nộp: {new Date(a.deadline).toLocaleString('vi-VN')}
                      </Badge>
                    )}
                    {isTeacher && (
                      <Badge bg="secondary">{a.submission_count || 0} bài nộp</Badge>
                    )}
                    {isTeacher && a.student_access_mode === 'selected' && (
                      <Badge bg="info">{a.allowed_student_count || 0} HS được làm</Badge>
                    )}
                    {isStudent && a.submission_id && (
                      <Badge bg="success">Đã nộp</Badge>
                    )}
                    {isStudent && a.score != null && (
                      <Badge bg="primary">Điểm: {a.score}/10</Badge>
                    )}
                  </div>
                  {isStudent && a.feedback && (
                    <Alert variant="info" className="mt-2 mb-0 py-2 small">
                      <strong>Nhận xét:</strong> {a.feedback}
                    </Alert>
                  )}
                </div>
                {isTeacher && (
                  <div className="d-flex gap-1 flex-shrink-0">
                    <Button
                      variant={a.is_hidden ? 'outline-success' : 'outline-warning'}
                      size="sm"
                      title={a.is_hidden ? 'Hiện cho học sinh' : 'Ẩn với học sinh'}
                      onClick={() => handleToggleHide(a)}
                    >
                      <i className={`bi bi-${a.is_hidden ? 'eye' : 'eye-slash'}`} />
                    </Button>
                    <Button variant="outline-success" size="sm" onClick={() => openGrade(a.id)}>
                      <i className="bi bi-check2-square" />
                    </Button>
                    <Button variant="outline-primary" size="sm" onClick={() => openEdit(a)}>
                      <i className="bi bi-pencil" />
                    </Button>
                    <Button
                      variant="outline-info"
                      size="sm"
                      title="Phân quyền học sinh"
                      onClick={() => setAccessTarget({ id: a.id, title: a.title })}
                    >
                      <i className="bi bi-people" />
                    </Button>
                    <Button
                      variant="outline-secondary"
                      size="sm"
                      title="Chia sẻ sang lớp khác"
                      onClick={() => setShareTarget({ id: a.id, title: a.title })}
                    >
                      <i className="bi bi-share" />
                    </Button>
                    <Button variant="outline-danger" size="sm" onClick={() => handleDelete(a.id, a.title)}>
                      <i className="bi bi-trash" />
                    </Button>
                  </div>
                )}
              </div>

              {isStudent && (
                <StudentWorkSubmission
                  itemId={a.id}
                  submitting={submittingId === a.id}
                  submissionAttachments={a.submission_attachments}
                  submissionUrl={a.submission_url}
                  submittedAt={a.submitted_at}
                  locked={a.score != null}
                  onSubmitWork={handleSubmitWork}
                />
              )}
            </Card.Body>
          </Card>
          );
        })}
              </>}
            </div>
          </section>
        );
      })}
      <Modal show={Boolean(groupDraft)} centered onHide={() => { if (!groupBusy) setGroupDraft(null); }}>
        <Form onSubmit={(e) => {
          e.preventDefault();
          if (groupBusy || !groupDraft?.name.trim()) return;
          void changeGroup(async () => {
            const { data } = await assignmentService.saveGroup(classId, groupDraft);
            setGroups((rows) => [...rows.filter((row) => row.id !== data.id), data].sort((a, b) => a.name.localeCompare(b.name, 'vi')));
            setOpenGroupId(String(data.id));
            setGroupDraft(null);
          });
        }}>
          <Modal.Header closeButton={!groupBusy}><Modal.Title>{groupDraft?.id ? 'Đổi tên nhóm' : 'Tạo nhóm bài tập'}</Modal.Title></Modal.Header>
          <Modal.Body>
            {groupError && <Alert variant="danger">{groupError}</Alert>}
            <Form.Group controlId="assignment-group-name"><Form.Label>Tên nhóm</Form.Label>
              <Form.Control required autoFocus maxLength={100} disabled={groupBusy} value={groupDraft?.name ?? ''}
                onChange={(e) => setGroupDraft((old) => ({ ...old, name: e.target.value }))} />
            </Form.Group>
          </Modal.Body>
          <Modal.Footer><Button type="submit" disabled={groupBusy}>{groupBusy ? 'Đang lưu…' : 'Lưu nhóm'}</Button></Modal.Footer>
        </Form>
      </Modal>

      <Modal
        show={showForm}
        onHide={() => setShowForm(false)}
        size="lg"
        centered
        scrollable
        dialogClassName="scrollable-form-modal"
      >
        <Modal.Header closeButton>
          <Modal.Title>{editingId ? 'Sửa bài tập' : 'Giao bài tập mới'}</Modal.Title>
        </Modal.Header>
        <Form id="assignment-form" onSubmit={handleSave}>
          <Modal.Body>
            {error && <Alert variant="danger" className="py-2">{error}</Alert>}
            <fieldset className="hg-form-section">
              <legend>Thông tin bài tập</legend>
              <div className="hg-form-grid">
                <Form.Group controlId="assignment-title">
                  <Form.Label>Tiêu đề</Form.Label>
                  <Form.Control value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })} required />
                </Form.Group>
                <Form.Group controlId="assignment-group">
                  <Form.Label>Nhóm bài tập</Form.Label>
                  <Form.Select value={form.group_id}
                    onChange={(e) => setForm({ ...form, group_id: e.target.value })}>
                    <option value="">Chưa phân loại</option>
                    {form.group_id && !known.has(form.group_id) && (
                      <option value={form.group_id}>Nhóm hiện tại</option>
                    )}
                    {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </Form.Select>
                  {groupError && <Form.Text>{groupError}</Form.Text>}
                </Form.Group>
                <Form.Group controlId="assignment-description" className="hg-form-span">
                  <Form.Label>Mô tả</Form.Label>
                  <Form.Control as="textarea" rows={3} value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </Form.Group>
              </div>
            </fieldset>
            <fieldset className="hg-form-section">
              <legend>Thời gian và hiển thị</legend>
              <div className="hg-form-grid">
                <Form.Group controlId="assignment-deadline">
                  <Form.Label>Hạn nộp</Form.Label>
                  <Form.Control type="datetime-local" value={form.deadline}
                    onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
                </Form.Group>
                {renderVisibilityFields()}
              </div>
            </fieldset>

            <AttachmentManager
              value={form.attachments}
              onChange={(attachments) => setForm({ ...form, attachments })}
              apiBase={API_BASE}
            />
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShowForm(false)}>Hủy</Button>
            <Button type="submit" variant="primary" form="assignment-form" disabled={saving}>
              {saving ? <><Spinner size="sm" className="me-2" />Đang lưu...</> : 'Lưu'}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <Modal show={showGrade} onHide={() => setShowGrade(false)} size="lg" scrollable dialogClassName="scrollable-form-modal">
        <Modal.Header closeButton>
          <Modal.Title>Chấm điểm bài tập</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {error && <Alert variant="danger" className="py-2">{error}</Alert>}
          {submissions.length === 0 ? (
            <Alert variant="light" className="mb-0">Chưa có học sinh nộp bài.</Alert>
          ) : (
            <Table responsive hover className="mb-0">
              <thead className="table-light">
                <tr>
                  <th>Học sinh</th>
                  <th>Bài nộp</th>
                  <th>Điểm</th>
                  <th>Nhận xét</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="fw-semibold">{s.fullname}</div>
                      <div className="text-muted small">{s.code}</div>
                    </td>
                    <td>
                      {(s.attachments?.length || s.file_url) ? (
                        <AttachmentList
                          item={{ attachments: s.attachments, file_url: s.file_url }}
                          apiBase={API_BASE}
                          compact
                        />
                      ) : '—'}
                    </td>
                    <td style={{ width: 90 }}>
                      {s.score != null ? (
                        <Badge bg="primary">{s.score}/10</Badge>
                      ) : (
                        <Form.Control
                          type="number"
                          min="0"
                          max="10"
                          step="0.5"
                          size="sm"
                          placeholder="0-10"
                          value={gradeDrafts[s.id]?.score ?? ''}
                          onChange={(e) => updateDraft(s.id, 'score', e.target.value)}
                        />
                      )}
                    </td>
                    <td>
                      {s.score != null ? (
                        <span className="small">{s.feedback || '—'}</span>
                      ) : (
                        <Form.Control
                          size="sm"
                          placeholder="Nhận xét..."
                          value={gradeDrafts[s.id]?.feedback ?? ''}
                          onChange={(e) => updateDraft(s.id, 'feedback', e.target.value)}
                        />
                      )}
                    </td>
                    <td>
                      <div className="d-flex gap-1 flex-nowrap">
                        {s.score == null && (
                          <Button
                            size="sm"
                            variant="success"
                            disabled={saving}
                            onClick={() => handleGrade(s.id)}
                          >
                            Chấm
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline-danger"
                          disabled={saving}
                          title="Xóa bài nộp"
                          onClick={() => handleDeleteSubmission(s.id, s.fullname)}
                        >
                          <i className="bi bi-trash" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Modal.Body>
      </Modal>

      <ShareContentModal
        show={!!shareTarget}
        onHide={() => setShareTarget(null)}
        contentType="assignment"
        contentTitle={shareTarget?.title}
        sourceClassId={classId}
        onShare={handleShare}
      />

      <StudentAccessModal
        show={!!accessTarget}
        onHide={() => setAccessTarget(null)}
        contentType="assignment"
        contentId={accessTarget?.id}
        contentTitle={accessTarget?.title}
        onSaved={onUpdated}
      />
    </>
  );
}
