import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './config.js';

const money = value => 'UGX ' + Number(value || 0).toLocaleString();
const blankRate = { retailer_email: '', catalog_device_id: '', plan_id: '', rate_percent: '0' };
const blankCatalog = { id: null, org_id: '', device_model: '', device_type: 'Smartphone', selling_price_ugx: '', plan_ids: [] };

export default function AdminWorkflows({ view, toast = () => {} }) {
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [rows, setRows] = useState([]);
  const [actor, setActor] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [busy, setBusy] = useState(false);
  const [retailers, setRetailers] = useState([]);
  const [rates, setRates] = useState([]);
  const [devices, setDevices] = useState([]);
  const [plans, setPlans] = useState([]);
  const [devicePlans, setDevicePlans] = useState([]);
  const [rateForm, setRateForm] = useState(blankRate);
  const [catalogForm, setCatalogForm] = useState(blankCatalog);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const me = await api('/api/admin/me');
      setActor(me.admin || null);
      if (String(me.admin?.role || '').toUpperCase() === 'SUPER_ADMIN') {
        const orgResult = await api('/api/admin/organizations');
        setOrganizations(orgResult.organizations || []);
      }
      if (view === 'applications') {
        const result = await api('/api/admin/retailer/applications');
        setRows(result.applications || []);
      } else if (view === 'commissions') {
        const [commissionData, rateData, catalogData, planData] = await Promise.all([
          api('/api/admin/retailer/commissions'),
          api('/api/admin/retailer/commission-rates'),
          api('/api/admin/retailer/catalog'),
          api('/api/admin/retailer/plans'),
        ]);
        setRows(commissionData.commissions || []);
        setRates(rateData.rates || []);
        setRetailers(rateData.retailers || []);
        setDevices(catalogData.devices || []);
        setDevicePlans(catalogData.device_plans || []);
        setPlans(planData.plans || []);
      } else if (view === 'repayments') {
        const result = await api('/api/admin/repayment-change-requests');
        setRows(result.requests || []);
      } else if (view === 'catalog') {
        const [catalogData, planData] = await Promise.all([
          api('/api/admin/retailer/catalog'),
          api('/api/admin/retailer/plans'),
        ]);
        setDevices(catalogData.devices || []);
        setDevicePlans(catalogData.device_plans || []);
        setPlans(planData.plans || []);
      } else {
        const result = await api('/api/admin/retailer/withdrawals');
        setRows(result.withdrawals || []);
      }
    } catch (error) {
      toastRef.current('Could not load ' + view + ': ' + error.message, 'error');
    } finally { setBusy(false); }
  }, [view]);

  useEffect(() => { load(); }, [load]);

  async function decide(path, decision, requireReason = false, requireReference = false) {
    const reason = decision === 'reject' && requireReason ? (window.prompt('Reason for rejection?') || '') : '';
    if (decision === 'reject' && requireReason && !reason.trim()) return;
    const payout_reference = decision === 'paid' && requireReference ? (window.prompt('Enter the payout transaction/reference number:') || '') : '';
    if (decision === 'paid' && requireReference && !payout_reference.trim()) return;
    try {
      const result = await api(path, { method: 'POST', body: JSON.stringify({ decision, reason, payout_reference }) });
      if (view === 'applications' && decision === 'approve') {
        const deposit = result.deposit;
        toast(deposit?.required ? (deposit.status === 'paid' ? 'Application approved; deposit already confirmed.' : 'Application approved; ROHOPay deposit prompt initiated.') : 'Application approved.', 'success');
      } else toast('Record ' + decision + 'd', 'success');
      await load();
    } catch (error) { toast('Action failed: ' + error.message, 'error'); }
  }

  async function retryDeposit(row) {
    try {
      const result = await api('/api/admin/retailer/applications/' + encodeURIComponent(row.id) + '/deposit', { method: 'POST', body: '{}' });
      toast(result.deposit?.status === 'paid' ? 'Deposit is confirmed.' : 'ROHOPay deposit request checked. Awaiting signed payment confirmation.', 'success');
      await load();
    } catch (error) { toast('Deposit request failed: ' + error.message, 'error'); }
  }

  async function saveRate(event) {
    event.preventDefault();
    try {
      await api('/api/admin/retailer/commission-rates', { method: 'POST', body: JSON.stringify({
        retailer_email: rateForm.retailer_email,
        catalog_device_id: Number(rateForm.catalog_device_id),
        plan_id: Number(rateForm.plan_id),
        rate_percent: Number(rateForm.rate_percent),
        org_id: retailers.find(r => r.email === rateForm.retailer_email)?.org_id,
      }) });
      toast('Device-and-plan commission rate saved.', 'success');
      setRateForm(blankRate);
      await load();
    } catch (error) { toast('Could not save commission rate: ' + error.message, 'error'); }
  }

  async function saveCatalog(event) {
    event.preventDefault();
    try {
      await api('/api/admin/retailer/catalog', { method: 'POST', body: JSON.stringify({
        id: catalogForm.id || undefined,
        org_id: catalogForm.org_id || undefined,
        device_model: catalogForm.device_model,
        device_type: catalogForm.device_type,
        selling_price_ugx: Number(catalogForm.selling_price_ugx),
        plan_ids: catalogForm.plan_ids.map(Number),
        active: true,
      }) });
      toast('Retailer catalogue and visible plans saved.', 'success');
      setCatalogForm(blankCatalog);
      await load();
    } catch (error) { toast('Could not save catalogue item: ' + error.message, 'error'); }
  }

  function editCatalog(device) {
    const visible = devicePlans.filter(item => Number(item.catalog_device_id) === Number(device.id) && Number(item.visible) === 1).map(item => Number(item.plan_id));
    setCatalogForm({ id: device.id, org_id: device.org_id || '', device_model: device.device_model || '', device_type: device.device_type || 'Smartphone', selling_price_ugx: String(device.selling_price_ugx || ''), plan_ids: visible });
  }

  const heading = view === 'applications' ? 'Retailer Customer Applications'
    : view === 'commissions' ? 'Retailer Commissions'
    : view === 'catalog' ? 'Retailer Device Catalogue & Plan Visibility' : view === 'repayments' ? 'DPC Repayment Change Requests' : 'Retailer Withdrawals';

  return <section className="card" style={{ marginTop: 16, padding: 20 }}>
    <div className="header-actions" style={{ justifyContent: 'space-between' }}>
      <h2>{heading}</h2>
      <button className="btn" onClick={load} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</button>
    </div>

    {view === 'applications' && <div className="table-wrap"><table><thead><tr><th>Customer / Application</th><th>Device / IMEI</th><th>Plan</th><th>Deposit</th><th>Status</th><th>Admin decision</th></tr></thead><tbody>
      {rows.map(row => {
        const status = row.workflow_status || row.status;
        const depositRequired = Number(row.deposit_amount_ugx || 0) > 0;
        return <tr key={row.id}>
          <td>{row.customer?.full_name || '—'}<br/><small>{row.customer?.phone || ''}</small><br/><small>{row.id}</small></td>
          <td>{row.device?.device_model || '—'}<br/><small>{row.device?.imei}</small><br/><small>Payment code: {row.device?.payment_code || '—'}</small></td>
          <td>{row.plan_name || '—'}</td>
          <td>{money(row.deposit_paid_ugx)} / {money(row.deposit_amount_ugx)}{row.deposit_due_date ? <><br/><small>Due {row.deposit_due_date}</small></> : null}</td>
          <td><span className={'badge ' + status}>{status}</span>{row.decision_reason ? <><br/><small>{row.decision_reason}</small></> : null}</td>
          <td>{row.status === 'pending' ? <><button className="btn btn-sm btn-primary" onClick={() => decide('/api/admin/retailer/applications/' + encodeURIComponent(row.id) + '/decision', 'approve')}>Approve & request deposit</button> <button className="btn btn-sm" onClick={() => decide('/api/admin/retailer/applications/' + encodeURIComponent(row.id) + '/decision', 'reject', true)}>Reject</button></>
            : row.status === 'registered' && depositRequired && Number(row.deposit_paid_ugx || 0) < Number(row.deposit_amount_ugx || 0) ? <button className="btn btn-sm" onClick={() => retryDeposit(row)}>Check / retry deposit prompt</button>
            : status === 'ready_to_provision' ? 'Deposit confirmed — ready for provisioning'
            : status === 'provisioning' || status === 'provisioned' ? 'DPC provisioning ' + (status === 'provisioned' ? 'complete' : 'started')
            : '—'}</td>
        </tr>;
      })}
      {!rows.length && <tr><td colSpan="6">{busy ? 'Loading…' : 'No retailer applications found.'}</td></tr>}
    </tbody></table></div>}

    {view === 'commissions' && <>
      <form className="form-grid" onSubmit={saveRate}>
        <label className="field"><span>Retailer</span><select required value={rateForm.retailer_email} onChange={e => setRateForm(v => ({ ...v, retailer_email: e.target.value }))}><option value="">Choose retailer…</option>{retailers.map(r => <option key={r.email} value={r.email}>{r.name || r.email} — {r.email}</option>)}</select></label>
        <label className="field"><span>Device model</span><select required value={rateForm.catalog_device_id} onChange={e => setRateForm(v => ({ ...v, catalog_device_id: e.target.value }))}><option value="">Choose device…</option>{devices.filter(d => Number(d.active) !== 0 && (!retailers.find(r => r.email === rateForm.retailer_email)?.org_id || d.org_id === retailers.find(r => r.email === rateForm.retailer_email)?.org_id)).map(d => <option key={d.id} value={d.id}>{d.device_model} — {money(d.selling_price_ugx)}</option>)}</select></label>
        <label className="field"><span>Payment plan</span><select required value={rateForm.plan_id} onChange={e => setRateForm(v => ({ ...v, plan_id: e.target.value }))}><option value="">Choose plan…</option>{plans.filter(p => devicePlans.some(item => Number(item.catalog_device_id) === Number(rateForm.catalog_device_id) && Number(item.plan_id) === Number(p.id) && Number(item.visible) === 1 && (!retailers.find(r => r.email === rateForm.retailer_email)?.org_id || item.org_id === retailers.find(r => r.email === rateForm.retailer_email)?.org_id)) && (!retailers.find(r => r.email === rateForm.retailer_email)?.org_id || p.org_id === retailers.find(r => r.email === rateForm.retailer_email)?.org_id)).map(p => <option key={p.id} value={p.id}>{p.plan_name}</option>)}</select></label>
        <label className="field"><span>Commission rate (%)</span><input required type="number" min="0" max="100" step="0.01" value={rateForm.rate_percent} onChange={e => setRateForm(v => ({ ...v, rate_percent: e.target.value }))}/></label>
        <button className="btn btn-primary" type="submit">Save commission rate</button>
      </form>
      <div className="table-wrap"><table><thead><tr><th>Retailer</th><th>Device</th><th>Plan</th><th>Selling price</th><th>Rate</th><th>Commission</th><th>Status</th><th>Provisioned</th></tr></thead><tbody>
        {rows.map(row => <tr key={row.id}><td>{row.retailer_email}</td><td>{row.device_model}<br/><small>{row.device_imei}</small></td><td>{row.plan_name}</td><td>{money(row.device_selling_price_ugx)}</td><td>{Number(row.rate_percent).toFixed(2)}%</td><td>{money(row.commission_amount_ugx)}</td><td>{row.status}</td><td>{row.provisioned_at || 'Not yet provisioned'}</td></tr>)}
        {!rows.length && <tr><td colSpan="8">{busy ? 'Loading…' : 'No commissions have been earned yet.'}</td></tr>}
      </tbody></table></div>
      <h3 style={{ marginTop: 22 }}>Configured commission rates</h3>
      <div className="table-wrap"><table><thead><tr><th>Retailer</th><th>Device ID</th><th>Plan ID</th><th>Rate</th><th>Status</th></tr></thead><tbody>
        {rates.map(row => <tr key={row.retailer_email + ':' + row.catalog_device_id + ':' + row.plan_id}><td>{row.retailer_email}</td><td>{row.catalog_device_id}</td><td>{row.plan_id}</td><td>{Number(row.rate_percent).toFixed(2)}%</td><td>{Number(row.active) === 1 ? 'Active' : 'Inactive'}</td></tr>)}
        {!rates.length && <tr><td colSpan="5">No commission rates configured.</td></tr>}
      </tbody></table></div>
    </>}

    {view === 'catalog' && <>
      <form className="form-grid" onSubmit={saveCatalog}>
        {String(actor?.role || '').toUpperCase() === 'SUPER_ADMIN' && <label className="field"><span>Organization</span><select required value={catalogForm.org_id} onChange={e => setCatalogForm(v => ({ ...v, org_id: e.target.value }))}><option value="">Choose organization…</option>{organizations.filter(org => org.status === 'active').map(org => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label>}
        <label className="field"><span>Device model</span><input required value={catalogForm.device_model} onChange={e => setCatalogForm(v => ({ ...v, device_model: e.target.value }))}/></label>
        <label className="field"><span>Device type</span><input value={catalogForm.device_type} onChange={e => setCatalogForm(v => ({ ...v, device_type: e.target.value }))}/></label>
        <label className="field"><span>Selling price (UGX)</span><input required type="number" min="1" step="1" value={catalogForm.selling_price_ugx} onChange={e => setCatalogForm(v => ({ ...v, selling_price_ugx: e.target.value }))}/></label>
        <div className="field"><span>Plans visible to retailers</span><div style={{ display: 'grid', gap: 7, maxHeight: 180, overflow: 'auto' }}>{plans.filter(p => !catalogForm.org_id || p.org_id === catalogForm.org_id).map(p => <label key={p.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={catalogForm.plan_ids.includes(Number(p.id))} onChange={e => setCatalogForm(v => ({ ...v, plan_ids: e.target.checked ? [...v.plan_ids, Number(p.id)] : v.plan_ids.filter(id => id !== Number(p.id)) }))}/>{p.plan_name} — {money(p.total_amount_ugx)}</label>)}</div></div>
        <div className="header-actions"><button className="btn btn-primary" type="submit" disabled={!catalogForm.plan_ids.length}>{catalogForm.id ? 'Update catalogue item' : 'Add to retailer catalogue'}</button><button className="btn" type="button" onClick={() => setCatalogForm(blankCatalog)}>Clear</button></div>
      </form>
      <div className="table-wrap"><table><thead><tr><th>Device</th><th>Selling price</th><th>Visible plans</th><th>Status</th><th></th></tr></thead><tbody>
        {devices.map(device => {
          const visible = devicePlans.filter(item => Number(item.catalog_device_id) === Number(device.id) && Number(item.visible) === 1);
          return <tr key={device.id}><td>{device.device_model}<br/><small>{device.device_type}</small></td><td>{money(device.selling_price_ugx)}</td><td>{visible.map(item => plans.find(p => Number(p.id) === Number(item.plan_id))?.plan_name || ('Plan ' + item.plan_id)).join(', ') || 'No visible plans'}</td><td>{Number(device.active) === 1 ? 'Active' : 'Hidden'}</td><td><button className="btn btn-sm" onClick={() => editCatalog(device)}>Edit visibility</button></td></tr>;
        })}
        {!devices.length && <tr><td colSpan="5">No retailer catalogue devices yet.</td></tr>}
      </tbody></table></div>
    </>}

    {view === 'repayments' && <div className="table-wrap"><table><thead><tr><th>Device / Customer</th><th>Requested schedule</th><th>First due date</th><th>Outstanding</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.id}>
        <td><strong>{row.device_imei}</strong><br/><small>{row.customer_name || row.kyc_customer_name || 'Customer'}</small></td>
        <td>{String(row.requested_frequency || '').toUpperCase()} · {row.requested_installment_count} instalments</td>
        <td>{row.requested_first_due_date}</td>
        <td>{money(row.outstanding_balance_ugx)}</td>
        <td style={{ minWidth: 180, maxWidth: 280, whiteSpace: 'normal' }}>{row.reason}</td>
        <td>{row.status}{row.decision_reason ? <><br/><small>{row.decision_reason}</small></> : null}</td>
        <td>{row.status === 'pending' ? <><button className="btn btn-sm btn-primary" onClick={() => decide('/api/admin/repayment-change-requests/' + encodeURIComponent(row.id) + '/decision', 'approve')}>Approve schedule</button> <button className="btn btn-sm" onClick={() => decide('/api/admin/repayment-change-requests/' + encodeURIComponent(row.id) + '/decision', 'reject', true)}>Reject</button></> : 'Reviewed'}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan="7">{busy ? 'Loading…' : 'No repayment change requests found.'}</td></tr>}
    </tbody></table></div>}

    {view === 'withdrawals' && <div className="table-wrap"><table><thead><tr><th>Retailer</th><th>Amount</th><th>Status</th><th>Payout reference</th><th>Requested</th><th>Review</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.id}><td>{row.retailer_email}</td><td>{money(row.amount_ugx)}</td><td>{row.status}</td><td>{row.payout_reference || '—'}</td><td>{row.created_at}</td><td>{row.status === 'pending' ? <><button className="btn btn-sm btn-primary" onClick={() => decide('/api/admin/retailer/withdrawals/' + encodeURIComponent(row.id) + '/decision', 'approve')}>Approve</button> <button className="btn btn-sm" onClick={() => decide('/api/admin/retailer/withdrawals/' + encodeURIComponent(row.id) + '/decision', 'reject', true)}>Reject</button></> : row.status === 'approved' ? <button className="btn btn-sm btn-primary" onClick={() => decide('/api/admin/retailer/withdrawals/' + encodeURIComponent(row.id) + '/decision', 'paid', false, true)}>Mark paid</button> : 'Closed'}</td></tr>)}
      {!rows.length && <tr><td colSpan="6">{busy ? 'Loading…' : 'No withdrawal requests found.'}</td></tr>}
    </tbody></table></div>}
  </section>;
}
