const pool = require('../config/db');
const { syncLegacyColumns } = require('./contentAttachments');

async function fetchSubmissionAttachmentsMap(submissionType, submissionIds) {
  if (!submissionIds.length) return new Map();
  const placeholders = submissionIds.map(() => '?').join(',');
  let rows;
  try {
    [rows] = await pool.query(
      `SELECT id, submission_type, submission_id, sort_order, file_url, file_type, original_name, created_at
       FROM submission_attachments
       WHERE submission_type = ? AND submission_id IN (${placeholders})
       ORDER BY sort_order ASC, id ASC`,
      [submissionType, ...submissionIds],
    );
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') return new Map();
    throw err;
  }
  const map = new Map();
  for (const row of rows) {
    const key = row.submission_id;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({
      id: row.id,
      file_url: row.file_url,
      file_type: row.file_type,
      original_name: row.original_name,
      created_at: row.created_at,
    });
  }
  return map;
}

function legacyAttachmentsFromRow(row, urlField = 'file_url') {
  const fileUrl = row[urlField] ?? row.file_url;
  if (!fileUrl) return [];
  return [{
    id: null,
    file_url: fileUrl,
    file_type: row.file_type ?? null,
    original_name: null,
  }];
}

function attachSubmissionAttachmentsToRows(rows, submissionType, attachmentMap) {
  return rows.map((row) => {
    const fromTable = attachmentMap.get(row.id) || [];
    const attachments = fromTable.length
      ? fromTable
      : legacyAttachmentsFromRow(row);
    return { ...row, attachments };
  });
}

async function attachSubmissionAttachmentsToRowsAsync(rows, submissionType) {
  if (!rows.length) return rows;
  const map = await fetchSubmissionAttachmentsMap(
    submissionType,
    rows.map((r) => r.id).filter(Boolean),
  );
  return attachSubmissionAttachmentsToRows(rows, submissionType, map);
}

async function enrichRowsWithSubmissionAttachments(
  rows,
  submissionType,
  { idField = 'submission_id', urlField = 'submission_url' } = {},
) {
  const ids = rows.map((r) => r[idField]).filter(Boolean);
  const map = await fetchSubmissionAttachmentsMap(submissionType, ids);
  return rows.map((row) => {
    const submissionId = row[idField];
    let submission_attachments = [];
    if (submissionId) {
      submission_attachments = map.get(submissionId) || [];
      if (!submission_attachments.length && row[urlField]) {
        submission_attachments = [{
          id: null,
          file_url: row[urlField],
          file_type: null,
          original_name: null,
        }];
      }
    }
    return { ...row, submission_attachments };
  });
}

async function replaceSubmissionAttachments(conn, submissionType, submissionId, attachments) {
  await conn.query(
    'DELETE FROM submission_attachments WHERE submission_type = ? AND submission_id = ?',
    [submissionType, submissionId],
  );
  for (let i = 0; i < attachments.length; i += 1) {
    const item = attachments[i];
    await conn.query(
      `INSERT INTO submission_attachments
        (submission_type, submission_id, sort_order, file_url, file_type, original_name)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        submissionType,
        submissionId,
        i,
        item.file_url,
        item.file_type ?? null,
        item.original_name ?? null,
      ],
    );
  }
}

async function deleteSubmissionWithAttachments(conn, submissionType, submissionId) {
  await conn.query(
    'DELETE FROM submission_attachments WHERE submission_type = ? AND submission_id = ?',
    [submissionType, submissionId],
  );
  const table = submissionType === 'assignment' ? 'submissions' : 'quiz_submissions';
  const [result] = await conn.query(`DELETE FROM ${table} WHERE id = ?`, [submissionId]);
  return result.affectedRows > 0;
}

async function migrateLegacySubmissionAttachments(db = pool) {
  const [[flag]] = await db.query(
    "SELECT meta_value FROM app_meta WHERE meta_key = 'submission_attachments_migrated_v1'",
  ).catch(() => [[null]]);
  if (flag?.meta_value === 'done') return;

  for (const { type, table } of [
    { type: 'assignment', table: 'submissions' },
    { type: 'quiz', table: 'quiz_submissions' },
  ]) {
    const [columns] = await db.query('SHOW COLUMNS FROM ' + table);
    const fields = new Set(columns.map(c=>c.Field));
    if (!fields.has('file_url')) continue;
    const typeColumn=fields.has('file_type')?'s.file_type':'NULL';
    // Preserve existing attachments; migrate in one query without requiring optional legacy columns.
    await db.query(`INSERT INTO submission_attachments
      (submission_type,submission_id,sort_order,file_url,file_type)
      SELECT ?,s.id,0,s.file_url,${typeColumn} FROM ${table} s
      WHERE s.file_url IS NOT NULL AND s.file_url<>'' AND NOT EXISTS
      (SELECT 1 FROM submission_attachments a WHERE a.submission_type=? AND a.submission_id=s.id)`,[type,type]);
  }
  await db.query(`INSERT INTO app_meta (meta_key, meta_value) VALUES ('submission_attachments_migrated_v1', 'done')
    ON DUPLICATE KEY UPDATE meta_value='done'`);
}

module.exports = {
  syncLegacyColumns,
  fetchSubmissionAttachmentsMap,
  attachSubmissionAttachmentsToRows,
  attachSubmissionAttachmentsToRowsAsync,
  enrichRowsWithSubmissionAttachments,
  replaceSubmissionAttachments,
  deleteSubmissionWithAttachments,
  migrateLegacySubmissionAttachments,
};
