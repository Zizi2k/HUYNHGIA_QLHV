const test = require('node:test');
const assert = require('node:assert/strict');
const { change, visibleQuestion, rankSession } = require('../services/liveExercise');

const teacher = { id: 1, role: 'teacher' };
const student = { id: 2, role: 'student' };
const other = { id: 3, role: 'student' };
const payload = { kind: 'choice', prompt: '2 + 2 = ?', options: ['4', '5'], correct: 0 };
const actor = (q, action, fields, user = teacher, manage = user === teacher) =>
  change(q, { questionId: q?.id ?? null, revision: q?.revision ?? 0, action, ...fields },
    user, manage, async (id) => id === student.id ? { id, fullname: 'Học viên A' } : null);

test('gọi nhiều học viên, chấm từng bài và cộng điểm theo buổi', async () => {
  let q = await actor(null, 'publish', { ...payload, maxPoints: 2.5 });
  q = await change(q, { action: 'assign', questionId: q.id, revision: q.revision, studentIds: [2, 3] },
    teacher, true, async (id) => ({ id, fullname: 'HV ' + id }));
  const revision = q.revision;
  q = await actor(q, 'submit', { answer: 0, revision }, student);
  q = await actor(q, 'submit', { answer: 1, revision }, other);
  assert.equal(visibleQuestion(q, other.id, false).entries, undefined);
  assert.equal(visibleQuestion(q, other.id, false).correct, null);
  await assert.rejects(actor(q, 'submit', { answer: 0 }, other), { status: 409 });
  q = await actor(q, 'close', {});
  const closedChoice = q;
  q = await actor(q, 'publish', { kind: 'essay', prompt: 'Giải thích', maxPoints: 3 });
  assert.equal(q.sessionId, closedChoice.sessionId);
  q = await actor(q, 'assign', { studentIds: [2] });
  q = await actor(q, 'submit', { answer: 'Bài giải' }, student);
  await assert.rejects(actor(q, 'close', {}), { status: 409 });
  await assert.rejects(actor(q, 'review', { studentId: 2, solution: 'Bản chữa', score: 4 }), { status: 400 });
  q = await actor(q, 'review', { studentId: 2, solution: 'Bản chữa', score: 1.25 });
  q = await actor(q, 'close', {});
  assert.deepEqual(rankSession([closedChoice, q]).map(({ rank, score, maxPoints }) => [rank, score, maxPoints]),
    [[1, 3.75, 5.5], [2, 0, 2.5]]);
  const fresh = await actor({ ...q, ranking: [] }, 'publish', { ...payload, maxPoints: 1 });
  assert.notEqual(fresh.sessionId, q.sessionId);
});

test('bài trắc nghiệm: giao, sửa, gọi, nộp, chữa, chuyển câu', async () => {
  let q = await actor(null, 'publish', payload);
  q = await actor(q, 'edit', { ...payload, prompt: 'Tính 2 + 2' });
  assert.equal(visibleQuestion(q, student.id, false).correct, null);
  q = await actor(q, 'assign', { studentId: student.id });
  assert.equal(visibleQuestion(q, student.id, false).assignedToMe, true);
  assert.equal(visibleQuestion(q, other.id, false).student, undefined);
  q = await actor(q, 'submit', { answer: 0 }, student);
  assert.equal(visibleQuestion(q, other.id, false).response, null);
  assert.equal(visibleQuestion(q, student.id, false).response, 0);
  await assert.rejects(actor(q, 'submit', { answer: 1 }, student), { status: 409 });
  q = await actor(q, 'review', { feedback: 'Chính xác' });
  assert.equal(visibleQuestion(q, student.id, false).correct, 0);
  assert.equal(visibleQuestion(q, other.id, false).review, null);
  q = await actor(q, 'review', { feedback: 'Chính xác', shared: true });
  assert.equal(visibleQuestion(q, other.id, false).correct, 0);
  q = await actor(q, 'close');
  const next = await actor(q, 'publish', payload);
  assert.notEqual(next.id, q.id);
});

test('không ghi đè bản gốc tự luận, bản chữa giữ công thức', async () => {
  let q = await actor(null, 'publish', { kind: 'essay', prompt: '**Tính căn**' });
  q = await actor(q, 'assign', { studentId: student.id });
  q = await actor(q, 'submit', { answer: String.raw`$\sqrt{4}=4$` }, student);
  const reviewed = await actor(q, 'review', { solution: String.raw`$\sqrt{4}=2$`, shared: true });
  assert.equal(reviewed.response, q.response);
  assert.equal(visibleQuestion(reviewed, other.id, false).review.solution, String.raw`$\sqrt{4}=2$`);
  assert.equal(visibleQuestion(reviewed, other.id, false).response, null);
});

test('chặn khách, học sinh khác, học sinh vắng mặt và phiên bản cũ', async () => {
  await assert.rejects(actor(null, 'publish', payload, student), { status: 403 });
  let q = await actor(null, 'publish', payload);
  await assert.rejects(actor(q, 'assign', { studentId: other.id }), { status: 400 });
  q = await actor(q, 'assign', { studentId: student.id });
  await assert.rejects(actor(q, 'submit', { answer: 0 }, other), { status: 403 });
  await assert.rejects(actor(q, 'submit', { answer: 0, revision: 1 }, student), { status: 409 });
  await assert.rejects(actor(q, 'submit', { answer: 99 }, student), { status: 400 });
  await assert.rejects(actor(q, 'publish', payload), { status: 409 });
});

test('đồng hồ tính từ lúc gọi, không reset khi gọi lại cùng người và chặn nộp đúng hạn chót', async () => {
  let time = 1000;
  const timed = (q, action, fields, user = teacher) => change(q, {
    questionId: q?.id ?? null, revision: q?.revision ?? 0, action, ...fields,
  }, user, user === teacher, async (id) => ({ id, fullname: 'Học sinh' }), () => time);

  await assert.rejects(timed(null, 'publish', { ...payload, durationSeconds: 4 }), { status: 400 });
  let q = await timed(null, 'publish', { ...payload, durationSeconds: 30 });
  assert.equal(q.deadlineAt, null);
  time = 12000;
  q = await timed(q, 'assign', { studentId: student.id });
  assert.equal(q.deadlineAt, 42000);
  time = 20000;
  assert.equal((await timed(q, 'assign', { studentId: student.id })).deadlineAt, 42000);
  await assert.rejects(timed(q, 'edit', { ...payload, durationSeconds: 60 }), { status: 409 });
  time = 41999;
  assert.equal((await timed(q, 'submit', { answer: 0 }, student)).phase, 'submitted');
  time = 42000;
  await assert.rejects(timed(q, 'submit', { answer: 0 }, student), /hết giờ/);
  q = await timed(q, 'assign', { studentId: other.id });
  assert.equal(q.deadlineAt, 72000);
  await assert.rejects(timed(q, 'submit', { answer: 0 }, student), { status: 403 });
  assert.equal(visibleQuestion(q, other.id, false).deadlineAt, 72000);
});
