import React, { useEffect, useState } from 'react';
import { Modal } from './Modal.jsx';
import QRCode from 'qrcode';
import { api } from '../config.js';

const COMPONENT = 'ug.co.signalelectronics.devicefinance/.SignalDeviceAdminReceiver';
const SERVER_URL = 'https://device-finance-api.whiteghostpheonix.workers.dev';

export function QRCodeModal({ device, onClose }) {
  const imei = String(device?.imei || '');
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(null);
  const [version, setVersion] = useState('');
  const [busy, setBusy] = useState(false);

  async function generate() {
    if (!imei) { setError('Device IMEI is missing.'); return; }
    if (String(device?.enrollment_status || '').toLowerCase() === 'enrolled') {
      setError('This device is already enrolled. Generating another QR would revoke its current DPC credential. Do not generate a new QR unless the phone has been factory-reset and you are intentionally re-enrolling it.');
      return;
    }
    if (!Number(device?.total_count || 0)) {
      setError('A payment plan and instalment schedule must be assigned before generating a customer DPC enrollment QR. Close this window, assign the approved plan, then generate the QR again.');
      return;
    }
    setBusy(true); setError(null); setQr(null);
    try {
      // Always use the currently published production DPC, never a hard-coded old APK.
      const release = await api('/api/apk/latest');
      const apkUrl = new URL(String(release.apk_url || ''));
      if (apkUrl.protocol !== 'https:' || apkUrl.host !== 'device-finance-api.whiteghostpheonix.workers.dev' ||
          !/^signal-dpc-v[0-9.]+\.apk$/.test(apkUrl.pathname.split('/').pop() || '')) {
        throw new Error('The latest production DPC installer URL failed validation.');
      }
      const checksum = String(release.sha256_base64 || '')
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
      if (!/^[A-Za-z0-9_-]{43}$/.test(checksum)) {
        throw new Error('The latest production DPC checksum is invalid.');
      }

      // Rotate a one-time enrollment token for this device and embed it in the
      // Android provisioning extras. The previous QR can no longer enroll it.
      const enrollment = await api('/api/devices/' + encodeURIComponent(imei) + '/enrollment-token', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const token = String(enrollment.enrollment_token || '');
      if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('The server did not return a valid one-time enrollment token.');

      const payload = {
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME': COMPONENT,
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION': apkUrl.toString(),
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM': checksum,
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_MINIMUM_VERSION_CODE': Number(release.version_code || 33),
        'android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED': true,
        'android.app.extra.PROVISIONING_SKIP_ENCRYPTION': true,
        'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE': {
          server_url: SERVER_URL,
          imei,
          enrollment_token: token,
        },
      };
      const dataUrl = await QRCode.toDataURL(JSON.stringify(payload), { width: 480, margin: 3, errorCorrectionLevel: 'H' });
      setQr(dataUrl);
      setVersion(String(release.version || 'production'));
    } catch (e) {
      setError(e?.message || String(e));
    } finally { setBusy(false); }
  }

  useEffect(() => { generate(); }, [imei]);

  return (
    <Modal title={`Production DPC Enrollment — ${imei}`} onClose={onClose} width={560}>
      {error && <div className="error" role="alert">{error}</div>}
      {busy && <div className="loading">Preparing a fresh production enrollment QR…</div>}
      {qr && (
        <div style={{ textAlign: 'center' }}>
          <div style={{ background: '#e7f5ff', padding: 12, borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
            <strong>Signal DPC {version}</strong><br/>
            Approved payment schedule linked. A one-time enrollment token is embedded in this QR.
          </div>
          <img src={qr} alt="Production DPC enrollment QR" style={{ width: '100%', maxWidth: 440, borderRadius: 8 }} />
          <p style={{ color: '#666', fontSize: 13, marginTop: 16 }}>
            Factory-reset the phone, connect it to the internet, tap the same place on the welcome screen six times, then scan this newly generated QR.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
            <a className="btn btn-primary" download={`signal-dpc-provision-${imei}.png`} href={qr}>Download PNG</a>
            <button className="btn" onClick={generate} disabled={busy}>Generate fresh QR</button>
            <button className="btn" onClick={onClose}>Close</button>
          </div>
        </div>
      )}
      {!qr && !busy && !error && <button className="btn btn-primary" onClick={generate}>Generate enrollment QR</button>}
    </Modal>
  );
}
