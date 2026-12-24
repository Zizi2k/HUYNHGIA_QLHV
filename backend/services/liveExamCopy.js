const { randomUUID } = require('node:crypto');
const { createExam, solutionImageIds } = require('./liveExam');

async function copyExam(db, source, sourceClassId, targetClassId, students, actorId, now) {
  const sameClass = sourceClassId === targetClassId;
  const originalStudents = new Set(source.attempts.map(attempt => Number(attempt.student.id)));
  const result = createExam({
    title: source.title,
    questions: source.questions,
    timing: source.timing,
    totalSeconds: source.totalSeconds,
    entryRequired: true,
  }, sameClass ? students.filter(student => originalStudents.has(Number(student.id))) : students, now);

  if (!sameClass) {
    const copied = new Map();
    for (const question of result.questions) {
      const fields = [[question, 'prompt', 1], [question, 'solution', 2],
        ...(question.options || []).map((_, index) => [question.options, index, 1])];
      for (const [item, key, visibility] of fields) {
        for (const id of new Set(solutionImageIds(item[key] || ''))) {
          const assetKey = visibility + ':' + id;
          if (!copied.has(assetKey)) {
            const assetId = randomUUID();
            const [inserted] = await db.query(
              'INSERT INTO live_exam_assets (id,class_id,owner_id,shared,mime,content) SELECT ?,?,?,shared,mime,content FROM live_exam_assets WHERE id=? AND class_id=? AND shared=?',
              [assetId, targetClassId, actorId, id, sourceClassId, visibility],
            );
            if (inserted.affectedRows !== 1) throw Object.assign(new Error('Không tìm thấy ảnh trong đề gốc.'), { status: 409 });
            copied.set(assetKey, assetId);
          }
          item[key] = item[key].replace(new RegExp(id, 'gi'), copied.get(assetKey));
        }
      }
    }
  }
  result.createdBy = Number(actorId);
  return result;
}

module.exports = { copyExam };
