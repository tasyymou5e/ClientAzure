// Home: connect to Azure, read what already exists (read-only), fill the wizards from it,
// and explain what each wizard does. Works without a connection: the wizards keep their sample answers.
{
  const U = window.U;
  let tab = 'entra', busy = '', pending = null, loadingSubs = false, flash = '';
  const LOG_MAX = 60;

  const A = () => window.APP, Z = () => window.AZ;
  const C = () => window.COST;
  const W = id => A().WZ.find(w => w.id === id);
  const label = (w, k) => (A().fieldsOf(w).find(f => f.id === k) || {}).label || k;
  const store = () => A().S.az || (A().S.az = { subs: [], use: {}, log: [], changes: {} });
  function log(msg) {
    const s = store(); s.log = [{ t: Date.now(), m: msg }, ...(s.log || [])].slice(0, LOG_MAX); A().save();
    const el = document.getElementById('azlog'); if (el) el.innerHTML = logHtml();
  }
  const logHtml = () => (A().S.az?.log || []).map(l => `<li><time>${new Date(l.t).toLocaleTimeString()}</time> ${U.esc(l.m)}</li>`).join('') || '<li class="empty">Nothing read yet.</li>';
  const mins = ms => { const m = Math.round(ms / 60000); return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`; };

  // ---------- Discovery to wizard answers ----------
  const SLUG = (s, re, n) => { let v = String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+/g, '-').slice(0, n).replace(/-+$/, ''); return re.test(v) ? v : ''; };
  const pfx = r => { const a = r.addr || r.lngAddr; return Array.isArray(a) ? a : []; };
  const bits = c => Number(String(c).split('/')[1]);

  function plan(inv, ctx) {
    const P = {}, notes = [];
    const set = (wz, k, v) => { (P[wz] = P[wz] || {})[k] = v; };
    const by = t => inv.filter(r => r.type === t);
    const vnets = by('microsoft.network/virtualnetworks'), vms = by('microsoft.compute/virtualmachines');
    const circuits = by('microsoft.network/expressroutecircuits'), gws = by('microsoft.network/virtualnetworkgateways');
    const lngs = by('microsoft.network/localnetworkgateways'), fws = by('microsoft.network/azurefirewalls'), hubs = by('microsoft.network/virtualhubs');
    const lz = W('landing-zone'), regs = A().optionValues(lz, 'region') || [];

    // Subscriptions and tenant
    const read = ctx.subs.filter(s => ctx.use[s.subscriptionId] !== 'skip');
    const role = r => read.find(s => ctx.use[s.subscriptionId] === r);
    set('iac-pipeline', 'tenant', ctx.tid);
    if (ctx.domain) set('security', 'tenantDomain', ctx.domain);
    if (read.length) set('security', 'subs', read.map(s => s.subscriptionId).join('\n'));
    if (role('security')) set('security', 'secSub', role('security').subscriptionId);
    if (role('platform')) set('landing-zone', 'sub', role('platform').subscriptionId);
    const iac = A().ans(W('iac-pipeline'));
    const envs = (iac.envs || []).map(e => { const s = role('env:' + e.name); return s ? Object.assign({}, e, { sub: s.subscriptionId }) : e; });
    if (envs.some((e, i) => e.sub !== iac.envs[i].sub)) set('iac-pipeline', 'envs', envs);
    if (ctx.tenantName && !/default directory/i.test(ctx.tenantName)) { set('landing-zone', 'org', ctx.tenantName); set('epic', 'org', ctx.tenantName); }

    // Regions, by where networks and VMs already live
    const cnt = {};
    for (const r of [...vnets, ...vms]) { const l = String(r.location || '').toLowerCase(); if (regs.includes(l)) cnt[l] = (cnt[l] || 0) + 1; }
    const ranked = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
    if (ranked[0]) {
      notes.push(`Most resources are in ${ranked[0]}${ranked[1] ? `, then ${ranked[1]}` : ''}`);
      for (const [wz, a, b] of [['landing-zone', 'region', 'region2'], ['resilience', 'primary', 'secondary'], ['epic', 'primary', 'secondary'], ['security', 'region', null]]) {
        set(wz, a, ranked[0]); if (b && ranked[1]) set(wz, b, ranked[1]);
      }
      set('security', 'regions', ranked.slice(0, 4));
    }

    // Network: hub, spokes, topology, firewall
    const hubVnet = vnets.find(v => /hub|connectivity|transit|core-net/i.test(v.name) && pfx(v)[0] && bits(pfx(v)[0]) <= 23);
    if (hubVnet) { set('landing-zone', 'hubCidr', pfx(hubVnet)[0]); notes.push(`Treating ${hubVnet.name} (${pfx(hubVnet)[0]}) as the hub`); }
    const names = new Set(), spokes = [];
    for (const v of vnets) {
      if (v === hubVnet || spokes.length >= 10) continue;
      const cidr = pfx(v)[0]; if (!cidr || bits(cidr) > 26) continue;
      let n = SLUG(v.name.replace(/^(vnet|vn)-|-(vnet|vn)$/i, ''), /^[a-z][a-z0-9-]{1,14}$/, 15) || `spoke${spokes.length + 1}`;
      for (let i = 2, base = n.slice(0, 13); names.has(n); i++) n = base + i;
      names.add(n); spokes.push({ name: n, cidr, purpose: `existing: ${v.name} (${v.resourceGroup})` });
    }
    if (spokes.length) {
      set('landing-zone', 'spokes', spokes);
      const cur = A().ans(lz).vms || [], ok = new Set(spokes.map(s => s.name));
      const vmRows = cur.map(r => ok.has(r.spoke) ? r : Object.assign({}, r, { spoke: spokes[0].name }));
      if (JSON.stringify(vmRows) !== JSON.stringify(cur)) set('landing-zone', 'vms', vmRows);
    }
    if (hubs.length) set('landing-zone', 'topology', 'vwan');
    const fwTier = fws.map(f => f.fwTier).find(t => t === 'Premium' || t === 'Standard');
    if (fwTier) set('landing-zone', 'fwSku', fwTier);

    // Hybrid connectivity
    const vpnGw = gws.filter(g => /vpn/i.test(g.gwType)), erGw = gws.filter(g => /expressroute/i.test(g.gwType));
    const hasEr = circuits.length > 0 || erGw.length > 0, hasVpn = vpnGw.length > 0 || lngs.length > 0;
    if (hasEr || hasVpn) set('landing-zone', 'hybrid', hasEr && hasVpn ? 'both' : hasEr ? 'er' : 'vpn');
    const c = circuits[0];
    if (c) {
      const sp = c.er || {};
      if (sp.peeringLocation) set('landing-zone', 'erLocation', sp.peeringLocation);
      if (sp.serviceProviderName) set('landing-zone', 'erProvider', sp.serviceProviderName);
      const bw = String(sp.bandwidthInMbps || ''); if ((A().optionValues(lz, 'erBw') || []).includes(bw)) set('landing-zone', 'erBw', bw);
      if (c.skuTier === 'Premium' || c.skuTier === 'Standard') set('landing-zone', 'erTier', c.skuTier);
      notes.push(`ExpressRoute circuit ${c.name}: ${sp.serviceProviderName || 'provider unknown'}, ${sp.peeringLocation || ''} ${bw ? bw + ' Mbps' : ''}`.trim());
    }
    const l = lngs[0];
    if (l) {
      if (l.lngIp && U.isIp(l.lngIp) === '') set('landing-zone', 'vpnPeer', l.lngIp);
      if (pfx(l).length) set('landing-zone', 'onprem', pfx(l).join(', '));
      const asn = Number(l.asn); if (asn >= 1 && ![65515, 65517, 65518, 65519, 65520].includes(asn)) set('landing-zone', 'peerAsn', asn);
    }

    // Workloads for backup and DR, from existing VMs
    if (vms.length) {
      const seen = new Set(), wl = [];
      for (const v of vms.slice(0, 15)) {
        const name = SLUG(v.name, /^[a-z][a-z0-9-]{1,30}$/, 31); if (!name || seen.has(name)) continue; seen.add(name);
        const iris = /iris|cache|odb/i.test(v.name), sql = /sql|clarity|caboodle/i.test(v.name);
        wl.push(iris ? { name, tier: '0', kind: 'iris', rpo: 1, rto: 2, strat: 'native' }
          : sql ? { name, tier: '2', kind: 'sqlvm', rpo: 60, rto: 12, strat: 'native' }
          : { name, tier: '2', kind: 'vm', rpo: 60, rto: 8, strat: 'asr' });
      }
      if (wl.length) { set('resilience', 'wl', wl); notes.push(`${wl.length} VMs added as workloads with Tier 2 targets; review tiers, RPO and RTO`); }
    }
    return { P, notes };
  }

  const show = v => {
    if (Array.isArray(v)) {
      const row = r => r.name + (r.sub ? ` = ${r.sub.slice(0, 8)}...` : r.spoke ? ` in ${r.spoke}` : r.cidr ? ` ${r.cidr}` : '');
      if (v.length && typeof v[0] === 'object') return `${v.length} row${v.length === 1 ? '' : 's'}: ${v.filter(r => r.name).slice(0, 6).map(row).join(', ')}${v.length > 6 ? ', ...' : ''}`;
      return v.join(', ');
    }
    return String(v).replace(/\n/g, ', ');
  };
  function diff(P) {
    const out = [];
    for (const id in P) {
      const w = W(id); if (!w) continue; const a = A().ans(w);
      for (const k in P[id]) if (JSON.stringify(a[k]) !== JSON.stringify(P[id][k])) out.push({ wiz: id, wname: w.name, key: k, label: label(w, k), from: show(a[k]), to: show(P[id][k]), val: P[id][k] });
    }
    return out;
  }

  // ---------- Actions ----------
  async function loadSubs() {
    if (loadingSubs) return; loadingSubs = true;
    const s = store(), st = Z().state;
    try {
      log('Reading tenant details and the subscriptions you can see');
      const [tenants, subs] = await Promise.all([Z().listTenants().catch(() => []), Z().listSubs()]);
      const t = tenants.find(x => x.tenantId === st.tid) || tenants[0] || {};
      Object.assign(s, { tid: st.tid || t.tenantId || '', tenantName: t.displayName || '', domain: t.defaultDomain || (t.domains || [])[0] || '', subs: subs.map(x => ({ subscriptionId: x.subscriptionId, displayName: x.displayName, state: x.state })) });
      s.use = s.use || {};
      for (const x of s.subs) if (!(x.subscriptionId in s.use)) s.use[x.subscriptionId] = x.state === 'Enabled' ? '' : 'skip';
      log(`Found ${subs.length} subscription${subs.length === 1 ? '' : 's'} in ${s.tenantName || s.tid}`);
    } catch (e) { log('Could not list subscriptions: ' + e.message); flash = e.message; }
    loadingSubs = false; A().save(); render();
  }
  async function discover() {
    const s = store(), ids = s.subs.filter(x => s.use[x.subscriptionId] !== 'skip').map(x => x.subscriptionId);
    if (!ids.length) { flash = 'Pick at least one subscription to read.'; render(); return; }
    busy = 'Reading Azure'; pending = null; render();
    try {
      const inv = await Z().discover(ids, log);
      const counts = {}; for (const r of inv) counts[r.type] = (counts[r.type] || 0) + 1;
      s.counts = counts; s.read = Date.now();
      const { P, notes } = plan(inv, { tid: s.tid, tenantName: s.tenantName, domain: s.domain, subs: s.subs, use: s.use });
      notes.forEach(log);
      pending = diff(P);
      log(inv.length ? `${pending.length} answer${pending.length === 1 ? '' : 's'} can be filled from what was found` : 'No matching resources found; the wizards keep their sample answers, which you can edit');
    } catch (e) { log('Discovery stopped: ' + e.message); flash = e.message; }
    busy = ''; A().save(); render();
  }
  // Running cost from Cost Management, for the subscriptions the user chose to read.
  async function queryCost() {
    const s = store(), ids = s.subs.filter(x => s.use[x.subscriptionId] !== 'skip' && x.state !== 'Disabled').map(x => x.subscriptionId);
    if (!ids.length) { flash = 'Pick at least one enabled subscription first.'; render(); return; }
    busy = 'Querying cost'; render();
    try {
      log(`Querying Azure Cost Management for month-to-date cost in ${ids.length} subscription${ids.length === 1 ? '' : 's'} (read-only)`);
      s.cost = await Z().costQuery(ids, log);
      log(`Running cost: ${C().money(s.cost.total, s.cost.currency)} month to date, about ${C().money(s.cost.total * s.cost.scale, s.cost.currency)} a month`);
    } catch (e) { log('Cost query stopped: ' + e.message); flash = e.message; }
    busy = ''; A().save(); render();
  }
  function costCard() {
    const st = Z().state, c = A().S.az?.cost, subs = A().S.az?.subs || [];
    const est = A().WZ.map(w => ({ w, e: C().estimate(w, A().ans(w)) })), tot = est.reduce((t, x) => t + x.e.monthly, 0);
    const name = id => (subs.find(x => x.subscriptionId === id) || {}).displayName || id;
    const top = c ? Object.entries(c.svc).sort((a, b) => b[1] - a[1]).slice(0, 10) : [];
    return `<section class="card costc"><div class="ctop"><h2>Cost</h2>${busy === 'Querying cost' ? '<span class="pill">Querying...</span>' : ''}</div>
      <p>What you run today, from Azure Cost Management, next to what the wizards would add at list price. Each wizard shows the cost of every step and a total when you finish it.</p>
      <div class="cgrid"><div><h3>Running now</h3>${c ? `<p class="big">${C().money(c.total * c.scale, c.currency)}<small>/month at this rate</small></p>
        <p class="fine">${C().money(c.total, c.currency)} month to date, read ${new Date(c.at).toLocaleString()}</p>
        <div class="tbl"><table><tbody>${Object.entries(c.subs).map(([id, v]) => `<tr><td>${U.esc(name(id))}</td><td class="n">${C().money(v, c.currency)}</td></tr>`).join('')}${Object.entries(c.errors || {}).map(([id, m]) => `<tr><td>${U.esc(name(id))}</td><td class="n err" title="${U.esc(m)}">Not available</td></tr>`).join('')}</tbody></table></div>
        ${top.length ? `<h3>Top services this month</h3><div class="tbl"><table><tbody>${top.map(([k, v]) => `<tr><td>${U.esc(k)}</td><td class="n">${C().money(v, c.currency)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hmsg">Nothing billed yet this month.</p>'}`
        : `<p class="hmsg">${st ? 'Not queried yet.' : 'Connect above to read what you already pay.'}</p>`}
        <div class="row"><button type="button" class="btn${st ? ' primary' : ''}" data-act="cost"${!st || busy || !subs.length ? ' disabled' : ''}>${c ? 'Refresh running cost' : 'Query running cost'}</button></div></div>
      <div><h3>Wizards at completion</h3><p class="big">${C().usd(tot)}<small>/month list price</small></p>
        <div class="tbl"><table><tbody>${est.map(({ w, e }) => { const r = C().running(e.svcs); return `<tr><td><a href="#${w.id}">${U.esc(w.name)}</a></td><td class="n">${C().usd(e.monthly)}${e.once ? `<small>+ ${C().usd(e.once)} once</small>` : ''}</td><td class="n mute">${r && e.svcs.length ? `${C().money(r.rate, r.cur)} running` : ''}</td></tr>`; }).join('')}</tbody></table></div>
        <p class="fine">USD pay-as-you-go estimates from the current answers; no reservations or Hybrid Benefit.</p></div></div></section>`;
  }

  function apply() {
    const s = store(), pick = new Set([...document.querySelectorAll('#home [data-chg]:checked')].map(i => i.dataset.chg));
    const chosen = (pending || []).filter((c, i) => pick.has(String(i)));
    s.changes = s.changes || {};
    for (const c of chosen) {
      const w = W(c.wiz); A().ans(w)[c.key] = JSON.parse(JSON.stringify(c.val));
      const list = (s.changes[c.wiz] = (s.changes[c.wiz] || []).filter(x => x.label !== c.label));
      A().S.done[c.wiz] = false; list.push({ label: c.label, to: c.to });
    }
    Object.assign(s, { at: Date.now(), tenant: s.tid });
    const nw = new Set(chosen.map(c => c.wiz)).size;
    log(`Applied ${chosen.length} answer${chosen.length === 1 ? '' : 's'} to ${nw} wizard${nw === 1 ? '' : 's'}`);
    pending = null; flash = chosen.length ? `Filled ${chosen.length} answer${chosen.length === 1 ? '' : 's'}. Open a wizard to review them; each one lists what came from Azure.` : '';
    A().save(); A().rail(); render();
  }

  // ---------- View ----------
  const setupCmd = () => `# Run once in PowerShell with the Azure CLI, signed in to your tenant (az login)
$app = az ad app create --display-name "Azure Build Wizards (local)" --sign-in-audience AzureADMyOrg | ConvertFrom-Json
'{"spa":{"redirectUris":["${Z().redirectUri()}"]}}' | Set-Content spa.json
az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/applications/$($app.id)" --headers "Content-Type=application/json" --body "@spa.json"
"Tenant ID: $(az account show --query tenantId -o tsv)"
"Client ID: $($app.appId)"

# Only if your tenant blocks user consent: pre-approve Azure Service Management (user_impersonation)
az ad app permission add --id $app.appId --api 797f4846-ba00-4fd7-ba43-dac1f8f63013 --api-permissions 41094075-9dad-400e-a0bd-54e686782033=Scope
az ad app permission admin-consent --id $app.appId`;
  const tokenCmd = 'az account get-access-token --resource https://management.azure.com --query accessToken -o tsv';
  const runCmd = 'python -m http.server 5178   # in the folder with index.html, then open http://localhost:5178';

  function connectCard() {
    const z = Z(), st = z.state, why = z.canSignIn();
    const err = z.error ? `<p class="hmsg bad" role="alert">${U.esc(z.error)}</p>` : '';
    if (st) {
      const left = st.exp - Date.now();
      const keep = st.method === 'entra' && st.refresh ? (st.keep ? `Kept signed in on this browser until ${new Date(st.refreshBy).toLocaleString()} (Microsoft's 24-hour limit for browser apps).` : 'Signed in for this tab only.') : 'Pasted token: not renewed; paste a new one when it expires.';
      return `<section class="card"><div class="ctop"><h2>Azure connection</h2><span class="pill ok">Connected</span></div>${err}
        <dl class="kv"><dt>Account</dt><dd>${U.esc(st.name || '')} ${st.upn ? `<span>${U.esc(st.upn)}</span>` : ''}</dd>
        <dt>Tenant</dt><dd>${U.esc(A().S.az?.tenantName || '')} <code>${U.esc(st.tid || st.tenant || '')}</code></dd>
        <dt>Access token</dt><dd>${left > 0 ? `valid for ${mins(left)}` : 'expired'}</dd><dt>Session</dt><dd>${keep}</dd></dl>
        <div class="row"><button type="button" class="btn" data-act="subs">Refresh subscriptions</button><button type="button" class="btn quiet" data-act="out">Sign out</button></div>
        <p class="fine">Read-only: this page only lists and reads resources. Nothing is created or changed in Azure. Tokens stay in this browser.</p></section>`;
    }
    const c = z.cfg;
    return `<section class="card"><div class="ctop"><h2>Connect to Azure</h2><span class="pill">Not connected</span></div>
      <p>Connect to read what already exists in your tenant and fill the wizards from it. Optional: every wizard also runs on its sample answers.</p>${err}
      <div class="tabs" role="tablist"><button type="button" role="tab" data-tab="entra" aria-selected="${tab === 'entra'}">Sign in with tenant ID</button><button type="button" role="tab" data-tab="token" aria-selected="${tab === 'token'}">Use an access token</button></div>
      ${tab === 'entra' ? `<div class="tabp">
        ${why ? `<p class="hmsg warn">${U.esc(why)}</p>` : ''}
        <div class="grid2"><label class="fld"><span class="flab">Tenant ID or domain</span><input id="azTenant" type="text" autocomplete="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000" value="${U.esc(c.tenant)}"></label>
        <label class="fld"><span class="flab">Application (client) ID</span><input id="azClient" type="text" autocomplete="off" spellcheck="false" placeholder="from your app registration" value="${U.esc(c.clientId)}"></label></div>
        <label class="chk"><input id="azKeep" type="checkbox"${c.keep ? ' checked' : ''}> Keep me signed in on this browser (up to 24 hours)</label>
        <div class="row"><button type="button" class="btn primary" data-act="signin"${why ? ' disabled' : ''}>Sign in with Microsoft</button></div>
        <details class="help"><summary>First time? Create the app registration</summary>
          <p>Sign-in uses the authorization code flow with PKCE, so there is no client secret. It needs an app registration in your tenant with this page's address as a <b>Single-page application</b> redirect URI. Your account needs Reader on the subscriptions you want to read.</p>
          <div class="snip"><pre>${U.esc(setupCmd())}</pre><button type="button" class="btn sm" data-copy="setup">Copy</button></div>
          <p>The page must be served over http, not opened as a file, and opened on its own rather than inside another site:</p>
          <div class="snip"><pre>${U.esc(runCmd)}</pre><button type="button" class="btn sm" data-copy="run">Copy</button></div></details>
      </div>` : `<div class="tabp">
        <p>No app registration needed. Get a token with the Azure CLI, then paste it. It lasts about an hour and is kept for this tab only.</p>
        <div class="snip"><pre>${U.esc(tokenCmd)}</pre><button type="button" class="btn sm" data-copy="token">Copy</button></div>
        <label class="fld"><span class="flab">Access token</span><textarea id="azTok" rows="3" spellcheck="false" autocomplete="off" placeholder="eyJ0eXAiOiJKV1Qi..."></textarea></label>
        <div class="row"><button type="button" class="btn primary" data-act="token">Connect</button></div></div>`}
    </section>`;
  }

  function discoverCard() {
    const st = Z().state, s = A().S.az;
    if (!st) {
      return `<section class="card muted"><h2>Read your environment</h2><p>Not connected, so the wizards use sample answers (Contoso Health, placeholder GUIDs and address ranges). Edit them by hand and run any wizard. Connect above at any time to fill them from Azure instead.</p>${s?.at ? `<p class="fine">Answers filled from tenant ${U.esc(s.tenantName || s.tenant || '')} on ${new Date(s.at).toLocaleString()} are still in the wizards.</p>` : ''}</section>`;
    }
    const subs = s?.subs || [], envNames = (A().ans(W('iac-pipeline')).envs || []).map(e => e.name).filter(Boolean);
    const roles = [['', 'Read'], ['skip', 'Skip'], ['platform', 'Read + Platform (landing zone)'], ['security', 'Read + Security'], ...envNames.map(n => ['env:' + n, `Read + ${n} pipeline env`])];
    const counts = s?.counts ? Object.entries(s.counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li><b>${n}</b> ${U.esc(t.split('/')[1])}</li>`).join('') : '';
    const pend = pending ? (pending.length ? `<div class="pend"><h3>Proposed answers</h3><p>Untick anything you don't want. Only these fields change; everything else keeps its current answer.</p>
        <div class="tbl"><table><thead><tr><th></th><th>Wizard</th><th>Answer</th><th>Now</th><th>From Azure</th></tr></thead><tbody>${pending.map((c, i) => `<tr><td><input type="checkbox" data-chg="${i}" checked aria-label="Apply ${U.esc(c.label)}"></td><td>${U.esc(c.wname)}</td><td>${U.esc(c.label)}</td><td class="from">${U.esc(c.from)}</td><td class="to">${U.esc(c.to)}</td></tr>`).join('')}</tbody></table></div>
        <div class="row"><button type="button" class="btn primary" data-act="apply">Apply to wizards</button><button type="button" class="btn quiet" data-act="discard">Discard</button></div></div>`
      : `<p class="hmsg">Nothing found changes the current answers. The wizards are ready to run as they are.</p>`) : '';
    return `<section class="card"><div class="ctop"><h2>Read your environment</h2>${busy ? `<span class="pill">${U.esc(busy)}...</span>` : ''}</div>
      <p>Choose which subscriptions to read and what each one is for. Discovery runs one read-only Azure Resource Graph query for networks, gateways, ExpressRoute, firewalls, VMs, storage, vaults and workspaces.</p>
      ${loadingSubs ? '<p class="hmsg">Loading subscriptions...</p>' : subs.length ? `<div class="tbl"><table><thead><tr><th>Subscription</th><th>ID</th><th>State</th><th>Use</th></tr></thead><tbody>${subs.map(x => `<tr><td>${U.esc(x.displayName)}</td><td><code>${U.esc(x.subscriptionId)}</code></td><td>${U.esc(x.state)}</td><td><select data-use="${U.esc(x.subscriptionId)}" aria-label="Use for ${U.esc(x.displayName)}">${roles.map(([v, t]) => `<option value="${U.esc(v)}"${(s.use[x.subscriptionId] || '') === v ? ' selected' : ''}>${U.esc(t)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`
        : '<p class="hmsg">No subscriptions visible to this account. You can still run every wizard on sample answers.</p>'}
      <div class="row"><button type="button" class="btn primary" data-act="read"${busy || !subs.length ? ' disabled' : ''}>Read Azure</button></div>
      ${counts ? `<p class="fine">Last read ${new Date(s.read).toLocaleString()}:</p><ul class="counts">${counts}</ul>` : ''}
      ${pend}
      <h3>Activity</h3><ul class="alog" id="azlog" aria-live="polite">${logHtml()}</ul></section>`;
  }

  function wizCards() {
    return `<section class="wgrid" aria-label="Wizards">${A().WZ.map(w => {
      const a = A().ans(w), n = w.steps.length, ok = w.steps.filter((_, i) => A().stepOk(w, i, a)).length;
      let files = []; try { files = w.files(a).filter(Boolean); } catch (e) { /* not generating yet */ }
      const filled = (A().S.az?.changes?.[w.id] || []).length;
      return `<article class="wcard"><h3><a href="#${w.id}">${U.esc(w.name)}</a></h3><p class="tag">${U.esc(w.tag)}</p><p>${w.blurb}</p>
        <p class="wmeta"><b>Steps:</b> ${w.steps.map(s => U.esc(s.title)).join(' &rarr; ')}</p>
        <p class="wmeta"><b>Writes ${files.length} files</b>, for example ${files.slice(0, 3).map(f => `<code>${U.esc(f.path.split('/').pop())}</code>`).join(', ')}</p>
        <p class="wmeta">${A().S.done[w.id] ? '<span class="pill ok">Complete</span>' : `${ok} of ${n} steps valid`}${filled ? ` &middot; ${filled} answers from Azure` : ' &middot; sample answers'}</p>
        <p class="wmeta"><b>Cost at completion:</b> ${C().usd(C().estimate(w, a).monthly)}/month</p>
        <a class="btn sm" href="#${w.id}">Open wizard</a></article>`;
    }).join('')}</section>`;
  }

  let root = null;
  function render(el) {
    if (el) root = el; if (!root || root.hidden) return;
    const st = Z().state, s = A().S.az;
    if (st && (!s || !s.subs?.length || s.tid !== st.tid) && !loadingSubs && !busy) setTimeout(loadSubs, 0);
    root.innerHTML = `<div class="hwrap"><div class="hhead"><h1>Azure build wizards</h1>
      <p>Six wizards turn your answers into Terraform, Bicep, pipelines, policies and runbooks for a HIPAA healthcare estate on Azure. Connect to fill them from what already exists, or skip it and run them on sample answers. Nothing here deploys anything.</p></div>
      ${flash ? `<p class="hmsg ok" role="status">${U.esc(flash)}</p>` : ''}
      <div class="hcols">${connectCard()}${discoverCard()}</div>${costCard()}
      <h2 class="hsec">What each wizard does</h2>${wizCards()}</div>`;
    flash = '';
    if (!root.dataset.bound) { root.dataset.bound = '1'; root.addEventListener('click', onClick); root.addEventListener('change', onChange); }
  }

  async function onClick(e) {
    const t = e.target.closest('[data-act],[data-tab],[data-copy]'); if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; render(); return; }
    if (t.dataset.copy) {
      const txt = { setup: setupCmd(), token: tokenCmd, run: runCmd }[t.dataset.copy];
      try { await navigator.clipboard.writeText(txt); t.textContent = 'Copied'; } catch (err) { t.textContent = 'Select and copy'; }
      setTimeout(() => { t.textContent = 'Copy'; }, 1600); return;
    }
    const act = t.dataset.act;
    try {
      if (act === 'signin') { t.disabled = true; t.textContent = 'Opening Microsoft sign-in...'; await Z().signIn(root.querySelector('#azTenant').value, root.querySelector('#azClient').value, root.querySelector('#azKeep').checked); }
      else if (act === 'token') { Z().useToken(root.querySelector('#azTok').value, false); log('Connected with a pasted access token'); }
      else if (act === 'out') { Z().signOut(); log('Signed out; tokens removed from this browser'); }
      else if (act === 'subs') loadSubs();
      else if (act === 'read') discover();
      else if (act === 'apply') apply();
      else if (act === 'cost') queryCost();
      else if (act === 'discard') { pending = null; log('Discarded the proposed answers'); render(); }
    } catch (err) { Z().setError(err.message); render(); }
  }
  function onChange(e) {
    const u = e.target.dataset.use; if (u == null) return;
    store().use[u] = e.target.value; A().save();
  }

  window.HOME = { render, plan, diff };
  // Finish a sign-in redirect as soon as the page loads.
  window.AZ?.handleRedirect().then(h => { if (h && window.AZ.state) log(`Signed in as ${window.AZ.state.upn || window.AZ.state.name}`); });
}
