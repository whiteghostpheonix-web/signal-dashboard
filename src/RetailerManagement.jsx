import React, { useCallback, useEffect, useState } from 'react';
import { api } from './config.js';
import QRCode from 'qrcode';

const ugx = n => `UGX ${Number(n || 0).toLocaleString('en-UG')}`;
const SERVER_URL = 'https://device-finance-api.whiteghostpheonix.workers.dev';
const DPC_COMPONENT = 'ug.co.signalelectronics.devicefinance/.SignalDeviceAdminReceiver';
function provisioningPayload(imei, planId, startDate, enrollmentToken, release) {
  const extras = { server_url: SERVER_URL, enrollment_token: enrollmentToken, imei, start_date: startDate };
  if (planId) extras.pending_plan_id = String(planId);
  return {
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME': DPC_COMPONENT,
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION': release.apk_url,
    'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM': release.sha256_base64,
    'android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED': true,
    'android.app.extra.PROVISIONING_SKIP_ENCRYPTION': false,
    'android.app.extra.PROVISIONING_SKIP_USER_SETUP': true,
    'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE': extras,
  };
}
const blank = { id: '', device_model: '', device_type: 'Smartphone', selling_price_ugx: '', plan_ids: [] };
function validImei(value) {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < value.length; i++) {
    let digit = Number(value[value.length - 1 - i]);
    if (i % 2 === 1) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
  }
  return sum % 10 === 0;
}
function GuarantorCards({ guarantors = [] }) {
  if (!guarantors.length) return <p className="muted-workflow">No guarantors supplied.</p>;
  return <div className="guarantor-review-list">{guarantors.map((g, i) => <div className="guarantor-review-card" key={i}>
    <strong>Guarantor {i + 1}</strong>
    <span><b>Name:</b> {g.full_name || '—'}</span>
    <span><b>Contact:</b> {g.phone || '—'}</span>
    <span><b>Relationship:</b> {g.relationship || '—'}</span>
  </div>)}</div>;
}

