import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Alert,Button,Form,Modal,Table} from 'react-bootstrap';
import {classService} from '../../services';
import {SUBJECT_OPTIONS} from '../tuition/tuitionConstants';
import ClassTermFields,{classTermValue} from './ClassTermFields';

import { getUserScope } from '../../utils/adminScope';
import ClassBranchField from './ClassBranchField';
import ClassTeacherField from './ClassTeacherField';

const empty={name:'',subject:'',code:'',description:'',class_fee:'',class_kind:'main',class_term:null,teacher_id:'',branch:''};
const label=key=>SUBJECT_OPTIONS.find(item=>item.value===key)?.label||'—';
export default function DashboardClassPrices({classes,user,onChanged}){
  const role = user?.role;
  const scope = getUserScope(user);
  const [canEdit,setCanEdit]=useState(false);
  const [draft,setDraft]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [search,setSearch]=useState('');
  useEffect(()=>{
    if(role==='admin'){setCanEdit(true);return;}
    if(role!=='teacher'){setCanEdit(false);return;}
    let active=true;
    classService.getManagementAccess().then(({data})=>{if(active)setCanEdit(data.canManage);}).catch(()=>{});
    return()=>{active=false;};
  },[role]);
  const visible=classes.filter(row=>row.management_type==='center'&&
    (row.name+' '+(row.code||'')).toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  const fee=row=>row.class_kind==='enrichment'?0:row.class_fee??classTermValue(row.class_term)?.fee;
  const open=row=>{setError('');setDraft(row?{id:row.id,name:row.name,class_fee:fee(row)??''}:{...empty,branch:scope||''});};
  async function save(event){
    event.preventDefault();
    setBusy(true);setError('');
    try{
      if(draft.id)await classService.setPrice(draft.id,draft.class_fee);
      else await classService.create(draft);
      setDraft(null);
      await onChanged();
    }catch(err){setError(err.response?.data?.message||'Không thể lưu bảng giá.');}
    finally{setBusy(false);}
  }
  return <section className="analytics-panel my-3 p-3">
    <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
      <h2 className="h5 mb-0">Bảng học phí theo lớp</h2>
      {canEdit&&<Button size="sm" onClick={()=>open()}>Thêm lớp và học phí</Button>}
    </div>
    <Form.Control type="search" className="mb-2" aria-label="Tìm lớp trong bảng giá"
      placeholder="Tìm tên hoặc mã lớp" value={search} onChange={event=>setSearch(event.target.value)}/>
    <Table responsive hover size="sm" className="mb-0">
      <thead><tr><th>Lớp</th><th>Môn học</th><th>Học phí toàn khóa</th>{canEdit&&<th>Thao tác</th>}</tr></thead>
      <tbody>{visible.map(row=><tr key={row.id}>
        <td><Link to={'/classes/'+row.id}>{row.name}</Link></td>
        <td>{label(row.subject)}</td>
        <td>{fee(row)==null?'Chưa thiết lập':row.class_kind==='enrichment'?'Miễn phí':Number(fee(row)).toLocaleString('vi-VN')+' đ'}</td>
        {canEdit&&<td>{row.class_kind!=='enrichment'&&<Button size="sm" variant="outline-primary" onClick={()=>open(row)}>Sửa giá</Button>}</td>}
      </tr>)}
      {!visible.length&&<tr><td colSpan={canEdit?4:3}>Không có lớp phù hợp.</td></tr>}</tbody>
    </Table>
    <Modal show={!!draft} onHide={busy?undefined:()=>setDraft(null)} scrollable>
      {draft&&<Form onSubmit={save}>
        <Modal.Header closeButton={!busy}><Modal.Title>{draft.id?'Sửa học phí lớp':'Thêm lớp từ bảng giá'}</Modal.Title></Modal.Header>
        <Modal.Body>
          {error&&<Alert variant="danger">{error}</Alert>}
          <Form.Group className="mb-2"><Form.Label>Tên lớp</Form.Label>
            <Form.Control value={draft.name} disabled={!!draft.id||busy} required onChange={event=>setDraft({...draft,name:event.target.value})}/>
          </Form.Group>
          {!draft.id&&<Form.Group className="mb-2"><Form.Label>Môn học</Form.Label>
            <Form.Select value={draft.subject} required onChange={event=>setDraft({...draft,subject:event.target.value})}>
              <option value="">Chọn môn</option>
              {SUBJECT_OPTIONS.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}
            </Form.Select>
          </Form.Group>}
          <Form.Group><Form.Label>Học phí toàn khóa (đ)</Form.Label>
            <Form.Control type="number" min={0} max={100000000} step={1} required value={draft.class_fee}
              onChange={event=>setDraft({...draft,class_fee:event.target.value})}/>
          </Form.Group>
          {!draft.id&&<ClassBranchField value={draft.branch} scope={scope} disabled={busy}
            onChange={branch=>setDraft(previous=>({...previous,branch,teacher_id:''}))}/>}
          {!draft.id&&<ClassTeacherField value={draft.teacher_id} disabled={busy} branch={draft.branch}
            onChange={teacher_id=>setDraft(previous=>({...previous,teacher_id}))}/>}
          {!draft.id&&<ClassTermFields value={draft.class_term} classFee={draft.class_fee}
            onChange={class_term=>setDraft({...draft,class_term})}/>}
        </Modal.Body>
        <Modal.Footer><Button type="submit" disabled={busy}>{draft.id?'Lưu giá':'Tạo lớp'}</Button></Modal.Footer>
      </Form>}
    </Modal>
  </section>;
}
