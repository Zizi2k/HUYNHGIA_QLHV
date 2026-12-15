import {classTermValue} from './ClassTermFields';
import { Link } from 'react-router-dom';
import { Button } from 'react-bootstrap';
import { getAvatarUrl, getInitials } from '../../utils/avatar';
import ShrinkFitText from '../common/ShrinkFitText';

export function ClassMediaTile({
  variant, src, alt, initials, label, icon, className = '',
}) {
  const resolved = src ? getAvatarUrl(src) : null;
  const isClass = variant === 'class';

  return (
    <div className={`class-card-media class-card-media--${variant} ${className}`.trim()}>
      <div className={`class-card-media-body ${isClass ? 'class-card-media-body--rect' : 'class-card-media-body--round'}`}>
        {resolved ? (
          <img src={resolved} alt={alt} className="class-card-media-img" />
        ) : (
          <div className="class-card-media-fallback">
            {initials || <i className={`bi bi-${icon}`} />}
          </div>
        )}
      </div>
      <div className="class-card-media-footer">
        <i className={`bi bi-${icon}`} />
        <span>{label}</span>
      </div>
    </div>
  );
}

export default function ClassCard({ cls, canManage, onEdit, onDelete, canTag, onTag }) {
  const teacherName = cls.teacher_names?.split(',')[0]?.trim() || 'Giáo viên';
  const teacherInitials = getInitials(teacherName);

  return (
    <article className="class-card">
      <div className="class-card-left">
        <div className="class-card-head">
          <div className="class-card-head-text">
            <ShrinkFitText as="h5" className="class-card-title" maxFontSize={22} minFontSize={11}>
              {cls.name}
            </ShrinkFitText>
            <div className="class-card-title-line" aria-hidden="true" />
          </div>
        </div>

        <div className="class-card-badges">
          <span className={'badge '+(cls.class_kind==='enrichment'?'text-bg-warning':'text-bg-primary')}>{cls.class_kind==='enrichment'?'Lớp tăng cường':'Lớp chính'}</span>
          {canTag&&<button type="button" className="btn btn-sm btn-outline-secondary" onClick={()=>onTag(cls)}><i className="bi bi-tag me-1"/>Đổi phân loại</button>}
          {cls.management_type === 'external' && <span className="badge text-bg-secondary">Ngoài trung tâm</span>}
          {cls.teacher_names && (
            <div className="class-card-badge">
              <i className="bi bi-person-badge" />
              <ShrinkFitText className="class-card-badge-text" maxFontSize={13} minFontSize={9}>
                {`GV: ${cls.teacher_names}`}
              </ShrinkFitText>
            </div>
          )}
          <div className="class-card-badge">
            <i className="bi bi-people" />
            <span>{cls.member_count} thành viên</span>
          </div>
        </div>

        {cls.management_type==='center'&&<p className="small mb-2">
          Học phí: <strong>{cls.class_kind==='enrichment'?'Miễn phí':(cls.class_fee??classTermValue(cls.class_term)?.fee)!=null?
            Number(cls.class_fee??classTermValue(cls.class_term)?.fee).toLocaleString('vi-VN')+' đ':'Chưa thiết lập'}</strong>
        </p>}
        <div className="class-card-footer">
          <Button as={Link} to={`/classes/${cls.id}`} className="class-card-enter">
            Vào lớp học
            <i className="bi bi-arrow-right" />
          </Button>
          {canManage && (
            <div className="class-card-actions">
              <button type="button" className="class-card-action-btn" title="Sửa lớp học" onClick={() => onEdit(cls)}>
                <i className="bi bi-pencil" />
              </button>
              {onDelete && <button type="button" className="class-card-action-btn class-card-action-btn--danger" title="Xóa lớp học" onClick={() => onDelete(cls)}>
                <i className="bi bi-trash" />
              </button>}
            </div>
          )}
        </div>
      </div>

      <div className="class-card-right">
        <ClassMediaTile
          variant="class"
          src={cls.avatar_url}
          alt={cls.name}
          initials={getInitials(cls.name)}
          label="Lớp học"
          icon="mortarboard"
        />
        <ClassMediaTile
          variant="teacher"
          src={cls.teacher_avatar_url}
          alt={teacherName}
          initials={teacherInitials}
          label="Giáo viên"
          icon="person"
        />
      </div>
    </article>
  );
}
