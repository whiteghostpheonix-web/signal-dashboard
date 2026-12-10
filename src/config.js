export const API_BASE = 'https://device-finance-api.whiteghostpheonix.workers.dev';

export function authHeaders() {
  const token = sessionStorage.getItem('signal_admin_token') || '';
  return token ? { Authorization: 'Bearer ' + token } : {};
}

export async function api(path, opts = {}) {
  const r = await fetch(API_BASE + path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(opts.headers || {}),
    },
  });
  if (!r.ok) {
    let detail = '';
    try {
      const ct = r.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const j = await r.json();
        detail = j.error || JSON.stringify(j);
      } else {
        detail = (await r.text()).slice(0, 200);
      }
    } catch (_) { detail = 'unknown response'; }
    const err = new Error('HTTP ' + r.status + ': ' + detail);
    err.status = r.status;
    err.detail = detail;
    throw err;
  }
  return r.json();
}
