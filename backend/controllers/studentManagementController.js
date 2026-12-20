const reservationService=require('../services/tuitionReservation');
const terms=require('../services/classTerm');
const pool = require('../config/db');
const {
  buildStudentUsername, extractStudentNumber, ensureUniqueUsername, regenerateClassUsernames,
} = require('../utils/username');
const { parseAmount, SUBJECTS, enrichProfile, resolveTuitionAmounts, archiveCourse, transferHistory } = require('../utils/tuitionHelpers');
const { getNextStudentCode, inferSubjectFromClassName, validateStudentCodeFormat } = require('../utils/studentCode');
const { addMonthsToDate, getEnrollmentStatus } = require('../utils/dateHelpers');
const { PROFILE_SELECT, CENTER_TUITION, insertTuitionProfile } = require('../utils/tuitionProfileDb');
const { resolveStudentUserForEnrollment, mergeDuplicateStudentsByPhone } = require('../utils/studentIdentity');
const { logAction } = require('../utils/auditLog');
const { assertClassAccess } = require('../middleware/classAccess');
const {
  resolveCodePrefixFilter,
  appendStudentCodeScopeSql,
  assertStudentCodeInScope,
  getUserScope,
} = require('../utils/adminScope');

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

async function fetchPaymentsForProfiles(profileIds) {
  if (!profileIds.length) return {};
  const [payments] = await pool.query(
    'SELECT * FROM tuition_payments WHERE profile_id IN (?) ORDER BY payment_date DESC',
    [profileIds]
  );
  const map = {};
  payments.forEach((p) => {
    if (!map[p.profile_id]) map[p.profile_id] = [];
    map[p.profile_id].push(p);
  });
  return map;
}

async function loadEnrollmentOverview(user, filters) {
  const { subject, class_id, search, enrollment_status, code_prefix } = filters;
  let sql = `${PROFILE_SELECT} WHERE 1=1${CENTER_TUITION}`;
  const params = [];

  if (subject) {
    sql += ' AND tp.subject = ?';
    params.push(subject);
  }
  if (class_id) {
    sql += ' AND tp.class_id = ?';
    params.push(class_id);
  }
  if (search?.trim()) {
    sql += ' AND (tp.student_code LIKE ? OR tp.fullname LIKE ? OR tp.phone LIKE ?)';
    const q = `%${search.trim()}%`;
    params.push(q, q, q);
  }
  if (code_prefix?.trim()) {
    const effectivePrefix = resolveCodePrefixFilter(user, code_prefix);
    if (effectivePrefix) {
      sql += ' AND UPPER(tp.student_code) LIKE ?';
      params.push(`${effectivePrefix}%`);
    }
  } else {
    const scopeFilter = appendStudentCodeScopeSql(user);
    sql += scopeFilter.sql;
    params.push(...scopeFilter.params);
  }
  sql += ' ORDER BY tp.subject, tp.start_date DESC, tp.fullname';

  const [rows] = await pool.query(sql, params);
  const paymentMap = await fetchPaymentsForProfiles(rows.map((r) => r.id));

  const study=require('../services/courseStudyPlan');await study.ensureStudyPlans();
  const plans=await study.overviewPlans(pool,rows);
  const effectiveRows=(await require("../services/sessionTuition").applySessionFees(pool,rows)).map(row=>({...row,planned_sessions:plans.get(Number(row.id))?.planned_sessions||null,actual_sessions:plans.get(Number(row.id))?.actual??null}));
  let result = effectiveRows.map((row) => {
    const enriched = enrichProfile(row, paymentMap[row.id] || []);
    const enrollment = row.reservation ? {key:'reserved',label:'Bảo lưu'} : getEnrollmentStatus(row.end_date);
    const { _payments, monthPaid, ...rest } = enriched;
    return {
      ...rest,
      reservation:reservationService.reservation(row.reservation),
      subject_label: SUBJECTS[row.subject],
      enrollment_status: enrollment.key,
      enrollment_status_label: enrollment.label,
    };
  });

  if (enrollment_status) {
    result = result.filter((r) => r.enrollment_status === enrollment_status);
  }

  return result;
}

