const XLSX = require('xlsx');
const pool = require('../config/db');
const { buildStudentUsername, extractStudentNumber, ensureUniqueUsername, regenerateClassUsernames } = require('../utils/username');
const { assertStudentCodeInScope } = require('../utils/adminScope');
const { normalizeHeader, parseAmount, resolveTuitionAmounts } = require('../utils/tuitionHelpers');
const { inferSubjectFromClassName } = require('../utils/studentCode');
const { addMonthsToDate } = require('../utils/dateHelpers');
const { insertTuitionProfile } = require('../utils/tuitionProfileDb');
const { resolveStudentUserForEnrollment } = require('../utils/studentIdentity');

const HEADER_MAP = {
  'ma hoc vien': 'code',
  'mã học viên': 'code',
  'ma hs': 'code',
  'ma hv': 'code',
  'ho ten': 'fullname',
  'họ tên': 'fullname',
  'ho va ten': 'fullname',
  'ma lop': 'classCode',
  'mã lớp': 'classCode',
  'so dien thoai': 'phone',
  'số điện thoại': 'phone',
  'sdt': 'phone',
  'zalo': 'zalo',
  'khoa hoc': 'courseName',
  'khóa học': 'courseName',
  'ngay bat dau': 'start_date',
  'ngày bắt đầu': 'start_date',
  'lop tang cuong': 'enrichment_class',
  'lớp tăng cường': 'enrichment_class',
  'dang hoc lop': 'current_class',
  'đang học lớp': 'current_class',
  'hoc phi ban dau': 'base_fee',
  'học phí ban đầu': 'base_fee',
  'hoc phi truoc giam': 'fee_before_discount',
  'học phí trước giảm': 'fee_before_discount',
  'hoc phi sau giam': 'fee_after_discount',
  'học phí sau giảm': 'fee_after_discount',
  'phi sach': 'book_fee',
  'phí sách': 'book_fee',
  'muc giam': 'discount_name',
  'mức giảm': 'discount_name',
  'so buoi du kien': 'planned_sessions',
  'chu nhat': 'shift_0',
  'thu 2': 'shift_1',
  'thu 3': 'shift_2',
  'thu 4': 'shift_3',
  'thu 5': 'shift_4',
  'thu 6': 'shift_5',
  'thu 7': 'shift_6',
  'ly do giam': 'discount_reason',
  'lý do giảm': 'discount_reason',
};

function resolveClassSubject(classRow) {
  if (classRow?.subject) return classRow.subject;
  return inferSubjectFromClassName(classRow?.name || '');
}

function parseDateString(str) {
  const s = String(str).trim();
  if (!s) return '';
  const dmy = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const ymd = s.match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return s;
}

function parseCellValue(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number') {
    if (value > 30000 && value < 70000 && XLSX.SSF?.parse_date_code) {
      const dc = XLSX.SSF.parse_date_code(value);
      if (dc) {
        return `${dc.y}-${String(dc.m).padStart(2, '0')}-${String(dc.d).padStart(2, '0')}`;
      }
    }
    return String(value);
  }
  const str = String(value).trim();
  if (/^\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4}$/.test(str) || /^\d{4}[\/.\-]\d{1,2}[\/.\-]\d{1,2}$/.test(str)) {
    return parseDateString(str);
  }
  return str;
}

function toUsernameFromName(fullname, code, username, fallbackOrdinal) {
  const studentNumber = extractStudentNumber(code, username, fallbackOrdinal);
  return buildStudentUsername(fullname, studentNumber);
}

