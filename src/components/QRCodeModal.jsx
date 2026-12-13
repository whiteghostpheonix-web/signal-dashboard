import React, { useEffect, useState } from 'react';
import { Modal } from './Modal.jsx';
import QRCode from 'qrcode';
import { api } from '../config.js';

const COMPONENT = 'ug.co.signalelectronics.devicefinance/.SignalDeviceAdminReceiver';
const SERVER_URL = 'https://device-finance-api.whiteghostpheonix.workers.dev';

function buildPayload(imei, enrollmentToken, release) {
  return {
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME': COMPONENT,
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION': release.apk_url,
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM': release.sha256_base64,
    'android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED': true,
    'android.app.extra.PROVISIONING_SKIP_ENCRYPTION': true,
    'android.app.extra.PROVISIONING_SKIP_USER_SETUP': true,
    'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE': { server_url: SERVER_URL, imei, enrollment_token: enrollmentToken },
  };
}

export function QRCodeModal({ imei, onClose }) {
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const [tokenData, release] = await Promise.all([
          api(`/api/devices/${encodeURIComponent(imei)}/enrollment-token`, { method: 'POST' }),
          api('/api/apk/latest'),
        ]);
        if (!release?.version || !Number.isInteger(Number(release.version_code)) || Number(release.version_code) < 1 ||
            !release?.apk_url?.startsWith(`${SERVER_URL}/download/apk/`) || !release?.sha256_base64) {
          throw new Error('Verified Signal DPC release metadata is unavailable or incomplete.');
        }
        const url = await QRCode.toDataURL(JSON.stringify(buildPayload(imei, tokenData.enrollment_token, release)), { width: 400, margin: 2 });
        setQr(url);
      } catch (e) {
        setError(e?.message || String(e));
      }
    })();
  }, [imei]);

  return (
    <Modal title={`Provisioning QR — ${imei}`} onClose={onClose} width={520}>
      {error && <div className="error">QR error: {error}</div>}
      {!qr && !error && <div className="loading">Generating QR…</div>}
      {qr && (
        <div style={{ textAlign: 'center' }}>
          <img src={qr} alt="QR" style={{ width: '100%', maxWidth: 400, borderRadius: 8 }} />
          <p style={{ color: '#666', fontSize: 13, marginTop: 16 }}>
            On the phone: factory reset → tap same spot 6 times at welcome screen → scan this QR.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 16 }}>
            <a className="btn btn-primary" download={`provision-${imei}.png`} href={qr}>Download PNG</a>
            <button className="btn" onClick={onClose}>Close</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