const getOverview = async (req, res) => {
  try {
    const result = await loadEnrollmentOverview(req.user, req.query);
    const summary = {
      total: result.length,
      active: result.filter((r) => r.enrollment_status === 'active').length,
      expiring: result.filter((r) => r.enrollment_status === 'expiring').length,
      expired: result.filter((r) => r.enrollment_status === 'expired').length,
    };

    res.json({ students: result, summary });
  } catch (err) {
    console.error('Students overview failed:',err.code||err.name);
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

const exportCenterExcel = async (req, res) => {
  try {
    const branch = req.query.branch ?? 'all';
    if (!['HG', 'EG', 'all'].includes(branch)) {
      return res.status(400).json({ message: 'Chi nhánh xuất Excel không hợp lệ.' });
    }
    const userScope = getUserScope(req.user);
    if (userScope && branch !== 'all' && branch !== userScope) {
      return res.status(403).json({ message: 'Bạn chỉ được xuất dữ liệu chi nhánh của mình.' });
    }
    const scope = userScope || (branch === 'all' ? null : branch);
    const rows = await loadEnrollmentOverview(req.user, { code_prefix: scope });
    await require('../utils/centerEnrollmentExcel').sendCenterEnrollmentExcel(res, rows, scope);
  } catch (err) {
    console.error('Center enrollment export failed:', err.code || err.name);
    res.status(500).json({ message: 'Không thể xuất Excel dữ liệu trung tâm.' });
  }
};

const getNextCode = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { subject, prefix } = req.query;
    if (!subject || !SUBJECTS[subject]) {
      return res.status(400).json({ message: 'Môn học không hợp lệ' });
    }
    const scope = getUserScope(req.user);
    const nextCode = await getNextStudentCode(conn, subject, scope || prefix);
    res.json({
      next_code: nextCode,
      subject,
      subject_label: SUBJECTS[subject],
      prefix: prefix || 'HG',
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  } finally {
    conn.release();
  }
};

const createEnrollment = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {
      subject, class_id, course_id, start_date,
      fullname, phone, zalo, code, link_user_id,
    } = req.body;

    let {tuition}=req.body;
    await require('../services/classTerm').ensureClassTerm();
    if (!subject || !SUBJECTS[subject]) {
      return res.status(400).json({ message: 'Môn học không hợp lệ' });
    }
    if (!class_id) {
      return res.status(400).json({ message: 'Vui lòng chọn lớp học' });
    }
    if (!start_date) {
      return res.status(400).json({ message: 'Vui lòng nhập ngày bắt đầu' });
    }
    if (!fullname?.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập họ tên' });
    }

    const [classes] = await conn.query('SELECT * FROM classes WHERE id = ?', [class_id]);
    if (classes.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy lớp học' });
    }
    if (!(await assertClassAccess(req.user, class_id, res, { manage: true }))) return;
    const classRow = classes[0];
    const auto=Boolean((classRow.class_term||classRow.class_fee!=null)&&classRow.management_type==='center')||classRow.class_kind==='enrichment';
    if(!course_id&&!auto)return res.status(400).json({message:'Vui lòng chọn khóa học'});
    if(auto)tuition={...tuition,base_fee:0,fee_before_discount:0,fee_after_discount:0,book_fee:tuition?.book_fee||0,
      planned_sessions:undefined,weekly_selection:undefined};
    const tuitionError = validateTuitionFields(tuition);
    if (tuitionError) {
      return res.status(400).json({ message: tuitionError });
    }

    const classSubject = resolveClassSubject(classRow);
    if (classSubject && classSubject !== subject) {
      return res.status(400).json({ message: 'Lớp học không thuộc môn đã chọn' });
    }

    const [courses] = course_id ? await conn.query(
      'SELECT * FROM training_courses WHERE id = ? AND is_active = TRUE',
      [course_id]
    ) : [[]];
    if (course_id && courses.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy khóa học' });
    }
    if (courses[0] && courses[0].subject !== subject) {
      return res.status(400).json({ message: 'Khóa học không thuộc môn đã chọn' });
    }

    const endDate = courses[0] ? addMonthsToDate(start_date, courses[0].duration_months) : null;
    if (courses[0] && !endDate) {
      return res.status(400).json({ message: 'Ngày bắt đầu không hợp lệ' });
    }

    let studentCode = code?.trim()?.toUpperCase();
    if (!studentCode) {
      const scope = getUserScope(req.user);
      studentCode = await getNextStudentCode(conn, subject, scope);
    }
    if (!validateStudentCodeFormat(studentCode)) {
      return res.status(400).json({ message: 'Mã học viên không hợp lệ (ví dụ: HGTA0001, EGTA0001)' });
    }
    try {
      assertStudentCodeInScope(req.user, studentCode);
    } catch (scopeErr) {
      return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
    }

    if(tuition?.weekly_selection?.length&&!tuition.planned_sessions)return res.status(400).json({message:'Nhập số buổi dự kiến toàn khóa để tạo lịch.'});
    if(tuition?.planned_sessions){await require('../services/courseStudyPlan').ensureStudyPlans();await require('../services/studyShifts').ensureShifts();}
    if (tuition?.billing_mode === 'session') await require('../services/sessionTuition').ensureSessionTuition();
    await conn.beginTransaction();

    let userId;
    try {
      const resolved = await resolveStudentUserForEnrollment(conn, {
        studentCode,
        fullname: fullname.trim(),
        phone,
        zalo,
        linkUserId: link_user_id,
      });
      userId = resolved.userId;
    } catch (resolveErr) {
      await conn.rollback();
      return res.status(resolveErr.status || 400).json({ message: resolveErr.message });
    }

    const [dupProfile] = await conn.query(
      'SELECT id FROM tuition_profiles WHERE student_code = ? AND subject = ?',
      [studentCode, subject]
    );
    if (dupProfile.length > 0) {
      await conn.rollback();
      return res.status(409).json({ message: 'Học viên đã có hồ sơ cho môn này' });
    }

    const [inClass] = await conn.query(
      'SELECT id FROM class_members WHERE class_id = ? AND user_id = ?',
      [class_id, userId]
    );
    if (inClass.length === 0) {
      await conn.query('INSERT INTO class_members (class_id, user_id) VALUES (?, ?)', [
        class_id, userId,
      ]);
    }

    const profileId = await insertTuitionProfile(conn, {
      studentCode,
      userId,
      fullname: fullname.trim(),
      subject,
      classId: class_id,
      classLabel: classRow.name,
      phone: phone?.trim() || null,
      zalo: zalo?.trim() || null,
      tuition: tuition || {},
      courseId: course_id || null,
      startDate: start_date,
      endDate, actor: req.user,
    });

    if(tuition?.planned_sessions)await require("../services/courseStudyPlan").saveCount(conn,profileId,tuition.planned_sessions,req.user.id,tuition.weekly_selection);
    await regenerateClassUsernames(conn, class_id);
    await conn.commit();

    const [[savedProfile]]=await conn.query("SELECT DATE_FORMAT(end_date,'%Y-%m-%d') AS end_date FROM tuition_profiles WHERE id=?",[profileId]);
    res.status(201).json({
      message: 'Thêm học viên thành công',
      id: profileId,
      user_id: userId,
      student_code: studentCode,
      end_date: savedProfile.end_date,
      class_id,
    });
  } catch (err) {
    await conn.rollback();
    if (err.status) return res.status(err.status).json({message:err.message});
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Học viên đã tồn tại hoặc trùng hồ sơ môn học' });
    }
    res.status(err.status || 500).json({ message: err.status ? err.message : 'Không thể lưu ghi danh.' });
  } finally {
    conn.release();
  }
};

