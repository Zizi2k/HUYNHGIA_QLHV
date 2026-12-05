const pool = require('../config/db');

const downloadFile = async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT original_name, mime_type, data FROM file_assets WHERE token = ?',
      [req.params.token]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy tệp' });
    }

    const file = rows[0];
    const rawName = String(file.original_name || 'file');
    const encodedName = encodeURIComponent(rawName);
    const isHtml = /\.html?$/i.test(rawName) || /^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(file.mime_type || '');
    res.set('Content-Type', isHtml ? 'application/octet-stream' : file.mime_type || 'application/octet-stream');
    if (isHtml) {
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Security-Policy', "sandbox; default-src 'none'");
    }
    res.set(
      'Content-Disposition',
      `${isHtml ? 'attachment' : 'inline'}; filename="${encodedName}"; filename*=UTF-8''${encodedName}`,
    );
    res.send(file.data);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: err.message });
  }
};

module.exports = { downloadFile };
