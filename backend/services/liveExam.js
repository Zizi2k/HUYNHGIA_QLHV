const { validateWorkbook, validateEdits } = require('../utils/liveExamWorkbook');
const { randomUUID } = require('node:crypto');
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function validScore(value, max = 1000) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max && Math.round(value * 100) === Number((value * 100).toFixed(6));
}
// Imported images use UUID references, so their markup does not consume the written text limit.
const examImageMarkup = /(?:\r?\n){0,2}```hg-image\r?\n[0-9a-f-]{36}\r?\n```(?:\r?\n){0,2}/gi;
function validQuestionText(value, textLimit) {
  return typeof value === 'string' && value.trim() &&
    value.length <= textLimit + 30000 && value.replace(examImageMarkup, '').length <= textLimit;
}
function solutionImageIds(text) {
  return [...text.matchAll(/\x60\x60\x60hg-image\s+([0-9a-f-]{36})\s+\x60\x60\x60/gi)].map(match => match[1].toLowerCase());
}
function validateSolution(value = '') {
  if (typeof value !== 'string' || value.length > 8000 || solutionImageIds(value).length > 10) {
    fail('Lời giải mẫu tối đa 8.000 ký tự và 10 ảnh.');
  }
  return value.trim();
}
function updateSolution(exam, questionId, solution) {
  const question = exam.questions.find(item => item.id === questionId && item.kind === 'essay');
  if (!question) fail('Không tìm thấy câu tự luận.', 404);
  question.solution = validateSolution(solution);
  return question;
}
function validateQuestions(items) {
  if (!Array.isArray(items) || !items.length || items.length > 100) fail('Đề cần từ 1 đến 100 câu.');
  return items.map((q, i) => {
    if (!q || !validQuestionText(q.prompt, 8000) ||
        !['choice', 'essay'].includes(q.kind) || !validScore(q.maxPoints) || q.maxPoints <= 0 ||
        !Number.isInteger(q.seconds) || q.seconds < 5 || q.seconds > 3600) fail('Thông tin câu ' + (i + 1) + ' không hợp lệ.');
    if (q.kind === 'choice' && (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6 ||
        q.options.some(o => !validQuestionText(o, 2000)) ||
        !Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length)) fail('Kiểm tra đáp án câu ' + (i + 1));
    return { id: randomUUID(), kind: q.kind, prompt: q.prompt.trim(), maxPoints: q.maxPoints, seconds: q.seconds,
      ...(q.kind === 'choice' ? { options: q.options, correct: q.correct } : { solution: validateSolution(q.solution), ...(q.workbook && { workbook: validateWorkbook(q.workbook) }) }) };
  });
}
function ensureTenPoints(questions) {
  const total = questions.reduce((sum, q) => sum + Math.round(q.maxPoints * 100), 0);
  if (total !== 1000) fail('Tổng điểm đề phải bằng 10. Hiện tại: ' + (total / 100) + '/10 điểm.');
}
function selectStudents(students, ids) {
  if (ids === undefined) return students;
  if (!Array.isArray(ids) || !ids.length || ids.length > 300 || ids.some((id) => !Number.isSafeInteger(id))) {
    fail('Chọn từ 1 đến 300 học viên hợp lệ.');
  }
  const selected = new Set(ids);
  const allowed = students.filter((student) => selected.has(Number(student.id)));
  if (allowed.length !== selected.size) fail('Có học viên không còn thuộc lớp hoặc tài khoản đã khóa.');
  return allowed;
}

function makeAttempt(exam, student, now) {
  const waitForEntry = exam.entryRequired && exam.timing !== 'shared';
  return {
    student, index: 0, answers: [],
    deadline: exam.phase === 'scheduled' || waitForEntry ? null
      : exam.timing === 'shared' ? exam.startedAt + exam.totalSeconds * 1000
        : now + exam.questions[0].seconds * 1000,
    ...(waitForEntry ? { waitingToStart: true } : {}),
    drafts: {},
  };
}

