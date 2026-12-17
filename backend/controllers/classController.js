const classTerm = require('../services/classTerm');
const pool = require('../config/db');
const {ensureClassArchive,archiveClass}=require('../utils/classArchive');
const {
  buildStudentUsername, extractStudentNumber, ensureUniqueUsername, regenerateClassUsernames,
} = require('../utils/username');
const { assertClassAccess, isClassTeacher, canManageClass } = require('../middleware/classAccess');
const { parseAmount, resolveTuitionAmounts, SUBJECTS } = require('../utils/tuitionHelpers');
const { getNextStudentCode, inferSubjectFromClassName, validateStudentCodeFormat } = require('../utils/studentCode');
const {
  assertStudentCodeInScope,
  getUserScope,
  filterMembersByScope,
  appendStudentCodeScopeSql,
  classScopeWhereSql,
  resolveCodePrefixFilter,
  isSuperAdmin,
} = require('../utils/adminScope');
const { addMonthsToDate } = require('../utils/dateHelpers');
const { insertTuitionProfile } = require('../utils/tuitionProfileDb');
const { resolveStudentUserForEnrollment } = require('../utils/studentIdentity');
const { handleDeletion } = require('../utils/deletionPolicy');
const { logAction } = require('../utils/auditLog');
const { ensureDepartments, managerStatus } = require('../services/staffDepartments');
const {requireEnrollmentManager,listLinkedCandidates,lockLinkedStudent}=require('../utils/crossEnrollment');
const { mapPublicMembers } = require('../utils/userProjection');
const {
  teachingStaffRoleSql,
  isTeachingStaffUser,
  getClassStudentScope,
  filterTeachingStaffByScope,
  resolveTeachingStaffScope,
} = require('../utils/teachingStaff');

async function getClassRow(conn, classId) {
  const [classes] = await conn.query('SELECT * FROM classes WHERE id = ?', [classId]);
  return classes[0] || null;
}

function resolveClassSubject(classRow) {
  if (classRow?.subject) return classRow.subject;
  return inferSubjectFromClassName(classRow?.name || '');
}

function validateTuitionFields(tuition = {}) {
  const required = [
    ['base_fee', 'học phí ban đầu'],
    ['fee_before_discount', 'học phí trước giảm'],
    ['fee_after_discount', 'học phí sau giảm'],
    ['book_fee', 'phí sách'],
  ];
  for (const [field, label] of required) {
    const value = tuition[field];
    if (value === '' || value === null || value === undefined) {
      return `Vui lòng nhập ${label}`;
    }
    if (Number.isNaN(Number(value)) || Number(value) < 0) {
      return `${label} không hợp lệ`;
    }
  }
  if (tuition.discount_id && !String(tuition.discount_reason || '').trim()) {
    return 'Vui lòng nhập lý do giảm khi chọn mức giảm';
  }
  return null;
}

