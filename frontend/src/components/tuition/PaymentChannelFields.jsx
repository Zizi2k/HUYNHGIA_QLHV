import { Form } from 'react-bootstrap';

const labels = {
  nam_a: 'Chuyển khoản Trung tâm · Nam Á (Quyển 1)',
  cash: 'Tiền mặt (Quyển 2)',
  acb: 'Chuyển khoản Trung tâm · ACB (Quyển 3)',
  outside: 'Chuyển khoản ngoài',
  legacy_transfer: 'Chuyển khoản cũ',
};
export const paymentChannel = payment => payment.payment_channel || (payment.method === 'transfer' ? 'legacy_transfer' : 'cash');
export const channelLabel = payment => labels[paymentChannel(payment)];
const books={nam_a:'1',cash:'2',acb:'3'};

export default function PaymentChannelFields({ value, onChange, editableSerial }) {
  const channel=paymentChannel(value);
  return <>
    <Form.Group className="col-md-6">
      <Form.Label>Hình thức thu</Form.Label>
      <Form.Select value={channel} onChange={event=>{
        const next=event.target.value;
        onChange({...value,payment_channel:next,method:next==='cash'?'cash':'transfer',book_no:'',receipt_no:''});
      }}>
        <option value="cash">{labels.cash}</option>
        <optgroup label="Chuyển khoản Trung tâm">
          <option value="nam_a">Nam Á · Quyển 1</option>
          <option value="acb">ACB · Quyển 3</option>
        </optgroup>
        <option value="outside">{labels.outside}</option>
        {channel==='legacy_transfer'&&<option value="legacy_transfer">{labels.legacy_transfer}</option>}
      </Form.Select>
    </Form.Group>
    <Form.Group className="col-md-3">
      <Form.Label>Quyển số</Form.Label>
      <Form.Control value={value.book_no||books[channel]||'—'} readOnly />
    </Form.Group>
    <Form.Group className="col-md-3">
      <Form.Label>Số phiếu</Form.Label>
      <Form.Control value={value.receipt_no} readOnly={!editableSerial} maxLength={20}
        placeholder={books[channel]?'Tự tăng theo quyển':'Theo mã phiếu'}
        onChange={event=>onChange({...value,receipt_no:event.target.value})}/>
    </Form.Group>
  </>;
}
