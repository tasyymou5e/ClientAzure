// Azure connection: Entra ID sign-in (authorization code + PKCE, no client secret),
// or a pasted Azure Resource Manager access token; ARM calls; read-only discovery.
// Discovery is read-only. The only writes are the Clean up tab's removals (armRaw with DELETE/PUT),
// which run only after the user ticks items and types a confirmation. Tokens never leave this browser except to Microsoft.
{
  const CFG = 'azw.conn', AUTH = 'azw.auth', TX = 'azw.tx';
  const ARM = 'https://management.azure.com';
  const LOGIN = 'https://login.microsoftonline.com';
  const SCOPE = 'https://management.azure.com/user_impersonation openid profile offline_access';
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const DOMAIN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+$/i;

  const rd = (k, st = localStorage) => { try { return JSON.parse(st.getItem(k)); } catch (e) { return null; } };
  const wr = (k, v, st = localStorage) => { try { if (v == null) st.removeItem(k); else st.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } };
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
  const claims = t => {
    try { let p = String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); p += '='.repeat((4 - p.length % 4) % 4); return JSON.parse(decodeURIComponent(escape(atob(p)))); } catch (e) { return null; }
  };

  let cfg = Object.assign({ tenant: '', clientId: '', keep: true, method: 'entra' }, rd(CFG));
  let auth = rd(AUTH) || rd(AUTH, sessionStorage);
  let lastError = '';
  const subs = new Set();
  const emit = () => subs.forEach(f => { try { f(); } catch (e) { /* listener error */ } });

  const redirectUri = () => location.origin + location.pathname;
  function canSignIn() {
    if (location.protocol === 'file:') return 'Sign-in needs the page served over http. Run a local server (see below) and open it at http://localhost.';
    if (window.self !== window.top) return 'This copy is embedded in another page, which blocks connections to Microsoft. Open the app on its own (run it locally) to connect.';
    if (!window.isSecureContext || !crypto.subtle) return 'Sign-in needs a secure page: use http://localhost or https.';
    return '';
  }
  function persist(a) {
    wr(AUTH, null); wr(AUTH, null, sessionStorage);
    auth = a;
    if (a) wr(AUTH, a, a.keep ? localStorage : sessionStorage);
    emit();
  }
  function fromTokens(j, base) {
    const id = claims(j.id_token) || {}, ac = claims(j.access_token) || {};
    return Object.assign({}, base, {
      access: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000,
      refresh: j.refresh_token || base.refresh || '',
      refreshBy: base.refreshBy || Date.now() + 24 * 3600 * 1000,
      name: id.name || ac.name || base.name || '', upn: id.preferred_username || ac.upn || ac.unique_name || base.upn || '',
      tid: ac.tid || id.tid || base.tid || '',
    });
  }
  async function tokenCall(tenant, body) {
    const r = await fetch(`${LOGIN}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error_description || j.error || `Token request failed (${r.status})`).split('\r\n')[0]);
    return j;
  }

  async function signIn(tenant, clientId, keep) {
    tenant = String(tenant || '').trim(); clientId = String(clientId || '').trim();
    if (!GUID.test(tenant) && !DOMAIN.test(tenant)) throw new Error('Enter the tenant ID (a GUID) or a verified domain such as contoso.onmicrosoft.com.');
    if (!GUID.test(clientId)) throw new Error('The application (client) ID must be a GUID from your app registration.');
    const why = canSignIn(); if (why) throw new Error(why);
    cfg = { tenant, clientId, keep: !!keep, method: 'entra' }; wr(CFG, cfg);
    let ok;
    try { ok = await fetch(`${LOGIN}/${encodeURIComponent(tenant)}/v2.0/.well-known/openid-configuration`); }
    catch (e) { throw new Error("Can't reach login.microsoftonline.com from this page. If it is hosted inside another site, run it locally instead."); }
    if (!ok.ok) throw new Error(`Microsoft doesn't recognise the tenant "${tenant}".`);
    const verifier = rand(48), state = rand(16);
    const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    wr(TX, { state, verifier, tenant, clientId, keep: !!keep, ret: location.hash || '#home' }, sessionStorage);
    const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query', scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256' });
    location.assign(`${LOGIN}/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${q}`);
  }

  // Runs on page load: finishes a sign-in redirect if there is one. Resolves true when it handled one.
  async function handleRedirect() {
    const p = new URLSearchParams(location.search);
    if (!p.has('state') || !(p.has('code') || p.has('error'))) return false;
    const tx = rd(TX, sessionStorage); wr(TX, null, sessionStorage);
    history.replaceState(null, '', location.pathname + (tx?.ret || '#home'));
    if (!tx || tx.state !== p.get('state')) { lastError = 'Sign-in response did not match this browser tab. Try again.'; emit(); return true; }
    if (p.has('error')) { lastError = (p.get('error_description') || p.get('error')).split('\n')[0]; emit(); return true; }
    try {
      const j = await tokenCall(tx.tenant, { client_id: tx.clientId, grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), code_verifier: tx.verifier, scope: SCOPE });
      lastError = '';
      persist(fromTokens(j, { method: 'entra', tenant: tx.tenant, clientId: tx.clientId, keep: tx.keep }));
    } catch (e) {
      lastError = /AADSTS9002326|Cross-origin/i.test(e.message) ? 'The app registration lists this redirect URI as Web, not Single-page application. Add it under the SPA platform.' : e.message;
      emit();
    }
    return true;
  }

  function useToken(raw, keep) {
    const t = String(raw || '').trim().replace(/^Bearer\s+/i, '');
    const c = claims(t);
    if (!c) throw new Error("That doesn't look like an access token (a long string of three dot-separated parts).");
    if (!/management\.(azure\.com|core\.windows\.net)/.test(String(c.aud))) throw new Error('This token is for a different API. Request it for https://management.azure.com.');
    if (c.exp * 1000 < Date.now() + 60000) throw new Error('This token has expired. Request a fresh one.');
    lastError = '';
    persist({ method: 'token', access: t, exp: c.exp * 1000, refresh: '', keep: !!keep, name: c.name || '', upn: c.upn || c.unique_name || c.appid || '', tid: c.tid || '', tenant: c.tid || '' });
  }

  function signOut() { lastError = ''; persist(null); }

  async function token() {
    if (!auth) throw new Error('Not connected.');
    if (auth.exp > Date.now() + 120000) return auth.access;
    if (auth.method === 'entra' && auth.refresh) {
      try {
        const j = await tokenCall(auth.tenant, { client_id: auth.clientId, grant_type: 'refresh_token', refresh_token: auth.refresh, scope: SCOPE });
        persist(fromTokens(j, auth)); return auth.access;
      } catch (e) { lastError = 'Your session ended. Sign in again.'; persist(null); throw new Error(lastError); }
    }
    lastError = 'The access token expired. Paste a fresh one or sign in.'; persist(null); throw new Error(lastError);
  }

  async function arm(path, opt = {}) {
    const go = async () => fetch(ARM + path, { method: opt.method || 'GET', headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
    let r;
    try { r = await go(); } catch (e) { throw new Error("Can't reach management.azure.com from this page."); }
    if (r.status === 401 && auth?.refresh) { auth.exp = 0; r = await go(); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || `Azure returned ${r.status} for ${path.split('?')[0]}`);
    return j;
  }
  async function all(path) { let out = [], next = path; while (next) { const j = await arm(next); out = out.concat(j.value || []); next = j.nextLink ? j.nextLink.replace(ARM, '') : ''; } return out; }

  const listSubs = () => all('/subscriptions?api-version=2022-12-01');
  const listTenants = () => all('/tenants?api-version=2022-12-01');

  // One read-only Resource Graph query across the chosen subscriptions.
  const TYPES = ['microsoft.network/virtualnetworks', 'microsoft.network/expressroutecircuits', 'microsoft.network/virtualnetworkgateways', 'microsoft.network/localnetworkgateways', 'microsoft.network/azurefirewalls', 'microsoft.network/bastionhosts', 'microsoft.network/ddosprotectionplans', 'microsoft.network/virtualhubs', 'microsoft.network/privatednszones', 'microsoft.compute/virtualmachines', 'microsoft.storage/storageaccounts', 'microsoft.recoveryservices/vaults', 'microsoft.keyvault/vaults', 'microsoft.operationalinsights/workspaces'];
  const QUERY = `resources
| where type in~ (${TYPES.map(t => `'${t}'`).join(', ')})
| extend addr = properties.addressSpace.addressPrefixes, er = properties.serviceProviderProperties, gwType = tostring(properties.gatewayType), gwSku = tostring(properties.sku.name), fwTier = tostring(properties.sku.tier), vmSize = tostring(properties.hardwareProfile.vmSize), osType = tostring(properties.storageProfile.osDisk.osType), lngIp = tostring(properties.gatewayIpAddress), lngAddr = properties.localNetworkAddressSpace.addressPrefixes, asn = properties.bgpSettings.asn
| project name, type = tolower(type), location, resourceGroup, subscriptionId, skuName = tostring(sku.name), skuTier = tostring(sku.tier), kind, zones, addr, er, gwType, gwSku, fwTier, vmSize, osType, lngIp, lngAddr, asn`;

  async function discover(subIds, log = () => {}) {
    const rows = []; let skip = '';
    log(`Querying Azure Resource Graph across ${subIds.length} subscription${subIds.length === 1 ? '' : 's'} (read-only)`);
    for (let page = 0; page < 20; page++) {
      const j = await arm('/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01', { method: 'POST', body: { subscriptions: subIds, query: QUERY, options: Object.assign({ $top: 1000, resultFormat: 'objectArray' }, skip ? { $skipToken: skip } : {}) } });
      rows.push(...(j.data || [])); skip = j.$skipToken || '';
      if (!skip) break;
      log(`Read ${rows.length} resources, fetching the next page`);
    }
    log(`Read ${rows.length} matching resources`);
    return rows;
  }

  // Read-only Cost Management query: month-to-date actual cost by service for each subscription.
  async function costQuery(subIds, log = () => {}) {
    const body = col => ({ type: 'ActualCost', timeframe: 'MonthToDate', dataset: { granularity: 'None', aggregation: { totalCost: { name: col, function: 'Sum' } }, grouping: [{ type: 'Dimension', name: 'ServiceName' }] } });
    const out = { at: Date.now(), currency: 'USD', svc: {}, subs: {}, errors: {} };
    for (const id of subIds) {
      const path = `/subscriptions/${id}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`;
      try {
        let j;
        try { j = await arm(path, { method: 'POST', body: body('Cost') }); }
        catch (e) { if (!/PreTaxCost|aggregation|column/i.test(e.message)) throw e; j = await arm(path, { method: 'POST', body: body('PreTaxCost') }); }
        const cols = (j.properties?.columns || []).map(c => c.name), rows = j.properties?.rows || [];
        const ci = cols.findIndex(c => /cost/i.test(c)), si = cols.indexOf('ServiceName'), ki = cols.indexOf('Currency');
        let t = 0;
        for (const r of rows) { const v = Number(r[ci]) || 0; t += v; out.svc[r[si] || 'Other'] = (out.svc[r[si] || 'Other'] || 0) + v; if (ki >= 0 && r[ki]) out.currency = r[ki]; }
        out.subs[id] = t;
        log(`Cost Management: ${rows.length} services billed this month in ${id.slice(0, 8)}...`);
      } catch (e) { out.errors[id] = e.message; log(`Cost Management unavailable for ${id.slice(0, 8)}...: ${e.message}`); }
    }
    const d = new Date(), day = d.getDate() - 1 + d.getHours() / 24, dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    out.scale = dim / Math.max(day, 1);
    out.total = Object.values(out.subs).reduce((a, b) => a + b, 0);
    return out;
  }

  // Raw ARM call: never throws on an HTTP status, returns { status, json, location }. Used for deletes and polling.
  async function armRaw(path, opt = {}) {
    const go = async () => fetch(path.startsWith('http') ? path : ARM + path, { method: opt.method || 'GET', headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
    let r;
    try { r = await go(); } catch (e) { throw new Error("Can't reach management.azure.com from this page."); }
    if (r.status === 401 && auth?.refresh) { auth.exp = 0; r = await go(); }
    const json = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, json, location: r.headers.get('Location') || r.headers.get('Azure-AsyncOperation') || '', error: r.ok ? '' : (json.error?.message || `Azure returned ${r.status}`) };
  }

  // Any read-only Resource Graph query across the given subscriptions.
  async function graph(subIds, query) {
    const rows = []; let skip = '';
    for (let page = 0; page < 20; page++) {
      const j = await arm('/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01', { method: 'POST', body: { subscriptions: subIds, query, options: Object.assign({ $top: 1000, resultFormat: 'objectArray' }, skip ? { $skipToken: skip } : {}) } });
      rows.push(...(j.data || [])); skip = j.$skipToken || '';
      if (!skip) break;
    }
    return rows;
  }

  // Read-only: month-to-date cost per resource group in one subscription. Keys are lower-case group names.
  async function costByRg(subId) {
    const path = `/subscriptions/${subId}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`;
    const body = col => ({ type: 'ActualCost', timeframe: 'MonthToDate', dataset: { granularity: 'None', aggregation: { totalCost: { name: col, function: 'Sum' } }, grouping: [{ type: 'Dimension', name: 'ResourceGroupName' }] } });
    let j;
    try { j = await arm(path, { method: 'POST', body: body('Cost') }); }
    catch (e) { if (!/PreTaxCost|aggregation|column/i.test(e.message)) throw e; j = await arm(path, { method: 'POST', body: body('PreTaxCost') }); }
    const cols = (j.properties?.columns || []).map(c => c.name), rows = j.properties?.rows || [];
    const ci = cols.findIndex(c => /cost/i.test(c)), gi = cols.indexOf('ResourceGroupName'), ki = cols.indexOf('Currency');
    const out = { rg: {}, currency: 'USD' };
    for (const r of rows) { const k = String(r[gi] || '').toLowerCase(); out.rg[k] = (out.rg[k] || 0) + (Number(r[ci]) || 0); if (ki >= 0 && r[ki]) out.currency = r[ki]; }
    return out;
  }

  window.AZ = {
    get cfg() { return cfg; }, get state() { return auth; }, get error() { return lastError; },
    setError(m) { lastError = m; emit(); },
    on(f) { subs.add(f); return () => subs.delete(f); },
    canSignIn, redirectUri, signIn, handleRedirect, useToken, signOut, token, arm, listSubs, listTenants, discover, costQuery, armRaw, graph, costByRg, TYPES,
  };
}