const getClasses = async (req, res) => {
  try {
    await ensureClassArchive();
    await classTerm.ensureClassTerm();
    const search = (req.query.search || '').trim();
    const teacherSearch = (req.query.teacher || '').trim();
    const prefix = resolveCodePrefixFilter(req.user, req.query.prefix);

    const searchClause = search
      ? ' AND (c.name LIKE ? OR c.code LIKE ? OR c.description LIKE ?)'
      : '';
    const searchParams = search ? [`%${search}%`, `%${search}%`, `%${search}%`] : [];

    const teacherClause = teacherSearch
      ? ` AND EXISTS (
          SELECT 1 FROM class_members cm_t
          JOIN users u_t ON cm_t.user_id = u_t.id
          WHERE cm_t.class_id = c.id
            AND (${teachingStaffRoleSql('u_t')})
            AND (u_t.fullname LIKE ? OR u_t.username LIKE ? OR u_t.code LIKE ?)
        )`
      : '';
    const teacherParams = teacherSearch
      ? [`%${teacherSearch}%`, `%${teacherSearch}%`, `%${teacherSearch}%`]
      : [];

    const scopeFilter = classScopeWhereSql(prefix);
    const scopeSql = ['student', 'teacher'].includes(req.user.role) && scopeFilter.sql
      ? ` AND (c.management_type='external' OR (1=1 ${scopeFilter.sql}))` : scopeFilter.sql;
    const typeSql = req.user.role === 'admin' && !isSuperAdmin(req.user) ? " AND c.management_type='center'" : '';
    const filterClause = ` AND c.archived_at IS NULL${scopeSql}${typeSql}${searchClause}${teacherClause}`;
    const filterParams = [...scopeFilter.params, ...searchParams, ...teacherParams];

    const teacherNamesSelect = `(
      SELECT GROUP_CONCAT(DISTINCT u_t.fullname ORDER BY u_t.fullname SEPARATOR ', ')
      FROM class_members cm_t
      JOIN users u_t ON cm_t.user_id = u_t.id
      WHERE cm_t.class_id = c.id AND (${teachingStaffRoleSql('u_t')})
    ) AS teacher_names`;

    const teacherAvatarSelect = `(
      SELECT u_t.avatar_url
      FROM class_members cm_t
      JOIN users u_t ON cm_t.user_id = u_t.id
      WHERE cm_t.class_id = c.id AND (${teachingStaffRoleSql('u_t')})
      ORDER BY (u_t.avatar_url IS NOT NULL AND u_t.avatar_url != '') DESC, u_t.fullname
      LIMIT 1
    ) AS teacher_avatar_url`;

    let query;
    let params = [];

    if (req.user.role === 'admin') {
      if (prefix) {
        query = `
          SELECT c.*, ${teacherNamesSelect}, ${teacherAvatarSelect},
            (SELECT COUNT(*) FROM class_members cm2
             JOIN users u2 ON cm2.user_id = u2.id
             WHERE cm2.class_id = c.id AND u2.role = 'student' AND UPPER(u2.code) LIKE ?) AS member_count
          FROM classes c
          WHERE 1=1${filterClause}
          ORDER BY c.created_at DESC`;
        params = [`${prefix}%`, ...filterParams];
      } else {
        query = `
          SELECT c.*, ${teacherNamesSelect}, ${teacherAvatarSelect}, COUNT(cm.id) AS member_count
          FROM classes c
          LEFT JOIN class_members cm ON c.id = cm.class_id
          WHERE 1=1${filterClause}
          GROUP BY c.id ORDER BY c.created_at DESC`;
        params = [...filterParams];
      }
    } else {
      query = `
        SELECT c.*, ${teacherNamesSelect}, ${teacherAvatarSelect},
          (SELECT COUNT(*) FROM class_members cm2
           JOIN users u2 ON cm2.user_id = u2.id
           WHERE cm2.class_id = c.id AND u2.role = 'student'${prefix ? ' AND UPPER(u2.code) LIKE ?' : ''}) AS member_count
        FROM classes c
        INNER JOIN class_members cm ON c.id = cm.class_id AND cm.user_id = ?
        WHERE 1=1${filterClause}
        GROUP BY c.id ORDER BY c.created_at DESC`;
      params = prefix
        ? [`${prefix}%`, req.user.id, ...filterParams]
        : [req.user.id, ...filterParams];
    }

    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const getClassById = async (req, res) => {
  try {
    const classId = req.params.id;
    if (!(await assertClassAccess(req.user, classId, res))) return;

    const [classes] = await pool.query('SELECT * FROM classes WHERE id = ?', [classId]);
    if (classes.length === 0) return res.status(404).json({ message: 'Không tìm thấy lớp học' });

    const classRow = classes[0];
    const subject = resolveClassSubject(classRow);

    const [members] = await pool.query(
      `SELECT u.id, u.fullname, u.username, u.code, u.role, u.phone, u.zalo, u.avatar_url
       FROM class_members cm JOIN users u ON cm.user_id = u.id
       WHERE cm.class_id = ?`,
      [classId]
    );

    const studentIds = members.filter((m) => m.role === 'student').map((m) => m.id);
    const feeMap = new Map();
    if (studentIds.length) {
      const params = [...studentIds, classId];
      let subjectClause = '';
      if (subject && classRow.management_type !== 'external') {
        subjectClause = ' OR (class_id IS NULL AND subject = ?)';
        params.push(subject);
      }
      if(classRow.class_kind==='enrichment'&&subject){
        subjectClause+=" OR (subject=? AND enrichment_class=? AND EXISTS (SELECT 1 FROM classes main WHERE main.id=tuition_profiles.class_id AND main.management_type=?))";
        params.push(subject,classRow.name,classRow.management_type);
      }
      params.push(classId);
      const [profiles] = await pool.query(
        `SELECT id, user_id, class_id, student_code, subject, needs_fee_renewal, fee_renewal_note,
                fee_renewal_flagged_at, end_date
         FROM tuition_profiles
         WHERE user_id IN (${studentIds.map(() => '?').join(',')})
           AND (class_id = ?${subjectClause})
         ORDER BY (class_id = ?) DESC, id DESC`,
        params,
      );
      profiles.forEach((p) => {
        if (!feeMap.has(p.user_id)) {
          feeMap.set(p.user_id, {
            student_code:p.student_code,
            tuition_profile_id: p.id,
            receipt_profile_id: Number(p.class_id) === Number(classId)||(classRow.class_kind==='enrichment'&&p.class_id!=null) ? p.id : null,
            needs_fee_renewal: Number(p.needs_fee_renewal) === 1,
            fee_renewal_note: p.fee_renewal_note || '',
            fee_renewal_flagged_at: p.fee_renewal_flagged_at || null,
            tuition_end_date: p.end_date || null,
          });
        }
      });
    }

    const enriched = members.map((m) => {
      if (m.role !== 'student') return m;
      const fee = feeMap.get(m.id);
      return {
        ...m,
        account_code:m.code,
        code:fee?.student_code||m.code,
        tuition_profile_id: fee?.tuition_profile_id || null,
        receipt_profile_id: fee?.receipt_profile_id || null,
        needs_fee_renewal: fee?.needs_fee_renewal || false,
        fee_renewal_note: fee?.fee_renewal_note || '',
        fee_renewal_flagged_at: fee?.fee_renewal_flagged_at || null,
        tuition_end_date: fee?.tuition_end_date || null,
      };
    });

    let canIssueTuitionReceipt = req.user.role === 'admin';
    if (req.user.role === 'teacher' && await isClassTeacher(req.user.id, classId)) {
      await ensureDepartments();
      canIssueTuitionReceipt = await managerStatus(pool, req.user.id);
    }

    res.json({
      ...classRow,
      can_issue_tuition_receipt: canIssueTuitionReceipt,
      members: mapPublicMembers(filterMembersByScope(req.user, enriched), req.user),
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

function resolveCreationBranch(user, branch, managementType = 'center') {
  const scope = getUserScope(user);
  if (branch != null && branch !== '' && !['HG', 'EG'].includes(branch)) {
    throw Object.assign(new Error('Chi nhánh không hợp lệ.'), { status: 400 });
  }
  if (scope && branch && branch !== scope) {
    throw Object.assign(new Error('Bạn chỉ được tạo lớp trong chi nhánh của mình.'), { status: 403 });
  }
  return managementType === 'external' ? null : branch || scope || null;
}

async function getClassCreationTeachers(req, res) {
  try {
    if (req.user.role !== 'admin') await ensureDepartments();
    await requireEnrollmentManager(req.user, pool, managerStatus);
    const [rows] = await pool.query(
      "SELECT id, fullname, code, role, admin_scope FROM users WHERE role = 'teacher' AND status = TRUE ORDER BY fullname, id"
    );
    res.json(filterTeachingStaffByScope(rows, resolveCreationBranch(req.user, req.query.branch)).map(({ id, fullname, code }) => ({
      id, fullname, code,
    })));
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể tải danh sách giáo viên.' });
  }
}

const createClass = async (req, res) => {
  let conn;
  try {
    await classTerm.ensureClassTerm();
    if(req.user.role!=='admin')await ensureDepartments();
    await requireEnrollmentManager(req.user,pool,managerStatus);
    const { name, description, subject, code, management_type = 'center', class_kind = 'main', teacher_id } = req.body;
    if (!['main','enrichment'].includes(class_kind)) return res.status(400).json({message:'Phân loại lớp không hợp lệ'});
    if (!['center', 'external'].includes(management_type)) return res.status(400).json({ message: 'Loại lớp không hợp lệ' });
    if (management_type === 'external' && !isSuperAdmin(req.user)) return res.status(403).json({ message: 'Chỉ admin tối cao được phân loại lớp ngoài trung tâm' });
    const branch = resolveCreationBranch(req.user, req.body.branch, management_type);
    const resolvedSubject = subject || inferSubjectFromClassName(name) || null;
    const classCode = code != null && String(code).trim() ? String(code).trim() : null;
    const fee=classTerm.classFee(req.body.class_fee,class_kind);
    const term = await classTerm.prepareTerm(pool, req.body.class_term&&fee!=null?{...req.body.class_term,fee}:req.body.class_term, class_kind);
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const memberIds = new Set();
    if (req.user.role === 'teacher') memberIds.add(Number(req.user.id));
    if (teacher_id != null && teacher_id !== '') {
      if (!['string', 'number'].includes(typeof teacher_id) ||
          !/^[1-9][0-9]*$/.test(String(teacher_id)) || !Number.isSafeInteger(Number(teacher_id))) {
        return res.status(400).json({ message: 'Giáo viên được chọn không hợp lệ.' });
      }
      const [teachers] = await conn.query(
        "SELECT id, code, role, admin_scope FROM users WHERE id = ? AND role = 'teacher' AND status = TRUE FOR UPDATE",
        [teacher_id]
      );
      if (!filterTeachingStaffByScope(teachers, branch).length) {
        return res.status(400).json({ message: 'Giáo viên không còn khả dụng. Vui lòng chọn lại.' });
      }
      memberIds.add(Number(teachers[0].id));
    }
    const [result] = await conn.query(
      'INSERT INTO classes (name, code, description, subject, management_type, class_kind, class_term,class_fee,branch) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [name, classCode, description, resolvedSubject, management_type, class_kind, term ? JSON.stringify(term) : null, fee??null, branch]
    );
    if (memberIds.size) {
      await conn.query('INSERT INTO class_members (class_id, user_id) VALUES ?', [
        Array.from(memberIds, userId => [result.insertId, userId]),
      ]);
    }
    await logAction({
      conn, actorId: req.user.id,
      action: 'create',
      resourceType: 'class',
      resourceId: result.insertId,
      resourceLabel: name,
      metadata: { code: classCode, branch, teacher_id: teacher_id ? Number(teacher_id) : null },
    });
    await conn.commit();
    res.status(201).json({ message: 'Tạo lớp học thành công', id: result.insertId });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể lưu lớp học.' });
  } finally {
    if(conn){try{await conn.rollback();}finally{conn.release();}}
  }
};

const updateClass = async (req, res) => {
  let conn;
  try {
    await classTerm.ensureClassTerm();
    if(req.user.role!=='admin')await ensureDepartments();
    await requireEnrollmentManager(req.user,pool,managerStatus);
    const { name, description, subject, code, management_type, class_kind, branch } = req.body;
    if (class_kind !== undefined && !['main','enrichment'].includes(class_kind)) return res.status(400).json({message:'Phân loại lớp không hợp lệ'});
    if (management_type !== undefined && !['center', 'external'].includes(management_type)) return res.status(400).json({ message: 'Loại lớp không hợp lệ' });
    if (management_type !== undefined && !isSuperAdmin(req.user)) return res.status(403).json({ message: 'Chỉ admin tối cao được đổi loại lớp' });
    if (branch !== undefined && !isSuperAdmin(req.user)) {
      return res.status(403).json({ message: 'Chỉ admin tối cao được đổi chi nhánh lớp.' });
    }
    if (branch !== undefined && !['HG', 'EG'].includes(branch)) {
      return res.status(400).json({ message: 'Chi nhánh không hợp lệ.' });
    }
    const resolvedSubject = subject || inferSubjectFromClassName(name) || null;
    const classCode = code != null && String(code).trim() ? String(code).trim() : null;
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[current]] = await conn.query('SELECT * FROM classes WHERE id=? FOR UPDATE',[req.params.id]);
    if(!current)return res.status(404).json({message:'Không tìm thấy lớp.'});
    if(req.user.role==='teacher'&&current.management_type!=='center')return res.status(403).json({message:'Chỉ admin tối cao được chỉnh lớp ngoài trung tâm.'});
    const nextBranch = (management_type ?? current.management_type) === 'external'
      ? null : branch ?? current.branch;
    const kind=class_kind||current.class_kind;
    const fee=classTerm.classFee(req.body.class_fee,kind);
    const term = await classTerm.prepareTerm(pool, req.body.class_term&&fee!=null?{...req.body.class_term,fee}:req.body.class_term, kind, classTerm.decodeTerm(current.class_term));
    await conn.query('UPDATE classes SET name=?, code=?, description=?, subject=?, management_type=COALESCE(?,management_type), class_kind=COALESCE(?,class_kind), class_term=IF(?,?,class_term),class_fee=IF(?,?,class_fee), branch=? WHERE id=?', [
      name, classCode, description, resolvedSubject, management_type ?? null, class_kind ?? null,
      term!==undefined, term ? JSON.stringify(term) : null, fee!==undefined,fee??null,nextBranch,req.params.id,
    ]);
    await logAction({
      conn, actorId: req.user.id,
      action: 'update',
      resourceType: 'class',
      resourceId: Number(req.params.id),
      resourceLabel: name,
      metadata: { code: classCode, previous_branch: current.branch, branch: nextBranch },
    });
    await conn.commit();
    res.json({ message: 'Cập nhật thành công' });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể lưu lớp học.' });
  } finally {
    if(conn){try{await conn.rollback();}finally{conn.release();}}
  }
};

const { saveMulterFile } = require('../utils/fileStorage');

const uploadClassAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Vui lòng chọn ảnh đại diện lớp' });
    }
    if (!(await assertClassAccess(req.user, req.params.id, res, { manage: true }))) return;

    const saved = await saveMulterFile(req);
    await pool.query('UPDATE classes SET avatar_url = ? WHERE id = ?', [saved.file_url, req.params.id]);
    res.json({ message: 'Đã cập nhật ảnh lớp học', avatar_url: saved.file_url });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const updateClassPrice=async(req,res)=>{
  try{
    await classTerm.ensureClassTerm();
    if(req.user.role==='teacher')await ensureDepartments();
    await requireEnrollmentManager(req.user,pool,managerStatus);
    const row=await getClassRow(pool,req.params.id);
    if(!row||row.management_type!=='center')return res.status(404).json({message:'Không tìm thấy lớp thuộc trung tâm.'});
    const value=classTerm.classFee(req.body.class_fee,row.class_kind);
    if(value==null)return res.status(400).json({message:'Nhập học phí của lớp.'});
    await pool.query('UPDATE classes SET class_fee=? WHERE id=?',[value,row.id]);
    await logAction({actorId:req.user.id,action:'update',resourceType:'class',resourceId:row.id,resourceLabel:row.name,metadata:{class_fee:value}});
    res.json({class_fee:value});
  }catch(error){res.status(error.status||500).json({message:error.status?error.message:'Không thể cập nhật học phí lớp.'});}
};

const quoteClassEnrollment = async (req, res) => {
  try {
    await classTerm.ensureClassTerm();
    const row = await getClassRow(pool,req.params.id);
    if(!row)return res.status(404).json({message:'Không tìm thấy lớp.'});
    res.json(classTerm.quote(row,req.query.start_date||classTerm.today()));
  }catch(error){res.status(error.status||500).json({message:error.status?error.message:'Không thể tính học phí.'});}
};

const addMember = async (req, res) => {
  let conn;
  try {
    await classTerm.ensureClassTerm();
    const { user_id } = req.body;
    const [[student]] = await pool.query(
      'SELECT id, role, code, fullname, phone, zalo FROM users WHERE id=? AND status=TRUE',[user_id]);
    if(!student)return res.status(404).json({message:'Không tìm thấy học viên'});
    if(student.role!=='student')return res.status(400).json({message:'Chỉ có thể thêm học viên vào lớp'});
    assertStudentCodeInScope(req.user,student.code);
    conn=await pool.getConnection();
    await conn.beginTransaction();
    const [[classRow]]=await conn.query('SELECT * FROM classes WHERE id=? FOR UPDATE',[req.params.id]);
    if(!classRow)return res.status(404).json({message:'Không tìm thấy lớp.'});
    await conn.query('INSERT INTO class_members(class_id,user_id) VALUES (?,?)',[req.params.id,user_id]);
    if((classRow.class_term||classRow.class_fee!=null)&&classRow.management_type==='center'&&classRow.class_kind!=='enrichment'){
      const subject=resolveClassSubject(classRow);
      if(!subject)return res.status(400).json({message:'Cần chọn môn học của lớp trước.'});
      const [[profile]]=await conn.query(
        'SELECT id,class_id FROM tuition_profiles WHERE subject=? AND (user_id=? OR student_code=?) LIMIT 1',
        [subject,user_id,student.code]);
      if(profile&&Number(profile.class_id)!==Number(classRow.id)){
        return res.status(409).json({message:'Học viên đã có hồ sơ học phí môn này. Hãy dùng chuyển lớp để giữ lịch sử học phí.'});
      }
      if(!profile)await insertTuitionProfile(conn,{
        studentCode:student.code,userId:user_id,fullname:student.fullname,subject,classId:classRow.id,
        classLabel:classRow.name,phone:student.phone,zalo:student.zalo,tuition:{},courseId:null,
        startDate:classTerm.today(),endDate:null,actor:req.user,
      });
    }
    await conn.commit();
    return res.status(201).json({message:'Thêm học viên thành công'});
  }catch(err){
    if(err.status)return res.status(err.status).json({message:err.message});
    if(err.code==='ER_DUP_ENTRY')return res.status(409).json({message:'Học viên đã có trong lớp'});
    return res.status(500).json({message:'Không thể thêm học viên.'});
  }finally{
    if(conn){try{await conn.rollback();}finally{conn.release();}}
  }
};

const getAvailableStudents = async (req, res) => {
  try {
    const scopeFilter = appendStudentCodeScopeSql(req.user, 'u.code');
    const [rows] = await pool.query(
      `SELECT u.id, u.fullname, u.username, u.code
       FROM users u
       WHERE u.role = 'student' AND u.status = TRUE
         AND u.id NOT IN (
           SELECT user_id FROM class_members WHERE class_id = ?
         )${scopeFilter.sql}
       ORDER BY u.fullname`,
      [req.params.id, ...scopeFilter.params]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const getLinkedStudents=async(req,res)=>{
  try{
    await ensureDepartments();
    await requireEnrollmentManager(req.user,pool,managerStatus);
    const classRow=await getClassRow(pool,req.params.id);
    if(!classRow||classRow.management_type!=='center'||classRow.class_kind==='enrichment')return res.status(400).json({message:'Chọn lớp chính thuộc trung tâm.'});
    res.json(await listLinkedCandidates(pool,req.user,req.params.id,req.query.search));
  }catch(err){res.status(err.status||500).json({message:err.status?err.message:'Không tải được học viên.'});}
};

const getNextStudentCodeForClass = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const classRow = await getClassRow(conn, req.params.id);
    if (!classRow) {
      return res.status(404).json({ message: 'Không tìm thấy lớp học' });
    }

    const subject = resolveClassSubject(classRow);
    if (!subject) {
      return res.status(400).json({
        message: 'Lớp chưa gán môn học. Admin cần cập nhật môn học cho lớp trước khi thêm học viên.',
      });
    }

    const { prefix } = req.query;
    const scope = getUserScope(req.user);
    const nextCode = await getNextStudentCode(conn, subject, classRow.branch || scope || prefix);
    res.json({
      next_code: nextCode,
      subject,
      subject_label: SUBJECTS[subject],
      class_label: classRow.name,
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  } finally {
    conn.release();
  }
};

const createStudentMember = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await classTerm.ensureClassTerm();
    let { fullname, phone, zalo, tuition } = req.body;
    const linkedId=req.body.link_user_id;
    const returnId = req.body.withdrawn_id;
    const withdrawn = require('../utils/withdrawnStudents');
    let returning;
    if (returnId != null) {
      if (req.user.role !== 'admin') return res.status(403).json({ message: 'Chỉ admin được ghi danh lại từ danh sách đã nghỉ.' });
      if (linkedId || !Number.isSafeInteger(returnId) || returnId < 1) return res.status(400).json({ message: 'Hồ sơ quay lại học không hợp lệ.' });
      await withdrawn.ensureWithdrawnStudents();
      await require('../services/sessionTuition').ensureSessionTuition();
    }
    let { code } = req.body;
    const canSetTuition = req.user.role === 'admin' || req.user.role === 'teacher';

    if (!fullname?.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập họ tên' });
    }

    const classRow = await getClassRow(conn, req.params.id);
    if (!classRow) {
      return res.status(404).json({ message: 'Không tìm thấy lớp học' });
    }

    const subject = resolveClassSubject(classRow);
    if (!subject) {
      return res.status(400).json({
        message: 'Lớp chưa gán môn học. Vui lòng cập nhật môn học cho lớp trước.',
      });
    }

    if(linkedId){
      await ensureDepartments();
      await requireEnrollmentManager(req.user,pool,managerStatus);
      if(classRow.management_type!=='center'||classRow.class_kind==='enrichment')return res.status(400).json({message:'Đăng ký thêm môn tại lớp chính thuộc trung tâm; chọn lớp tăng cường trong form.'});
      if(!tuition)return res.status(400).json({message:'Vui lòng nhập thông tin ghi danh cho lớp mới.'});
      tuition={...tuition,enrichment_class:''};
    }
    if (tuition?.billing_mode === 'session' && req.user.role !== 'admin' && !linkedId) return res.status(403).json({message:'Chỉ admin thiết lập cách tính học phí.'});
    if(classRow.class_term && tuition)tuition={...tuition,planned_sessions:undefined,weekly_selection:undefined};
    if(tuition?.weekly_selection?.length&&!tuition.planned_sessions)return res.status(400).json({message:'Nhập số buổi dự kiến toàn khóa để tạo lịch.'});
    if(tuition?.planned_sessions){
      if(req.user.role!=='admin'){await ensureDepartments();if(!await managerStatus(pool,req.user.id))return res.status(403).json({message:'Chỉ admin hoặc quản lý được đặt số buổi.'});}
      await require('../services/courseStudyPlan').ensureStudyPlans();
      await require('../services/studyShifts').ensureShifts();
    }
    if (tuition?.billing_mode === 'session') await require('../services/sessionTuition').ensureSessionTuition();
    if (canSetTuition && (((classRow.class_term||classRow.class_fee!=null) && classRow.management_type==='center') || classRow.class_kind==='enrichment')) {
      tuition={...tuition,book_fee:tuition?.book_fee||0,base_fee:0,fee_before_discount:0,fee_after_discount:0,
        start_date:tuition?.start_date||classTerm.today()};
    }
    const automaticTerm=((classRow.class_term||classRow.class_fee!=null)&&classRow.management_type==='center')||classRow.class_kind==='enrichment';
    if (canSetTuition) {
      const tuitionError = validateTuitionFields(tuition);
      if (tuitionError) {
        return res.status(400).json({ message: tuitionError });
      }
      if (!tuition?.course_id && !automaticTerm) {
        return res.status(400).json({ message: 'Vui lòng chọn khóa học' });
      }
      if (!tuition?.start_date) {
        return res.status(400).json({ message: 'Vui lòng nhập ngày bắt đầu' });
      }
    }

    if (!code?.trim()) {
      const scope = getUserScope(req.user);
      code = await getNextStudentCode(conn, subject, classRow.branch || scope);
    } else {
      code = code.trim().toUpperCase();
      if (returnId == null && !validateStudentCodeFormat(code)) {
        return res.status(400).json({ message: 'Mã học viên không hợp lệ (ví dụ: HGTA0001, EGTA0001)' });
      }
    }
    try {
      assertStudentCodeInScope(req.user, code);
    } catch (scopeErr) {
      return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
    }

    await conn.beginTransaction();

    let userId;
    let existingProfile;
    try {
      if (returnId != null) {
        returning = await withdrawn.findWithdrawn(conn, returnId, req.user, true);
        if (!returning) throw Object.assign(new Error('Hồ sơ đã nghỉ không còn khả dụng.'), { status: 404 });
        if (String(returning.student_code).trim().toUpperCase() !== code || returning.subject !== subject ||
            classRow.management_type !== 'center' || classRow.class_kind === 'enrichment' ||
            (classRow.branch && classRow.branch !== returning.branch)) {
          throw Object.assign(new Error('Chọn lớp chính cùng môn và chi nhánh, giữ mã học viên đã lưu.'), { status: 400 });
        }
        if (!classRow.branch && returning.branch) {
          const scope = classScopeWhereSql(returning.branch);
          const [[eligible]] = await conn.query(
            `SELECT c.id FROM classes c WHERE c.id=?${scope.sql}`, [classRow.id, ...scope.params],
          );
          if (!eligible) throw Object.assign(new Error('Lớp không thuộc chi nhánh của học viên.'), { status: 400 });
        }
        const [[outstanding]] = await conn.query(
          'SELECT id FROM fee_debt_records WHERE student_code=? AND total_debt>0 LIMIT 1 FOR UPDATE', [code],
        );
        if (outstanding) throw Object.assign(new Error('Học viên còn khoản nợ chưa xác nhận trong Nợ phí.'), { status: 409 });
        const [[account]] = returning.user_id ? await conn.query(
          "SELECT id,status FROM users WHERE id=? AND role='student' FOR UPDATE", [returning.user_id],
        ) : [[]];
        if (account && !account.status) throw Object.assign(new Error('Tài khoản học viên đang bị khóa.'), { status: 409 });
        const [[owner]] = await conn.query('SELECT id FROM users WHERE code=? FOR UPDATE', [code]);
        if (owner && Number(owner.id) !== Number(account?.id)) {
          throw Object.assign(new Error('Mã cũ đã thuộc tài khoản khác.'), { status: 409 });
        }
        const [[profile]] = await conn.query('SELECT * FROM tuition_profiles WHERE student_code=? FOR UPDATE', [code]);
        if (profile) {
          if ((profile.user_id && Number(profile.user_id) !== Number(account?.id)) ||
              (profile.class_id && Number(profile.class_id) !== Number(classRow.id))) {
            throw Object.assign(new Error('Mã cũ còn hồ sơ học phí ở lớp khác. Hãy lưu trữ hồ sơ đó trước khi ghi danh mới.'), { status: 409 });
          }
          const [payments] = await conn.query('SELECT * FROM tuition_payments WHERE profile_id=? FOR UPDATE', [profile.id]);
          const debt = await require('../utils/feeDebt').computeDeletionDebt(conn, profile, payments);
          if (debt.total_debt > 0) throw Object.assign(new Error('Hồ sơ vẫn còn nợ phí.'), { status: 409 });
          existingProfile = profile;
        }
        await conn.query('DELETE FROM withdrawn_students WHERE id=?', [returning.id]);
        const resolved = await resolveStudentUserForEnrollment(conn, {
          studentCode: code, fullname: fullname.trim(), phone, zalo, linkUserId: account?.id,
          createNew: !account,
        });
        userId = resolved.userId;
        if (!account && returning.user_id) {
          await conn.query('UPDATE withdrawn_students SET user_id=? WHERE user_id=?', [userId, returning.user_id]);
        }
      } else if(linkedId){
        const linked=await lockLinkedStudent(conn,req.user,linkedId,classRow.id,code,subject);
        userId=linked.id;fullname=linked.fullname;phone=linked.phone;zalo=linked.zalo;
      }else{
      const resolved = await resolveStudentUserForEnrollment(conn, {
        studentCode: code.trim(),
        fullname: fullname.trim(),
        phone,
        zalo,
      });
      userId = resolved.userId;
      }
    } catch (resolveErr) {
      await conn.rollback();
      return res.status(resolveErr.status || 400).json({ message: resolveErr.message });
    }

    const [inClass] = await conn.query(
      'SELECT id FROM class_members WHERE class_id = ? AND user_id = ?',
      [req.params.id, userId]
    );
    if (inClass.length > 0 && !returning) {
      await conn.rollback();
      return res.status(409).json({ message: 'Học viên đã có trong lớp' });
    }

    if (!inClass.length) await conn.query('INSERT INTO class_members (class_id, user_id) VALUES (?, ?)', [
      req.params.id, userId,
    ]);

    if (existingProfile) {
      await conn.query('UPDATE tuition_profiles SET user_id=?, class_id=?, class_label=? WHERE id=?',
        [userId, classRow.id, classRow.name, existingProfile.id]);
    } else if (canSetTuition) {
      const [courses] = tuition.course_id ? await conn.query(
        'SELECT * FROM training_courses WHERE id = ? AND is_active = TRUE',
        [tuition.course_id]
      ) : [[]];
      if (tuition.course_id && courses.length === 0) {
        await conn.rollback();
        return res.status(404).json({ message: 'Không tìm thấy khóa học' });
      }
      if (courses[0] && courses[0].subject !== subject) {
        await conn.rollback();
        return res.status(400).json({ message: 'Khóa học không thuộc môn của lớp' });
      }
      const endDate = courses[0] ? addMonthsToDate(tuition.start_date, courses[0].duration_months) : null;

      const [dupProfile] = await conn.query(
        'SELECT id FROM tuition_profiles WHERE student_code = ? AND subject = ?',
        [code.trim(), subject]
      );
      if (dupProfile.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: 'Học viên đã có hồ sơ học phí cho môn này' });
      }

      const profileId=await insertTuitionProfile(conn, {
        studentCode: code.trim(),
        userId,
        fullname: fullname.trim(),
        subject,
        classId: classRow.id,
        classLabel: classRow.name,
        phone: phone?.trim() || null,
        zalo: zalo?.trim() || null,
        tuition: tuition || {},
        courseId: tuition.course_id || null,
        startDate: tuition.start_date,
        endDate, actor: req.user,
      });
      if(tuition.planned_sessions)await require("../services/courseStudyPlan").saveCount(conn,profileId,tuition.planned_sessions,req.user.id,tuition.weekly_selection);
    }

    if(!linkedId && !returning)await regenerateClassUsernames(conn, req.params.id);

    await logAction({
      conn, actorId: req.user.id,
      action: 'create',
      resourceType: 'class_member',
      resourceId: userId,
      resourceLabel: fullname.trim(),
      metadata: { class_id: classRow.id, student_code: code.trim(), withdrawn_id: returning?.id },
    });

    await conn.commit();
    res.status(201).json({
      message: canSetTuition ? 'Thêm học viên và hồ sơ học phí thành công' : 'Thêm học viên thành công',
      id: userId,
      code: code.trim(),
    });
  } catch (err) {
    await conn.rollback();
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Học viên đã có trong lớp hoặc trùng hồ sơ học phí' });
    }
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể lưu ghi danh.' });
  } finally {
    conn.release();
  }
};

async function saveMemberTuition(conn, classRow, userId, student, tuition) {
  const invalid = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
  if (!tuition || typeof tuition !== 'object' || Array.isArray(tuition)) invalid('Thông tin học phí không hợp lệ');
  const fieldError = validateTuitionFields(tuition);
  if (fieldError) invalid(fieldError);
  for (const field of ['base_fee', 'fee_before_discount', 'fee_after_discount', 'book_fee']) {
    const value = Number(tuition[field]);
    if (!Number.isFinite(value) || value > 9999999999) invalid('Số tiền học phí không hợp lệ');
  }

  const [[profile]] = await conn.query(
    `SELECT id, subject, course_id, cycle_after_payment_id,
            DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
     FROM tuition_profiles WHERE user_id=? AND class_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE`,
    [userId, classRow.id],
  );
  if (Number(profile?.id || 0) !== Number(tuition.profile_id || 0) ||
      Number(profile?.cycle_after_payment_id || 0) !== Number(tuition.cycle || 0)) {
    invalid('Hồ sơ hoặc khóa học vừa thay đổi. Hãy mở lại form để tải dữ liệu mới.', 409);
  }
  const subject = profile?.subject || resolveClassSubject(classRow);
  if (!subject) invalid('Cần xác định môn học của lớp trước khi lưu học phí.');
  const courseId = tuition.course_id || null;
  const startDate = tuition.start_date || null;
  if (!profile && (!courseId || !startDate)) invalid('Vui lòng chọn khóa học và ngày bắt đầu');
  if (startDate && (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !Number.isFinite(Date.parse(startDate)) || new Date(startDate).toISOString().slice(0, 10) !== startDate)) {
    invalid('Ngày bắt đầu không hợp lệ');
  }
  let duration = null;
  if (courseId) {
    const [[course]] = await conn.query('SELECT subject, duration_months, is_active FROM training_courses WHERE id=?', [courseId]);
    if (!course || course.subject !== subject || (!course.is_active && Number(courseId) !== Number(profile?.course_id))) {
      invalid('Khóa học không khả dụng cho môn của lớp');
    }
    duration = course.duration_months;
  }
  const scheduleChanged = Number(courseId) !== Number(profile?.course_id || 0) || startDate !== (profile?.start_date || null);
  const endDate = scheduleChanged ? addMonthsToDate(startDate, duration) : profile?.end_date;
  if (!profile) {
    await insertTuitionProfile(conn, {
      studentCode: student.code.trim(), fullname: student.fullname.trim(), userId, subject, classId: classRow.id,
      classLabel: classRow.name, phone: student.phone, zalo: student.zalo, tuition, courseId, startDate, endDate,
    });
    return;
  }
  const { feeBefore, feeAfter } = await resolveTuitionAmounts(conn, tuition);
  await conn.query(
    `UPDATE tuition_profiles SET student_code=?,fullname=?,phone=?,zalo=?,course_id=?,start_date=?,end_date=?,
       enrichment_class=?,current_class=?,base_fee=?,fee_before_discount=?,fee_after_discount=?,book_fee=?,
       discount_id=?,discount_reason=? WHERE id=?`,
    [student.code.trim(), student.fullname.trim(), student.phone?.trim() || null, student.zalo?.trim() || null,
      courseId, startDate, endDate || null, tuition.enrichment_class?.trim() || null, tuition.current_class?.trim() || null,
      parseAmount(tuition.base_fee), feeBefore, feeAfter, parseAmount(tuition.book_fee), tuition.discount_id || null,
      tuition.discount_reason?.trim() || null, profile.id],
  );
}

const updateStudentMember = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { code, fullname, phone, zalo, tuition } = req.body;
    if (tuition !== undefined && !isSuperAdmin(req.user)) {
      return res.status(403).json({ message: 'Chỉ admin tối cao được sửa khóa học và học phí trong lớp.' });
    }
    if (!code?.trim() || !fullname?.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập mã học viên và họ tên' });
    }

    const userId = req.params.userId;
    const [member] = await conn.query(
      `SELECT u.id, u.role, u.code FROM class_members cm
       JOIN users u ON cm.user_id = u.id
       WHERE cm.class_id = ? AND cm.user_id = ?`,
      [req.params.id, userId]
    );
    if (member.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học viên trong lớp' });
    }
    if (member[0].role !== 'student') {
      return res.status(400).json({ message: 'Chỉ có thể sửa thông tin học viên' });
    }
    try {
      assertStudentCodeInScope(req.user, member[0].code);
      assertStudentCodeInScope(req.user, code.trim());
    } catch (scopeErr) {
      return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
    }

    const [dupCode] = await conn.query(
      'SELECT id FROM users WHERE code = ? AND id != ?',
      [code.trim(), userId]
    );
    if (dupCode.length > 0) {
      return res.status(409).json({ message: 'Mã học viên đã tồn tại' });
    }

    await conn.beginTransaction();
    const [[classProfile]]=await conn.query('SELECT id,student_code FROM tuition_profiles WHERE user_id=? AND class_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE',[userId,req.params.id]);
    const alias=Boolean(classProfile);
    const classRow=await getClassRow(conn,req.params.id);
    if(alias&&code.trim()!==classProfile.student_code){
      const {validateLinkedCode}=require('../utils/crossEnrollment');
      validateLinkedCode(code.trim(),resolveClassSubject(classRow),member[0].code);
      const [[duplicate]]=await conn.query('SELECT id FROM tuition_profiles WHERE student_code=? AND id<>? LIMIT 1',[code.trim(),classProfile.id]);
      if(duplicate)throw Object.assign(new Error('Mã học viên đã tồn tại'),{status:409});
      await conn.query('UPDATE tuition_profiles SET student_code=? WHERE id=?',[code.trim(),classProfile.id]);
    }
    // A subject-specific code is not the shared account's primary login credential.
    await conn.query(
      'UPDATE users SET fullname=?, code=?, phone=?, zalo=? WHERE id=?',
      [fullname.trim(), alias?member[0].code:code.trim(), phone?.trim() || null, zalo?.trim() || null, userId]
    );

    if (tuition !== undefined) {
      await saveMemberTuition(conn, classRow, userId, { code, fullname, phone, zalo }, tuition);
    }

    await regenerateClassUsernames(conn, req.params.id);

    await conn.commit();

    await logAction({
      actorId: req.user.id,
      action: 'update',
      resourceType: 'class_member',
      resourceId: Number(userId),
      resourceLabel: fullname.trim(),
      metadata: { class_id: Number(req.params.id), tuition_updated: tuition !== undefined },
    });

    res.json({ message: 'Cập nhật học viên thành công' });
  } catch (err) {
    await conn.rollback();
    if (err.status) return res.status(err.status).json({ message: err.message });
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Mã học viên hoặc hồ sơ học phí của môn này đã tồn tại.' });
    }
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  } finally {
    conn.release();
  }
};

