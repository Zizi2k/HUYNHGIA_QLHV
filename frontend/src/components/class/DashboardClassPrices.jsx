import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {Alert,Button,Form,Modal,Table} from 'react-bootstrap';
import {classService} from '../../services';
import {SUBJECT_OPTIONS} from '../tuition/tuitionConstants';
import ClassTermFields,{classTermValue} from './ClassTermFields';

import { getUserScope } from '../../utils/adminScope';
import ClassBranchField from './ClassBranchField';
import ClassTeacherField from './ClassTeacherField';
import './dashboardClassPrices.css';

const empty={name:'',subject:'',code:'',description:'',class_fee:'',class_kind:'main',class_term:null,teacher_id:'',branch:''};
const PAGE_SIZE = 10;
const searchKey = value => String(value ?? '').toLocaleLowerCase('vi')
  .normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const label=key=>SUBJECT_OPTIONS.find(item=>item.value===key)?.label||'—';
export default function DashboardClassPrices({classes,user,onChanged}){
  const role = user?.role;
  const scope = getUserScope(user);
  const [canEdit,setCanEdit]=useState(false);
  const [draft,setDraft]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [search,setSearch]=useState('');
  const [subject, setSubject] = useState('');
  const [page, setPage] = useState(1);
  const scrollArea = useRef(null);
  useEffect(()=>{
    if(role==='admin'){setCanEdit(true);return;}
    if(role!=='teacher'){setCanEdit(false);return;}
    let active=true;
    classService.getManagementAccess().then(({data})=>{if(active)setCanEdit(data.canManage);}).catch(()=>{});
    return()=>{active=false;};
  },[role]);
  const query = searchKey(search.trim());
  const visible = classes.filter(row => row.management_type === 'center' &&
    (!subject || row.subject === subject) &&
    searchKey([row.name, row.code, label(row.subject)].join(' ')).includes(query));
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const offset = (currentPage - 1) * PAGE_SIZE;
  const pageRows = visible.slice(offset, offset + PAGE_SIZE);

  useEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [currentPage, search, subject]);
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
  return <section className="analytics-panel dashboard-class-prices my-3" aria-label="Bảng học phí theo lớp">
    <header className="dashboard-class-prices-header">
      <div className="d-flex align-items-center gap-3">
        <span className="dashboard-class-prices-icon"><i className="bi bi-wallet2" aria-hidden="true" /></span>
        <h2 className="h5 mb-0">Bảng học phí theo lớp</h2>
      </div>
      {canEdit&&<Button size="sm" onClick={()=>open()}>
        <i className="bi bi-plus-lg me-1" aria-hidden="true" />Thêm lớp và học phí
      </Button>}
    </header>
    <div className="dashboard-class-prices-filters">
      <Form.Group controlId="dashboard-class-price-search">
        <Form.Label>Tìm lớp</Form.Label>
        <Form.Control type="search" placeholder="Tên lớp, mã lớp hoặc môn học" value={search}
          onChange={event => { setSearch(event.target.value); setPage(1); }} />
      </Form.Group>
      <Form.Group controlId="dashboard-class-price-subject">
        <Form.Label>Môn học</Form.Label>
        <Form.Select value={subject} onChange={event => { setSubject(event.target.value); setPage(1); }}>
          <option value="">Tất cả môn học</option>
          {SUBJECT_OPTIONS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </Form.Select>
      </Form.Group>
    </div>
    <div className="dashboard-class-prices-scroll" ref={scrollArea} tabIndex={0} role="region" aria-label="Danh sách lớp, có thể cuộn">
      <Table hover className="mb-0">
        <thead><tr><th scope="col">Lớp</th><th scope="col">Môn học</th><th scope="col">Học phí toàn khóa</th>{canEdit&&<th scope="col">Thao tác</th>}</tr></thead>
        <tbody key={JSON.stringify([currentPage, search, subject])}>
          {pageRows.map(row => {
            const amount = fee(row);
            return <tr key={row.id}>
              <td><Link className="fw-semibold" to={'/classes/'+row.id}>{row.name}</Link></td>
              <td><span className="dashboard-class-prices-subject">{label(row.subject)}</span></td>
              <td>{amount == null ? <span className="text-body-secondary">Chưa thiết lập</span> :
                row.class_kind === 'enrichment' ? <span className="text-success fw-semibold">Miễn phí</span> :
                <span className="fw-semibold">{Number(amount).toLocaleString('vi-VN')} đ</span>}</td>
              {canEdit&&<td>{row.class_kind!=='enrichment'&&<Button size="sm" variant="outline-primary" onClick={()=>open(row)}>Sửa giá</Button>}</td>}
            </tr>;
          })}
          {!pageRows.length && <tr><td colSpan={canEdit ? 4 : 3} className="text-center text-body-secondary py-4">Không có lớp phù hợp.</td></tr>}
        </tbody>
      </Table>
    </div>
    <footer className="dashboard-class-prices-footer">
      <small className="text-body-secondary" role="status">
        {visible.length ? `${offset + 1}–${offset + pageRows.length} / ${visible.length} lớp` : '0 lớp'}
      </small>
      {pageCount > 1 && <nav className="d-flex align-items-center gap-2" aria-label="Phân trang bảng học phí">
        <Button size="sm" variant="outline-secondary" disabled={currentPage === 1}
          onClick={() => setPage(currentPage - 1)}>Trước</Button>
        <span className="small">Trang {currentPage}/{pageCount}</span>
        <Button size="sm" variant="outline-secondary" disabled={currentPage === pageCount}
          onClick={() => setPage(currentPage + 1)}>Sau</Button>
      </nav>}
    </footer>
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