const updateEnrollment = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {
      course_id, start_date, class_id, fullname, phone, zalo, tuition, code, student_code,
    } = req.body;

    if(tuition?.planned_sessions){await require("../services/courseStudyPlan").ensureStudyPlans();await require("../services/studyShifts").ensureShifts();}
    await require("../services/sessionTuition").ensureSessionTuition();
    await conn.beginTransaction();
    const [profiles] = await conn.query('SELECT * FROM tuition_profiles WHERE id = ? FOR UPDATE', [req.params.id]);
    if (profiles.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy hồ sơ học viên' });
    }
    const profile = profiles[0];
    if(profile.reservation)return res.status(409).json({message:'Hãy cho học viên học lại trước khi sửa ghi danh.'});
    for (const id of new Set([profile.class_id, class_id].filter(Boolean))) {
      if (!(await assertClassAccess(req.user, id, res, { manage: true, allowArchived:Number(id)===Number(profile.class_id)&&Number(id)!==Number(class_id) }))) return;
    }
    try {
      assertStudentCodeInScope(req.user, profile.student_code);
    } catch (scopeErr) {
      return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
    }

    let endDate = profile.end_date;
    let courseId = profile.course_id;

    if (course_id) {
      const [courses] = await conn.query('SELECT * FROM training_courses WHERE id = ?', [course_id]);
      if (courses.length === 0) {
        return res.status(404).json({ message: 'Không tìm thấy khóa học' });
      }
      if (courses[0].subject !== profile.subject) {
        return res.status(400).json({ message: 'Khóa học không cùng môn' });
      }
      courseId = course_id;
      const start = start_date || profile.start_date;
      if (start) {
        endDate = addMonthsToDate(start, courses[0].duration_months);
      }
    } else if (start_date && profile.course_id) {
      const [courses] = await conn.query('SELECT duration_months FROM training_courses WHERE id = ?', [
        profile.course_id,
      ]);
      if (courses.length > 0) {
        endDate = addMonthsToDate(start_date, courses[0].duration_months);
      }
    }

    const tuitionError = tuition ? validateTuitionFields(tuition) : null;
    if (tuitionError) {
      return res.status(400).json({ message: tuitionError });
    }

    const newCodeRaw = (student_code || code)?.trim()?.toUpperCase();
    if (newCodeRaw && newCodeRaw !== profile.student_code) {
      if (!validateStudentCodeFormat(newCodeRaw)) {
        await conn.rollback();
        return res.status(400).json({ message: 'Mã học viên không hợp lệ (ví dụ: HGTA0001, EGTA0001)' });
      }
      try {
        assertStudentCodeInScope(req.user, newCodeRaw);
      } catch (scopeErr) {
        await conn.rollback();
        return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
      }

      const [dupUser] = profile.user_id
        ? await conn.query(
          'SELECT id FROM users WHERE code = ? AND id != ?',
          [newCodeRaw, profile.user_id]
        )
        : await conn.query('SELECT id FROM users WHERE code = ?', [newCodeRaw]);
      if (dupUser.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: 'Mã học viên đã tồn tại' });
      }

      const [dupProfile] = await conn.query(
        'SELECT id FROM tuition_profiles WHERE student_code = ? AND subject = ? AND id != ?',
        [newCodeRaw, profile.subject, profile.id]
      );
      if (dupProfile.length > 0) {
        await conn.rollback();
        return res.status(409).json({ message: 'Mã học viên đã có hồ sơ cho môn này' });
      }

      await conn.query('UPDATE tuition_profiles SET student_code = ? WHERE id = ?', [
        newCodeRaw, profile.id,
      ]);

      if (profile.user_id) {
        await conn.query('UPDATE users SET code = ? WHERE id = ? AND code = ? AND (SELECT COUNT(*) FROM tuition_profiles WHERE user_id=?)=1', [newCodeRaw, profile.user_id, profile.student_code, profile.user_id]);
      }
    }

    if (fullname?.trim() && profile.user_id) {
      await conn.query(
        'UPDATE users SET fullname=?, phone=?, zalo=? WHERE id=?',
        [
          fullname.trim(),
          phone?.trim() || null,
          zalo?.trim() || null,
          profile.user_id,
        ]
      );
    }

    if (class_id && Number(class_id) !== Number(profile.class_id) && profile.user_id) {
      const [newClasses] = await conn.query('SELECT * FROM classes WHERE id = ?', [class_id]);
      if (newClasses.length === 0) {
        await conn.rollback();
        return res.status(404).json({ message: 'Không tìm thấy lớp học' });
      }
      const newSubject = resolveClassSubject(newClasses[0]);
      if (newSubject && newSubject !== profile.subject) {
        await conn.rollback();
        return res.status(400).json({ message: 'Lớp học không cùng môn' });
      }

      if (profile.class_id) {
        await conn.query('DELETE FROM class_members WHERE class_id = ? AND user_id = ?', [
          profile.class_id, profile.user_id,
        ]);
        await regenerateClassUsernames(conn, profile.class_id);
      }

      const [inClass] = await conn.query(
        'SELECT id FROM class_members WHERE class_id = ? AND user_id = ?',
        [class_id, profile.user_id]
      );
      if (inClass.length === 0) {
        await conn.query('INSERT INTO class_members (class_id, user_id) VALUES (?, ?)', [
          class_id, profile.user_id,
        ]);
      }
      await regenerateClassUsernames(conn, class_id);
    } else if (newCodeRaw && newCodeRaw !== profile.student_code && profile.class_id) {
      await regenerateClassUsernames(conn, profile.class_id);
    }

    const [classes] = class_id
      ? await conn.query('SELECT name FROM classes WHERE id = ?', [class_id])
      : [[]];

    let feeBefore = tuition ? parseAmount(tuition.fee_before_discount) : profile.fee_before_discount;
    let feeAfter = tuition ? parseAmount(tuition.fee_after_discount) : profile.fee_after_discount;
    const discountIdForFee = tuition?.discount_id ?? profile.discount_id;
    if (tuition) {
      const resolved = await resolveTuitionAmounts(conn, {
        fee_before_discount: tuition.fee_before_discount,
        fee_after_discount: tuition.fee_after_discount,
        discount_id: discountIdForFee,
      });
      feeBefore = resolved.feeBefore;
      feeAfter = resolved.feeAfter;
    }

    await conn.query(
      `UPDATE tuition_profiles SET
        fullname=COALESCE(?, fullname),
        course_id=?,
        class_id=COALESCE(?, class_id),
        class_label=COALESCE(?, class_label),
        enrichment_class=?, current_class=?,
        phone=?, zalo=?,
        base_fee=?, fee_before_discount=?, fee_after_discount=?, book_fee=?,
        discount_id=?, discount_reason=?,
        start_date=COALESCE(?, start_date),
        end_date=?,
        needs_fee_renewal=0,
        fee_renewal_note=NULL,
        fee_renewal_flagged_at=NULL,
        fee_renewal_flagged_by=NULL
       WHERE id=?`,
      [
        fullname?.trim() || null,
        courseId,
        class_id || null,
        classes[0]?.name || null,
        tuition?.enrichment_class?.trim() || profile.enrichment_class,
        tuition?.current_class?.trim() || profile.current_class,
        phone?.trim() ?? profile.phone,
        zalo?.trim() ?? profile.zalo,
        tuition ? parseAmount(tuition.base_fee) : profile.base_fee,
        feeBefore,
        feeAfter,
        tuition ? parseAmount(tuition.book_fee) : profile.book_fee,
        tuition?.discount_id ?? profile.discount_id,
        tuition?.discount_reason?.trim() ?? profile.discount_reason,
        start_date || null,
        endDate,
        req.params.id,
      ]
    );

    await require("../services/enrollmentBilling").updateEnrichment(conn,{profile,classId:class_id||profile.class_id,tuition,feeAfter,actor:req.user});
    if(tuition?.planned_sessions)await require("../services/courseStudyPlan").saveCount(conn,profile.id,tuition.planned_sessions,req.user.id,tuition.weekly_selection);
    await conn.commit();
    res.json({
      message: 'Cập nhật học viên thành công',
      end_date: endDate,
      student_code: newCodeRaw || profile.student_code,
    });
  } catch (err) {
    await conn.rollback();
    res.status(err.status||500).json({ message: err.status?err.message:'Lỗi hệ thống', error: err.message });
  } finally {
    await conn.rollback();
    conn.release();
  }
};