function parseSheet(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: true });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  if (rows.length < 2) return [];

  const headerRow = rows[0];
  const colMap = {};
  headerRow.forEach((cell, idx) => {
    const key = HEADER_MAP[normalizeHeader(cell)];
    if (key) colMap[key] = idx;
  });

  if (colMap.code === undefined || colMap.fullname === undefined) {
    throw new Error('File Excel thiếu cột "Mã học viên" hoặc "Họ tên"');
  }

  return rows.slice(1).map((row, index) => {
    const get = (key) => {
      const idx = colMap[key];
      return idx === undefined ? '' : parseCellValue(row[idx]);
    };
    const code = get('code').toUpperCase();
    return {
      rowNumber: index + 2,
      code,
      fullname: get('fullname'),
      classCode: get('classCode'),
      phone: get('phone'),
      zalo: get('zalo'),
      courseName: get('courseName'),
      start_date: get('start_date'),
      enrichment_class: get('enrichment_class'),
      current_class: get('current_class'),
      base_fee: get('base_fee'),
      fee_before_discount: get('fee_before_discount'),
      fee_after_discount: get('fee_after_discount'),
      book_fee: get('book_fee'),
      discount_name: get('discount_name'),
      discount_reason: get('discount_reason'),
      planned_sessions:get('planned_sessions'),
      ...Object.fromEntries(Array.from({length:7},(_,i)=>['shift_'+i,get('shift_'+i)])),
    };
  }).filter((r) => r.code || r.fullname);
}

function hasTuitionData(row) {
  return Boolean(
    row.courseName || row.start_date || row.base_fee || row.fee_before_discount
    || row.fee_after_discount || row.book_fee || row.discount_name
  );
}

function validateTuitionRow(row) {
  const required = [
    ['courseName', 'khóa học'],
    ['start_date', 'ngày bắt đầu'],
    ['base_fee', 'học phí ban đầu'],
    ['fee_before_discount', 'học phí trước giảm'],
    ['book_fee', 'phí sách'],
  ];
  for (const [field, label] of required) {
    const value = row[field];
    if (value === '' || value === null || value === undefined) {
      return `Vui lòng nhập ${label}`;
    }
    if (field !== 'courseName' && field !== 'start_date' && (Number.isNaN(Number(value)) || Number(value) < 0)) {
      return `${label} không hợp lệ`;
    }
  }
  if (!row.fee_after_discount && !row.discount_name && !row.fee_before_discount) {
    return 'Vui lòng nhập học phí sau giảm';
  }
  if (row.discount_name && !String(row.discount_reason || '').trim()) {
    return 'Vui lòng nhập lý do giảm khi chọn mức giảm';
  }
  return null;
}

async function resolveDiscount(conn, name) {
  if (!name) return { id: null, inlinePercent: null };
  const trimmed = String(name).trim();

  const [byName] = await conn.query(
    'SELECT id FROM fee_discounts WHERE name = ? AND is_active = TRUE LIMIT 1',
    [trimmed]
  );
  if (byName.length > 0) return { id: byName[0].id, inlinePercent: null };

  const pctMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*%$/);
  if (pctMatch) {
    const pct = parseFloat(pctMatch[1].replace(',', '.'));
    const [byPct] = await conn.query(
      `SELECT id FROM fee_discounts
       WHERE discount_type = 'percent' AND discount_value = ? AND is_active = TRUE LIMIT 1`,
      [pct]
    );
    if (byPct.length > 0) return { id: byPct[0].id, inlinePercent: null };
    return { id: null, inlinePercent: pct };
  }

  return { id: null, inlinePercent: null };
}

async function normalizeTuitionRow(conn, row) {
  if (!row.fee_after_discount && row.fee_before_discount) {
    row.fee_after_discount = row.fee_before_discount;
  }
  if (row.discount_name) {
    const { id: discountId, inlinePercent } = await resolveDiscount(conn, row.discount_name);
    if (discountId) {
      const { feeAfter } = await resolveTuitionAmounts(conn, {
        fee_before_discount: row.fee_before_discount,
        discount_id: discountId,
      });
      row.fee_after_discount = String(feeAfter);
      row._discountId = discountId;
    } else if (inlinePercent != null && row.fee_before_discount) {
      const before = parseAmount(row.fee_before_discount);
      row.fee_after_discount = String(Math.max(0, Math.round(before - (before * inlinePercent) / 100)));
      row._discountId = null;
    }
  }
}

