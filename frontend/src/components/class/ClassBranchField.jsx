import { useId } from 'react';
import { Form } from 'react-bootstrap';

export default function ClassBranchField({ value, onChange, scope, disabled }) {
  const id = useId();
  return (
    <Form.Group className="my-3" controlId={id}>
      <Form.Label>Chi nhánh</Form.Label>
      <Form.Select required value={value} disabled={disabled || !!scope}
        onChange={event => onChange(event.target.value)}>
        <option value="">Chọn chi nhánh</option>
        <option value="HG">LHG (HG)</option>
        <option value="EG">EGC (EG)</option>
      </Form.Select>
    </Form.Group>
  );
}
