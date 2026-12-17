import { useEffect, useState } from 'react';
import './twilightClock.css';

const ticks = Array.from({ length: 60 }, (_, index) => index);
const numeralAngles = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const zone = 'Asia/Ho_Chi_Minh';
const timeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const dateFormatter = new Intl.DateTimeFormat('vi-VN', { timeZone: zone, dateStyle: 'full' });
const pad = value => String(value).padStart(2, '0');

function TwilightClock({ hours, minutes, seconds, display, caption, remaining, duration }) {
  const timed = remaining !== undefined;
  const urgent = timed && remaining <= 10;
  const progress = duration > 0 ? Math.min(1, Math.max(0, remaining / duration)) : 0;
  return <div className={`twilight-clock ${timed ? 'twilight-clock--timer' : 'twilight-clock--dashboard'}${urgent ? ' twilight-clock--urgent' : ''}`}
    role={timed ? 'timer' : undefined} aria-label={timed ? (remaining ? `Còn ${remaining} giây` : 'Hết giờ') : undefined}>
    <div className="twilight-clock-scene" aria-hidden="true" />
    <div className="twilight-clock-dial" aria-hidden="true">
      {timed && <span className="twilight-clock-progress" style={{ '--progress': `${progress * 360}deg` }} />}
      {ticks.map(tick => <span key={tick} className={`twilight-clock-tick${tick % 5 === 0 ? ' twilight-clock-tick--major' : ''}`}
        style={{ rotate: `${tick * 6}deg` }} />)}
      {numeralAngles.map((numeral, index) => {
        const radians = index * Math.PI / 6;
        return <span key={numeral} className={`twilight-clock-numeral${index % 3 === 0 ? ' twilight-clock-numeral--major' : ''}`}
          style={{ left: `${50 + 36 * Math.sin(radians)}%`, top: `${50 - 36 * Math.cos(radians)}%` }}>{numeral}</span>;
      })}
      <span className="twilight-clock-moon" />
      <span className="twilight-clock-hand twilight-clock-hand--hour" style={{ rotate: `${(hours % 12) * 30 + minutes * .5}deg` }} />
      <span className="twilight-clock-hand twilight-clock-hand--minute" style={{ rotate: `${minutes * 6 + seconds * .1}deg` }} />
      <span className="twilight-clock-hand twilight-clock-hand--second" style={{ rotate: `${seconds * 6}deg` }} />
      <span className="twilight-clock-pivot" />
    </div>
    <div className="twilight-clock-readout">
      <small>{caption}</small>
      <strong>{display}</strong>
    </div>
  </div>;
}

export function DashboardClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const values = Object.fromEntries(timeFormatter.formatToParts(now).map(part => [part.type, part.value]));
  return <TwilightClock hours={Number(values.hour)} minutes={Number(values.minute)} seconds={Number(values.second)}
    display={<>{values.hour}:{values.minute}<span className="twilight-clock-seconds">:{values.second}</span></>}
    caption={dateFormatter.format(now)} />;
}

export function ExamCountdown({ remaining, duration }) {
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor(remaining / 60) % 60;
  const seconds = remaining % 60;
  const display = hours ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  return <TwilightClock hours={hours} minutes={minutes} seconds={seconds} display={display}
    caption={remaining ? 'Thời gian còn lại' : 'Hết giờ'} remaining={remaining} duration={duration} />;
}