const syncUsernames = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const users = await regenerateClassUsernames(conn, req.params.id);
    await conn.commit();
    res.json({
      message: `Đã cập nhật ${users.length} tên đăng nhập (họ tên + số mã HV)`,
      users,
    });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  } finally {
    conn.release();
  }
};

const removeMember = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const classId = req.params.id;
    const userId = req.params.userId;

    if (req.user.role === 'teacher') {
      if (!(await isClassTeacher(req.user.id, classId))) {
        return res.status(403).json({ message: 'Bạn không được phân công quản lý lớp học này' });
      }
    }

    const [member] = await conn.query(
      `SELECT u.id, u.fullname, u.role, u.code FROM class_members cm
       JOIN users u ON cm.user_id = u.id
       WHERE cm.class_id = ? AND cm.user_id = ?`,
      [classId, userId]
    );
    if (member.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy thành viên trong lớp' });
    }
    if (req.user.role === 'teacher' && member[0].role !== 'student') {
      return res.status(403).json({ message: 'Giáo viên chỉ có thể xóa học viên khỏi lớp' });
    }
    if (member[0].role === 'student') {
      try {
        assertStudentCodeInScope(req.user, member[0].code);
      } catch (scopeErr) {
        return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
      }
    }

    return handleDeletion(req, res, {
      resourceType: 'class_member',
      resourceId: Number(userId),
      resourceLabel: member[0].fullname,
      metadata: { class_id: Number(classId), user_id: Number(userId) },
      successMessage: 'Xóa thành viên thành công',
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  } finally {
    conn.release();
  }
};