async function matchClass(classId, classCode, currentClass) {
  if (!classCode) return currentClass;
  const normalized = String(classCode).trim().toLowerCase();
  const matches = [
    String(currentClass.id) === normalized,
    String(currentClass.code || '').toLowerCase() === normalized,
    String(currentClass.name || '').toLowerCase() === normalized,
  ];
  if (!matches.some(Boolean)) {
    throw new Error(`Mã lớp "${classCode}" không khớp lớp hiện tại`);
  }
  return currentClass;
}

async function lookupDiscount(conn, name) {
  const { id } = await resolveDiscount(conn, name);
  return id;
}

async function lookupCourse(conn, name, subject) {
  if (!name) return null;
  const trimmed = name.trim();
  let [rows] = await conn.query(
    'SELECT id, duration_months, subject, name FROM training_courses WHERE TRIM(name) = ? AND is_active = TRUE LIMIT 1',
    [trimmed]
  );
  if (rows.length === 0) {
    [rows] = await conn.query(
      'SELECT id, duration_months, subject, name FROM training_courses WHERE name LIKE ? AND is_active = TRUE LIMIT 1',
      [`%${trimmed}%`]
    );
  }
  if (rows.length === 0) return null;
  if (subject && rows[0].subject !== subject) {
    throw new Error(`Khóa học "${name}" không thuộc môn của lớp (${subject})`);
  }
  return rows[0];
}

async function upsertTuitionFromImport(conn, {
  row, userId, studentCode, fullname, classRow, actorId,
}) {
  await normalizeTuitionRow(conn, row);
  const tuitionError = validateTuitionRow(row);
  if (tuitionError) throw new Error(tuitionError);

  const course = await lookupCourse(conn, row.courseName, null);
  if (!course) throw new Error(`Không tìm thấy khóa học "${row.courseName}"`);

  const subject = resolveClassSubject(classRow) || course.subject;
  if (!subject) {
    throw new Error('Không xác định được môn học — gán môn cho lớp hoặc kiểm tra tên khóa học');
  }

  const discountId = row._discountId !== undefined
    ? row._discountId
    : (await resolveDiscount(conn, row.discount_name)).id;
  const endDate = addMonthsToDate(row.start_date, course.duration_months);
  if (!endDate) throw new Error(`Ngày bắt đầu không hợp lệ: "${row.start_date}"`);

  const tuition = {
    base_fee: row.base_fee,
    fee_before_discount: row.fee_before_discount,
    fee_after_discount: row.fee_after_discount,
    book_fee: row.book_fee,
    discount_id: discountId,
    discount_reason: row.discount_reason,
    enrichment_class: row.enrichment_class,
    current_class: row.current_class || classRow.name,
  };

  const [existing] = await conn.query(
    'SELECT id FROM tuition_profiles WHERE student_code = ? AND subject = ?',
    [studentCode, subject]
  );

  if (existing.length > 0) {
    const { feeBefore, feeAfter } = await resolveTuitionAmounts(conn, {
      fee_before_discount: row.fee_before_discount,
      fee_after_discount: row.fee_after_discount,
      discount_id: discountId,
    });
    await conn.query(
      `UPDATE tuition_profiles SET
        user_id=?, fullname=?, course_id=?, class_id=?, class_label=?,
        enrichment_class=?, current_class=?, phone=?, zalo=?,
        base_fee=?, fee_before_discount=?, fee_after_discount=?, book_fee=?,
        discount_id=?, discount_reason=?, start_date=?, end_date=?
       WHERE id=?`,
      [
        userId, fullname, course.id, classRow.id, classRow.name,
        tuition.enrichment_class || null, tuition.current_class || null,
        row.phone || null, row.zalo || null,
        parseAmount(row.base_fee), feeBefore, feeAfter, parseAmount(row.book_fee),
        discountId, row.discount_reason || null, row.start_date, endDate,
        existing[0].id,
      ]
    );
    if(row.planned_sessions)await require('../services/courseStudyPlan').saveCount(conn,existing[0].id,row.planned_sessions,actorId,row._weekly.length?row._weekly:undefined);
    return 'updated';
  }

  const profileId=await insertTuitionProfile(conn, {
    studentCode,
    userId,
    fullname,
    subject,
    classId: classRow.id,
    classLabel: classRow.name,
    phone: row.phone,
    zalo: row.zalo,
    tuition,
    courseId: course.id,
    startDate: row.start_date,
    endDate,
  });
  if(row.planned_sessions)await require('../services/courseStudyPlan').saveCount(conn,profileId,row.planned_sessions,actorId,row._weekly.length?row._weekly:undefined);
  return 'created';
}

