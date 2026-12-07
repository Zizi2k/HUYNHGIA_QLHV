const test=require('node:test'),assert=require('node:assert/strict');
const {archiveClass}=require('../utils/classArchive');
test('archive preserves foreign keys and payroll records', async()=>{
 const queries=[];const db={query:async(sql,params)=>{queries.push({sql,params});return sql.startsWith('SELECT')?[[{id:42,name:'Lớp mẫu',archived_at:null}]]:[{affectedRows:1}]}};
 assert.equal((await archiveClass(db,42)).id,42);
 assert.equal(queries.length,2);assert.match(queries[1].sql,/UPDATE classes SET archived_at/);
 assert.ok(queries.every(q=>!q.sql.includes('DELETE')));
});
test('already archived or missing class is not changed',async()=>{
 let n=0;const db={query:async()=>{n++;return [[{id:42,archived_at:'2026-12-07'}]]}};
 assert.equal(await archiveClass(db,42),null);assert.equal(n,1);
});
