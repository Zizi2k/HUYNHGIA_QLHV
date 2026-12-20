const pool = require('./db');

const ONLINE_SESSIONS_SQL = `
CREATE TABLE IF NOT EXISTS online_sessions (
  id INT PRIMARY KEY AUTO_INCREMENT,
  class_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  room_code VARCHAR(100) NOT NULL UNIQUE,
  created_by INT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP NULL,
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
)`;

const TUITION_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS fee_discounts (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  discount_type ENUM('fixed', 'percent') NOT NULL DEFAULT 'fixed',
  discount_value DECIMAL(12, 2) NOT NULL DEFAULT 0,
  default_reason TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)`,
  `CREATE TABLE IF NOT EXISTS tuition_profiles (
  id INT PRIMARY KEY AUTO_INCREMENT,
  student_code VARCHAR(50) NOT NULL,
  user_id INT DEFAULT NULL,
  fullname VARCHAR(100) NOT NULL,
  subject ENUM('chinese', 'english', 'computer', 'vietnamese') NOT NULL,
  class_id INT DEFAULT NULL,
  class_label VARCHAR(100),
  enrichment_class VARCHAR(100),
  current_class VARCHAR(100),
  phone VARCHAR(20),
  zalo VARCHAR(100),
  base_fee DECIMAL(12, 2) DEFAULT 0,
  fee_before_discount DECIMAL(12, 2) DEFAULT 0,
  fee_after_discount DECIMAL(12, 2) DEFAULT 0,
  book_fee DECIMAL(12, 2) DEFAULT 0,
  discount_id INT DEFAULT NULL,
  discount_reason TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY unique_student_subject (student_code, subject),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL,
  FOREIGN KEY (discount_id) REFERENCES fee_discounts(id) ON DELETE SET NULL
)`,
  `CREATE TABLE IF NOT EXISTS tuition_payments (
  id INT PRIMARY KEY AUTO_INCREMENT,
  profile_id INT NOT NULL,
  payment_type ENUM('tuition', 'book') NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  method ENUM('cash', 'transfer') NOT NULL DEFAULT 'cash',
  payment_date DATE NOT NULL,
  period_month CHAR(7) NOT NULL,
  note TEXT,
  recorded_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (profile_id) REFERENCES tuition_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (recorded_by) REFERENCES users(id) ON DELETE CASCADE
)`,
  `CREATE TABLE IF NOT EXISTS tuition_periods (
  id INT PRIMARY KEY AUTO_INCREMENT,
  period_month CHAR(7) NOT NULL,
  subject ENUM('chinese', 'english', 'computer', 'vietnamese') NOT NULL,
  title VARCHAR(255),
  note TEXT,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY unique_period_subject (period_month, subject),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
)`,
];

async function ensureSchema() {
  try {
  await require("../utils/classArchive").ensureClassArchive();
  await pool.query(ONLINE_SESSIONS_SQL);
  for (const stmt of TUITION_STATEMENTS) {
    await pool.query(stmt);
  }
  try {
    await pool.query("ALTER TABLE classes ADD COLUMN class_kind ENUM('main','enrichment') NOT NULL DEFAULT 'main'");
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }
  try {
    await pool.query("ALTER TABLE classes ADD COLUMN management_type ENUM('center','external') NOT NULL DEFAULT 'center'");
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }
  try {
    await pool.query(
      `ALTER TABLE classes ADD COLUMN subject ENUM('chinese', 'english', 'computer', 'vietnamese') NULL AFTER description`
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS training_courses (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    subject ENUM('chinese', 'english', 'computer', 'vietnamese') NOT NULL,
    duration_months INT NOT NULL DEFAULT 3,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`);

  for (const col of ['course_id INT NULL', 'start_date DATE NULL', 'end_date DATE NULL', 'cycle_after_payment_id INT NOT NULL DEFAULT 0', 'course_transfer_history JSON NULL']) {
    try {
      await pool.query(`ALTER TABLE tuition_profiles ADD COLUMN ${col}`);
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS tuition_cycle_history (
    id INT AUTO_INCREMENT PRIMARY KEY, profile_id INT NOT NULL, closed_by INT NOT NULL,
    last_payment_id INT NOT NULL, snapshot JSON NOT NULL, closed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY profile_cycle (profile_id,last_payment_id)
  ) ENGINE=InnoDB`);

  try {
    await pool.query(
      `ALTER TABLE tuition_profiles ADD CONSTRAINT fk_tuition_course
       FOREIGN KEY (course_id) REFERENCES training_courses(id) ON DELETE SET NULL`
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME' && err.code !== 'ER_FK_DUP_NAME') throw err;
  }

  try {
    await pool.query(
      `ALTER TABLE tuition_payments
       MODIFY COLUMN payment_type ENUM('tuition', 'book', 'both') NOT NULL`,
    );
  } catch (err) {
    if (err.code !== 'ER_BAD_FIELD_ERROR') {
      console.warn('ensureSchema tuition_payments payment_type:', err.message);
    }
  }

  for (const col of ['book_no VARCHAR(20) NULL', 'receipt_no VARCHAR(20) NULL']) {
    try {
      await pool.query(`ALTER TABLE tuition_payments ADD COLUMN ${col}`);
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }
  }

  const [courseCount] = await pool.query('SELECT COUNT(*) AS c FROM training_courses');
  if (courseCount[0].c === 0) {
    await pool.query(
      `INSERT INTO training_courses (name, subject, duration_months, description) VALUES
       ('Khóa 3 tháng - Tiếng Anh', 'english', 3, 'Khóa học Tiếng Anh 3 tháng'),
       ('Khóa 6 tháng - Tiếng Anh', 'english', 6, 'Khóa học Tiếng Anh 6 tháng'),
       ('Khóa 3 tháng - Tiếng Trung', 'chinese', 3, 'Khóa học Tiếng Trung 3 tháng'),
       ('Khóa 3 tháng - Tin học', 'computer', 3, 'Khóa học Tin học 3 tháng'),
       ('Khóa 3 tháng - Tiếng Việt', 'vietnamese', 3, 'Khóa học Tiếng Việt 3 tháng')`
    );
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS audit_log (
    id INT PRIMARY KEY AUTO_INCREMENT,
    actor_id INT NOT NULL,
    action ENUM('create', 'update', 'delete', 'delete_request', 'approve', 'reject') NOT NULL,
    resource_type VARCHAR(50) NOT NULL,
    resource_id INT NULL,
    resource_label VARCHAR(255) NULL,
    metadata JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_audit_actor (actor_id),
    INDEX idx_audit_resource (resource_type, resource_id),
    INDEX idx_audit_created (created_at),
    INDEX idx_audit_action (action)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS file_assets (
    id INT PRIMARY KEY AUTO_INCREMENT,
    token VARCHAR(64) NOT NULL UNIQUE,
    original_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(127) NOT NULL,
    data LONGBLOB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_file_assets_created (created_at)
  )`);

  await pool.query(`CREATE TABLE IF NOT EXISTS deletion_requests (
    id INT PRIMARY KEY AUTO_INCREMENT,
    requested_by INT NOT NULL,
    resource_type VARCHAR(50) NOT NULL,
    resource_id INT NOT NULL,
    resource_label VARCHAR(255) NULL,
    reason TEXT,
    metadata JSON NULL,
    status ENUM('pending', 'approved', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending',
    reviewed_by INT NULL,
    reviewed_at TIMESTAMP NULL,
    review_note TEXT NULL,
    executed_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (requested_by) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_deletion_status (status),
    INDEX idx_deletion_requester (requested_by),
    INDEX idx_deletion_resource (resource_type, resource_id)
  )`);

  try {
    await pool.query(
      `ALTER TABLE users ADD COLUMN admin_scope ENUM('all', 'HG', 'EG') NULL DEFAULT NULL`
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  await pool.query(
    `UPDATE users SET admin_scope = 'all' WHERE role = 'admin' AND (admin_scope IS NULL OR admin_scope = '')`
  ).catch(() => {});

  try {
    await pool.query(
      `CREATE TABLE IF NOT EXISTS app_meta (
        meta_key VARCHAR(64) PRIMARY KEY,
        meta_value VARCHAR(255),
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )`
    );
    const [[mergeFlag]] = await pool.query(
      `SELECT meta_value FROM app_meta WHERE meta_key = 'student_phone_merge_v2'`
    );
    if (!mergeFlag) {
      const { mergeDuplicateStudentsByPhone } = require('../utils/studentIdentity');
      const merged = await mergeDuplicateStudentsByPhone(pool);
      console.log(`student phone merge v2: merged ${merged} duplicate account(s)`);
      await pool.query(
        `INSERT INTO app_meta (meta_key, meta_value) VALUES ('student_phone_merge_v2', 'done')
         ON DUPLICATE KEY UPDATE meta_value = 'done'`
      );
    }
  } catch (mergeErr) {
    console.warn('student phone merge:', mergeErr.message);
  }

  for (const table of ['assignments', 'quizzes']) {
    for (const col of [
      'visible_from DATETIME NULL',
      'is_hidden TINYINT(1) NOT NULL DEFAULT 0',
    ]) {
      try {
        await pool.query(`ALTER TABLE ${table} ADD COLUMN ${col}`);
      } catch (err) {
        if (err.code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }
  }

  try {
    await pool.query(
      'ALTER TABLE quizzes ADD COLUMN show_results TINYINT(1) NOT NULL DEFAULT 0',
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  for (const col of ['file_url TEXT NULL', 'feedback TEXT NULL']) {
    try {
      await pool.query(`ALTER TABLE quiz_submissions ADD COLUMN ${col}`);
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS teacher_schedule_slots (
      id INT PRIMARY KEY AUTO_INCREMENT,
      class_id INT NOT NULL,
      slot_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      is_available TINYINT(1) NOT NULL DEFAULT 0,
      updated_by INT NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE KEY unique_class_slot (class_id, slot_date, start_time)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS student_schedule_bookings (
      id INT PRIMARY KEY AUTO_INCREMENT,
      slot_id INT NOT NULL,
      student_id INT NOT NULL,
      booked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (slot_id) REFERENCES teacher_schedule_slots(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE KEY unique_slot_booking (slot_id)
    )
  `);

  try {
    await pool.query('ALTER TABLE student_schedule_bookings DROP INDEX unique_slot_booking');
  } catch (err) {
    if (err.code !== 'ER_CANT_DROP_FIELD_OR_KEY' && err.code !== 'ER_DROP_INDEX_FK') {
      console.warn('ensureSchema drop unique_slot_booking:', err.message);
    }
  }
  try {
    await pool.query(
      'ALTER TABLE student_schedule_bookings ADD UNIQUE KEY unique_slot_student (slot_id, student_id)',
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_KEYNAME') {
      console.warn('ensureSchema unique_slot_student:', err.message);
    }
  }

  for (const table of ['assignments', 'lessons']) {
    try {
      await pool.query(`ALTER TABLE ${table} MODIFY COLUMN file_type VARCHAR(128) NULL`);
    } catch (err) {
      if (err.code !== 'ER_BAD_FIELD_ERROR') {
        console.warn(`ensureSchema file_type ${table}:`, err.message);
      }
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS content_attachments (
      id INT PRIMARY KEY AUTO_INCREMENT,
      resource_type ENUM('lesson', 'assignment', 'quiz') NOT NULL,
      resource_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      file_url TEXT NOT NULL,
      file_type VARCHAR(128) NULL,
      original_name VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_content_attachments_resource (resource_type, resource_id)
    )
  `);

  try {
    const { migrateLegacyAttachments } = require('../utils/contentAttachments');
    await migrateLegacyAttachments();
  } catch (migrateErr) {
    console.warn('content attachments migration:', migrateErr.message);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS submission_attachments (
      id INT PRIMARY KEY AUTO_INCREMENT,
      submission_type ENUM('assignment', 'quiz') NOT NULL,
      submission_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      file_url TEXT NOT NULL,
      file_type VARCHAR(128) NULL,
      original_name VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_submission_attachments (submission_type, submission_id)
    )
  `);

  try {
    const { migrateLegacySubmissionAttachments } = require('../utils/submissionAttachments');
    await migrateLegacySubmissionAttachments();
  } catch (migrateErr) {
    console.warn('submission attachments migration:', migrateErr.message);
  }

  try {
    await pool.query('ALTER TABLE lessons ADD COLUMN cover_url TEXT NULL');
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  try {
    await pool.query('ALTER TABLE classes ADD COLUMN avatar_url TEXT NULL');
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  try {
    await pool.query(
      `ALTER TABLE attendance_records
       MODIFY COLUMN status ENUM('present','absent','late','excused','dropped') NOT NULL DEFAULT 'present'`,
    );
  } catch (err) {
    if (err.code !== 'ER_BAD_FIELD_ERROR') {
      console.warn('ensureSchema attendance status:', err.message);
    }
  }

  try {
    await pool.query('ALTER TABLE attendance_records ADD COLUMN remark VARCHAR(500) NULL');
  } catch (err) {
    if (!['ER_DUP_FIELDNAME', 'ER_NO_SUCH_TABLE'].includes(err.code)) throw err;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS fee_debt_records (
      id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT NULL,
      student_code VARCHAR(50) NOT NULL,
      fullname VARCHAR(100) NOT NULL,
      phone VARCHAR(20) NULL,
      zalo VARCHAR(100) NULL,
      class_id INT NULL,
      class_name VARCHAR(255) NULL,
      subject VARCHAR(50) NULL,
      tuition_profile_id INT NULL,
      tuition_debt DECIMAL(12, 2) NOT NULL DEFAULT 0,
      book_debt DECIMAL(12, 2) NOT NULL DEFAULT 0,
      total_debt DECIMAL(12, 2) NOT NULL DEFAULT 0,
      source VARCHAR(50) DEFAULT 'attendance_dropped',
      left_at DATETIME NULL,
      note TEXT NULL,
      created_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (tuition_profile_id) REFERENCES tuition_profiles(id) ON DELETE SET NULL,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL,
      INDEX idx_fee_debt_student_code (student_code)
    )
  `);

  try {
    await pool.query(
      'ALTER TABLE discussion_comments ADD COLUMN image_url VARCHAR(500) DEFAULT NULL'
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  try {
    await pool.query(
      'ALTER TABLE discussions ADD COLUMN image_url VARCHAR(500) DEFAULT NULL'
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  for (const table of ['assignments', 'quizzes']) {
    try {
      await pool.query(
        `ALTER TABLE ${table} ADD COLUMN student_access_mode ENUM('all', 'selected') NOT NULL DEFAULT 'all'`
      );
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS assignment_allowed_students (
      assignment_id INT NOT NULL,
      student_id INT NOT NULL,
      PRIMARY KEY (assignment_id, student_id),
      FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS quiz_allowed_students (
      quiz_id INT NOT NULL,
      student_id INT NOT NULL,
      PRIMARY KEY (quiz_id, student_id),
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT NOT NULL,
      type VARCHAR(50) NOT NULL DEFAULT 'pending_work',
      title VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      class_id INT NULL,
      link_path VARCHAR(255) NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0,
      read_at TIMESTAMP NULL,
      sent_by INT NULL,
      zalo_status VARCHAR(30) NULL,
      zalo_error TEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL,
      FOREIGN KEY (sent_by) REFERENCES users(id) ON DELETE SET NULL,
      INDEX idx_notifications_user_read (user_id, is_read, created_at)
    )
  `);

  try {
    await pool.query(
      'ALTER TABLE tuition_profiles ADD COLUMN needs_fee_renewal TINYINT(1) NOT NULL DEFAULT 0',
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }
  try {
    await pool.query(
      'ALTER TABLE tuition_profiles ADD COLUMN fee_renewal_note TEXT NULL',
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }
  try {
    await pool.query(
      'ALTER TABLE tuition_profiles ADD COLUMN fee_renewal_flagged_at DATETIME NULL',
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }
  try {
    await pool.query(
      'ALTER TABLE tuition_profiles ADD COLUMN fee_renewal_flagged_by INT NULL',
    );
  } catch (err) {
    if (err.code !== 'ER_DUP_FIELDNAME') throw err;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS promo_banners (
      id INT PRIMARY KEY AUTO_INCREMENT,
      title VARCHAR(255) NOT NULL,
      subtitle TEXT NULL,
      image_url TEXT NULL,
      cta_label VARCHAR(100) NULL,
      link_url VARCHAR(500) NULL,
      branch_scope ENUM('HG', 'EG', 'all') NOT NULL DEFAULT 'all',
      sort_order INT NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS promo_courses (
      id INT PRIMARY KEY AUTO_INCREMENT,
      title VARCHAR(255) NOT NULL,
      description TEXT NULL,
      image_url TEXT NULL,
      highlight VARCHAR(255) NULL,
      branch_scope ENUM('HG', 'EG') NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_promo_courses_scope (branch_scope, is_active, sort_order)
    )
  `);

  const promoCourseAlters = [
    "ALTER TABLE promo_courses ADD COLUMN original_price DECIMAL(12,0) NULL",
    "ALTER TABLE promo_courses ADD COLUMN discount_type ENUM('percent','fixed') NULL",
    "ALTER TABLE promo_courses ADD COLUMN discount_value DECIMAL(12,2) NULL",
    "ALTER TABLE promo_courses ADD COLUMN sale_price DECIMAL(12,0) NULL",
    "ALTER TABLE promo_courses ADD COLUMN registration_enabled TINYINT(1) NOT NULL DEFAULT 1",
    "ALTER TABLE promo_courses ADD COLUMN category VARCHAR(100) NULL",
    "ALTER TABLE promo_courses ADD COLUMN instructor_name VARCHAR(255) NULL",
    "ALTER TABLE promo_courses ADD COLUMN duration_label VARCHAR(100) NULL",
    "ALTER TABLE promo_courses ADD COLUMN level_label VARCHAR(100) NULL",
    "ALTER TABLE promo_courses ADD COLUMN rating DECIMAL(3,1) NULL DEFAULT 5.0",
    "ALTER TABLE promo_courses ADD COLUMN student_count INT NULL DEFAULT 0",
    "ALTER TABLE promo_courses ADD COLUMN class_code VARCHAR(50) NULL",
  ];
  for (const sql of promoCourseAlters) {
    try {
      await pool.query(sql);
    } catch (err) {
      if (err.code !== 'ER_DUP_FIELDNAME') throw err;
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS promo_registrations (
      id INT PRIMARY KEY AUTO_INCREMENT,
      course_id INT NOT NULL,
      registrant_user_id INT NOT NULL,
      student_user_id INT NULL,
      fullname VARCHAR(255) NULL,
      phone VARCHAR(30) NULL,
      zalo VARCHAR(100) NULL,
      note TEXT NULL,
      status ENUM('pending','contacted','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
      original_price DECIMAL(12,0) NULL,
      sale_price DECIMAL(12,0) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      FOREIGN KEY (course_id) REFERENCES promo_courses(id) ON DELETE CASCADE,
      FOREIGN KEY (registrant_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (student_user_id) REFERENCES users(id) ON DELETE SET NULL,
      INDEX idx_promo_reg_status (status, created_at),
      INDEX idx_promo_reg_course (course_id)
    )
  `);

    await require('../services/classTerm').ensureClassTerm();
    await require('../services/receiptBooks').ensureReceiptBooks();
    await require('../services/tuitionReservation').ensureReservation();
    await require('../utils/teacherAccountArchive').ensureTeacherArchive();
  } catch (err) {
    console.warn('ensureSchema:', err.message);
  }
}

module.exports = { ensureSchema };