const removeAllStudents = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const classId = req.params.id;

    const [classes] = await conn.query('SELECT id, name FROM classes WHERE id = ?', [classId]);
    if (classes.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy lớp học' });
    }

    const [students] = await conn.query(
      `SELECT u.id, u.fullname, u.code FROM class_members cm
       JOIN users u ON cm.user_id = u.id
       WHERE cm.class_id = ? AND u.role = 'student'`,
      [classId]
    );

    if (students.length === 0) {
      return res.json({ message: 'Lớp không có học viên để xóa', removed: 0 });
    }

    for (const student of students) {
      try {
        assertStudentCodeInScope(req.user, student.code);
      } catch (scopeErr) {
        return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
      }
    }

    await conn.beginTransaction();
    await conn.query(
      `DELETE cm FROM class_members cm
       INNER JOIN users u ON cm.user_id = u.id
       WHERE cm.class_id = ? AND u.role = 'student'`,
      [classId]
    );
    await regenerateClassUsernames(conn, classId);
    await conn.commit();

    await logAction({
      actorId: req.user.id,
      action: 'delete',
      resourceType: 'class_member_bulk',
      resourceId: Number(classId),
      resourceLabel: classes[0].name,
      metadata: {
        class_id: Number(classId),
        removed_count: students.length,
        student_ids: students.map((s) => s.id),
      },
    });

    res.json({
      message: `Đã xóa ${students.length} học viên khỏi lớp`,
      removed: students.length,
    });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  } finally {
    conn.release();
  }
};