export default function RetailerManagement({ toast = () => {} }) {
  const [catalog, setCatalog] = useState({ devices: [], device_plans: [] });
  const [plans, setPlans] = useState([]);
  const [rateData, setRateData] = useState({ rates: [], retailers: [] });
  const [applications, setApplications] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [earnedCommissions, setEarnedCommissions] = useState([]);
  const [form, setForm] = useState(blank);
  const [rate, setRate] = useState({ retailer_email: '', catalog_device_id: '', plan_id: '', rate_percent: '' });
  const [imei, setImei] = useState({});
  const [reason, setReason] = useState({});
  const [busy, setBusy] = useState(false);
  const [selectedApp, setSelectedApp] = useState(null);
  const [provisioning, setProvisioning] = useState(null);
  const [kycImages, setKycImages] = useState({});
  const [activeTab, setActiveTab] = useState('catalog');

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const [c, p, r, a, w, cm] = await Promise.all([
        api('/api/admin/retailer/catalog'), api('/api/admin/retailer/plans'),
        api('/api/admin/retailer/commission-rates'), api('/api/admin/retailer/applications'),
        api('/api/admin/retailer/withdrawals'), api('/api/admin/retailer/commissions'),
      ]);
      setCatalog(c); setPlans(p.plans || []); setRateData(r); setApplications(a.applications || []); setWithdrawals(w.withdrawals || []); setEarnedCommissions(cm.commissions || []);
    } catch (e) { toast(`Retailer management could not load: ${e.message}`, 'error'); }
    finally { setBusy(false); }
  }, [toast]);
  useEffect(() => { void load(); }, [load]);

  function editDevice(d) {
    setForm({ id: d.id, device_model: d.device_model, device_type: d.device_type, selling_price_ugx: String(d.selling_price_ugx), plan_ids: catalog.device_plans.filter(x => x.catalog_device_id === d.id && x.visible).map(x => String(x.plan_id)) });
  }
  async function saveDevice(e) {
    e.preventDefault(); setBusy(true);
    try {
      await api('/api/admin/retailer/catalog', { method: 'POST', body: JSON.stringify({ ...form, id: Number(form.id) || undefined, selling_price_ugx: Number(form.selling_price_ugx), plan_ids: form.plan_ids.map(Number) }) });
      toast('Retailer device and visible plans saved.', 'success'); setForm(blank); await load();
    } catch (err) { toast(`Could not save device: ${err.message}`, 'error'); }
    finally { setBusy(false); }
  }
  async function saveRate(e) {
    e.preventDefault(); setBusy(true);
    try {
      await api('/api/admin/retailer/commission-rates', { method: 'POST', body: JSON.stringify({ ...rate, catalog_device_id: Number(rate.catalog_device_id), plan_id: Number(rate.plan_id), rate_percent: Number(rate.rate_percent) }) });
      toast('Device/plan commission percentage saved.', 'success'); await load();
    } catch (err) { toast(`Could not save commission rate: ${err.message}`, 'error'); }
    finally { setBusy(false); }
  }
  async function decide(id, decision) {
    if (decision === 'reject' && !String(reason[id] || '').trim()) { toast('Enter a rejection reason first.', 'error'); return; }
    setBusy(true);
    try { await api(`/api/admin/retailer/applications/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, reason: reason[id] || '' }) }); toast(`Retailer application ${decision}ed.`, 'success'); await load(); }
    catch (e) { toast(`Application decision failed: ${e.message}`, 'error'); }
    finally { setBusy(false); }
  }
  async function register(id) {
    const value = String(imei[id] || '').trim();
    if (!validImei(value)) { toast('Enter a valid 15-digit IMEI with a correct check digit.', 'error'); return; }
    setBusy(true);
    try {
      const release = await api('/api/apk/latest');
      if (release?.version !== '0.2.6' || !release?.apk_url || !release?.sha256_base64) throw new Error('Verified Signal DPC v0.2.6 is not published yet. Registration is paused until the signed release is available.');
      const application = applications.find(item => item.id === id);
      const planId = application?.plan_id || null;
      const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
      const enrollmentToken = Array.from(tokenBytes, b => b.toString(16).padStart(2, '0')).join('');
      const startDate = new Date().toISOString().slice(0, 10);
      const qrDataUrl = await QRCode.toDataURL(JSON.stringify(provisioningPayload(value, planId, startDate, enrollmentToken, release)), { width: 420, margin: 2, errorCorrectionLevel: 'M' });
      const result = await api(`/api/admin/retailer/applications/${encodeURIComponent(id)}/register`, {
        method: 'POST', body: JSON.stringify({ imei: value, enrollment_token: enrollmentToken, start_date: startDate }),
      });
      setProvisioning({ imei: result.device_imei, paymentCode: result.payment_code, qrDataUrl, expiresAt: result.enrollment_expires_at, applicationId: id });
      toast(`Device registered. Estimated commission: ${ugx(result.commission_amount_ugx)}; it becomes payable after DPC enrollment.`, 'success');
      await load();
    } catch (e) { toast(`Device registration failed: ${e.message}`, 'error'); }
    finally { setBusy(false); }
  }
  async function viewKyc(app) {
    setSelectedApp(app); setKycImages({});
    const paths = [];
    Object.entries(app.customer?.media || {}).forEach(([label, key]) => paths.push([label, key]));
    (app.guarantors || []).forEach((g, i) => Object.entries(g.media || {}).forEach(([label, key]) => paths.push([`Guarantor ${i + 1} ${label}`, key])));
    try {
      const entries = await Promise.all(paths.map(async ([label, key]) => [label, (await api(`/api/admin/retailer/media?application_id=${encodeURIComponent(app.id)}&key=${encodeURIComponent(key)}`)).data_url]));
      setKycImages(Object.fromEntries(entries));
    } catch (e) { toast(`Could not load KYC images: ${e.message}`, 'error'); }
  }
  async function withdrawal(id, decision) {
    const payout_reference = decision === 'paid' ? prompt('Enter payout reference:') : '';
    if (decision === 'paid' && !payout_reference) return;
    setBusy(true);
    try { await api(`/api/admin/retailer/withdrawals/${encodeURIComponent(id)}/decision`, { method: 'POST', body: JSON.stringify({ decision, payout_reference }) }); toast(`Withdrawal ${decision}.`, 'success'); await load(); }
    catch (e) { toast(`Withdrawal update failed: ${e.message}`, 'error'); }
    finally { setBusy(false); }
  }

  return <section className="workflow-page">
    <div className="workflow-heading"><div><p className="workflow-eyebrow">Retailer portal controls</p><h2>Retailer management</h2><p className="muted-workflow">Set selling prices, choose retailer-visible plans, set commission per retailer/device/plan, review applications and process withdrawals.</p></div><button className="btn" onClick={load} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</button></div>
    <nav className="retailer-management-tabs" aria-label="Retailer management sections">
      {[
        ['catalog', 'Device catalogue'], ['rates', 'Commission rates'],
        ['applications', 'Applications'], ['earned', 'Earned commissions'], ['withdrawals', 'Withdrawals'],
      ].map(([key, label]) => <button type="button" key={key} className={activeTab === key ? 'active' : ''} onClick={() => setActiveTab(key)}>{label}</button>)}
    </nav>
    <div className="workflow-columns">
      {activeTab === 'catalog' && <form className="card workflow-form" onSubmit={saveDevice}><h3>Device catalogue and plan visibility</h3>
        <label className="field"><span>Device model</span><input required value={form.device_model} onChange={e => setForm(v => ({ ...v, device_model: e.target.value }))} /></label>
        <label className="field"><span>Device type</span><input value={form.device_type} onChange={e => setForm(v => ({ ...v, device_type: e.target.value }))} /></label>
        <label className="field"><span>Selling price (UGX)</span><input type="number" min="1" step="1" required value={form.selling_price_ugx} onChange={e => setForm(v => ({ ...v, selling_price_ugx: e.target.value }))} /></label>
        <div className="field"><span>Plans visible for this device</span>{plans.map(p => <label key={p.id} className="workflow-check"><input type="checkbox" checked={form.plan_ids.includes(String(p.id))} onChange={e => setForm(v => ({ ...v, plan_ids: e.target.checked ? [...v.plan_ids, String(p.id)] : v.plan_ids.filter(x => x !== String(p.id)) }))} />{p.plan_name} — {ugx(p.total_amount_ugx)}</label>)}</div>
        <button className="btn btn-primary" disabled={busy || !form.plan_ids.length}>{form.id ? 'Update retailer device' : 'Add retailer device'}</button><button type="button" className="btn" onClick={() => setForm(blank)}>Clear form</button>
      </form>}
      {activeTab === 'rates' && <form className="card workflow-form" onSubmit={saveRate}><h3>Commission rate per retailer, device and plan</h3>
        <label className="field"><span>Registered retailer</span><select required value={rate.retailer_email} onChange={e => setRate(v => ({ ...v, retailer_email: e.target.value }))}><option value="">Choose retailer</option>{rateData.retailers.map(r => <option key={r.email} value={r.email}>{r.name || r.email} — {r.email}</option>)}</select></label>
        <label className="field"><span>Device</span><select required value={rate.catalog_device_id} onChange={e => setRate(v => ({ ...v, catalog_device_id: e.target.value, plan_id: '' }))}><option value="">Choose device</option>{catalog.devices.map(d => <option key={d.id} value={d.id}>{d.device_model} — {ugx(d.selling_price_ugx)}</option>)}</select></label>
        <label className="field"><span>Visible plan</span><select required value={rate.plan_id} onChange={e => setRate(v => ({ ...v, plan_id: e.target.value }))}><option value="">Choose plan</option>{catalog.device_plans.filter(x => x.visible && String(x.catalog_device_id) === String(rate.catalog_device_id)).map(x => { const p = plans.find(y => y.id === x.plan_id); return p ? <option key={p.id} value={p.id}>{p.plan_name}</option> : null; })}</select></label>
        <label className="field"><span>Commission percentage (%)</span><input type="number" min="0" max="100" step="0.01" required value={rate.rate_percent} onChange={e => setRate(v => ({ ...v, rate_percent: e.target.value }))} /></label>
        <button className="btn btn-primary" disabled={busy || !rate.retailer_email || !rate.catalog_device_id || !rate.plan_id}>Save commission rate</button>
        <div className="workflow-settings-list"><h4>Saved commission rates</h4>{rateData.rates.map(r => <div key={`${r.retailer_email}-${r.catalog_device_id}-${r.plan_id}`}><span>{r.retailer_email}<br/>Device #{r.catalog_device_id} · Plan #{r.plan_id}</span><b>{r.rate_percent}%</b></div>)}{!rateData.rates.length && <p className="muted-workflow">No device/plan rates configured yet.</p>}</div>
      </form>}
    </div>
    {activeTab === 'applications' && <>
    <div className="workflow-heading workflow-subheading"><div><h3>Retailer customer applications</h3><p className="muted-workflow">Approve or reject applications. Commission is calculated at registration and becomes payable only after successful DPC provisioning.</p></div></div>
    <div className="table-wrap"><table><thead><tr><th>Customer / retailer</th><th>Device / IMEI</th><th>Plan</th><th>Price</th><th>Estimated commission</th><th>Deposit progress</th><th>Status</th><th>Admin action</th></tr></thead><tbody>
      {applications.map(a => <tr key={a.id}><td>{a.customer?.full_name}<br/><small>{a.customer?.phone}<br/>{a.retailer_email}</small></td><td>{a.device?.device_model}<br/><small>{a.device?.imei}</small></td><td>{plans.find(p => p.id === a.plan_id)?.plan_name || `Plan #${a.plan_id}`}</td><td>{ugx(a.selling_price_ugx)}</td><td>{ugx(a.estimated_commission_ugx)} ({a.commission_rate_percent}%)</td><td>{ugx(a.deposit_paid_ugx)} / {ugx(a.deposit_amount_ugx)}</td><td><span className={`badge ${a.workflow_status || a.status}`}>{a.workflow_status || a.status}</span></td><td><button className="btn btn-sm" onClick={() => viewKyc(a)}>View KYC</button>{a.status === 'pending' ? <div className="action-cell"><input aria-label="Rejection reason" placeholder="Reason if rejecting" value={reason[a.id] || ''} onChange={e => setReason(v => ({ ...v, [a.id]: e.target.value }))} /><button className="btn btn-primary btn-sm" disabled={busy} onClick={() => decide(a.id, 'approve')}>Approve</button><button className="btn btn-sm" disabled={busy} onClick={() => decide(a.id, 'reject')}>Reject</button></div> : a.status === 'approved' ? <div className="action-cell"><input aria-label="Registered device IMEI" placeholder="IMEI to register" value={imei[a.id] || a.device?.imei || ''} onChange={e => setImei(v => ({ ...v, [a.id]: e.target.value }))} /><button className="btn btn-primary btn-sm" disabled={busy} onClick={() => register(a.id)}>Register device + calculate commission</button></div> : a.status === 'registered' ? <small>Registered by {a.registered_by || 'admin'} · {a.registered_at}</small> : <small>{a.decision_reason || 'Rejected'}</small>}</td></tr>)}
      {!applications.length && <tr><td colSpan="8" className="workflow-empty">No retailer applications yet.</td></tr>}
    </tbody></table></div>
    {selectedApp && <div className="modal-bg" onClick={() => setSelectedApp(null)}><section className="modal workflow-detail" role="dialog" aria-modal="true" aria-label="Retailer KYC review" onClick={e => e.stopPropagation()}><div className="modal-header"><div><h2>{selectedApp.customer?.full_name || 'Customer KYC'}</h2><span className={`badge ${selectedApp.status}`}>{selectedApp.status}</span></div><button className="close" onClick={() => setSelectedApp(null)}>×</button></div><div className="modal-body"><p><b>Retailer:</b> {selectedApp.retailer_email}</p><p><b>NIN:</b> {selectedApp.customer?.nin || '—'} · <b>Phone:</b> {selectedApp.customer?.phone || '—'}</p><p><b>Address:</b> {selectedApp.customer?.address || '—'} · <b>Occupation:</b> {selectedApp.customer?.occupation || '—'}</p><h3>Customer KYC captures</h3><div className="workflow-media">{Object.entries(kycImages).map(([label, src]) => <a key={label} href={src} target="_blank" rel="noreferrer"><img src={src} alt={label}/><span>{label.replaceAll('_',' ')}</span></a>)}{!Object.keys(kycImages).length && <p className="muted-workflow">No KYC images were attached to this application.</p>}</div><h3>Guarantor contacts</h3><GuarantorCards guarantors={selectedApp.guarantors || []} /><h3>Device and plan</h3><pre>{JSON.stringify(selectedApp.device || {}, null, 2)}</pre></div></section></div>}
    {provisioning && <div className="modal-bg" onClick={() => setProvisioning(null)}><section className="modal workflow-detail" role="dialog" aria-modal="true" aria-label="DPC device provisioning" onClick={e => e.stopPropagation()}><div className="modal-header"><div><h2>Provision device</h2><p className="muted-workflow">Scan this QR on the factory-reset phone.</p></div><button className="close" onClick={() => setProvisioning(null)}>×</button></div><div className="modal-body" style={{textAlign:'center'}}><p><b>IMEI:</b> {provisioning.imei}</p><p><b>Customer payment code:</b> {provisioning.paymentCode || '—'}</p><img src={provisioning.qrDataUrl} alt="Signal DPC provisioning QR" style={{width:'100%',maxWidth:420,borderRadius:12}}/><p className="muted-workflow">On the phone: factory reset, tap the same spot on the welcome screen six times, then scan this QR. The enrollment QR expires {provisioning.expiresAt ? new Date(provisioning.expiresAt).toLocaleString() : 'in 24 hours'}.</p><div className="action-cell" style={{justifyContent:'center'}}><a className="btn btn-primary" href={provisioning.qrDataUrl} download={`signal-dpc-provision-${provisioning.imei}.png`}>Download QR</a><button className="btn" onClick={() => setProvisioning(null)}>Done</button></div></div></section></div>}
    </>}
    {activeTab === 'earned' && <>
    <div className="workflow-heading workflow-subheading"><div><h3>Retailer commission tracking</h3><p className="muted-workflow">Commission is calculated at registration and becomes payable only after successful DPC provisioning is confirmed.</p></div></div>
    <div className="table-wrap"><table><thead><tr><th>Retailer</th><th>Device</th><th>IMEI</th><th>Plan</th><th>Selling price</th><th>Rate</th><th>Earned</th><th>Status</th></tr></thead><tbody>{earnedCommissions.map(c => <tr key={c.id}><td>{c.retailer_email}</td><td>{c.device_model}</td><td>{c.device_imei}</td><td>{c.plan_name}</td><td>{ugx(c.device_selling_price_ugx)}</td><td>{c.rate_percent}%</td><td><b>{ugx(c.commission_amount_ugx)}</b></td><td>{c.provisioned_at ? 'Payable' : 'Awaiting DPC provisioning'}</td></tr>)}{!earnedCommissions.length && <tr><td colSpan="8" className="workflow-empty">No commissions earned from device registrations yet.</td></tr>}</tbody></table></div>
    </>}
    {activeTab === 'withdrawals' && <>
    <div className="workflow-heading workflow-subheading"><div><h3>Retailer withdrawal requests</h3></div></div>
    <div className="table-wrap"><table><thead><tr><th>Retailer</th><th>Amount</th><th>Status</th><th>Reference</th><th>Action</th></tr></thead><tbody>{withdrawals.map(w => <tr key={w.id}><td>{w.retailer_email}</td><td>{ugx(w.amount_ugx)}</td><td>{w.status}</td><td>{w.payout_reference || '—'}</td><td>{['pending','approved'].includes(w.status) ? <div className="action-cell"><button className="btn btn-sm" disabled={busy} onClick={() => withdrawal(w.id, 'approve')}>Approve</button><button className="btn btn-primary btn-sm" disabled={busy} onClick={() => withdrawal(w.id, 'paid')}>Mark paid</button><button className="btn btn-sm" disabled={busy} onClick={() => withdrawal(w.id, 'reject')}>Reject</button></div> : '—'}</td></tr>)}{!withdrawals.length && <tr><td colSpan="5" className="workflow-empty">No withdrawal requests.</td></tr>}</tbody></table></div>
    </>}
  </section>;
}
