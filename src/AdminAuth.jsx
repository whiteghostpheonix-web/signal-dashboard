import React, { useEffect, useState } from 'react';
import { API_BASE, api } from './config.js';

async function postJson(path, body) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export default function AdminAuth({ children }) {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [showAdmins, setShowAdmins] = useState(false);
  const [admins, setAdmins] = useState([]);\n  const [organizations, setOrganizations] = useState([]);\n  const [newOrganizationName, setNewOrganizationName] = useState('');\n  const [newOrganizationSlug, setNewOrganizationSlug] = useState('');\n  const [newAdminOrgId, setNewAdminOrgId] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      if (!localStorage.getItem('admin_token')) {
        if (active) setChecking(false);
        return;
      }
      try {
        const result = await api('/api/admin/me');
        if (active) setAdmin(result.admin);
      } catch {
        localStorage.removeItem('admin_token');
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function requestOtp(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await postJson('/api/admin/request-otp', { email });
      setOtpSent(true);
      setMessage(result.message || 'If this address is authorized, a sign-in code will be sent.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await postJson('/api/admin/verify-otp', { email, otp });
      localStorage.setItem('admin_token', result.token);
      setAdmin(result.admin);
      setOtp('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* clear local token regardless */ }
    localStorage.removeItem('admin_token');
    setAdmin(null);
    setOtpSent(false);
    setEmail('');
  }

  async function loadAdmins() {
    const result = await api('/api/admin/users');
    setAdmins(result.users || []);
    if (String(admin?.role || '').toUpperCase() === 'SUPER_ADMIN') {
      const organizationResult = await api('/api/admin/organizations');
      const list = organizationResult.organizations || [];
      setOrganizations(list);
      if (!newAdminOrgId && list.length) setNewAdminOrgId(list[0].id);
    }
  }

  async function createOrganization(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const result = await api('/api/admin/organizations', {
        method: 'POST',
        body: JSON.stringify({ name: newOrganizationName, slug: newOrganizationSlug }),
      });
      setNewOrganizationName('');
      setNewOrganizationSlug('');
      setMessage('Organization created: ' + result.organization.name);
      await loadAdmins();
    } catch (e) { setError(e.message); }
  }

  async function addAdmin(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ email: newAdminEmail, display_name: newAdminName, ...(String(admin?.role || '').toUpperCase() === 'SUPER_ADMIN' ? { org_id: newAdminOrgId } : {}) }),
      });
      setNewAdminEmail('');
      setNewAdminName('');
      setMessage('Admin added. They can sign in using an OTP sent to their email.');
      await loadAdmins();
    } catch (e) {
      setError(e.message);
    }
  }

  if (checking) return <div className="app"><div className="loading">Checking admin session…</div></div>;

  if (!admin) {
    return (
      <main className="app" style={{ maxWidth: 460, margin: '48px auto', padding: 20 }}>
        <section className="card" style={{ padding: 24 }}>
          <h1>Signal Electronics — Admin</h1>
          <p>Sign in with an authorized admin email. We’ll send you a one-time code.</p>
          {error && <div className="error" role="alert">{error}</div>}
          {message && <p role="status">{message}</p>}
          {!otpSent ? (
            <form onSubmit={requestOtp}>
              <label className="field"><span>Admin email</span>
                <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send sign-in code'}</button>
            </form>
          ) : (
            <form onSubmit={verifyOtp}>
              <label className="field"><span>One-time code</span>
                <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
              </label>
              <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify and sign in'}</button>
              <button className="btn" type="button" onClick={() => { setOtpSent(false); setOtp(''); setError(''); }}>Use another email</button>
            </form>
          )}
        </section>
      </main>
    );
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, padding: '8px 20px' }}>
        <span>{admin.email}</span>
        {['SUPER_ADMIN', 'ADMIN'].includes(String(admin.role || '').toUpperCase()) && <button className="btn btn-sm" onClick={async () => {
          setError('');
          try { await loadAdmins(); setShowAdmins((open) => !open); } catch (e) { setError(e.message); }
        }}>Manage admins</button>}
        <button className="btn btn-sm" onClick={logout}>Sign out</button>
      </div>
      {error && <div className="error" role="alert" style={{ margin: '0 20px' }}>{error}</div>}
      {message && <div role="status" style={{ margin: '0 20px' }}>{message}</div>}
      {showAdmins && (
        <section className="card" style={{ margin: '12px 20px', padding: 20 }}>
          <h2>{String(admin.role || '').toUpperCase() === 'SUPER_ADMIN' ? 'Organizations & Admin Access' : 'Organization Admin Access'}</h2>
          {String(admin.role || '').toUpperCase() === 'SUPER_ADMIN' && <>
            <h3>Organizations</h3>
            <form onSubmit={createOrganization} className="form-grid">
              <label className="field"><span>Organization name</span><input required value={newOrganizationName} onChange={e => setNewOrganizationName(e.target.value)} /></label>
              <label className="field"><span>Organization slug</span><input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={newOrganizationSlug} onChange={e => setNewOrganizationSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="example-retail" /></label>
              <button type="submit" className="btn btn-primary">Create organization</button>
            </form>
            <div className="table-wrap"><table><thead><tr><th>Organization</th><th>Slug</th><th>Status</th><th>Admins</th><th>Devices</th></tr></thead><tbody>
              {organizations.map(org => <tr key={org.id}><td>{org.name}</td><td>{org.slug}</td><td>{org.status}</td><td>{org.admin_count}</td><td>{org.device_count}</td></tr>)}
              {!organizations.length && <tr><td colSpan="5">No organizations found.</td></tr>}
            </tbody></table></div>
          </>}
          <h3>Authorized admins</h3>
          <form onSubmit={addAdmin} className="form-grid">
            <label className="field"><span>Name</span><input value={newAdminName} onChange={(e) => setNewAdminName(e.target.value)} /></label>
            <label className="field"><span>Email *</span><input type="email" required value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)} /></label>
            {String(admin.role || '').toUpperCase() === 'SUPER_ADMIN' && <label className="field"><span>Organization for new ADMIN</span><select required value={newAdminOrgId} onChange={e => setNewAdminOrgId(e.target.value)}><option value="">Choose organization…</option>{organizations.filter(org => org.status === 'active').map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>}
            <button type="submit" className="btn btn-primary">Add {String(admin.role || '').toUpperCase() === 'SUPER_ADMIN' ? 'organization admin' : 'sub-admin'}</button>
          </form>
          <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Organization</th><th>Status</th></tr></thead><tbody>
            {admins.map(item => <tr key={item.id}><td>{item.display_name}</td><td>{item.email}</td><td>{item.role}</td><td>{organizations.find(org => org.id === item.org_id)?.name || item.org_id || 'Global'}</td><td>{item.active ? 'Active' : 'Disabled'}</td></tr>)}
            {!admins.length && <tr><td colSpan="5">No admins found.</td></tr>}
          </tbody></table></div>
        </section>
      )}
      {children}
    </>
  );
}