const deleteClass = async (req, res) => {
  const conn=await pool.getConnection();
  try {
    await ensureClassArchive();
    await conn.beginTransaction();
    const cls=await archiveClass(conn,req.params.id);
    if (!cls) {await conn.rollback();return res.status(404).json({message:'Không tìm thấy lớp học đang hoạt động'});}
    await logAction({actorId:req.user.id,action:'delete',resourceType:'class',resourceId:cls.id,resourceLabel:cls.name,metadata:{archived:true},conn});
    await conn.commit();
    res.json({message:'Đã xóa lớp khỏi danh sách hoạt động. Lịch sử học phí và sổ công được giữ nguyên.',archived:true});
  } catch(err){await conn.rollback();console.error('Archive class failed:',err.code||err.name);res.status(500).json({message:'Không thể xóa lớp học',error:err.message});}
  finally{conn.release();}
};

const getAvailableTeachers = async (req, res) => {
  try {
    const classId = req.params.id;
    const classScope = await getClassStudentScope(classId);
    const staffScope = resolveTeachingStaffScope(classScope, req.user);

    const [rows] = await pool.query(
      `SELECT u.id, u.fullname, u.username, u.code, u.role, u.admin_scope
       FROM users u
       WHERE u.status = TRUE
         AND ${teachingStaffRoleSql('u')}
         AND u.id NOT IN (
           SELECT user_id FROM class_members WHERE class_id = ?
         )
       ORDER BY u.role DESC, u.fullname`,
      [classId]
    );

    res.json(filterTeachingStaffByScope(rows, staffScope));
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const addTeacher = async (req, res) => {
  try {
    const { user_id } = req.body;
    const [users] = await pool.query(
      'SELECT id, role, admin_scope, code, status FROM users WHERE id = ?',
      [user_id]
    );
    if (users.length === 0 || !users[0].status) {
      return res.status(404).json({ message: 'Không tìm thấy giáo viên' });
    }
    if (!isTeachingStaffUser(users[0])) {
      return res.status(400).json({
        message: 'Chỉ có thể thêm giáo viên hoặc admin phụ HG/EG vào lớp',
      });
    }

    const classScope = await getClassStudentScope(req.params.id);
    const staffScope = resolveTeachingStaffScope(classScope, req.user);
    if (staffScope && !filterTeachingStaffByScope(users, staffScope).length) {
      return res.status(400).json({
        message: `Giáo viên/admin không thuộc nhánh ${staffScope}`,
      });
    }

    await pool.query('INSERT INTO class_members (class_id, user_id) VALUES (?, ?)', [
      req.params.id, user_id,
    ]);
    res.status(201).json({ message: 'Thêm giáo viên vào lớp thành công' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Giáo viên đã có trong lớp' });
    }
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const removeTeacher = async (req, res) => {
  try {
    const [member] = await pool.query(
      `SELECT u.role, u.admin_scope FROM class_members cm
       JOIN users u ON cm.user_id = u.id
       WHERE cm.class_id = ? AND cm.user_id = ?`,
      [req.params.id, req.params.userId]
    );
    if (member.length === 0) {
      return res.status(404).json({ message: 'Giáo viên không có trong lớp' });
    }
    if (member[0].role === 'student') {
      return res.status(400).json({ message: 'Thành viên này không phải giáo viên' });
    }
    if (!isTeachingStaffUser({ role: member[0].role, admin_scope: member[0].admin_scope })) {
      return res.status(400).json({ message: 'Thành viên này không phải giáo viên hoặc admin phụ' });
    }

    await pool.query('DELETE FROM class_members WHERE class_id=? AND user_id=?', [
      req.params.id, req.params.userId,
    ]);
    res.json({ message: 'Xóa giáo viên khỏi lớp thành công' });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const getShareTargetClasses = async (req, res) => {
  try {
    await ensureClassArchive();
    await classTerm.ensureClassTerm();
    const excludeId = Number(req.query.exclude_class_id) || null;
    const prefix = resolveCodePrefixFilter(req.user, req.query.prefix);
    const scopeFilter = classScopeWhereSql(prefix);
    const filterParams = [...scopeFilter.params];

    let query;
    let params = [];

    if (req.user.role === 'admin') {
      query = `
        SELECT c.id, c.name, c.code
        FROM classes c
        WHERE c.archived_at IS NULL${scopeFilter.sql}
        ORDER BY c.name ASC`;
      params = filterParams;
    } else if (isTeachingStaffUser(req.user)) {
      query = `
        SELECT DISTINCT c.id, c.name, c.code
        FROM classes c
        INNER JOIN class_members cm ON c.id = cm.class_id AND cm.user_id = ?
        WHERE c.archived_at IS NULL${scopeFilter.sql}
        ORDER BY c.name ASC`;
      params = [req.user.id, ...filterParams];
    } else {
      return res.status(403).json({ message: 'Bạn không có quyền chia sẻ nội dung' });
    }

    const [rows] = await pool.query(query, params);
    const targets = [];

    for (const row of rows) {
      if (excludeId && row.id === excludeId) continue;
      if (await canManageClass(req.user, row.id)) {
        targets.push(row);
      }
    }

    res.json(targets);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

/**
 * Mark student as paid-enough / ready for new fee cycle.
 * Keeps the student in class_members — only flags tuition_profiles.
 */
const setMemberFeeRenewal = async (req, res) => {
  try {
    const classId = Number(req.params.id);
    const userId = Number(req.params.userId);
    if (!(await assertClassAccess(req.user, classId, res, { manage: true }))) return;

    const [memberRows] = await pool.query(
      `SELECT u.id, u.fullname, u.role
       FROM class_members cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.class_id = ? AND cm.user_id = ?`,
      [classId, userId],
    );
    if (!memberRows.length) {
      return res.status(404).json({ message: 'Học viên không thuộc lớp này' });
    }
    if (memberRows[0].role !== 'student') {
      return res.status(400).json({ message: 'Chỉ áp dụng cho học viên' });
    }

    const classRow = await getClassRow(pool, classId);
    const subject = classRow.management_type === 'external' ? null : resolveClassSubject(classRow);
    const needsRenewal = req.body?.needs_fee_renewal === true
      || req.body?.needs_fee_renewal === 1
      || req.body?.needs_fee_renewal === '1'
      || req.body?.needs_fee_renewal === 'true';
    const rawNote = req.body?.note ?? '';
    if (typeof rawNote !== 'string' || rawNote.length > 500) {
      return res.status(400).json({ message: 'Ghi chú tối đa 500 ký tự.' });
    }
    const note = needsRenewal ? rawNote.trim() || null : null;

    const [profiles] = await pool.query(
      subject
        ? `SELECT id FROM tuition_profiles
           WHERE user_id = ? AND (class_id = ? OR (class_id IS NULL AND subject = ?))
           ORDER BY (class_id = ?) DESC, id DESC
           LIMIT 1`
        : `SELECT id FROM tuition_profiles
           WHERE user_id = ? AND class_id = ?
           ORDER BY id DESC
           LIMIT 1`,
      subject ? [userId, classId, subject, classId] : [userId, classId],
    );

    if (!profiles.length) {
      return res.status(404).json({
        message: 'Chưa có hồ sơ học phí cho học viên này. Admin cần tạo hồ sơ học phí trước.',
      });
    }

    const profileId = profiles[0].id;
    if (needsRenewal) {
      await pool.query(
        `UPDATE tuition_profiles SET
          fee_renewal_flagged_at = IF(needs_fee_renewal = 1, COALESCE(fee_renewal_flagged_at, NOW()), NOW()),
          needs_fee_renewal = 1,
          fee_renewal_note = ?,
          fee_renewal_flagged_by = ?
         WHERE id = ?`,
        [note, req.user.id, profileId],
      );
    } else {
      await pool.query(
        `UPDATE tuition_profiles SET
          needs_fee_renewal = 0,
          fee_renewal_note = NULL,
          fee_renewal_flagged_at = NULL,
          fee_renewal_flagged_by = NULL
         WHERE id = ?`,
        [profileId],
      );
    }

    await logAction({
      actorId: req.user.id,
      action: 'update',
      resourceType: 'tuition_profile',
      resourceId: profileId,
      resourceLabel: memberRows[0].fullname,
      metadata: {
        class_id: classId,
        needs_fee_renewal: needsRenewal,
        note,
      },
    });

    res.json({
      message: needsRenewal
        ? 'Đã báo: học viên đóng đủ tháng — cần thu phí khóa mới (vẫn giữ trong lớp)'
        : 'Đã bỏ đánh dấu thu khóa mới',
      needs_fee_renewal: needsRenewal,
      tuition_profile_id: profileId,
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

module.exports = {
  getClasses, getClassById, createClass, updateClass, uploadClassAvatar, updateClassPrice, quoteClassEnrollment, addMember, removeMember,
  removeAllStudents, deleteClass, getAvailableStudents, getLinkedStudents, createStudentMember, updateStudentMember, syncUsernames,
  getClassCreationTeachers, getAvailableTeachers, addTeacher, removeTeacher, getNextStudentCodeForClass, getShareTargetClasses,
  setMemberFeeRenewal,
};