const importStudents = async (req, res) => {
  const conn = await pool.getConnection();
  let filePath = req.file?.path;
  let isAdmin = req.user.role === 'admin';

  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Vui lòng chọn file Excel' });
    }

    const [classes] = await conn.query('SELECT id, name, code, subject FROM classes WHERE id = ?', [req.params.id]);
    if (classes.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy lớp học' });
    }
    const currentClass = classes[0];
    if(!isAdmin&&req.user.role==='teacher'){const {ensureDepartments,managerStatus}=require('../services/staffDepartments');await ensureDepartments();isAdmin=await managerStatus(pool,req.user.id);}
    const study=require('../services/courseStudyPlan'),shifts=require('../services/studyShifts');
    await study.ensureStudyPlans();await shifts.ensureShifts();await require('../services/classTerm').ensureClassTerm();
    const catalog=await shifts.listShifts(conn);

    const rows = parseSheet(req.file.path);
    if (rows.length === 0) {
      return res.status(400).json({ message: 'File Excel không có dữ liệu học viên' });
    }

    const results = {
      imported: 0,
      updated: 0,
      skipped: 0,
      tuition_created: 0,
      tuition_updated: 0,
      tuition_failed: 0,
      errors: [],
      tuition_errors: [],
    };
    const pendingUserIds = [];

    await conn.beginTransaction();

    for (const row of rows) {
      try {
        if (!row.code || !row.fullname) {
          results.errors.push({ row: row.rowNumber, message: 'Thiếu mã học viên hoặc họ tên' });
          results.skipped++;
          continue;
        }

        await matchClass(req.params.id, row.classCode, currentClass);
        row._weekly=shifts.importWeekly(row,currentClass.id);
        if(row._weekly.length||row.planned_sessions){
          if(!isAdmin)throw new Error('Chỉ admin hoặc quản lý được nhập lịch học.');
          study.validatePlan(Number(row.planned_sessions),shifts.resolveWeekly(row._weekly,catalog,[currentClass]),[currentClass]);
          if(!hasTuitionData(row))throw new Error('Nhập đầy đủ khóa học và học phí để tạo lịch toàn khóa.');
        }

        try {
          assertStudentCodeInScope(req.user, row.code);
        } catch (scopeErr) {
          results.errors.push({ row: row.rowNumber, message: scopeErr.message });
          results.skipped++;
          continue;
        }

        let userId;
        try {
          const resolved = await resolveStudentUserForEnrollment(conn, {
            studentCode: row.code,
            fullname: row.fullname,
            phone: row.phone,
            zalo: row.zalo,
          });
          userId = resolved.userId;
          if (resolved.isNewUser) results.imported++;
          else results.updated++;
        } catch (resolveErr) {
          results.errors.push({ row: row.rowNumber, message: resolveErr.message });
          results.skipped++;
          continue;
        }

        const [member] = await conn.query(
          'SELECT id FROM class_members WHERE class_id = ? AND user_id = ?',
          [req.params.id, userId]
        );
        if (member.length === 0) {
          await conn.query(
            'INSERT INTO class_members (class_id, user_id) VALUES (?, ?)',
            [req.params.id, userId]
          );
        }

        if (isAdmin && hasTuitionData(row)) {
          await conn.query("SAVEPOINT import_tuition");
          try {
            const tuitionResult = await upsertTuitionFromImport(conn, {
              row,
              userId,
              studentCode: row.code,
              fullname: row.fullname,
              classRow: currentClass, actorId:req.user.id,
            });
            if (tuitionResult === 'created') results.tuition_created++;
            else results.tuition_updated++;
          } catch (tuitionErr) {
            await conn.query("ROLLBACK TO SAVEPOINT import_tuition");
            results.tuition_errors.push({ row: row.rowNumber, message: tuitionErr.message });
            results.tuition_failed++;
          }
        }

        pendingUserIds.push(userId);
      } catch (rowErr) {
        results.errors.push({ row: row.rowNumber, message: rowErr.message });
        results.skipped++;
      }
    }

    await regenerateClassUsernames(conn, req.params.id);

    await conn.commit();

    const tuitionMsg = isAdmin && (results.tuition_created || results.tuition_updated)
      ? `, học phí: ${results.tuition_created} mới / ${results.tuition_updated} cập nhật`
      : '';
    const tuitionFailMsg = results.tuition_failed
      ? ` (${results.tuition_failed} dòng học phí lỗi — xem chi tiết bên dưới)`
      : '';

    res.json({
      message: `Import thành công: ${results.imported} học viên mới, ${results.updated} cập nhật${tuitionMsg}${tuitionFailMsg}`,
      ...results,
    });
  } catch (err) {
    await conn.rollback();
    res.status(400).json({ message: err.message || 'Không thể import file Excel' });
  } finally {
    conn.release();
    if (filePath) {
      try { require('fs').unlinkSync(filePath); } catch { /* ignore */ }
    }
  }
};

