const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../config/db');
const { deleteUsersBulk } = require('../controllers/userController');

test('bulk account deletion checks the full selection before making changes', async (t) => {
  t.mock.method(pool, 'query', async () => [[]]);
  const events = [];
  const accounts = [
    { id: 2, role: 'teacher', code: 'HG02', admin_scope: 'HG' },
    { id: 3, role: 'teacher', code: 'EG03', admin_scope: 'EG' },
  ];
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    release: () => events.push('release'),
    query: async (sql, [ids]) => {
      if (sql.startsWith('SELECT')) return [accounts.filter(({ id }) => ids.includes(id))];
      if(sql.startsWith('UPDATE users'))events.push('archive-teacher');
      else if(sql.startsWith('DELETE FROM class_members'))events.push('remove-memberships');
      else if(sql.startsWith('DELETE FROM users'))assert.fail('Preserve teacher references in payroll');
      else events.push('audit');
      return [{ affectedRows: 2 }];
    },
  }));
  async function remove(ids, scope) {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(data) { this.data = data; },
    };
    await deleteUsersBulk({ body: { ids }, user: { id: 1, role: 'admin', admin_scope: scope } }, res);
    return res;
  }
  assert.equal((await remove([1, 2], null)).statusCode, 400);
  assert.deepEqual(events, []);
  assert.equal((await remove([2, 3], 'HG')).statusCode, 403);
  assert.deepEqual(events.splice(0), ['begin', 'rollback', 'release']);
  assert.equal((await remove([2, 4], null)).statusCode, 404);
  assert.deepEqual(events.splice(0), ['begin', 'rollback', 'release']);
  const result = await remove([3, 2, 3], null);
  assert.equal(result.data.count, 2);
  assert.deepEqual(events, ['begin', 'audit', 'audit', 'archive-teacher', 'remove-memberships', 'commit', 'rollback', 'release']);
});
