const pool = require('../config/db');
const defaults = { login: 'classic', dashboard: 'classic' };
const valid = (v) => v && ['classic','cinematic'].includes(v.login) && ['classic','midnight','studio','paper'].includes(v.dashboard);
let schema;
function ensureSchema() {
  if (!schema) schema = pool.query(`CREATE TABLE IF NOT EXISTS system_appearance (
    id TINYINT PRIMARY KEY, login_design VARCHAR(20) NOT NULL,
    dashboard_design VARCHAR(20) NOT NULL, updated_by INT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`).catch(err => { schema = undefined; throw err; });
  return schema;
}
async function getAppearance(req,res) {
  res.set('Cache-Control','no-store');
  try {
    await ensureSchema();
    const [[row]] = await pool.query('SELECT login_design AS login, dashboard_design AS dashboard FROM system_appearance WHERE id=1');
    res.json(valid(row) ? {login:row.login,dashboard:row.dashboard} : defaults);
  } catch { res.status(503).json({message:'Không tải được giao diện hệ thống.'}); }
}
async function setAppearance(req,res) {
  if (!valid(req.body)) return res.status(400).json({message:'Lựa chọn giao diện không hợp lệ.'});
  const {login,dashboard} = req.body;
  try {
    await ensureSchema();
    await pool.query(`INSERT INTO system_appearance (id,login_design,dashboard_design,updated_by) VALUES (1,?,?,?)
      ON DUPLICATE KEY UPDATE login_design=VALUES(login_design),dashboard_design=VALUES(dashboard_design),updated_by=VALUES(updated_by)`,[login,dashboard,req.user.id]);
    res.set('Cache-Control','no-store').json({login,dashboard});
  } catch { res.status(503).json({message:'Không lưu được giao diện hệ thống.'}); }
}
module.exports = { getAppearance,setAppearance };
