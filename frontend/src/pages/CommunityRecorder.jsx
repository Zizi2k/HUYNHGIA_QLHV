import { useEffect, useRef, useState } from 'react';
import { Button } from 'react-bootstrap';

const voiceFormats = [
  ['audio/webm;codecs=opus', 'webm'],
  ['audio/ogg;codecs=opus', 'ogg'],
  ['audio/mp4', 'm4a'],
];
const maxSeconds = 60;

export default function CommunityRecorder({ disabled, onRecording, onFile, onError }) {
  const recorder = useRef(null);
  const mounted = useRef(false);
  const [phase, setPhase] = useState('idle');
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const current = recorder.current;
      if (current?.state !== 'inactive') current?.stop();
      current?.stream.getTracks().forEach(track => track.stop());
    };
  }, []);

  useEffect(() => {
    if (phase !== 'recording') return;
    const started = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(Math.min(elapsed, maxSeconds));
      if (elapsed >= maxSeconds && recorder.current?.state === 'recording') recorder.current.stop();
    }, 250);
    return () => clearInterval(timer);
  }, [phase]);

  async function start() {
    const format = voiceFormats.find(([mime]) => window.MediaRecorder?.isTypeSupported(mime));
    if (!format || !navigator.mediaDevices?.getUserMedia) {
      onError('Trình duyệt chưa hỗ trợ ghi âm ở trang này.');
      return;
    }

    let stream;
    setPhase('requesting');
    setSeconds(0);
    onRecording(true);
    onError('');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const [mime, extension] = format;
      const capture = new MediaRecorder(stream, { mimeType: mime });
      recorder.current = capture;
      const chunks = [];
      let failed = false;
      capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      capture.onerror = () => {
        failed = true;
        stream.getTracks().forEach(track => track.stop());
        if (mounted.current) {
          onError('Không thể hoàn tất bản ghi âm.');
          onRecording(false);
          setPhase('idle');
        }
      };
      capture.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        if (recorder.current === capture) recorder.current = null;
        if (!mounted.current || failed) return;
        const file = new File(chunks, 'Tin-thoai.' + extension, { type: mime.split(';')[0] });
        if (file.size && file.size <= 8 * 1024 * 1024) onFile(file);
        else onError('Bản ghi âm trống hoặc vượt quá 8 MB.');
        onRecording(false);
        setPhase('idle');
      };
      capture.start();
      setPhase('recording');
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (mounted.current) {
        onError('Không mở được mic. Hãy kiểm tra quyền truy cập mic của trình duyệt.');
        onRecording(false);
        setPhase('idle');
      }
    }
  }

  if (phase === 'recording') return <Button variant="danger" type="button" size="sm"
    onClick={() => { if (recorder.current?.state === 'recording') recorder.current.stop(); }}>
    <i className="bi bi-stop-circle me-1" aria-hidden="true" />Dừng ghi · 00:{String(seconds).padStart(2,'0')}
  </Button>;

  return <Button variant="outline-secondary" type="button" size="sm" disabled={disabled || phase !== 'idle'} onClick={start}>
    <i className="bi bi-mic me-1" aria-hidden="true" />{phase === 'requesting' ? 'Đang mở mic…' : 'Ghi âm'}
  </Button>;
}
