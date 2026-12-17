import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './config.js';

export default function AdminAccessManager({ admin, toast = () => {} }) {
  const isSuper = String(admin?.role || '').toUpperCase() === 'SUPER_ADMIN';
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [organizations, setOrganizations] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [orgId, setOrgId] = useState(admin?.org_id || '');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const [userData, orgData] = await Promise.all([
        api('/api/admin/users'),
        isSuper ? api('/api/admin/organizations') : Promise.resolve({ organizations: [] }),
      ]);
      setAdmins(userData.users || []);
      setOrganizations(orgData.organizations || []);
      if (orgData.organizations?.length) setOrgId(current => current || orgData.organizations[0].id);
    } catch (error) {
      toastRef.current('Could not load admin access: ' + error.message, 'error');
    } finally { setBusy(false); }
  }, [isSuper]);

  useEffect(() => { load(); }, [load]);

  async function createOrganization(event) {
    event.preventDefault();
    try {
      const result = await api('/api/admin/organizations', {
        method: 'POST',
        body: JSON.stringify({ name, slug }),
      });
      setName(''); setSlug('');
      toast('Organization created: ' + result.organization.name, 'success');
      await load();
    } catch (error) { toast('Organization creation failed: ' + error.message, 'error'); }
  }

  async function addAdmin(event) {
    event.preventDefault();
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          display_name: newAdminName,
          email: newAdminEmail,
          ...(isSuper ? { org_id: orgId } : {}),
        }),
      });
      setNewAdminName(''); setNewAdminEmail('');
      toast(isSuper ? 'Organization ADMIN added.' : 'SUB_ADMIN added to your organization.', 'success');
      await load();
    } catch (error) { toast('Admin creation failed: ' + error.message, 'error'); }
  }

  return <section className="card" style={{ marginTop: 16, padding: 20 }}>
    <div className="header-actions" style={{ justifyContent: 'space-between' }}>
      <h2>{isSuper ? 'Global Organization & Admin Access' : 'Organization Admin Access'}</h2>
      <button className="btn" onClick={load} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    {isSuper && <>
      <h3>Organizations</h3>
      <form className="form-grid" onSubmit={createOrganization}>
        <label className="field"><span>Organization name</span><input required value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="field"><span>Organization slug</span><input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={e => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="example-retail" /></label>
        <button className="btn btn-primary" type="submit">Create organization</button>
      </form>
      <div className="table-wrap"><table><thead><tr><th>Organization</th><th>Slug</th><th>Status</th><th>Admins</th><th>Devices</th></tr></thead><tbody>
        {organizations.map(org => <tr key={org.id}><td>{org.name}</td><td>{org.slug}</td><td>{org.status}</td><td>{org.admin_count}</td><td>{org.device_count}</td></tr>)}
        {!organizations.length && <tr><td colSpan="5">No organizations found.</td></tr>}
      </tbody></table></div>
    </>}
    <h3 style={{ marginTop: 22 }}>Authorized admins</h3>
    <form className="form-grid" onSubmit={addAdmin}>
      <label className="field"><span>Name</span><input value={newAdminName} onChange={e => setNewAdminName(e.target.value)} /></label>
      <label className="field"><span>Email</span><input type="email" required value={newAdminEmail} onChange={e => setNewAdminEmail(e.target.value)} /></label>
      {isSuper && <label className="field"><span>Organization</span><select required value={orgId} onChange={e => setOrgId(e.target.value)}><option value="">Choose organization…</option>{organizations.filter(org => org.status === 'active').map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>}
      <button className="btn btn-primary" type="submit">Add {isSuper ? 'organization ADMIN' : 'SUB_ADMIN'}</button>
    </form>
    <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Organization</th><th>Status</th></tr></thead><tbody>
      {admins.map(item => <tr key={item.id}><td>{item.display_name}</td><td>{item.email}</td><td>{item.role}</td><td>{organizations.find(org => org.id === item.org_id)?.name || item.org_id || 'Global'}</td><td>{item.active ? 'Active' : 'Disabled'}</td></tr>)}
      {!admins.length && <tr><td colSpan="5">No admins found.</td></tr>}
    </tbody></table></div>
  </section>;
}
