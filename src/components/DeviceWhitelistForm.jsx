import React, { useEffect, useState } from 'react';
import { Modal } from './Modal.jsx';
import { api } from '../config.js';

const PACKAGE_ID = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/;

export function DeviceWhitelistForm({ imei, onClose, onSuccess, toast }) {
  const [value, setValue] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api('/api/devices/' + encodeURIComponent(imei) + '/whitelist')
      .then(result => {
        if (active) setValue((result.packages || []).join('\n'));
      })
      .catch(e => {
        if (active) setError(e?.message || 'Could not load the current approved-app list.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [imei]);

  async function save(e) {
    e.preventDefault();
    const packages = [...new Set(value.split(/[\s,]+/).map(x => x.trim()).filter(Boolean))];
    if (packages.length < 1 || packages.length > 30 || packages.some(x => !PACKAGE_ID.test(x))) {
      setError('Enter 1–30 valid Android package IDs, one per line (for example com.whatsapp).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/api/devices/' + encodeURIComponent(imei) + '/whitelist', {
        method: 'PUT',
        body: JSON.stringify({ packages }),
      });
      toast('Approved apps saved. The DPC will refresh its policy.', 'success');
      onSuccess?.();
      onClose();
    } catch (e) {
      setError(e?.message || 'Could not save the approved-app list.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Approved Apps — Device Policy" onClose={onClose} width={560}>
      <form onSubmit={save}>
        <p style={{ marginTop: 0, color: '#64748b', fontSize: 13 }}>
          Device: <strong>{imei}</strong>. Only these Android packages are permitted in the device-owner kiosk policy.
        </p>
        {error && <div className="error">Error: {error}</div>}
        <label className="field">
          <span>Allowed Android package IDs</span>
          <textarea
            rows={9}
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder={'com.whatsapp\ncom.android.dialer\ncom.android.contacts'}
            disabled={loading || busy}
            style={{ width: '100%', fontFamily: 'monospace', fontSize: 13 }}
          />
        </label>
        <small style={{ color: '#64748b', display: 'block', marginTop: 6 }}>
          Use one package ID per line. Up to 30 packages. The Signal DPC app remains available automatically.
        </small>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={loading || busy}>
            {loading ? 'Loading…' : busy ? 'Saving…' : 'Save Approved Apps'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
