import React, { useEffect, useRef, useState } from 'react';
let tesseractPromise;
function loadOcr() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise) tesseractPromise = new Promise((resolve, reject) => {
    const script=document.createElement('script');
    script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; script.async=true;
    script.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(new Error('OCR engine did not load'));
    script.onerror=()=>reject(new Error('Could not load the on-device text reader. Check internet access and try again.'));
    document.head.appendChild(script);
  });
  return tesseractPromise;
}
function luhnValid(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!/^\d{15}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
  }
  return sum % 10 === 0;
}

function parseScan(text, mode, allowAndroidId = false) {
  const raw = String(text || '').replace(/\r/g, '\n');
  const clean = raw.toUpperCase();
  if (mode === 'imei') {
    const corrected = clean.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
    const groups = corrected.match(/(?:\d[\s-]*){15,20}/g) || [];
    for (const group of groups) {
      const digits = group.replace(/\D/g, '');
      for (let i = 0; i <= digits.length - 15; i++) {
        const candidate = digits.slice(i, i + 15);
        if (luhnValid(candidate)) return { imei: candidate };
      }
    }
    const androidId = allowAndroidId ? clean.match(/\b(?:ANDROID\s*ID|ANDROIDID)\s*[:#-]?\s*([0-9A-F]{16})\b/)?.[1] : '';
    return androidId ? { imei: androidId } : {};
  }

  const compact = clean.replace(/[^A-Z0-9]/g, '');
  const nin = compact.match(/(?:CM|CF)[A-Z0-9]{12}/)?.[0] || '';
  const lines = raw.split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const months = {JANUARY:'01',FEBRUARY:'02',MARCH:'03',APRIL:'04',MAY:'05',JUNE:'06',JULY:'07',AUGUST:'08',SEPTEMBER:'09',OCTOBER:'10',NOVEMBER:'11',DECEMBER:'12'};
  const datePattern = /\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-]((?:19|20)\d{2})\b|\b((?:19|20)\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b|\b(0?[1-9]|[12]\d|3[01])\s+(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\s+((?:19|20)\d{2})\b/i;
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
  const excluded = /^(REPUBLIC|UGANDA|NATIONAL|IDENTIFICATION|AUTHORITY|NATIONALITY|DATE|BIRTH|SEX|MALE|FEMALE|SIGNATURE|CARD|NUMBER|NIN|SURNAME|GIVEN NAMES?|OTHER NAMES?|PLACE OF BIRTH|DATE OF ISSUE|DATE OF EXPIRY)/i;
  const nameLines = lines.map(x => x.replace(/[^A-Za-z' -]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(x => x.length >= 4 && x.length <= 48 && /^[A-Za-z' -]+$/.test(x) && x === x.toUpperCase() && x.split(' ').length >= 2 && !excluded.test(x) && !/\b(?:DATE|BIRTH|ISSUE|EXPIRY|NATIONAL|IDENTITY|CARD|SIGNATURE)\b/i.test(x));
  const full_name = (labelledName || nameLines.slice(0,2).join(' ')).replace(/\s+/g,' ').trim();
  return { nin, full_name, dob };
}

export function DocumentScanner({mode='imei',onResult,label,allowAndroidId=false}) {
  const videoRef=useRef(null),streamRef=useRef(null),scanTimer=useRef(null);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const title=label||(mode==='imei'?'IMEI':'National ID');
  function stop(){if(scanTimer.current)clearTimeout(scanTimer.current);scanTimer.current=null;streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;if(videoRef.current)videoRef.current.srcObject=null;setOpen(false);setBusy(false);}
  useEffect(()=>()=>{if(scanTimer.current)clearTimeout(scanTimer.current);streamRef.current?.getTracks().forEach(t=>t.stop());},[]);
  async function start(){
    setMessage('');
    if(!navigator.mediaDevices?.getUserMedia){setMessage('Camera access is unavailable. Use the existing photo/file option or type the value.');return;}
    setBusy(true);
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      streamRef.current=stream;setOpen(true);
      requestAnimationFrame(()=>{if(videoRef.current){videoRef.current.srcObject=stream;videoRef.current.play().catch(()=>{});}});
      if('BarcodeDetector' in window){
        const detector=new window.BarcodeDetector({formats:['qr_code','code_128','code_39','ean_13','ean_8','data_matrix','pdf417']});
        const tick=async()=>{if(!streamRef.current||!videoRef.current)return;try{const codes=await detector.detect(videoRef.current);const value=codes.map(x=>x.rawValue).find(Boolean);if(value){const result=parseScan(value,mode,allowAndroidId);if(Object.values(result).some(Boolean)){onResult(result);setMessage('Code detected and fields updated.');stop();return;}}}catch(_){}scanTimer.current=setTimeout(tick,500);};
        scanTimer.current=setTimeout(tick,700);
      }
    }catch(error){setMessage(error?.name==='NotAllowedError'?'Camera permission denied. Allow camera access and try again.':'Could not open the camera. Check that another app is not using it.');}
    finally{setBusy(false);}
  }
  async function readFrame(){
    const video=videoRef.current;if(!video?.videoWidth||!video?.videoHeight){setMessage('Camera is still starting. Try again shortly.');return;}
    setBusy(true);setMessage('Reading the image on this device…');
    try{
      const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
      const Tesseract=await loadOcr();
      const worker=await Tesseract.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0/tesseract-core.wasm.js',langPath:'https://tessdata.projectnaptha.com/4.0.0'});
      try{const result=await worker.recognize(canvas),fields=parseScan(result.data?.text,mode,allowAndroidId);if(!Object.values(fields).some(Boolean))throw new Error(mode==='imei'?'No IMEI-like number found. Hold the label steady and try again.':'Could not confidently read NIN/name/date. Improve lighting and try again.');onResult(fields);setMessage('Text read and matching fields filled. Please verify them against the ID/device label.');}
      finally{await worker.terminate();}
    }catch(error){setMessage(error?.message||'Could not read this image.');}finally{setBusy(false);}
  }
  return <div style={{marginTop:6}}>
    {!open?<button type="button" className="btn btn-sm" onClick={start} disabled={busy}>{busy?'Opening camera…':'Scan '+title+' with camera'}</button>:<div style={{border:'1px solid #ccd5e0',borderRadius:8,padding:8,marginTop:6}}>
      <video ref={videoRef} autoPlay muted playsInline style={{width:'100%',maxHeight:240,objectFit:'cover',borderRadius:6,background:'#111'}}/>
      <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}>
        <button type="button" className="btn btn-primary btn-sm" onClick={readFrame} disabled={busy}>{busy?'Reading…':'Read and autofill'}</button>
        <button type="button" className="btn btn-sm" onClick={stop}>Close scanner</button>
      </div></div>}
    {message&&<small role="status" style={{display:'block',marginTop:6,color:'#526174'}}>{message}</small>}
  </div>;
}
