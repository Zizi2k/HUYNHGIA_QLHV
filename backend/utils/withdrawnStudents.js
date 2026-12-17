const pool = require('../config/db');
const { getUserScope } = require('./adminScope');

let schema;
function ensureWithdrawnStudents() {
  if (!schema) schema = pool.query(`CREATE TABLE IF NOT EXISTS withdrawn_students (
    id INT PRIMARY KEY AUTO_INCREMENT,
    student_code VARCHAR(50) NOT NULL UNIQUE,
    user_id INT NULL,
    fullname VARCHAR(255) NOT NULL,
    subject VARCHAR(30) NOT NULL,
    branch CHAR(2) NULL,
    class_name VARCHAR(255) NULL,
    phone VARCHAR(50) NULL,
    zalo VARCHAR(255) NULL,
    left_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`).catch(error => { schema = null; throw error; });
  return schema;
}

function branchOf(code) {
  const prefix = String(code || '').trim().slice(0, 2).toUpperCase();
  return ['HG', 'EG'].includes(prefix) ? prefix : null;
}

async function rememberWithdrawn(db, profile) {
  if (!profile.student_code || !profile.subject || !profile.fullname) return;
  await db.query(`INSERT INTO withdrawn_students
    (student_code,user_id,fullname,subject,branch,class_name,phone,zalo)
    VALUES (?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE user_id=COALESCE(VALUES(user_id),user_id), fullname=VALUES(fullname),
      subject=VALUES(subject), branch=VALUES(branch), class_name=VALUES(class_name),
      phone=VALUES(phone), zalo=VALUES(zalo)`,
  [profile.student_code, profile.user_id || null, profile.fullname, profile.subject,
    branchOf(profile.student_code), profile.linked_class_name || profile.class_label || null,
    profile.phone || null, profile.zalo || null]);
}

async function findWithdrawn(db, id, actor, lock = false) {
  const scope = getUserScope(actor);
  const [[row]] = await db.query(
    `SELECT * FROM withdrawn_students WHERE id=?${scope ? ' AND branch=?' : ''}${lock ? ' FOR UPDATE' : ''}`,
    scope ? [id, scope] : [id],
  );
  return row;
}

async function assertCodeNotWithdrawn(db, code) {
  await ensureWithdrawnStudents();
  const [[row]] = await db.query('SELECT id FROM withdrawn_students WHERE student_code=? FOR UPDATE', [code]);
  if (row) throw Object.assign(new Error('Mã học viên đã lưu trong Nợ phí. Hãy dùng chức năng Quay lại học.'), { status: 409 });
}

module.exports = { ensureWithdrawnStudents, rememberWithdrawn, findWithdrawn, assertCodeNotWithdrawn };
