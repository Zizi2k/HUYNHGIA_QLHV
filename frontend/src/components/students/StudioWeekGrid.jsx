export default function StudioWeekGrid({ days, dates, rows, classes, attended }) {
  const timeKey = (row) => `${row.start ?? ''}–${row.end ?? ''}`;
  const slots = [...new Set(rows.map(timeKey))].sort();
  const classesById = new Map(classes.map((item) => [Number(item.id), item]));
  return (
    <div className="studio-week-scroll">
      <table className="studio-week">
        <caption className="visually-hidden">Lịch học theo ca trong tuần</caption>
        <thead>
          <tr><th scope="col">Ca học</th>{days.map((day, index) => (
            <th scope="col" key={day}>{day}<small>{dates[index].slice(5).split('-').reverse().join('/')}</small></th>
          ))}</tr>
        </thead>
        <tbody>
          {slots.map((slot, index) => <tr key={slot}>
            <th scope="row">Ca {index + 1}<small>{slot}</small></th>
            {dates.map((date) => <td key={date}>
              {rows.filter((row) => row.date === date && timeKey(row) === slot).map((row) => {
                const item = classesById.get(Number(row.classId));
                const extra = item?.class_kind === 'enrichment';
                return <div className={`study-timetable-event ${extra ? 'extra' : 'main'}`} key={row.number}>
                  <strong>{item?.name || 'Lớp học'}</strong>
                  <span>{row.shiftName || row.shiftCode || (extra ? 'Tăng cường' : 'Lớp chính')}</span>
                  <span>Buổi {row.number} · {row.periods} tiết</span>
                  {attended.has(`${row.date}:${row.classId}`) && <span className="fw-semibold">Đã học</span>}
                </div>;
              })}
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  );
}