const downloadTemplate = async (req, res) => {
  try {
    const shifts=require('../services/studyShifts');await shifts.ensureShifts();
    const catalog=await shifts.listShifts(pool);
    const headers=['Mã học viên','Họ tên','Mã lớp','Số điện thoại','Zalo','Khóa học','Ngày bắt đầu','Lớp tăng cường','Đang học lớp','Học phí ban đầu','Học phí trước giảm','Học phí sau giảm','Phí sách','Mức giảm','Lý do giảm','Số buổi dự kiến','Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7','Chủ nhật'];
    const ExcelJS=require('exceljs'),workbook=new ExcelJS.Workbook();
    const ws=workbook.addWorksheet('Hoc vien',{views:[{state:'frozen',ySplit:1}]});
    ws.addRow(headers);
    const list=workbook.addWorksheet('Danh muc ca');list.addRow(['Mã ca','Tên ca','Giờ bắt đầu','Giờ kết thúc','Số tiết']);
    for(const s of catalog)list.addRow([s.code,s.name,s.start,s.end,s.periods]);
    const guide=workbook.addWorksheet('Huong dan');guide.addRow(['Điền thông tin học viên vào sheet Hoc vien. Số buổi dự kiến là tổng toàn khóa. Chọn mã ca cho các thứ học. Bỏ trống ngày không học.']);guide.addRow(['Danh mục ca do admin thiết lập. File không tạo chỗ đăng ký thực tế.']);
    if(catalog.length){workbook.definedNames.add("'Danh muc ca'!$A$2:$A$"+(catalog.length+1),'DanhSachCa');for(let r=2;r<=500;r++)for(let col=17;col<=23;col++)ws.getCell(r,col).dataValidation={type:'list',allowBlank:true,formulae:['DanhSachCa'],showErrorMessage:true,errorTitle:'Ca không hợp lệ',error:'Chọn mã ca trong danh sách.'};}
    for(const sheet of [ws,list,guide]){
      sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};
      sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF224A83'}};
      sheet.getRow(1).height=30;
      sheet.columns.forEach(col=>{col.width=sheet===guide?110:22;});
    }
    const buffer=await workbook.xlsx.writeBuffer();

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=mau-import-hoc-vien.xlsx');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

module.exports = { importStudents, downloadTemplate };
