const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../config/db');
const { archiveBulk, listArchived } = require('../controllers/tuitionArchiveController');

test('archive snapshots scoped tuition profiles and their receipts atomically', async (t) => {
  const saved = [];
  const queries = [];
  let failInsert = false;
  const profile = { id: 1, student_code: 'HG001', fullname: 'An', subject: 'computer', class_label: 'Tin học', fee_after_discount: 300000 };
  const payment = { id: 10, profile_id: 1, amount: 150000, payment_type: 'tuition' };
  t.mock.method(pool, 'query', async (sql, params) => {
    if (sql.startsWith('CREATE TABLE')) return [[]];
    assert.match(sql, /UPPER\(a.student_code\) LIKE/);
    assert.equal(params[1], 'HG%');
    return [[{ id: 5, student_code: profile.student_code }]];
  });
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => queries.push('begin'),
    commit: async () => queries.push('commit'),
    rollback: async () => queries.push('rollback'),
    release: () => queries.push('release'),
    query: async (sql, params) => {
      if (sql.startsWith('SELECT tp.*')) {
        assert.match(sql, /management_type='external'/);
        assert.match(sql, /UPPER\(tp.student_code\) LIKE/);
        assert.equal(params[1], 'HG%');
        return [[profile]];
      }
      if (sql.startsWith('SELECT * FROM tuition_payments')) return [[payment]];
      if (sql.startsWith('SELECT') && !sql.includes('tuition_deleted_profiles')) return [[]];
      if (sql.startsWith('INSERT INTO fee_debt_records')) {
        assert.deepEqual(params.slice(9, 13), [150000, 0, 150000, 'tuition_archived']);
        queries.push('create-debt');
      }
      if (sql.startsWith('SELECT *')) return [[]];
      if (sql.startsWith('INSERT INTO tuition_deleted_profiles')) {
        if (failInsert) throw new Error('snapshot unavailable');
        saved.push(JSON.parse(params[5]));
      }
      if (sql.startsWith('DELETE FROM tuition_profiles')) queries.push('delete');
      return [{ insertId: 1 }];
    },
  }));
  const user = { id: 2, role: 'admin', admin_scope: 'HG' };
  const response = () => ({
    statusCode: 200, status(code) { this.statusCode = code; return this; },
    json(data) { this.data = data; return this; },
  });
  const invalid = response();
  await archiveBulk({ user, body: { ids: [1, 2] } }, invalid);
  assert.equal(invalid.statusCode, 409);
  assert.ok(!queries.includes('delete'));
  assert.ok(queries.includes('rollback'));
  queries.length = 0;
  failInsert = true;
  t.mock.method(console, 'error', () => {});
  const failure = response();
  await archiveBulk({ user, body: { ids: [1] } }, failure);
  assert.equal(failure.statusCode, 500);
  assert.ok(!queries.includes('delete'));
  assert.ok(!queries.includes('commit'));
  failInsert = false;
  const success = response();
  await archiveBulk({ user, body: { ids: [1, 1] } }, success);
  assert.equal(success.data.count, 1);
  assert.equal(saved[0].debt.total_debt, 150000);
  assert.deepEqual(saved[0].payments, [payment]);
  assert.ok(queries.indexOf('create-debt') < queries.indexOf('delete'));
  assert.ok(queries.indexOf('delete') < queries.indexOf('commit'));
  const list = response();
  await listArchived({ user, query: {} }, list);
  assert.equal(list.data.rows[0].student_code, 'HG001');
});
