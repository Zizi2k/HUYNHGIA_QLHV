import { useState } from 'react';
import { Alert, Badge, Button, Form, Modal } from 'react-bootstrap';
import { API_BASE } from '../../config/apiBase';
import { lessonService } from '../../services';
import { getItemAttachments } from '../../utils/attachmentHelpers';
import { getLessonBadge, getLessonIcon, getLessonResourceUrl, isImageLesson } from '../../utils/fileTypes';
import AttachmentList from '../common/AttachmentList';
import './classLessonCards.css';

function LessonThumbnail({ url, icon }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="lesson-card-media" aria-hidden="true">
      {url && !failed
        ? <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
        : <i className={`bi ${icon}`} />}
    </div>
  );
}

export default function ClassLessonCards({ lessons, canManage, onShare, onDelete, onCoverChange }) {
  const [target, setTarget] = useState(null);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const openCover = (lesson) => {
    setFile(null);
    setError('');
    setTarget(lesson);
  };

  const saveCover = async (remove = false) => {
    setError('');
    if (!remove && (!file || file.size > 5 * 1024 * 1024)) {
      setError(file ? 'Ảnh bìa tối đa 5 MB.' : 'Vui lòng chọn ảnh bìa.');
      return;
    }
    setSaving(true);
    try {
      const data = new FormData();
      if (file) data.append('cover', file);
      const response = remove
        ? await lessonService.removeCover(target.id)
        : await lessonService.updateCover(target.id, data);
      onCoverChange(target.id, response.data.cover_url);
      setTarget(null);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể cập nhật ảnh bìa. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  if (!lessons.length) return <Alert variant="light">Chưa có bài giảng nào.</Alert>;

  return (
    <>
      <div className="lesson-card-grid">
        {lessons.map((lesson) => {
          const attachments = getItemAttachments(lesson);
          const primary = attachments[0] || lesson;
          const badge = getLessonBadge(primary);
          const cover = lesson.cover_url || (isImageLesson(primary) ? primary.file_url : '');
          const url = getLessonResourceUrl(cover, API_BASE);
          return (
            <article key={lesson.id} className="lesson-card">
              <LessonThumbnail key={url} url={url} icon={getLessonIcon(primary)} />
              <div className="lesson-card-body">
                <h3>{lesson.title}</h3>
                {lesson.description && <p className="small text-body-secondary mb-2">{lesson.description}</p>}
                {attachments.length > 1 && <Badge bg="secondary" className="me-1">{attachments.length} tài liệu</Badge>}
                {badge && <Badge bg={badge.variant}>{badge.text}</Badge>}
                {!attachments.length && <Badge bg="warning" text="dark">Chưa có tệp</Badge>}
                <AttachmentList item={lesson} apiBase={API_BASE} defaultExpanded={false} />
              </div>
              {canManage && (
                <div className="lesson-card-actions">
                  <Button type="button" variant="outline-primary" size="sm" onClick={() => openCover(lesson)}>
                    <i className="bi bi-image me-1" aria-hidden="true" />{lesson.cover_url ? 'Đổi ảnh bìa' : 'Thêm ảnh bìa'}
                  </Button>
                  <Button type="button" variant="outline-secondary" size="sm" title="Chia sẻ sang lớp khác"
                    aria-label={`Chia sẻ ${lesson.title}`} onClick={() => onShare({ id: lesson.id, title: lesson.title })}>
                    <i className="bi bi-share" aria-hidden="true" />
                  </Button>
                  <Button type="button" variant="outline-danger" size="sm" title="Xóa bài giảng"
                    aria-label={`Xóa ${lesson.title}`} onClick={() => onDelete(lesson.id)}>
                    <i className="bi bi-trash" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <Modal show={Boolean(target)} onHide={() => setTarget(null)} centered
        aria-labelledby="lesson-cover-title" backdrop={saving ? 'static' : true} keyboard={!saving}>
        <Form onSubmit={(event) => { event.preventDefault(); saveCover(); }}>
          <Modal.Header closeButton={!saving}>
            <Modal.Title id="lesson-cover-title">Ảnh bìa giáo trình</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {error && <Alert variant="danger">{error}</Alert>}
            <Form.Group controlId="lesson-cover-file">
              <Form.Label>{target?.title}</Form.Label>
              <Form.Control disabled={saving} type="file" accept=".jpg,.jpeg,.png,.gif,.webp"
                aria-describedby="lesson-cover-formats" onChange={(event) => setFile(event.target.files?.[0] || null)} />
              <Form.Text id="lesson-cover-formats">JPG, PNG, GIF hoặc WebP, tối đa 5 MB.</Form.Text>
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            {target?.cover_url && (
              <Button type="button" variant="outline-danger" className="me-auto" disabled={saving}
                onClick={() => saveCover(true)}>Gỡ ảnh bìa</Button>
            )}
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setTarget(null)}>Hủy</Button>
            <Button type="submit" disabled={saving || !file}>{saving ? 'Đang lưu…' : 'Lưu ảnh'}</Button>
          </Modal.Footer>
        </Form>
      </Modal>
    </>
  );
}
