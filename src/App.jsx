import React, { useEffect, useState } from 'react';
import DeviceDetail from './DeviceDetail.jsx';
import { AddDeviceForm } from './components/AddDeviceForm.jsx';
import { CreatePlanForm } from './components/CreatePlanForm.jsx';
import { AssignPlanForm } from './components/AssignPlanForm.jsx';
import { CustomerForm } from './components/CustomerForm.jsx';
import { ResellerForm } from './components/ResellerForm.jsx';
import { QRCodeModal } from './components/QRCodeModal.jsx';
import { Reports } from './components/Reports.jsx';
import AdminWorkflows from './AdminWorkflows.jsx';
import AdminPayments from './AdminPayments.jsx';
import AdminAccessManager from './AdminAccessManager.jsx';
import { ToastContainer } from './components/Toast.jsx';
import { api } from './config.js';
import { enableFirebasePush, listenForForegroundMessages } from './firebase-notifications.js';

export default function App() {
  const [view, setView] = useState('devices');
  const [summary, setSummary] = useState(null);
  const [devices, setDevices] = useState([]);
  const [plans, setPlans] = useState([]);
  const [resellers, setResellers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [showAddDevice, setShowAddDevice] = useState(false);
  const [showCreatePlan, setShowCreatePlan] = useState(false);
  const [editPlanId, setEditPlanId] = useState(null);
  const [showResellerForm, setShowResellerForm] = useState(false);
  const [editResellerEmail, setEditResellerEmail] = useState(null);
  const [assignPlanDevice, setAssignPlanDevice] = useState(null);
  const [kycDevice, setKycDevice] = useState(null);
  const [qrDevice, setQrDevice] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authToken, setAuthToken] = useState(() => sessionStorage.getItem('signal_admin_token') || '');
  const [adminEmail, setAdminEmail] = useState(() => sessionStorage.getItem('signal_admin_email') || '');
  const [admin, setAdmin] = useState(null);
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState('');

  function toast(message, type = 'info') {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, message, type }]);
  }
  function removeToast(id) { setToasts(t => t.filter(x => x.id !== id)); }

  async function load() {
    setLoading(true);
    try {
      const [s, d] = await Promise.all([api('/api/dashboard/summary'), api('/api/dashboard/devices')]);
      setSummary(s); setDevices(Array.isArray(d) ? d : []);
    } catch (e) {
      if (e.status === 401) {
        sessionStorage.removeItem('signal_admin_token');
        sessionStorage.removeItem('signal_admin_email');
        setAuthToken('');
        setAdmin(null);
        setAuthError('Your admin session expired. Sign in again.');
      } else toast('Failed to load: ' + e.message, 'error');
    } finally { setLoading(false); }
  }
  async function loadPlans() { try { setPlans(await api('/api/plans') || []); } catch (_) {} }
  async function loadNotifications() {
    try { const rows = await api('/api/admin/notifications'); setNotifications(Array.isArray(rows) ? rows : []); }
    catch (error) { toast('Notifications could not be loaded: ' + error.message, 'error'); }
  }
  async function enableNotifications() {
    setPushBusy(true); setPushStatus('');
    try {
      const result = await enableFirebasePush({ token: authToken, endpoint: '/api/admin/push-token', apiBase: 'https://device-finance-api.whiteghostpheonix.workers.dev' });
      await listenForForegroundMessages(payload => {
        const data = payload.data || {};
        setPushStatus(data.body || payload.notification?.body || 'New Signal notification received.');
        loadNotifications();
      });
      setPushStatus('Notifications are enabled on this device.');
      await loadNotifications();
    } catch (error) { setPushStatus(error.message); }
    finally { setPushBusy(false); }
  }
  async function loadResellers() { try { setResellers(await api('/api/resellers') || []); } catch (_) {} }

  useEffect(() => { if (authToken) loadNotifications(); }, [authToken]);

  useEffect(() => {
    if (!authToken) { setLoading(false); return; }
    let active = true;
    api('/api/admin/me').then(result => {
      if (!active) return;
      setAdmin(result.admin || null);
      load(); loadPlans(); loadResellers();
    }).catch(() => {
      if (!active) return;
      sessionStorage.removeItem('signal_admin_token');
      sessionStorage.removeItem('signal_admin_email');
      setAuthToken('');
      setAdmin(null);
      setAuthError('Your admin session is no longer valid. Sign in again.');
      setLoading(false);
    });
    return () => { active = false; };
  }, [authToken]);

  async function sendOtp(event) {
    event.preventDefault();
    setAuthBusy(true); setAuthError('');
    try {
      await api('/api/admin/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail.trim().toLowerCase() }),
      });
      setAdminEmail(adminEmail.trim().toLowerCase());
      sessionStorage.setItem('signal_admin_email', adminEmail.trim().toLowerCase());
      setOtpSent(true);
    } catch (e) { setAuthError(e.message); }
    finally { setAuthBusy(false); }
  }

  async function verifyOtp(event) {
    event.preventDefault();
    setAuthBusy(true); setAuthError('');
    try {
      const result = await api('/api/admin/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email: adminEmail.trim().toLowerCase(), otp: otp.trim() }),
      });
      sessionStorage.setItem('signal_admin_token', result.token);
      sessionStorage.setItem('signal_admin_email', result.admin?.email || adminEmail.trim().toLowerCase());
      setAuthToken(result.token);
      setAdminEmail(result.admin?.email || adminEmail.trim().toLowerCase());
      setOtp('');
    } catch (e) { setAuthError(e.message); }
    finally { setAuthBusy(false); }
  }

  async function logout() {
    try { if (authToken) await api('/api/admin/logout', { method: 'POST' }); } catch (_) {}
    sessionStorage.removeItem('signal_admin_token');
    sessionStorage.removeItem('signal_admin_email');
    setAuthToken('');
    setAdmin(null);
    setOtp('');
    setOtpSent(false);
    setAuthError('');
  }

  async function lockDevice(imei) {
    if (!confirm(`Lock device ${imei}?`)) return;
    try { await api('/api/admin/commands/lock', { method: 'POST', body: JSON.stringify({ imei, reason: 'admin_dashboard' }) });
      toast('Lock command sent', 'success'); load(); }
    catch (e) { toast('Lock failed: ' + e.message, 'error'); }
  }
  async function unlockDevice(imei) {
    if (!confirm(`Unlock device ${imei}?`)) return;
    try { await api('/api/admin/commands/unlock', { method: 'POST', body: JSON.stringify({ imei, reason: 'admin_dashboard' }) });
      toast('Unlock command sent', 'success'); load(); }
    catch (e) { toast('Unlock failed: ' + e.message, 'error'); }
  }

  if (!authToken) return (
    <div className="app">
      <div className="card" style={{maxWidth: 440, margin: '72px auto', padding: 28}}>
        <h1 style={{color: '#0f62fe', marginTop: 0}}>Signal Electronics — Admin</h1>
        <p style={{color: '#666', fontSize: 14}}>Sign in with the one-time code sent to your registered admin email.</p>
        {authError && <div className="error" role="alert">{authError}</div>}
        <form onSubmit={otpSent ? verifyOtp : sendOtp}>
          <label className="field"><span>Admin email</span>
            <input type="email" autoComplete="email" required value={adminEmail}
              onChange={e => setAdminEmail(e.target.value)} placeholder="admin@example.com" />
          </label>
          {otpSent && <label className="field"><span>6-digit email code</span>
            <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              required value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </label>}
          <div className="modal-actions">
            <button type="submit" className="btn btn-primary" disabled={authBusy}>
              {authBusy ? 'Please wait…' : otpSent ? 'Verify and sign in' : 'Send sign-in code'}
            </button>
            {otpSent && <button type="button" className="btn" onClick={() => { setOtpSent(false); setOtp(''); setAuthError(''); }}>Change email</button>}
          </div>
        </form>
      </div>
    </div>
  );

  if (loading) return <div className="app"><div className="loading">Loading…</div></div>;

  return (
    <div className="app">
      <div className="header">
        <h1>Signal Electronics — Admin</h1>
        <div className="header-actions">
          <span style={{fontSize: 12, color: '#666'}}>{admin?.email || adminEmail}</span>
          <button className="btn" onClick={logout}>Sign out</button>
          <button className="btn btn-primary" onClick={() => setShowAddDevice(true)}>+ Register Device</button>
          <button className="btn" onClick={() => { setEditPlanId(null); setShowCreatePlan(true); }}>+ New Plan</button>
          <button className="btn" onClick={() => { setEditResellerEmail(null); setShowResellerForm(true); }}>+ Add Reseller</button>
        </div>
      </div>

      <nav className="tabs">
        {['devices', 'payments', 'plans', 'resellers', 'reports', 'notifications', ...(['SUPER_ADMIN', 'ADMIN'].includes(String(admin?.role || '').toUpperCase()) ? ['applications', 'commissions', 'catalog', 'repayments', 'withdrawals', 'access'] : [])].map(t => (
          <button key={t} className={view === t ? 'tab active' : 'tab'} onClick={() => setView(t)}>
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </nav>

      {view === 'notifications' && (
        <section className="card" style={{marginTop:16}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
            <h2 style={{margin:0}}>Notifications</h2>
            <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
              <button className="btn btn-primary" onClick={enableNotifications} disabled={pushBusy}>{pushBusy?'Enabling…':'Enable device notifications'}</button>
              <button className="btn" onClick={loadNotifications}>Refresh</button>
            </div>
          </div>
          {pushStatus && <p role="status">{pushStatus}</p>}
          {notifications.map(item=><article key={item.id} style={{padding:'12px 0',borderBottom:'1px solid #e5e7eb'}}><strong>{item.kind}</strong><p>{item.message}</p><small>{item.created_at}</small></article>)}
          {!notifications.length && <p>No notifications yet.</p>}
        </section>
      )}

      {view === 'devices' && (
        <>
          {summary && (
            <div className="grid">
              <div className="card"><div className="label">Total Devices</div><div className="value">{summary.total_devices}</div></div>
              <div className="card"><div className="label">Active</div><div className="value" style={{color: '#28a745'}}>{summary.active_devices}</div></div>
              <div className="card"><div className="label">Locked</div><div className="value" style={{color: '#dc3545'}}>{summary.locked_devices}</div></div>
              <div className="card"><div className="label">Overdue</div><div className="value" style={{color: '#ffc107'}}>{summary.overdue_schedules}</div></div>
              <div className="card"><div className="label">Collected</div><div className="value" style={{fontSize: 18}}>UGX {Number(summary.total_collected_ugx).toLocaleString()}</div></div>
              <div className="card"><div className="label">Pending Cmds</div><div className="value">{summary.pending_commands}</div></div>
            </div>
          )}

          <div className="filters">
            <button className="btn" onClick={load}>Refresh</button>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Device</th><th>Customer</th><th>Reseller</th><th>Status</th>
                  <th>Progress</th><th>Balance</th><th>Next Due</th><th></th>
                </tr>
              </thead>
              <tbody>
                {devices.map(d => (
                  <tr key={d.imei} onClick={() => setSelected(d.imei)}>
                    <td style={{fontFamily: 'monospace', fontSize: 12}}>{d.imei}</td>
                    <td>{d.customer_name || '—'}<br/><span style={{color: '#999', fontSize: 11}}>{d.customer_phone}</span></td>
                    <td style={{fontSize: 11, color: '#666'}}>{d.reseller_email || '—'}</td>
                    <td><span className={`badge ${d.status}`}>{d.status}</span></td>
                    <td>{d.paid_count} / {d.total_count}</td>
                    <td>{Number(d.balance_ugx || 0).toLocaleString()}</td>
                    <td>{d.next_due_date || '—'}</td>
                    <td onClick={e => e.stopPropagation()}>
                      <div className="actions">
                        {d.status === 'locked'
                          ? <button className="btn btn-unlock btn-sm" onClick={() => unlockDevice(d.imei)}>Unlock</button>
                          : <button className="btn btn-lock btn-sm" onClick={() => lockDevice(d.imei)}>Lock</button>}
                        <button className="btn btn-sm" onClick={() => setQrDevice(d)}>QR</button>
                        <button className="btn btn-sm" onClick={() => setKycDevice(d.imei)}>KYC</button>
                        <button className="btn btn-sm" onClick={() => setAssignPlanDevice(d.imei)}>Assign</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {devices.length === 0 && (
                  <tr><td colSpan="8" style={{padding: 40, textAlign: 'center', color: '#999'}}>No devices yet</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === 'plans' && (
        <>
          <div className="header-actions" style={{justifyContent: 'flex-start', marginBottom: 16}}>
            <button className="btn btn-primary" onClick={() => { setEditPlanId(null); setShowCreatePlan(true); }}>+ New Plan</button>
            <button className="btn" onClick={loadPlans}>Refresh</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Frequency</th><th>Installments</th><th>Total (UGX)</th><th>Grace</th><th></th></tr></thead>
              <tbody>
                {plans.map(p => (
                  <tr key={p.id}>
                    <td>{p.plan_name}</td>
                    <td><span className="badge">{p.frequency || 'monthly'}</span></td>
                    <td>{p.installment_count}</td>
                    <td>{Number(p.total_amount_ugx).toLocaleString()}</td>
                    <td>{p.grace_period_days} days</td>
                    <td><button className="btn btn-sm" onClick={() => { setEditPlanId(p.id); setShowCreatePlan(true); }}>Edit</button></td>
                  </tr>
                ))}
                {plans.length === 0 && <tr><td colSpan="6" style={{textAlign: 'center', color: '#999', padding: 40}}>No plans yet</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === 'resellers' && (
        <>
          <div className="header-actions" style={{justifyContent: 'flex-start', marginBottom: 16}}>
            <button className="btn btn-primary" onClick={() => { setEditResellerEmail(null); setShowResellerForm(true); }}>+ Add Reseller</button>
            <button className="btn" onClick={loadResellers}>Refresh</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Email</th><th>Name</th><th>Phone</th><th>Region</th><th>Devices</th><th></th></tr></thead>
              <tbody>
                {resellers.map(r => {
                  const count = devices.filter(d => d.reseller_email === r.email).length;
                  return (
                    <tr key={r.email}>
                      <td style={{fontFamily: 'monospace', fontSize: 12}}>{r.email}</td>
                      <td>{r.name || '—'}</td><td>{r.phone || '—'}</td><td>{r.region || '—'}</td>
                      <td>{count}</td>
                      <td><button className="btn btn-sm" onClick={() => { setEditResellerEmail(r.email); setShowResellerForm(true); }}>Edit</button></td>
                    </tr>
                  );
                })}
                {resellers.length === 0 && <tr><td colSpan="6" style={{textAlign: 'center', color: '#999', padding: 40}}>No resellers yet</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === 'payments' && <AdminPayments toast={toast} />}
      {view === 'reports' && <Reports toast={toast} />}
      {['applications', 'commissions', 'catalog', 'repayments', 'withdrawals'].includes(view) && (
        <AdminWorkflows view={view} toast={toast} />
      )}
      {view === 'access' && <AdminAccessManager admin={admin} toast={toast} />}

      {selected && <DeviceDetail imei={selected} onClose={() => { setSelected(null); load(); }} toast={toast} />}
      {showAddDevice && <AddDeviceForm onClose={() => setShowAddDevice(false)} onSuccess={load} toast={toast} />}
      {showCreatePlan && (
        <CreatePlanForm planId={editPlanId}
          onClose={() => { setShowCreatePlan(false); setEditPlanId(null); }}
          onSuccess={() => { load(); loadPlans(); }} toast={toast} />
      )}
      {showResellerForm && (
        <ResellerForm email={editResellerEmail}
          onClose={() => { setShowResellerForm(false); setEditResellerEmail(null); }}
          onSuccess={() => { loadResellers(); load(); }} toast={toast} />
      )}
      {assignPlanDevice && <AssignPlanForm imei={assignPlanDevice} onClose={() => setAssignPlanDevice(null)} onSuccess={load} toast={toast} />}
      {kycDevice && <CustomerForm imei={kycDevice} onClose={() => setKycDevice(null)} onSuccess={load} toast={toast} />}
      {qrDevice && <QRCodeModal device={qrDevice} onClose={() => setQrDevice(null)} />}

      <ToastContainer toasts={toasts} remove={removeToast} />
    </div>
  );
}