const transferStudent = async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const { class_id: newClassId, next_course: next, fee_policy:feePolicy='keep', student_code } = req.body;
    await require("../services/sessionTuition").ensureSessionTuition();
    await reservationService.ensureReservation();
    await terms.ensureClassTerm();
    await require('../services/receiptBooks').ensureReceiptBooks();
    await conn.beginTransaction();
    if(!['keep','destination'].includes(feePolicy))return res.status(400).json({message:'Chọn cách xử lý học phí.'});
    if (!newClassId) {
      return res.status(400).json({ message: 'Vui lòng chọn lớp mới' });
    }

    const [profiles] = await conn.query('SELECT * FROM tuition_profiles WHERE id = ? FOR UPDATE', [req.params.id]);
    if (profiles.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy học viên' });
    }
    const profile = profiles[0];
    if(profile.reservation)return res.status(409).json({message:'Hãy cho học viên học lại trước khi chuyển lớp.'});
    const newCode=String(student_code||profile.student_code).trim().toUpperCase();
    if(newCode!==profile.student_code){
      if(!validateStudentCodeFormat(newCode))return res.status(400).json({message:'Mã học viên không đúng mẫu.'});
      assertStudentCodeInScope(req.user,newCode);
      const [[used]]=await conn.query(`SELECT 1 AS used FROM tuition_profiles WHERE student_code=? AND id<>?
        UNION SELECT 1 FROM users WHERE UPPER(code)=? AND id<>? LIMIT 1`,[newCode,profile.id,newCode,profile.user_id]);
      if(used)return res.status(409).json({message:'Mã học viên đã được sử dụng.'});
    }
    for (const id of new Set([profile.class_id, newClassId].filter(Boolean))) {
      if (!(await assertClassAccess(req.user, id, res, { manage: true, allowArchived:Number(id)===Number(profile.class_id)&&Number(id)!==Number(newClassId) }))) return;
    }
    try {
      assertStudentCodeInScope(req.user, profile.student_code);
    } catch (scopeErr) {
      return res.status(scopeErr.status || 403).json({ message: scopeErr.message });
    }

    if (!profile.user_id) {
      return res.status(400).json({ message: 'Học viên chưa có tài khoản trong hệ thống' });
    }

    if (!next && Number(newClassId) === Number(profile.class_id)) {
      return res.status(400).json({ message: 'Học viên đã ở lớp này' });
    }

    const [newClasses] = await conn.query('SELECT * FROM classes WHERE id = ?', [newClassId]);
    if (newClasses.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy lớp đích' });
    }
    const newClass = newClasses[0];
    const newSubject = resolveClassSubject(newClass);
    if (newSubject !== profile.subject || newClass.class_kind==='enrichment') {
      return res.status(400).json({
        message: 'Lớp đích phải cùng môn học với hồ sơ học viên',
      });
    }

    const oldClassId = profile.class_id;
    let oldClassName = profile.class_label;

    const [[oldClass]] = oldClassId ? await conn.query('SELECT name,management_type FROM classes WHERE id=?',[oldClassId]) : [[]];
    if ((oldClass?.management_type||'center') !== (newClass.management_type||'center')) {
      return res.status(400).json({message:'Không chuyển hồ sơ học phí giữa lớp trong và ngoài trung tâm.'});
    }
    const [[plan]] = await conn.query('SELECT profile_id FROM tuition_session_plans WHERE profile_id=? LIMIT 1',[profile.id]);
    if (next && plan) return res.status(409).json({message:'Hồ sơ tính theo buổi: cần đối soát theo tháng, không thể mở khóa học phí cố định.'});
    const [[oldCourse]] = await conn.query('SELECT name FROM training_courses WHERE id=?',[profile.course_id]);
    const {courseSnapshot}=require('../services/receiptBooks');
    const [priorReceipts]=await conn.query('SELECT * FROM tuition_payments WHERE profile_id=? ORDER BY id FOR UPDATE',[profile.id]);
    const {receiptCourseProfile}=require('../utils/tuitionReceiptHelpers');
    for(const payment of priorReceipts.filter(row=>!row.course_snapshot)){
      const historical=receiptCourseProfile(payment,{...profile,course_name:oldCourse?.name},priorReceipts);
      await conn.query('UPDATE tuition_payments SET course_snapshot=? WHERE id=?',[courseSnapshot(historical),payment.id]);
    }
    if(!next&&feePolicy==='destination'){
      if(plan)return res.status(409).json({message:'Hồ sơ theo buổi cần đối soát trước khi áp học phí lớp mới.'});
      const quote=terms.quote(newClass,terms.today());
      if(!quote)return res.status(409).json({message:'Lớp đích cần có lịch tuần, thời hạn và học phí toàn khóa.'});
      const debt=require('../utils/tuitionHelpers').computeDebt(profile,priorReceipts);
      if(quote.fee<Number(debt.current_tuition_paid??debt.tuition_paid))return res.status(409).json({message:'Học phí lớp mới thấp hơn số học phí đã đóng. Hãy giữ học phí hoặc đối soát khoản đã thu trước.'});
      await conn.query(`UPDATE tuition_profiles SET base_fee=?,fee_before_discount=?,fee_after_discount=?,discount_id=NULL,
        discount_reason=NULL,end_date=? WHERE id=?`,[quote.fee,quote.fee,quote.fee,quote.endDate||profile.end_date,profile.id]);
    }
    if (next) {
      const validDate = v => typeof v==='string' && /^20\d{2}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
      const [[course]] = await conn.query('SELECT id,name,duration_months FROM training_courses WHERE id=? AND subject=? AND is_active=1',[next.course_id,profile.subject]);
      if (!course || !validDate(next.start_date) || ![next.tuition,next.books].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=9999999999)) {
        return res.status(400).json({message:'Chọn khóa, ngày bắt đầu và số tiền hợp lệ.'});
      }
      const end = addMonthsToDate(next.start_date, course.duration_months);
      const payments=priorReceipts;
      const history = archiveCourse({...profile,linked_class_name:oldClass?.name,course_name:oldCourse?.name},payments);
      const cutoff=history[history.length-1].cutoff_payment_id;
      await conn.query(`UPDATE tuition_profiles SET course_transfer_history=?,cycle_after_payment_id=?,course_id=?,start_date=?,end_date=?,
        base_fee=?,fee_before_discount=?,fee_after_discount=?,book_fee=?,discount_id=NULL,discount_reason=NULL,
        enrichment_class=NULL,needs_fee_renewal=0,fee_renewal_note=NULL,fee_renewal_flagged_at=NULL,fee_renewal_flagged_by=NULL WHERE id=?`,
        [JSON.stringify(history),cutoff,course.id,next.start_date,end,next.tuition,next.tuition,next.tuition,next.books,profile.id]);
    }

    if (oldClassId && Number(oldClassId)!==Number(newClassId)) {
      const [oldClasses] = await conn.query('SELECT name FROM classes WHERE id = ?', [oldClassId]);
      oldClassName = oldClasses[0]?.name || oldClassName;
      await conn.query('DELETE FROM class_members WHERE class_id = ? AND user_id = ?', [
        oldClassId, profile.user_id,
      ]);
    }

    const [inNew] = await conn.query(
      'SELECT id FROM class_members WHERE class_id = ? AND user_id = ?',
      [newClassId, profile.user_id]
    );
    if (inNew.length === 0) {
      await conn.query('INSERT INTO class_members (class_id, user_id) VALUES (?, ?)', [
        newClassId, profile.user_id,
      ]);
    }

    await conn.query(
      `UPDATE tuition_profiles SET class_id = ?, class_label = ?, current_class = ?, student_code=? WHERE id = ?`,
      [newClassId, newClass.name, newClass.name, newCode, profile.id]
    );

    if (!next) {
      if (oldClassId) await regenerateClassUsernames(conn, oldClassId);
      await regenerateClassUsernames(conn, newClassId);
    }

    await logAction({
      actorId: req.user.id,
      action: 'update',
      resourceType: 'class_member',
      resourceId: profile.user_id,
      resourceLabel: profile.fullname,
      metadata: {
        transfer: true,
        fee_policy:next?'renew':feePolicy, new_student_code:newCode,
        profile_id: profile.id,
        student_code: profile.student_code,
        from_class_id: oldClassId,
        from_class_name: oldClassName,
        to_class_id: Number(newClassId),
        to_class_name: newClass.name,
      },
      conn,
    });

    await conn.commit();
    res.json({
      message: `Đã chuyển "${profile.fullname}" sang lớp "${newClass.name}"`,
      class_id: Number(newClassId),
      class_name: newClass.name,
    });
  } catch (err) {
    await conn.rollback();
    res.status(err.status||(err.code==='ER_DUP_ENTRY'?409:500)).json({ message:err.status?err.message:err.code==='ER_DUP_ENTRY'?'Mã học viên đã được sử dụng.':'Không thể chuyển lớp.' });
  } finally {
    await conn.rollback();
    conn.release();
  }
};