function grantStudents(exam, students, now = Date.now()) {
  refresh(exam, now);
  if (!['scheduled', 'open'].includes(exam.phase)) fail('Chỉ cấp quyền khi đề đang mở hoặc đã hẹn giờ.', 409);
  const existing = new Set(exam.attempts.map(({ student }) => Number(student.id)));
  const added = students.filter((student) => !existing.has(Number(student.id)));
  if (exam.attempts.length + added.length > 300) fail('Đề kiểm tra có tối đa 300 học viên.');
  exam.attempts.push(...added.map((student) => makeAttempt(exam, student, now)));
}

function startAttempt(exam, userId, now = Date.now()) {
  refresh(exam, now);
  if (exam.phase !== 'open') fail('Đề chưa mở hoặc đã kết thúc.', 409);
  const attempt = exam.attempts.find((item) => Number(item.student.id) === Number(userId));
  if (!attempt) fail('Bạn không được giao đề.', 403);
  if (!attempt.waitingToStart) return;
  attempt.waitingToStart = false;
  attempt.deadline = now + exam.questions[0].seconds * 1000;
}

function createExam(input, students, now = Date.now()) {
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 150) fail('Tên đề không hợp lệ.');
  const validated = validateQuestions(input.questions);
  ensureTenPoints(validated);
  const questions = [...validated.filter(q => q.kind === 'choice'), ...validated.filter(q => q.kind === 'essay')];
  students = selectStudents(students, input.studentIds);
  if (!students.length || students.length > 300) fail('Đề kiểm tra cần từ 1 đến 300 học viên trong lớp.');
  const scheduled = input.scheduledAt != null;
  const startedAt = scheduled ? validateSchedule(input.scheduledAt, now) : now;
  const timing = input.timing ?? 'perQuestion';
  if (!['perQuestion','shared'].includes(timing)) fail('Chế độ thời gian không hợp lệ.');
  const totalSeconds = timing === 'shared' ? input.totalSeconds : null;
  if (timing === 'shared' && (!Number.isInteger(totalSeconds) || totalSeconds < 60 || totalSeconds > 14400)) fail('Thời gian chung từ 1 đến 240 phút.');
  const exam = { id: randomUUID(), title: input.title.trim(), questions, startedAt, timing, totalSeconds,
    entryRequired: input.entryRequired === true, phase: scheduled ? 'scheduled' : 'open' };
  exam.attempts = students.map((student) => makeAttempt(exam, student, now));
  return exam;
}
function validateSchedule(value, now) {
  if (!Number.isSafeInteger(value) || value <= now || value > now + 366 * 86400000) fail('Chọn giờ mở đề trong tương lai, tối đa 366 ngày.');
  return value;
}
function activate(exam, now = Date.now()) {
  if (exam.phase !== 'scheduled' || now < exam.startedAt) return;
  exam.phase = 'open';
  for (const attempt of exam.attempts) if (!attempt.waitingToStart) attempt.deadline = exam.startedAt + (exam.totalSeconds ?? exam.questions[0].seconds) * 1000;
}
function reschedule(exam, value, now = Date.now()) {
  activate(exam, now);
  if (exam.phase !== 'scheduled') fail('Chỉ đổi lịch trước khi đề bắt đầu.', 409);
  exam.startedAt = validateSchedule(value, now);
}
function cancelSchedule(exam, now = Date.now()) {
  activate(exam, now);
  if (exam.phase !== 'scheduled') fail('Chỉ hủy lịch trước khi đề bắt đầu.', 409);
  exam.phase = 'cancelled';
}
function automaticRecord(q, answer) {
  return { answer, score: answer == null ? 0 : q.kind === 'choice' ? (answer === q.correct ? q.maxPoints : 0) : null };
}
function advance(exam, attempt, now, answer, score) {
  if (attempt.drafts) delete attempt.drafts[exam.questions[attempt.index].id];
  attempt.answers[attempt.index] = { answer, score };
  attempt.index++;
  attempt.deadline = attempt.index < exam.questions.length ? now + exam.questions[attempt.index].seconds * 1000 : null;
}
function finalizeShared(exam, attempt, submittedAt, method) {
  if (attempt.deadline == null) return;
  attempt.answers = exam.questions.map((q,i) => {
    const answer = attempt.drafts?.[q.id]?.answer ?? null;
    return automaticRecord(q, answer);
  });
  attempt.index = exam.questions.length;
  attempt.deadline = null;
  delete attempt.drafts;
  attempt.submittedAt = submittedAt;
  attempt.submitMethod = method;
}
function expire(exam, attempt, now) {
  if (exam.timing === 'shared') {
    if (attempt.deadline != null && attempt.deadline <= now) finalizeShared(exam, attempt, attempt.deadline, 'timeout');
    return;
  }
  while (attempt.deadline != null && attempt.deadline <= now) {
    const deadline = attempt.deadline;
    advanceSaved(exam, attempt, deadline);
    if (attempt.deadline == null) {
      attempt.submittedAt = deadline;
      attempt.submitMethod = 'timeout';
    }
  }
}
function refresh(exam, now=Date.now()) {
  activate(exam,now);
  if (exam.timing==='shared' && exam.phase==='open' && now>=exam.startedAt+exam.totalSeconds*1000) {
    exam.attempts.forEach(a=>finalizeShared(exam,a,exam.startedAt+exam.totalSeconds*1000,'timeout'));
    exam.phase='grading';
  }
}
function appendEssays(exam, input, now = Date.now()) {
  activate(exam, now);
  if (exam.timing === 'shared') fail('Không bổ sung câu khi dùng thời gian chung.', 409);
  if (!['open', 'scheduled'].includes(exam.phase)) fail('Chỉ bổ sung tự luận khi đề đang mở.', 409);
  if (typeof input.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.requestId)) fail('Mã yêu cầu không hợp lệ.');
  if (exam.appendRequests?.includes(input.requestId)) return;
  const questions = validateQuestions(input.questions);
  if (questions.some(q => q.kind !== 'essay')) fail('Chỉ được bổ sung câu tự luận vào đề đang mở.');
  if (exam.questions.length + questions.length > 100) fail('Đề có tối đa 100 câu.');
  ensureTenPoints([...exam.questions, ...questions]);
  const oldCount = exam.questions.length;
  // Expire only the original questions before extending the exam.
  for (const attempt of exam.attempts) expire(exam, attempt, now);
  exam.questions.push(...questions);
  for (const attempt of exam.attempts) {
    if (exam.phase === 'open' && attempt.index === oldCount) {
      attempt.deadline = now + questions[0].seconds * 1000;
      delete attempt.submittedAt;
      delete attempt.submitMethod;
    }
  }
  (exam.appendRequests ??= []).push(input.requestId);
}
function sharedAttempt(exam, userId, now) {
  activate(exam, now);
  if (exam.timing !== 'shared' || exam.phase !== 'open') fail('Đề không còn nhận bài.', 409);
  const a = exam.attempts.find(a => a.student.id === userId);
  if (!a) fail('Bạn không được giao đề.', 403);
  expire(exam, a, now);
  return a;
}
function validateDraft(q, answer) {
  if (answer == null || (q.kind === 'essay' && typeof answer === 'string' && !answer.trim())) return null;
  if (q.workbook) return validateEdits(q.workbook, answer);
  if (q.kind === 'choice' && (!Number.isInteger(answer) || answer < 0 || answer >= q.options.length)) fail('Chọn đáp án hợp lệ.');
  if (q.kind === 'essay' && (typeof answer !== 'string' || answer.length > 20000)) fail('Bài tự luận không hợp lệ.');
  return answer;
}
function mergeDrafts(exam, attempt, updates) {
  if (!Array.isArray(updates) || updates.length > exam.questions.length) fail('Bản nháp không hợp lệ.');
  const next = {...attempt.drafts};
  for (const item of updates) {
    const q = exam.questions.find(q => q.id === item?.questionId);
    if (!q || !Number.isSafeInteger(item.version) || item.version < 1) fail('Bản nháp không hợp lệ.');
    const answer = validateDraft(q, item.answer);
    if (!next[q.id] || item.version > next[q.id].version) next[q.id] = {answer, version:item.version};
  }
  attempt.drafts = next;
}
function advanceSaved(exam, attempt, now) {
  const q = exam.questions[attempt.index];
  const record = automaticRecord(q, attempt.drafts?.[q.id]?.answer ?? null);
  advance(exam, attempt, now, record.answer, record.score);
}
function saveDraft(exam, userId, updates, now = Date.now()) {
  if (exam.timing !== 'shared') {
    activate(exam, now);
    const attempt = exam.attempts.find(item => Number(item.student.id) === Number(userId));
    if (!attempt) fail('Bạn không được giao đề.', 403);
    const q = exam.questions[attempt.index];
    if (exam.phase !== 'open' || attempt.deadline == null || attempt.deadline <= now ||
        !Array.isArray(updates) || updates.length !== 1 || updates[0]?.questionId !== q?.id) {
      fail('Câu hỏi đã hết thời gian hoặc đã chuyển câu.', 409);
    }
    mergeDrafts(exam, attempt, updates);
    return;
  }
  const a = sharedAttempt(exam, userId, now);
  if (a.deadline == null) fail('Bài đã nộp hoặc hết giờ. Bản đã lưu được giữ nguyên.',409);
  mergeDrafts(exam, a, updates);
}
function submitAll(exam, userId, updates, now = Date.now()) {
  const existing = exam.attempts.find(item => Number(item.student.id) === Number(userId));
  if (exam.timing === 'shared' && existing?.index === exam.questions.length && existing.submitMethod !== 'timeout' && existing.submitMethod !== 'teacher') return;
  const a = sharedAttempt(exam, userId, now);
  if (a.deadline == null) {
    if (Array.isArray(updates) && updates.every(item=>{const i=exam.questions.findIndex(q=>q.id===item.questionId);return i>=0 && JSON.stringify(a.answers[i]?.answer??null)===JSON.stringify(item.answer===''?null:item.answer);})) return;
    fail('Đã hết giờ hoặc đã nộp. Bản máy chủ nhận trước hạn được giữ nguyên.',409);
  }
  mergeDrafts(exam, a, updates);
  finalizeShared(exam, a, now, 'manual');
}
function submit(exam, userId, questionId, answer, now = Date.now()) {
  if (exam.timing === 'shared') fail('Dùng nộp toàn bộ bài kiểm tra.', 409);
  activate(exam, now);
  if (exam.phase !== 'open') fail(exam.phase === 'scheduled' ? 'Đề chưa đến giờ mở.' : 'Đề đã kết thúc.', 409);
  const a = exam.attempts.find(a => a.student.id === userId);
  if (!a) fail('Bạn không được giao đề.', 403);
  if (a.waitingToStart) fail('Hãy bắt đầu lượt làm bài trước.', 409);
  const index = exam.questions.findIndex(q => q.id === questionId);
  if (index >= 0 && a.answers[index]?.answer != null) return;
  expire(exam, a, now);
  const q = exam.questions[a.index];
  if (!q || q.id !== questionId) fail('Câu hỏi đã hết thời gian hoặc đã chuyển câu.', 409);
  answer = validateDraft(q, answer);
  if (answer == null) fail('Nhập câu trả lời trước khi nộp.');
  advance(exam, a, now, answer, automaticRecord(q, answer).score);
  if (a.deadline == null) {
    a.submittedAt = now;
    a.submitMethod = 'manual';
  }
}
function close(exam, now = Date.now()) {
  activate(exam, now);
  if (exam.phase === 'scheduled') fail('Đề chưa đến giờ mở.', 409);
  if (exam.phase !== 'open') return;
  for (const a of exam.attempts) {
    expire(exam, a, now);
    if (exam.timing === 'shared') finalizeShared(exam, a, now, 'teacher');
    if (a.index < exam.questions.length) {
      while (a.index < exam.questions.length) advanceSaved(exam, a, now);
      a.submittedAt = now;
      a.submitMethod = 'teacher';
    }
  }
  exam.phase = 'grading';
}
function grade(exam, studentId, questionId, score, feedback) {
  if (exam.phase === 'published') fail('Điểm đã công bố.', 409);
  const i = exam.questions.findIndex(q => q.id === questionId);
  const q = exam.questions[i];
  const answer = exam.attempts.find(a => a.student.id === studentId)?.answers[i];
  if (!q || q.kind !== 'essay' || !answer || answer.answer == null || !validScore(score, q.maxPoints)) fail('Điểm tự luận không hợp lệ.');
  if (feedback !== undefined && (typeof feedback !== 'string' || feedback.length > 3000)) fail('Nhận xét tự luận không hợp lệ.');
  answer.score = score;
  if (feedback !== undefined) answer.feedback = feedback.trim();
}
function ranking(exam) {
  const cents = n => Math.round((n ?? 0) * 100);
  const maximum = exam.questions.reduce((sum, q) => sum + cents(q.maxPoints), 0);
  const rows = exam.attempts.map(a => {
    const choice = a.answers.reduce((sum, r, i) => sum + (exam.questions[i].kind === 'choice' ? cents(r.score) : 0), 0);
    const essay = a.answers.reduce((sum, r, i) => sum + (exam.questions[i].kind === 'essay' ? cents(r.score) : 0), 0);
    return { name: a.student.fullname, choice: choice / 100, essay: essay / 100, total: (choice + essay) / 100, max: maximum / 100 };
  }).sort((a,b) => b.total - a.total || a.name.localeCompare(b.name,'vi'));
  return rows.map(r => ({ ...r, rank: rows.findIndex(x => x.total === r.total) + 1 }));
}
function publish(exam) {
  if (exam.phase !== 'grading' || exam.attempts.some(a => a.answers.some(r => r.score == null))) fail('Kết thúc đề và chấm hết bài tự luận trước khi công bố.', 409);
  exam.phase = 'published';
  exam.ranking = ranking(exam);
}
function view(exam, user, manage, now = Date.now()) {
  if (!exam) return null;
  refresh(exam, now);
  if (manage) {
    if (exam.phase === 'open') exam.attempts.forEach(a => expire(exam, a, now));
    return exam;
  }
  const a = exam.attempts.find(a => a.student.id === user.id);
  if (!a || exam.phase === 'cancelled') return null;
  if (exam.phase === 'open') expire(exam, a, now);
  const q = exam.questions[a.index];
  const mayReview = ['grading','published'].includes(exam.phase);
  const review = mayReview ? exam.questions.map((question, i) => {
    const record = a.answers[i];
    return {
      id: question.id, kind: question.kind, prompt: question.prompt, maxPoints: question.maxPoints, workbook: question.workbook,
      answer: record?.answer ?? null, score: record?.score ?? null,
      ...(question.kind === 'essay' && record?.feedback ? { feedback: record.feedback } : {}),
      ...(question.kind === 'choice' ? { options: question.options, correct: question.correct } : {}),
    };
  }) : null;
  const shared = exam.timing === 'shared';
  const publicQuestion = q => ({id:q.id,kind:q.kind,prompt:q.prompt,options:q.options,maxPoints:q.maxPoints,seconds:q.seconds,workbook:q.workbook});
  const waitingToStart = exam.phase === 'open' && a.waitingToStart === true;
  const question = exam.phase === 'open' && !waitingToStart && q ? publicQuestion(q) : null;
  return { id:exam.id, title:exam.title, phase:exam.phase, startedAt:exam.startedAt, index:a.index, count:exam.questions.length,
    deadline:a.deadline, submittedAt:a.submittedAt, submitMethod:a.submitMethod, draft:q ? a.drafts?.[q.id] : undefined, waitingToStart, question, timing:exam.timing ?? 'perQuestion', totalSeconds:exam.totalSeconds ?? null,
    ...(shared && exam.phase==='open' && a.deadline!=null ? { questions:exam.questions.map(publicQuestion), drafts:a.drafts || {} } : {}),
    choiceCount:exam.questions.filter(q=>q.kind==='choice').length,
    essayCount:exam.questions.filter(q=>q.kind==='essay').length,
    completed:a.answers.map((r,i)=>({id:exam.questions[i].id, submitted:r.answer!=null})),
    review, ranking:exam.phase==='published'?exam.ranking:null };
}
module.exports = { updateSolution, solutionImageIds, selectStudents, grantStudents, startAttempt, createExam, submit, saveDraft, submitAll, refresh, close, grade, publish, view, expire, appendEssays, activate, reschedule, cancelSchedule };
