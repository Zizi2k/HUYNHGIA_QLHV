const pool = require('../config/db');
let ready;
function ensureTeacherArchive() {
  if(!ready)ready=pool.query('ALTER TABLE users ADD COLUMN teacher_deleted_at DATETIME NULL')
    .catch(error=>{if(error.code!=='ER_DUP_FIELDNAME'){ready=null;throw error;}});
  return ready;
}
module.exports={ensureTeacherArchive};