const changeReservation=async(req,res)=>{
  let conn;
  try{
    await reservationService.ensureReservation();
    await require('../services/receiptBooks').ensureReceiptBooks();
    conn=await pool.getConnection();
    await conn.beginTransaction();
    const [[profile]]=await conn.query(`${PROFILE_SELECT} WHERE tp.id=?${CENTER_TUITION} FOR UPDATE`,[req.params.id]);
    if(!profile)return res.status(404).json({message:'Không tìm thấy hồ sơ.'});
    assertStudentCodeInScope(req.user,profile.student_code);
    if(profile.class_id&&!(await assertClassAccess(req.user,profile.class_id,res,{manage:true})))return;
    const action=req.body?.action;
    if(!['pause','resume'].includes(action))return res.status(400).json({message:'Thao tác bảo lưu không hợp lệ.'});
    const result=reservationService.calculateReservation(profile,action==='resume');
    if(action==='resume'){
      const [payments]=await conn.query('SELECT * FROM tuition_payments WHERE profile_id=? ORDER BY id FOR UPDATE',[profile.id]);
      const {courseSnapshot}=require('../services/receiptBooks');
      const {receiptCourseProfile}=require('../utils/tuitionReceiptHelpers');
      for(const payment of payments.filter(item=>!item.course_snapshot)){
        await conn.query('UPDATE tuition_payments SET course_snapshot=? WHERE id=?',[
          courseSnapshot(receiptCourseProfile(payment,profile,payments)),payment.id]);
      }
    }
    await conn.query('UPDATE tuition_profiles SET reservation=?,end_date=?,reservation_history=? WHERE id=?',[
      result.reservation?JSON.stringify(result.reservation):null,result.endDate,JSON.stringify(result.history),profile.id]);
    await logAction({conn,actorId:req.user.id,action:'update',resourceType:'tuition_profile',resourceId:profile.id,
      resourceLabel:profile.fullname,metadata:{reservation_action:action,remaining_days:(result.reservation||reservationService.reservation(profile.reservation)).remaining_days,end_date:result.endDate}});
    await conn.commit();
    res.json(result);
  }catch(error){
    res.status(error.status||500).json({message:error.status?error.message:'Không thể cập nhật bảo lưu.'});
  }finally{if(conn){try{await conn.rollback();}finally{conn.release();}}}
};

const reconcileDuplicates = async (_req, res) => {
  try {
    const merged = await mergeDuplicateStudentsByPhone(pool);
    res.json({
      message: merged > 0
        ? `Đã gộp ${merged} tài khoản học viên trùng SĐT/tên.`
        : 'Không có tài khoản trùng cần gộp.',
      merged,
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

module.exports = {
  getOverview,
  exportCenterExcel,
  getNextCode,
  createEnrollment,
  updateEnrollment,
  transferStudent,changeReservation,
  reconcileDuplicates,
};
