import React, { useEffect, useMemo, useState } from 'react';
import { api } from './config.js';

const money = value => 'UGX ' + Number(value || 0).toLocaleString('en-UG', { maximumFractionDigits: 0 });

export default function AdminPayments({ toast = () => {} }) {
  const [data, setData] = useState({ summary: {}, payments: [] });
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(nextStatus = status) {
    setBusy(true); setError('');
    try {
      const suffix = nextStatus ? '?status=' + encodeURIComponent(nextStatus) : '';
      const result = await api('/api/admin/payments' + suffix);
      setData({ summary: result.summary || {}, payments: result.payments || [] });
    } catch (e) {
      setError(e.message || 'Could not load payment activity');
      toast('Payment dashboard could not load: ' + e.message, 'error');
    } finally { setBusy(false); }
  }
  useEffect(() => { load(); }, []);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return data.payments;
    return data.payments.filter(row => [row.device_imei,row.customer_name,row.customer_phone,row.reference,row.provider_tx_id,row.reseller_email,row.payment_method].some(value => String(value || '').toLowerCase().includes(needle)));
  }, [data.payments, query]);
  const summary = data.summary || {};

  return <section style={{ marginTop: 16 }}>
    <div className="grid">
      <div className="card"><div className="label">Collected (confirmed)</div><div className="value"> {money(summary.collected_ugx)}</div><small>{Number(summary.completed_count || 0)} completed payments</small></div>
      <div className="card"><div className="label">Awaiting ROHOPay</div><div className="value">{money(summary.pending_ugx)}</div><small>{Number(summary.pending_count || 0)} pending / processing</small></div>
      <div className="card"><div className="label">Failed / cancelled</div><div className="value">{money(summary.failed_ugx)}</div><small>{Number(summary.failed_count || 0)} unsuccessful payments</small></div>
      <div className="card"><div className="label">Outstanding schedule balance</div><div className="value">{money(summary.outstanding_ugx)}</div><small>{Number(summary.overdue_installments || 0)} overdue instalments</small></div>
    </div>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="filters" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', margin: '16px 0' }}>
      <select aria-label="Payment status" value={status} onChange={e => { setStatus(e.target.value); load(e.target.value); }}>
        <option value="">All payment statuses</option><option value="pending">Pending</option><option value="processing">Processing</option><option value="completed">Completed</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="rejected">Rejected</option>
      </select>
      <input aria-label="Search payment records" placeholder="Search customer, IMEI or reference" value={query} onChange={e => setQuery(e.target.value)} />
      <button className="btn" onClick={() => load()} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh payments'}</button>
      <span style={{ color: '#777', fontSize: 12 }}>{rows.length} records shown</span>
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Customer / Device</th><th>Retailer</th><th>Amount</th><th>Method / Provider</th><th>Reference</th><th>Status</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{row.updated_at || row.paid_at || '—'}</td>
          <td>{row.customer_name || '—'}<br/><small>{row.customer_phone || ''}</small><br/><small>{row.device_imei || 'No IMEI'}</small></td>
          <td>{row.reseller_email || row.commission_retailer || '—'}</td>
          <td>{money(row.amount_ugx)}</td>
          <td>{row.payment_method || '—'}<br/><small>{row.provider || '—'}</small></td>
          <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{row.reference || row.provider_tx_id || '—'}</td>
          <td><span className={'badge ' + String(row.status || '').toLowerCase()}>{row.status || 'unknown'}</span></td>
        </tr>)}
        {!rows.length && <tr><td colSpan="7" style={{ padding: 32, textAlign: 'center', color: '#888' }}>{busy ? 'Loading payment records…' : 'No payment transactions match this filter. New ROHOPay payments will appear here after a checkout is created and its signed callback is processed.'}</td></tr>}</tbody>
      </table>
    </div>
    <p style={{ color: '#777', fontSize: 12, marginTop: 12 }}>Only confirmed ledger transactions count as collected. Pending provider prompts are shown separately; schedule balances remain calculated from the repayment ledger.</p>
  </section>;
}
