import { useEffect, useId, useState } from 'react';
import { Button, Form } from 'react-bootstrap';
import { classService } from '../../services';

export default function ClassTeacherField({ value, onChange, disabled, branch }) {
  const id = useId();
  const [teachers, setTeachers] = useState([]);
  const [status, setStatus] = useState('loading');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    setTeachers([]);
    classService.getCreationTeachers(branch)
      .then(({ data }) => {
        if (!active) return;
        setTeachers(data);
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => { active = false; };
  }, [branch, retry]);

  return (
    <Form.Group className="my-3" controlId={id}>
      <Form.Label>Giáo viên đứng lớp</Form.Label>
      <Form.Select value={value} onChange={event => onChange(event.target.value)}
        disabled={disabled || status !== 'ready'} aria-describedby={id + '-hint'}>
        <option value="">{status === 'loading' ? 'Đang tải giáo viên…' : 'Chọn giáo viên (không bắt buộc)'}</option>
        {teachers.map(teacher => (
          <option key={teacher.id} value={teacher.id}>
            {teacher.fullname}{teacher.code ? ' · ' + teacher.code : ''}
          </option>
        ))}
      </Form.Select>
      <Form.Text id={id + '-hint'} aria-live="polite">
        {status === 'error' ? 'Không thể tải danh sách giáo viên.' :
          status === 'ready' && !teachers.length ? 'Chưa có giáo viên khả dụng.' :
          'Giáo viên được phân công ngay khi tạo lớp.'}
      </Form.Text>
      {status === 'error' && <Button type="button" variant="link" size="sm" disabled={disabled}
        onClick={() => { setStatus('loading'); setRetry(attempt => attempt + 1); }}>Tải lại</Button>}
    </Form.Group>
  );
}
