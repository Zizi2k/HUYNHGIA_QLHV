const pool = require('../config/db');
const { isSuperAdmin } = require('../utils/adminScope');
const multer = require('multer');

const MAX_LOGO_BYTES = 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_LOGO_BYTES, files: 1, fields: 0 } }).single('logo');
let schema;
function ensureSchema() {
  if (!schema) schema = pool.query(`CREATE TABLE IF NOT EXISTS login_branding (
    id TINYINT PRIMARY KEY, mime VARCHAR(20) NOT NULL, image MEDIUMBLOB NOT NULL,
    updated_by INT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`).catch(error => { schema = undefined; throw error; });
  return schema;
}
function imageMime(b) {
  if (!Buffer.isBuffer(b) || b.length < 24 || b.length > MAX_LOGO_BYTES) return null;
  if (b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) && b.toString('ascii',12,16)==='IHDR') return 'image/png';
  if (b[0]===255 && b[1]===216 && b[2]===255 && b[b.length-2]===255 && b[b.length-1]===217) return 'image/jpeg';
  if (b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP' && b.readUInt32LE(4)+8===b.length) return 'image/webp';
  return null;
}
async function requireCurrentAdmin(req,res,next) {
  try {
    const [[admin]] = await pool.query('SELECT role,admin_scope,status FROM users WHERE id=?',[req.user.id]);
    if (!Number(admin?.status) || !isSuperAdmin(admin)) return res.status(403).json({message:'Chỉ admin tối cao được chỉnh thiết lập thương hiệu và giao diện.'});
    next();
  } catch { res.status(503).json({message:'Không xác minh được quyền quản trị.'}); }
}
function receiveLogo(req,res,next) {
  upload(req,res,error => error ? res.status(400).json({message:'Logo phải là một ảnh, tối đa 1 MB.'}) : next());
}
async function getBrandingAsset(_req,res,id,key) {
  res.set('Cache-Control','no-store');
  try {
    await ensureSchema();
    const [[row]] = await pool.query('SELECT mime,image FROM login_branding WHERE id=?',[id]);
    res.json({[key]:row && imageMime(row.image)===row.mime ? 'data:'+row.mime+';base64,'+row.image.toString('base64') : null});
  } catch { res.status(503).json({message:'Không tải được logo.'}); }
}
async function setBrandingAsset(req,res,id) {
  const image=req.file?.buffer, mime=imageMime(image);
  if(!mime) return res.status(400).json({message:'Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP hợp lệ, tối đa 1 MB.'});
  try {
    await ensureSchema();
    await pool.query(`INSERT INTO login_branding (id,mime,image,updated_by) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE mime=VALUES(mime),image=VALUES(image),updated_by=VALUES(updated_by)`,[id,mime,image,req.user.id]);
    res.json({message:'Đã cập nhật ảnh thương hiệu.'});
  } catch { res.status(503).json({message:'Không lưu được logo.'}); }
}
async function resetBrandingAsset(_req,res,id) {
  try { await ensureSchema(); await pool.query('DELETE FROM login_branding WHERE id=?',[id]); res.json({message:'Đã khôi phục ảnh mặc định.'}); }
  catch { res.status(503).json({message:'Không khôi phục được logo.'}); }
}
const getLogo=(req,res)=>getBrandingAsset(req,res,1,'logo');
const setLogo=(req,res)=>setBrandingAsset(req,res,1);
const resetLogo=(req,res)=>resetBrandingAsset(req,res,1);
const getWatermark=(req,res)=>getBrandingAsset(req,res,2,'watermark');
const setWatermark=(req,res)=>setBrandingAsset(req,res,2);
const resetWatermark=(req,res)=>resetBrandingAsset(req,res,2);
module.exports={getLogo,setLogo,resetLogo,getWatermark,setWatermark,resetWatermark,requireCurrentAdmin,receiveLogo,imageMime};
