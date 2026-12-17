import React, { useEffect, useRef, useState } from 'react';

let ocrPromise;
function loadOcr() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!ocrPromise) ocrPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    script.async = true;
    script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Text reader unavailable'));
    script.onerror = () => reject(new Error('Could not load the text reader. Check internet access.'));
    document.head.appendChild(script);
  });
  return ocrPromise;
}
function validImei(value) {
  const d = String(value || '').replace(/\\D/g, '');
  if (!/^\\d{15}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(d[14 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}
function parse(text, mode, allowAndroidId) {
  const raw = String(text || '').replace(/\\r/g, '\\n');
  const upper = raw.toUpperCase();
  if (mode === 'imei') {
    const normalized = upper.replace(/[OQ]/g, '0').replace(/[IL|]/g, '1');
    const candidates = normalized.match(/(?:[0-9][\\s-]*){15,20}/g) || [];
    for (const item of candidates) {
      const digits = item.replace(/\\D/g, '');
      for (let i = 0; i <= digits.length - 15; i++) {
        const value = digits.slice(i, i + 15);
        if (validImei(value)) return { imei: value };
      }
    }
    const android = allowAndroidId ? upper.match(/\\b(?:ANDROID\\s*ID|ANDROIDID)\\s*[:#-]?\\s*([0-9A-F]{16})\\b/)?.[1] : '';
    return android ? { imei: android } : {};
  }
  const compact = upper.replace(/[^A-Z0-9]/g, '');
  const nin = compact.match(/(?:CM|CF)[A-Z0-9]{12}/)?.[0] || '';
  const lines = raw.split(/\\n+/).map(x => x.trim().replace(/\\s+/g, ' ')).filter(Boolean);
  const date = upper.match(/\\b((?:19|20)\\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\\d|3[01])\\b/)
    || upper.match(/\\b(0?[1-9]|[12]\\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.]((?:19|20)\\d{2})\\b/);
  const dob = date ? (date[1].length === 4 ? date[1]+'-'+date[2].padStart(2,'0')+'-'+date[3].padStart(2,'0') : date[3]+'-'+date[2].padStart(2,'0')+'-'+date[1].padStart(2,'0')) : '';
  const excluded = /^(REPUBLIC|UGANDA|NATIONAL|IDENTIFICATION|AUTHORITY|NATIONALITY|DATE|BIRTH|SEX|MALE|FEMALE|SIGNATURE|CARD|NUMBER|NIN|SURNAME|GIVEN NAMES?)/i;
  const names = lines.map(x => x.replace(/[^A-Za-z' -]/g,' ').replace(/\\s+/g,' ').trim())
    .filter(x => x.length >= 4 && x.length <= 48 && x.split(' ').length >= 2 && !excluded.test(x) && !/\\b(DATE|BIRTH|ISSUE|EXPIRY|NATIONAL|IDENTITY|CARD|SIGNATURE)\\b/i.test(x));
  return { nin, full_name: names[0] || '', dob };
}

export function DocumentScanner({ mode = 'imei', onResult, label, allowAndroidId = false }) {
  const video = useRef(null), stream = useRef(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const title = label || (mode === 'imei' ? 'IMEI' : 'National ID');
  function stop() { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; if (video.current) video.current.srcObject = null; setOpen(false); setBusy(false); }
  useEffect(() => () => stream.current?.getTracks().forEach(t => t.stop()), []);
  async function start() {
    setMessage('');
    if (!navigator.mediaDevices?.getUserMedia) { setMessage('Camera unavailable. Type the value manually.'); return; }
    setBusy(true);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      setOpen(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play().catch(() => {}); } });
    } catch (e) { setMessage(e?.name === 'NotAllowedError' ? 'Allow camera access and try again.' : 'Could not open the camera.'); }
    finally { setBusy(false); }
  }
  async function read() {
    if (!video.current?.videoWidth) { setMessage('Camera is still starting. Try again.'); return; }
    setBusy(true); setMessage('Reading text on this device…');
    try {
      const canvas = document.createElement('canvas'), v = video.current, scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * scale); canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
      const Tesseract = await loadOcr();
      const worker = await Tesseract.createWorker('eng');
      try {
        const result = await worker.recognize(canvas), fields = parse(result.data?.text, mode, allowAndroidId);
        if (!Object.values(fields).some(Boolean)) throw new Error(mode === 'imei' ? 'No valid IMEI found. Improve lighting and try again.' : 'Could not confidently read NIN, name or date of birth.');
        onResult(fields); setMessage('Fields filled. Verify every value against the original ID or device label.'); stop();
      } finally { await worker.terminate(); }
    } catch (e) { setMessage(e?.message || 'Could not read this image.'); }
    finally { setBusy(false); }
  }
  return <div style={{ marginTop: 6 }}>
    {!open ? <button type="button" className="btn btn-sm" onClick={start} disabled={busy}>{busy ? 'Opening camera…' : 'Scan ' + title + ' with camera'}</button>
      : <div style={{ border: '1px solid #ccd5e0', borderRadius: 8, padding: 8 }}>
        <video ref={video} autoPlay muted playsInline style={{ width: '100%', maxHeight: 240, objectFit: 'cover', background: '#111', borderRadius: 6 }} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button type="button" className="btn btn-primary btn-sm" onClick={read} disabled={busy}>{busy ? 'Reading…' : 'Read and autofill'}</button><button type="button" className="btn btn-sm" onClick={stop}>Close scanner</button></div>
      </div>}
    {message && <small role="status" style={{ display: 'block', marginTop: 6, color: '#526174' }}>{message}</small>}
  </div>;
}
