import React, { useEffect, useRef, useState } from 'react';

function validImei(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!/^\d{15}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[i]);
    if (i % 2 === 1) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
  }
  return sum % 10 === 0;
}

function extractValue(text, mode) {
  if (mode === 'imei') {
    const digits = String(text || '').replace(/\D/g, '');
    for (let i = 0; i <= digits.length - 15; i += 1) {
      const candidate = digits.slice(i, i + 15);
      if (validImei(candidate)) return candidate;
    }
    return '';
  }
  const normalized = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return normalized.match(/C[MF][A-Z0-9]{12}/)?.[0] || '';
}

const barcodeFormats = ['code_128', 'code_39', 'code_93', 'codabar', 'ean_13', 'ean_8', 'itf', 'upc_a', 'upc_e', 'qr_code', 'data_matrix', 'pdf417'];

export default function CaptureScanner({ mode = 'nin', onChange, label }) {
  const [open, setOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [status, setStatus] = useState('Point the camera at the ID number or IMEI barcode.');
  const [busy, setBusy] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const detectorRef = useRef(null);
  const scanBusyRef = useRef(false);
  onChangeRef.current = onChange;
  const fieldLabel = label || (mode === 'imei' ? 'IMEI' : 'National ID / NIN');

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    detectorRef.current = null;
  }

  function closeScanner() {
    setOpen(false);
    stopCamera();
  }

  function acceptText(text) {
    const value = extractValue(text, mode);
    if (!value) return false;
    onChangeRef.current?.(value);
    closeScanner();
    return true;
  }

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    let scanTimer;
    async function start() {
      setCameraError('');
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not support camera access. Use HTTPS and allow camera permission.');
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if ('BarcodeDetector' in window) {
          try {
            const supported = await window.BarcodeDetector.getSupportedFormats();
            const formats = barcodeFormats.filter(format => supported.includes(format));
            if (formats.length) detectorRef.current = new window.BarcodeDetector({ formats });
          } catch { detectorRef.current = null; }
        }
        if (detectorRef.current) {
          scanTimer = window.setInterval(async () => {
            if (scanBusyRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
            scanBusyRef.current = true;
            try {
              const codes = await detectorRef.current.detect(videoRef.current);
              for (const code of codes) if (acceptText(code.rawValue || '')) break;
            } catch { /* OCR capture remains available if barcode detection is unsupported. */ }
            finally { scanBusyRef.current = false; }
          }, 450);
          setStatus('Scanning for a supported barcode. You can also capture the text for OCR.');
        } else setStatus('Camera ready. Capture a clear image to read the number.');
      } catch (error) {
        setCameraError(error?.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in your browser settings.'
          : error?.message || 'Could not open the camera. Check camera permission and try again.');
      }
    }
    start();
    return () => { cancelled = true; if (scanTimer) window.clearInterval(scanTimer); stopCamera(); };
  }, [open, mode]);

  async function captureAndRead() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video?.videoHeight) { setCameraError('The camera is still starting. Wait a moment and try again.'); return; }
    setBusy(true);
    setCameraError('');
    let worker;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const tesseract = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/tesseract.js@5/+esm');
      worker = await tesseract.createWorker('eng');
      const result = await worker.recognize(canvas);
      const text = result?.data?.text || '';
      if (!acceptText(text)) setStatus(mode === 'imei'
        ? 'No valid 15-digit IMEI passed its checksum. Move closer, reduce glare and try again.'
        : 'No NIN was detected. Align the ID number clearly inside the frame and try again.');
    } catch {
      setCameraError('Text reading could not start. Check your internet connection, then try again.');
    } finally {
      if (worker) await worker.terminate().catch(() => {});
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="capture-scan-button" onClick={() => { setStatus('Point the camera at the ID number or IMEI barcode.'); setOpen(true); }}>
        <span aria-hidden="true">▣</span> Scan
      </button>
      {open && (
        <div className="capture-scanner-overlay" role="dialog" aria-modal="true" aria-label={`Scan ${fieldLabel}`}>
          <div className="capture-scanner-panel">
            <header className="capture-scanner-header">
              <div><strong>Scan {fieldLabel}</strong><small>Live barcode scan and text recognition</small></div>
              <button type="button" className="capture-scanner-close" onClick={closeScanner} aria-label="Close scanner">×</button>
            </header>
            <div className="capture-scanner-preview"><video ref={videoRef} autoPlay muted playsInline /><div className="capture-scanner-guide" /></div>
            <p className="capture-scanner-status" role="status">{cameraError || status}</p>
            <div className="capture-scanner-actions">
              <button type="button" className="btn" onClick={closeScanner}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={captureAndRead} disabled={busy || Boolean(cameraError)}>{busy ? 'Reading…' : 'Capture & read'}</button>
            </div>
            <p className="capture-scanner-note">Check the captured number against the original document or device. OCR is an autofill aid, not official identity or device verification.</p>
          </div>
        </div>
      )}
    </>
  );
}
