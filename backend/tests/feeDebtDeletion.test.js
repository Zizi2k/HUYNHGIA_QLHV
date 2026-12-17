const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const pool = require('../config/db');
const { snapshotFeeDebtBeforeUserDelete } = require('../utils/feeDebt');
const { settleFeeDebt, exportFeeDebts } = require('../controllers/feeDebtController');

test('deleting a student account preserves unpaid balance and the cleared student code', async (t) => {
  t.mock.method(pool, 'query', async () => [[]]);
  const inserts = [];
  const withdrawn = [];
  const conn = {
    async query(sql, params) {
      if (sql.includes('SELECT id, role, code')) return [[{ role: 'student', code: 'HG01' }]];
      if (sql.includes('SELECT tp.*')) return [[
        { id: 2, student_code: 'HG01', fee_after_discount: 400000 },
        { id: 3, student_code: 'EGTA0020', subject: 'english', fullname: 'Học viên mẫu', fee_after_discount: 200000 },
      ]];
      if (sql.startsWith('SELECT * FROM tuition_payments')) {
        return [[{ amount: 200000, payment_type: 'tuition' }]];
      }
      if (sql.startsWith('INSERT INTO withdrawn_students')) withdrawn.push(params);
      if (sql.startsWith('INSERT INTO fee_debt_records')) {
        inserts.push(params);
        return [{ insertId: 8 }];
      }
      return [[]];
    },
  };
  assert.deepEqual(await snapshotFeeDebtBeforeUserDelete(conn, 1, 5), [8]);
  assert.deepEqual(inserts[0].slice(8, 13), [2, 200000, 0, 200000, 'user_deleted']);
  assert.deepEqual(withdrawn[0].slice(0, 5), ['EGTA0020', 1, 'Học viên mẫu', 'english', 'EG']);
});

test('settlement requires confirmation, applies branch scope and removes only the debt row', async (t) => {
  const mutations = [];
  t.mock.method(pool, 'getConnection', async () => ({
    beginTransaction: async () => {}, commit: async () => {},
    rollback: async () => {}, release() {},
    async query(sql, params) {
      if (sql.startsWith('SELECT')) {
        assert.deepEqual(params, ['7', 'HG%']);
        return [[{ id: 7, student_code: 'HG01', total_debt: 200000 }]];
      }
      mutations.push(sql);
      return [{ affectedRows: 1 }];
    },
  }));
  const res = { status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
  const request = { user: { id: 1, role: 'admin', admin_scope: 'HG' }, params: { id: '7' } };
  await settleFeeDebt(request, res);
  assert.equal(res.code, 400);
  assert.deepEqual(mutations, []);
  await settleFeeDebt({ ...request, body: { confirm_paid: true } }, res);
  assert.equal(mutations.length, 2);
  assert.equal(mutations[0], 'DELETE FROM fee_debt_records WHERE id=?');
  assert.match(mutations[1], /INSERT INTO audit_log/);
});

test('debt Excel respects scope and stores amounts as numbers', async (t) => {
  t.mock.method(pool, 'query', async (sql, params) => {
    assert.match(sql, /fdr.total_debt > 0/);
    assert.deepEqual(params, ['EG%']);
    return [[{ student_code: 'EG01', tuition_debt: '200000.00', book_debt: '0', total_debt: '200000' }]];
  });
  let buffer;
  await exportFeeDebts({ user: { role: 'admin', admin_scope: 'EG' } }, {
    setHeader() {}, attachment() { return this; }, send(value) { buffer = value; },
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert.equal(workbook.worksheets[0].getCell('I2').value, 200000);
});
