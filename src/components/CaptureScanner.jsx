import React, { useEffect, useRef, useState } from 'react';
import { createWorker } from 'tesseract.js';
import './capture-scanner.css';

export function luhnValid(value) {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < value.length; i++) {
    let digit = Number(value[value.length - 1 - i]);
    if (i % 2) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
  }
  return sum % 10 === 0;
}
function imeiFromText(text) {
  const matches = String(text || '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').match(/(?:\d[\s-]*){15,17}/g) || [];
  for (const match of matches) {
    const digits = match.replace(/\D/g, '');
    for (let i = 0; i <= digits.length - 15; i++) {
      const candidate = digits.slice(i, i + 15);
      if (luhnValid(candidate)) return candidate;
    }
  }
  return '';
}
function parseId(text) {
  const raw = String(text || '').replace(/\r/g, '\n');
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const nin = (compact.match(/(?:CM|CF)[A-Z0-9]{12}/) || [])[0] || '';
  const lines = raw.split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const datePattern = /\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-]((?:19|20)\d{2})\b|\b((?:19|20)\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b|\b(0?[1-9]|[12]\d|3[01])\s+(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\s+((?:19|20)\d{2})\b/i;
  const months = {JANUARY:'01',FEBRUARY:'02',MARCH:'03',APRIL:'04',MAY:'05',JUNE:'06',JULY:'07',AUGUST:'08',SEPTEMBER:'09',OCTOBER:'10',NOVEMBER:'11',DECEMBER:'12'};
  function normalizeDate(value) {
    const m = String(value || '').match(datePattern);
    if (!m) return '';
    if (m[4]) return m[4] + '-' + String(m[5]).padStart(2,'0') + '-' + String(m[6]).padStart(2,'0');
    if (m[7]) return m[9] + '-' + months[m[8].toUpperCase()] + '-' + String(m[7]).padStart(2,'0');
    return m[3] + '-' + String(m[2]).padStart(2,'0') + '-' + String(m[1]).padStart(2,'0');
  }
  let dob = '';
  const dobIndex = lines.findIndex(line => /DATE\s*OF\s*BIRTH|BIRTH\s*DATE|\bDOB\b/i.test(line));
  if (dobIndex >= 0) dob = normalizeDate(lines[dobIndex]) || normalizeDate(lines[dobIndex + 1]);
  if (!dob) {
    const birthLine = lines.find(line => /BIRTH/i.test(line) && !/PLACE/i.test(line));
    if (birthLine) dob = normalizeDate(birthLine);
  }
  if (!dob) {
    const safeDateLine = lines.find(line => !/DATE\s*OF\s*(ISSUE|EXPIRY)|EXPIRATION/i.test(line) && datePattern.test(line));
    if (safeDateLine) dob = normalizeDate(safeDateLine);
  }
  function labelledValue(labelRegex) {
    const i = lines.findIndex(line => labelRegex.test(line));
    if (i < 0) return '';
    const inline = lines[i].replace(labelRegex, '').replace(/^[:.\s-]+/, '').trim();
    if (inline && !/^(SURNAME|GIVEN NAMES?|OTHER NAMES?)$/i.test(inline)) return inline;
    const next = lines[i + 1] || '';
    return next && !/^(SURNAME|GIVEN NAMES?|OTHER NAMES?|DATE|NATIONAL|REPUBLIC|UGANDA)/i.test(next) ? next : '';
  }
  const surname = labelledValue(/^\s*SURNAME\s*[:.-]?\s*/i);
  const given = labelledValue(/^\s*(?:GIVEN NAMES?|OTHER NAMES?)\s*[:.-]?\s*/i);
  const labelledName = [given, surname].filter(Boolean).join(' ');
  const excluded = /^(REPUBLIC|UGANDA|NATIONAL|IDENTIFICATION|AUTHORITY|NATIONALITY|DATE|BIRTH|SEX|MALE|FEMALE|SIGNATURE|CARD|NUMBER|NIN|SURNAME|GIVEN NAMES?|OTHER NAMES?|PLACE OF BIRTH|DATE OF ISSUE|DATE OF EXPIRY|KAMPALA|WAKISO|MUKONO|DISTRICT|DIVISION|COUNTY|SUBCOUNTY)/i;
  const nameLines = lines.map(x => x.replace(/[^A-Za-z' -]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(x => x.length >= 4 && x.length <= 48 && /^[A-Za-z' -]+$/.test(x)
      && x === x.toUpperCase() && x.split(' ').length >= 2 && !excluded.test(x)
      && !/\b(?:DATE|BIRTH|ISSUE|EXPIRY|NATIONAL|IDENTITY|CARD|SIGNATURE)\b/i.test(x));
  const fullName = (labelledName || nameLines.slice(0, 2).join(' ')).replace(/\s+/g, ' ').trim();
  return { nin, dob, fullName, rawText: raw };
}
function jpeg(source, width, height) {
  const scale = Math.min(1, 1800 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Could not prepare image');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

export default function CaptureScanner({ mode = 'id', value, onImage, onExtract, onValue, label = 'ID front' }) {
  const videoRef = useRef(null), streamRef = useRef(null), fileRef = useRef(null), workerRef = useRef(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState(''), [rawText, setRawText] = useState('');
  useEffect(() => () => { streamRef.current?.getTracks().forEach(t => t.stop()); workerRef.current?.terminate().catch(() => {}); }, []);
  async function startCamera() {
    setError(''); setMessage('');
    if (!navigator.mediaDevices?.getUserMedia) return setError('Camera unavailable. Choose an image or type the details.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{ideal:'environment'}, width:{ideal:1920}, height:{ideal:1080} } });
      streamRef.current = stream; setOpen(true);
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}); } });
    } catch (e) { setError(e?.name === 'NotAllowedError' ? 'Camera permission denied. Allow camera access or choose an image.' : 'Could not start camera. Choose an image or enter manually.'); }
  }
  function stopCamera() {
    streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null; setOpen(false);
  }
  async function recognize(image) {
    setBusy(true); setError(''); setMessage('Reading image on this device…');
    try {
      if (!workerRef.current) workerRef.current = await createWorker('eng');
      const result = await workerRef.current.recognize(image), text = result?.data?.text || '';
      setRawText(text);
      if (mode === 'id') {
        const fields = parseId(text); onExtract?.(fields);
        const found = [fields.nin && 'NIN', fields.fullName && 'name', fields.dob && 'date of birth'].filter(Boolean);
        setMessage(found.length ? 'Found ' + found.join(', ') + '. Review each field before saving.' : 'Photo captured, but text was not clear enough to prefill. Enter details manually.');
      } else {
        const value = imeiFromText(text);
        if (value) { onValue?.(value); setMessage('IMEI check digit verified. Confirm it against the device label.'); }
        else setError('No valid 15-digit IMEI recognised. Retake the image or enter manually.');
      }
    } catch { setError('Recognition failed. The image is still available; type the details manually.'); setMessage(''); }
    finally { setBusy(false); }
  }
  function capture() {
    const video = videoRef.current;
    if (!video?.videoWidth) return setError('Camera is still starting.');
    try { const image = jpeg(video, video.videoWidth, video.videoHeight); onImage?.(image); stopCamera(); recognize(image); }
    catch (e) { setError(e.message); }
  }
  async function scanBarcode() {
    const video = videoRef.current; if (!video?.videoWidth) return setError('Camera is still starting.');
    try {
      if (!('BarcodeDetector' in window)) { const image = jpeg(video,video.videoWidth,video.videoHeight); onImage?.(image); await recognize(image); return; }
      const detector = new BarcodeDetector({formats:['code_128','code_39','ean_13','itf','qr_code','data_matrix']});
      const codes = await detector.detect(video);
      const found = codes.map(x => String(x.rawValue || '').replace(/\D/g,'')).find(luhnValid);
      if (found) { onValue?.(found); setMessage('Barcode read and IMEI check digit verified. Confirm against device label.'); }
      else { const image = jpeg(video,video.videoWidth,video.videoHeight); onImage?.(image); await recognize(image); }
    } catch { const image = jpeg(video,video.videoWidth,video.videoHeight); onImage?.(image); await recognize(image); }
  }
  function chooseFile(event) {
    const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Choose an image file.');
    const reader = new FileReader();
    reader.onload = () => { const img = new Image(); img.onload = async () => { try { const data = jpeg(img,img.naturalWidth,img.naturalHeight); onImage?.(data); await recognize(data); } catch { setError('Could not prepare image.'); } }; img.onerror = () => setError('Could not open image.'); img.src = String(reader.result); };
    reader.onerror = () => setError('Could not read file.'); reader.readAsDataURL(file);
  }
  return <div className="capture-scanner">
    {open && <div className="capture-camera"><video ref={videoRef} autoPlay muted playsInline aria-label={label + ' live camera'} />
      <div className="capture-actions">{mode === 'imei' && <button type="button" className="capture-button" onClick={scanBarcode} disabled={busy}>Scan barcode / read text</button>}
        <button type="button" className="capture-button primary" onClick={capture} disabled={busy}>Capture {mode === 'id' ? 'ID' : 'label'}</button>
        <button type="button" className="capture-button" onClick={stopCamera}>Close camera</button></div></div>}
    {value && mode === 'id' && <img className="capture-image-preview" src={value} alt={label + ' captured image'} />}
    <div className="capture-actions">{!open && <button type="button" className="capture-button primary" onClick={startCamera}>Open live {mode === 'id' ? 'ID scanner' : 'IMEI scanner'}</button>}
      <button type="button" className="capture-button" onClick={() => fileRef.current?.click()} disabled={busy}>Choose {mode === 'id' ? 'ID image' : 'label image'}</button>
      {mode === 'imei' && value && <span className="capture-ok">15-digit IMEI captured</span>}</div>
    <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={chooseFile} />
    {busy && <p className="capture-status" role="status">Reading image locally on this device…</p>}
    {message && <p className="capture-status" role="status">{message}</p>}
    {error && <p className="capture-error" role="alert">{error}</p>}
    {mode === 'id' && rawText && <details className="capture-raw"><summary>Review recognised text</summary><pre>{rawText}</pre></details>}
    <small className="capture-note">Assistive prefill only. Review and correct every field. Scanning does not verify identity or approve an application.</small>
  </div>;
}
