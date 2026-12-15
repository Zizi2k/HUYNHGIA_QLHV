const jwt = require('jsonwebtoken');

const authenticate = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Chưa đăng nhập' });
  }

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ' });
  }
  if(decoded.role==='teacher'){
    try {
      await require('../utils/teacherAccountArchive').ensureTeacherArchive();
      const [[account]]=await require('../config/db').query('SELECT status FROM users WHERE id=?',[decoded.id]);
      if(!account?.status)return res.status(401).json({message:'Tài khoản giáo viên đã bị vô hiệu hóa.'});
    }catch(error){return next(error);}
  }
  req.user = decoded;
  next();
};

const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Không có quyền truy cập' });
  }
  next();
};

const requireSuperAdmin = (req, res, next) => {
  const { isSuperAdmin } = require('../utils/adminScope');
  if (!isSuperAdmin(req.user)) {
    return res.status(403).json({ message: 'Chỉ admin tối cao mới có quyền này' });
  }
  next();
};

module.exports = { authenticate, authorize, requireSuperAdmin };
