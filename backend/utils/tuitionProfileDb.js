const { parseAmount, resolveTuitionAmounts } = require('./tuitionHelpers');

// Legacy imports may identify a class by label without a foreign key.
const CENTER_TUITION = ` AND NOT EXISTS (SELECT 1 FROM classes private_class
  WHERE private_class.management_type='external' AND (private_class.id=tp.class_id OR
    (tp.class_id IS NULL AND NULLIF(TRIM(tp.class_label),'') IS NOT NULL AND
      (private_class.name=TRIM(tp.class_label) OR private_class.code=TRIM(tp.class_label)))))`;

const PROFILE_SELECT = `
  SELECT tp.*,
    tc.name AS course_name,
    tc.duration_months AS course_duration_months,
    fd.name AS discount_name,
    c.name AS linked_class_name,
    c.subject AS class_subject
  FROM tuition_profiles tp
  LEFT JOIN training_courses tc ON tp.course_id = tc.id
  LEFT JOIN fee_discounts fd ON tp.discount_id = fd.id
  LEFT JOIN classes c ON tp.class_id = c.id
`;

async function insertTuitionProfile(conn, {
  studentCode, userId, fullname, subject, classId, classLabel,
  phone, zalo, tuition, courseId, startDate, endDate, actor,
}) {
  await require('./withdrawnStudents').assertCodeNotWithdrawn(conn, studentCode);
  tuition={...tuition,...(tuition.billing_mode==='session'?{billing_mode:'course'}:{})};
  const terms = require('../services/classTerm');
  const [[classRow]] = await conn.query('SELECT * FROM classes WHERE id=? FOR UPDATE',[classId]);
  const quote = classRow && terms.quote(classRow,startDate);
  if(quote){
    startDate=quote.startDate;
    endDate=quote.endDate||endDate;
    tuition={...tuition,base_fee:quote.fee,fee_before_discount:quote.fee,fee_after_discount:quote.fee,
      billing_mode:tuition.enrichment_class_id?'course':undefined};
  }
  if(classRow?.class_kind==='enrichment'){
    tuition={...tuition,base_fee:0,fee_before_discount:0,fee_after_discount:0,book_fee:0,
      billing_mode:undefined,discount_id:null,discount_reason:null};
  }
  const { feeBefore, feeAfter } = await resolveTuitionAmounts(conn, {
    fee_before_discount: tuition.fee_before_discount,
    fee_after_discount: tuition.fee_after_discount,
    discount_id: tuition.discount_id,
  });

  const [result] = await conn.query(
    `INSERT INTO tuition_profiles
     (student_code, user_id, fullname, subject, course_id, class_id, class_label,
      enrichment_class, current_class, phone, zalo, base_fee, fee_before_discount,
      fee_after_discount, book_fee, discount_id, discount_reason, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      studentCode.trim(),
      userId,
      fullname.trim(),
      subject,
      courseId || null,
      classId,
      classLabel || null,
      tuition.enrichment_class?.trim() || null,
      tuition.current_class?.trim() || null,
      phone?.trim() || null,
      zalo?.trim() || null,
      parseAmount(tuition.base_fee),
      feeBefore,
      feeAfter,
      parseAmount(tuition.book_fee),
      tuition.discount_id || null,
      tuition.discount_reason?.trim() || null,
      startDate || null,
      endDate || null,
    ]
  );
  if (tuition.billing_mode && classRow?.class_kind !== 'enrichment') await require("../services/enrollmentBilling").configureEnrollment(conn,{profileId:result.insertId,userId,classId,subject,tuition,feeAfter,startDate,actor});
  return result.insertId;
}

module.exports = {
  PROFILE_SELECT,
  CENTER_TUITION,
  insertTuitionProfile,
};
