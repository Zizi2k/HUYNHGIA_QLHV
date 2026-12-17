import { useId } from 'react';
import { Form } from 'react-bootstrap';

export default function ClassBranchField({ value, onChange, scope, disabled, editing = false }) {
  const id = useId();
  return (
    <Form.Group className="my-3" controlId={id}>
      <Form.Label>Chi nhánh</Form.Label>
      <Form.Select required={!editing} value={value} disabled={disabled || !!scope}
        onChange={event => onChange(event.target.value)}>
        <option value="" disabled={editing && !!value}>{editing ? 'Chưa gán chi nhánh' : 'Chọn chi nhánh'}</option>
        <option value="HG">LHG (HG)</option>
        <option value="EG">EGC (EG)</option>
      </Form.Select>
      {editing && <Form.Text>Đổi nhánh sẽ thay đổi nơi lớp xuất hiện và quyền truy cập theo chi nhánh.</Form.Text>}
    </Form.Group>
  );
}
