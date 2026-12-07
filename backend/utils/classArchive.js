const pool=require('../config/db');
let ready;
function ensureClassArchive(){
 if(!ready)ready=pool.query('ALTER TABLE classes ADD COLUMN archived_at DATETIME NULL DEFAULT NULL').catch(e=>{if(e.code!=='ER_DUP_FIELDNAME'){ready=null;throw e;}});
 return ready;
}
async function archiveClass(db,id){
 const [[row]]=await db.query('SELECT id,name,archived_at FROM classes WHERE id=? FOR UPDATE',[id]);
 if(!row||row.archived_at)return null;
 await db.query('UPDATE classes SET archived_at=NOW() WHERE id=?',[id]);
 return row;
}
module.exports={ensureClassArchive,archiveClass};
