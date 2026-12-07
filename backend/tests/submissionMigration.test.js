const test=require('node:test'),assert=require('node:assert/strict');
const {migrateLegacySubmissionAttachments}=require('../utils/submissionAttachments');
test('legacy submission migration tolerates missing file_type and preserves existing attachments',async()=>{
 const sql=[];
 const db={query:async(q)=>{sql.push(q);if(q.includes('SELECT meta_value'))return [[]];if(q.includes('SHOW COLUMNS'))return [[{Field:'id'},{Field:'file_url'}]];return [[]]}};
 await migrateLegacySubmissionAttachments(db);
 assert.equal(sql.filter(s=>s.includes('INSERT INTO submission_attachments')).length,2);
 assert.ok(sql.filter(s=>s.includes('INSERT INTO submission_attachments')).every(s=>s.includes('s.file_url,NULL')&&s.includes('NOT EXISTS')));
 assert.ok(sql.at(-1).includes('app_meta'));
});
test('migration does not set completed flag if copy fails',async()=>{
 const sql=[];const db={query:async(q)=>{sql.push(q);if(q.includes('SELECT meta_value'))return [[]];if(q.includes('SHOW COLUMNS'))return [[{Field:'file_url'},{Field:'file_type'}]];throw new Error('copy failed')}};
 await assert.rejects(migrateLegacySubmissionAttachments(db),/copy failed/);assert.ok(!sql.some(s=>s.includes('INSERT INTO app_meta')));
});
