// Clean up tab: what each wizard puts in Azure, a read-only scan for it, an uninstall script,
// and removal from this page after the user ticks items and types a confirmation.
window.CLEANUP = (() => {
  const U = window.U, A = () => window.APP, Z = () => window.AZ, C = () => window.COST;
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SAMPLE = /^([0-9a-f])\1{7}-\1{4}-\1{4}-\1{4}-\1{12}$/i;
  const real = s => GUID.test(String(s || '').trim()) && !SAMPLE.test(String(s).trim());
  const kq = s => `'${String(s).toLowerCase().replace(/'/g, "\\'")}'`;
  const V = { rg: '2021-04-01', lock: '2020-05-01', pol: '2023-04-01', sec: '2024-01-01', diag: '2021-05-01-preview', net: '2023-09-01' };
  const mgPath = mg => `/providers/Microsoft.Management/managementGroups/${encodeURIComponent(mg)}`;
  const rgPath = (sub, rg) => `/subscriptions/${sub}/resourcegroups/${encodeURIComponent(rg)}`;

  // ---------- what each wizard creates ----------
  // rgs: resource groups (deleting one removes everything in it). sets: settings outside any group,
  // each with a probe (is it there?) and an undo. manual: things this page can't remove.
  const PLAN = {
    'landing-zone': a => {
      const p = a.prefix, r = a.region, er = a.hybrid === 'both' || a.hybrid === 'er';
      return {
        rgs: [{ name: `rg-${p}-conn-${r}`, sub: a.sub, why: 'Hub network: firewall, gateways, Bastion, DNS resolver and zones, DDoS plan, ExpressRoute circuit' },
          ...(a.spokes || []).map(s => ({ name: `rg-${p}-${s.name}-${r}`, sub: a.sub, why: `Spoke ${s.name}: virtual network, VMs, disks, storage accounts, private endpoints` }))],
        sets: [],
        manual: [
          ...(er ? [`Ask ${a.erProvider || 'the ExpressRoute provider'} to deprovision the circuit before you remove the hub group. Azure bills a circuit until it is deleted, and it can't be deleted while the provider still has it provisioned.`] : []),
          ...(a.hybrid !== 'none' ? ['Remove the VPN tunnel and BGP peers for Azure on the on-premises devices.'] : []),
          'Peerings to these networks from networks in other groups show as Disconnected afterwards; delete them there.',
        ],
      };
    },
    'iac-pipeline': a => {
      const envs = (a.envs || []).filter(e => e.name), stateSub = envs[envs.length - 1]?.sub;
      const rgs = a.tool === 'terraform'
        ? [{ name: a.stateRg, sub: stateSub, why: `Terraform state (${a.stateSa}). Keep it until every other wizard is destroyed: it is the record Terraform uses to remove the rest.`, def: false }]
        : envs.map(e => ({ name: `rg-platform-${e.name}-${a.location}`, sub: e.sub, why: `Bicep platform group for ${e.name}` }));
      return {
        rgs, sets: [],
        manual: [
          `Delete the pipeline identities and their federated credentials in Entra ID (one per environment: ${envs.map(e => e.name).join(', ') || 'none'}).`,
          `Remove the environments, secrets and variables from ${a.platform === 'ado' ? 'Azure DevOps' : 'GitHub'} (${a.repo}).`,
        ],
      };
    },
    security: a => {
      const p = a.prefix, mg = a.mgId, subs = U.splitList(a.subs).filter(real), plans = a.defender || [];
      const sets = [];
      if (mg) {
        for (const [n, label] of [['hipaa-hitrust', 'HITRUST/HIPAA'], ['allowed-locations', 'Allowed locations'], ['deny-storage-insecure', 'Storage: deny insecure'], ['audit-kv-private-link', 'Key vaults use private link']]) {
          const path = `${mgPath(mg)}/providers/Microsoft.Authorization/policyAssignments/${n}?api-version=${V.pol}`;
          sets.push({ id: 'pa-' + n, label: `Policy assignment "${label}"`, where: `Management group ${mg}`, order: 1,
            probe: async () => ok(await Z().armRaw(path)), undo: () => Z().armRaw(path, { method: 'DELETE' }),
            cmd: `az policy assignment delete --name ${n} --scope ${mgPath(mg)}` });
        }
        const dp = `${mgPath(mg)}/providers/Microsoft.Authorization/policyDefinitions/${p}-deny-storage-insecure?api-version=${V.pol}`;
        sets.push({ id: 'pd', label: `Custom policy definition ${p}-deny-storage-insecure`, where: `Management group ${mg}`, order: 2,
          probe: async () => ok(await Z().armRaw(dp)), undo: () => Z().armRaw(dp, { method: 'DELETE' }),
          cmd: `az policy definition delete --name ${p}-deny-storage-insecure --management-group ${mg}` });
      }
      for (const s of subs) {
        const lp = `/subscriptions/${s}/providers/Microsoft.Security/pricings?api-version=${V.sec}`;
        let on = [];
        sets.push({ id: 'def-' + s, label: 'Defender for Cloud plans back to Free', where: s, sub: s, order: 3, bills: true,
          probe: async () => { const r = await Z().armRaw(lp); on = (r.json.value || []).filter(x => plans.includes(x.name) && x.properties?.pricingTier === 'Standard').map(x => x.name); return { found: on.length > 0, detail: on.length ? `${on.length} paid plan${on.length === 1 ? '' : 's'} on: ${on.join(', ')}` : 'All chosen plans are already Free' }; },
          undo: async () => { for (const n of on) { const r = await Z().armRaw(`/subscriptions/${s}/providers/Microsoft.Security/pricings/${n}?api-version=${V.sec}`, { method: 'PUT', body: { properties: { pricingTier: 'Free' } } }); if (!r.ok) return r; } return { ok: true, status: 200 }; },
          cmd: plans.map(n => `az security pricing create --name ${n} --tier free --subscription ${s}`).join('\n') });
        const dg = `/subscriptions/${s}/providers/Microsoft.Insights/diagnosticSettings/activity-to-security?api-version=${V.diag}`;
        sets.push({ id: 'diag-' + s, label: 'Activity log export "activity-to-security"', where: s, sub: s, order: 3,
          probe: async () => ok(await Z().armRaw(dg)), undo: () => Z().armRaw(dg, { method: 'DELETE' }),
          cmd: `az monitor diagnostic-settings subscription delete --name activity-to-security --subscription ${s} --yes` });
      }
      return {
        rgs: [{ name: `rg-${p}-security-${a.region}`, sub: a.secSub, why: 'Log Analytics workspace, Sentinel, Key Vault and disk encryption set, audit storage, action group and alerts' }],
        sets, flowLogs: a.flowLogs !== false,
        manual: [
          'Delete the Conditional Access policies and the grp-break-glass group in Entra ID. This app signs in to Azure Resource Manager only, not Microsoft Graph, so it can\'t remove them.',
          'Turn off the PIM role settings and eligible assignments that were set up for admins.',
          `Key Vault kv-${p}-cmk-${a.region} stays soft-deleted for its retention period and keeps the name. Purge it afterwards if purge protection allows.`,
          ...(a.immutable ? ['Audit storage with a locked immutability policy can\'t be deleted until retention ends; removing the security group will fail on it until then.'] : []),
        ],
      };
    },
    resilience: a => {
      const p = a.prefix;
      return {
        rgs: [{ name: `rg-${p}-bcdr-${a.primary}`, why: 'Recovery Services vault, backup policies, Site Recovery cache storage' },
          { name: `rg-${p}-bcdr-${a.secondary}`, why: 'Recovery-region vault, Site Recovery target networks and replica disks' },
          { name: `rg-${p}-recovered-${a.secondary}`, why: 'VMs restored during DR tests' }],
        sets: [],
        manual: [
          'Stop protection and delete backup data for every protected item, and disable replication for Site Recovery items. Azure won\'t delete a vault that still holds items.',
          `Deleted backup data stays soft-deleted for ${a.softDelete || 14} days. Turn soft delete off first if the vault must go now${a.immutable === 'Locked' ? '; that isn\'t possible while vault immutability is locked' : ''}.`,
        ],
      };
    },
    epic: a => {
      const p = a.prefix;
      return {
        rgs: [{ name: `rg-${p}-epic-odb-${a.primary}`, why: 'ODB servers, NetApp Files account, capacity pools and volumes, proximity placement' },
          { name: `rg-${p}-epic-avd-${a.primary}`, why: 'Session hosts, host pool and scaling plan' }],
        sets: [],
        manual: [
          'Delete NetApp Files snapshots and backups first; the NetApp account can\'t be removed while they exist.',
          'Remove the machine catalogs and connectors for these session hosts in your VDI control plane.',
          'Point Epic interfaces and Interconnect endpoints away from these servers before removing them.',
        ],
      };
    },
    handoff: () => ({ rgs: [], sets: [], manual: [] }),
  };
  const ok = r => r.status === 200 ? { found: true, detail: '' } : r.status === 404 ? { found: false, detail: '' }
    : { found: false, unknown: true, detail: r.status === 403 || r.status === 401 ? "Your account can't read this scope, or it doesn't exist. Check it in the portal." : `Couldn't check: ${String(r.error || r.status).slice(0, 140)}` };
  const plan = (w, a) => { try { return Object.assign({ rgs: [], sets: [], manual: [] }, (PLAN[w.id] || PLAN.handoff)(a)); } catch (e) { return { rgs: [], sets: [], manual: [], err: e.message }; } };
  const prefixOf = w => A().ans(w).prefix || A().ans(A().WZ.find(x => x.id === 'landing-zone')).prefix || '';

  // ---------- state ----------
  const R = {};
  const st = id => (R[id] = R[id] || { items: null, at: 0, busy: '', log: [], confirm: '', msg: '', bad: false });
  const log = (s, m) => { s.log.unshift({ t: Date.now(), m }); s.log.length = Math.min(s.log.length, 60); };
  const readable = () => { const az = A().S.az; return az ? az.subs.filter(x => az.use?.[x.subscriptionId] !== 'skip' && x.state !== 'Disabled').map(x => x.subscriptionId) : []; };
  const subName = id => A().S.az?.subs?.find(x => x.subscriptionId === id)?.displayName || (id ? id.slice(0, 8) + '...' : 'current subscription');
  const scale = () => { const d = new Date(), day = d.getDate() - 1 + d.getHours() / 24, dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return dim / Math.max(day, 1); };
  const money = (v, cur) => C() ? C().money(v, cur) : '$' + Math.round(v);

  // ---------- read Azure (read-only) ----------
  async function scan(w) {
    const s = st(w.id), a = A().ans(w), pl = plan(w, a), subs = readable();
    s.busy = 'scan'; s.msg = ''; s.bad = false; render(w);
    try {
      if (!Z()?.state) throw new Error('Connect to Azure on Home first.');
      if (!subs.length) throw new Error('Read Azure on Home first, and leave at least one subscription not skipped.');
      log(s, `Searching ${subs.length} subscription${subs.length === 1 ? '' : 's'} for what this wizard creates (read-only)`);
      const items = [], names = pl.rgs.map(r => r.name.toLowerCase()), p = prefixOf(w);
      const known = new Set(A().WZ.flatMap(x => plan(x, A().ans(x)).rgs.map(r => r.name.toLowerCase())));
      const where = [names.length ? `tolower(name) in (${names.map(kq).join(', ')})` : '', p ? `tolower(name) startswith ${kq(`rg-${p}-`)}` : ''].filter(Boolean).join(' or ');
      const groups = where ? await Z().graph(subs, `resourcecontainers | where type == 'microsoft.resources/subscriptions/resourcegroups' | where ${where} | project name, subscriptionId, location, id`) : [];
      const mine = groups.filter(g => names.includes(g.name.toLowerCase()));
      const others = w.id === 'handoff' ? [] : groups.filter(g => !known.has(g.name.toLowerCase()));
      const look = [...mine, ...others];
      let res = [], prot = [];
      if (look.length) {
        const ln = look.map(g => kq(g.name)).join(', ');
        res = await Z().graph(subs, `resources | where tolower(resourceGroup) in (${ln}) | project name, type = tolower(type), rg = tolower(resourceGroup), subscriptionId, er = tostring(properties.serviceProviderProvisioningState)`);
        try { prot = await Z().graph(subs, `recoveryservicesresources | where type in~ ('microsoft.recoveryservices/vaults/backupfabrics/protectioncontainers/protecteditems', 'microsoft.recoveryservices/vaults/replicationfabrics/replicationprotectioncontainers/replicationprotecteditems') | where tolower(resourceGroup) in (${ln}) | summarize n = count() by rg = tolower(resourceGroup), subscriptionId`); } catch (e) { /* not every tenant exposes this table */ }
      }
      const costs = {};
      for (const sub of [...new Set(look.map(g => g.subscriptionId))]) {
        try { costs[sub] = await Z().costByRg(sub); } catch (e) { log(s, `Cost Management unavailable for ${subName(sub)}: ${e.message}`); }
      }
      const sc = scale();
      const grp = (g, why, def, other) => {
        const k = g.name.toLowerCase(), inside = res.filter(r => r.rg === k && r.subscriptionId === g.subscriptionId);
        const types = {}; for (const r of inside) { const t = r.type.split('/').pop(); types[t] = (types[t] || 0) + 1; }
        const block = [], warn = [];
        for (const r of inside) if (r.type === 'microsoft.network/expressroutecircuits' && /^provisioned$/i.test(r.er)) warn.push(`ExpressRoute circuit ${r.name} is still provisioned by the provider`);
        const pr = prot.filter(x => x.rg === k && x.subscriptionId === g.subscriptionId).reduce((t, x) => t + x.n, 0);
        if (pr) warn.push(`${pr} protected or replicated item${pr === 1 ? '' : 's'} in a vault`);
        const c = costs[g.subscriptionId], mtd = c ? c.rg[k] || 0 : null;
        return { key: `rg:${g.subscriptionId}:${k}`, kind: 'rg', label: g.name, why, sub: g.subscriptionId, where: `${subName(g.subscriptionId)} · ${g.location}`, found: true, other,
          count: inside.length, types, block, warn, mtd, rate: mtd == null ? null : mtd * sc, cur: c?.currency || 'USD', checked: def !== false && !other, status: '' };
      };
      for (const r of pl.rgs) {
        const hits = mine.filter(g => g.name.toLowerCase() === r.name.toLowerCase());
        if (!hits.length) items.push({ key: 'rg:' + r.name, kind: 'rg', label: r.name, why: r.why, found: false, where: real(r.sub) ? subName(r.sub) : 'any readable subscription', status: '' });
        for (const g of hits) items.push(grp(g, r.why, r.def, false));
      }
      for (const g of others) items.push(grp(g, `Has this wizard's prefix (rg-${p}-) but isn't in its current answers. Check before removing.`, false, true));
      if (pl.flowLogs) {
        const fl = await Z().graph(subs, `resources | where type =~ 'microsoft.network/networkwatchers/flowlogs' | where name startswith 'fl-' | project name, id, subscriptionId, location`).catch(() => []);
        for (const f of fl) items.push({ key: 'res:' + f.id, kind: 'res', label: `Flow log ${f.name}`, id: f.id, why: 'VNet flow log in NetworkWatcherRG', sub: f.subscriptionId, where: `${subName(f.subscriptionId)} · ${f.location}`, found: true, checked: true, status: '' });
      }
      for (const x of pl.sets.slice().sort((m, n) => m.order - n.order)) {
        let pr = { found: false, detail: '' };
        try { pr = await x.probe(); } catch (e) { pr = { found: false, detail: e.message }; }
        items.push({ key: 'set:' + x.id, kind: 'set', label: x.label, why: pr.detail || '', set: x, where: x.sub ? subName(x.sub) : x.where, found: pr.found, unknown: pr.unknown, checked: pr.found, status: '' });
      }
      // Locks stop a delete outright, so look for them on every group found.
      for (const it of items.filter(i => i.kind === 'rg' && i.found)) {
        const r = await Z().armRaw(`${rgPath(it.sub, it.label)}/providers/Microsoft.Authorization/locks?api-version=${V.lock}`).catch(() => null);
        const locks = r?.json?.value || [];
        if (locks.length) { it.block.push(`${locks.length} lock${locks.length === 1 ? '' : 's'} (${locks.map(l => `${l.name}: ${l.properties?.level}`).join(', ')}). Remove ${locks.length === 1 ? 'it' : 'them'} in the portal first.`); it.checked = false; }
      }
      s.items = items; s.at = Date.now();
      const f = items.filter(i => i.found).length;
      log(s, `Found ${f} of ${items.length} item${items.length === 1 ? '' : 's'}`);
      s.msg = f ? `Found ${f} item${f === 1 ? '' : 's'} in Azure. Nothing has been changed.` : 'Nothing this wizard creates exists in the subscriptions you can read. Nothing to remove.';
    } catch (e) { s.msg = e.message; s.bad = true; log(s, 'Search stopped: ' + e.message); }
    s.busy = ''; render(w);
  }

  // ---------- remove (only after confirmation) ----------
  const phrase = w => `delete ${w.id}`;
  async function remove(w) {
    const s = st(w.id), pick = (s.items || []).filter(i => i.found && i.checked && !i.block?.length && i.status !== 'Removed');
    if (s.confirm.trim().toLowerCase() !== phrase(w) || !pick.length || s.busy) return;
    s.busy = 'remove'; s.confirm = ''; s.msg = ''; s.bad = false;
    const set = (it, status, m = '') => { it.status = status; it.err = m; render(w); };
    log(s, `Removing ${pick.length} item${pick.length === 1 ? '' : 's'}`); render(w);
    // Settings first (assignments before definitions), then single resources, then groups in parallel.
    for (const it of pick.filter(i => i.kind === 'set')) {
      set(it, 'Removing');
      try { const r = await it.set.undo(); if (r.ok || r.status === 404) { set(it, 'Removed'); log(s, `Removed ${it.label} (${it.where})`); } else { set(it, 'Failed', r.error); log(s, `Failed: ${it.label}: ${r.error}`); } }
      catch (e) { set(it, 'Failed', e.message); log(s, `Failed: ${it.label}: ${e.message}`); }
    }
    for (const it of pick.filter(i => i.kind === 'res')) {
      set(it, 'Removing');
      const r = await Z().armRaw(`${it.id}?api-version=${V.net}`, { method: 'DELETE' }).catch(e => ({ ok: false, error: e.message }));
      if (r.ok || r.status === 404) { set(it, 'Removed'); log(s, `Removed ${it.label}`); } else { set(it, 'Failed', r.error); log(s, `Failed: ${it.label}: ${r.error}`); }
    }
    const groups = pick.filter(i => i.kind === 'rg');
    await Promise.all(groups.map(async it => {
      const path = `${rgPath(it.sub, it.label)}?api-version=${V.rg}`;
      set(it, 'Deleting');
      const r = await Z().armRaw(path, { method: 'DELETE' }).catch(e => ({ ok: false, error: e.message }));
      if (r.status === 404) { set(it, 'Removed'); return; }
      if (!r.ok) { set(it, 'Failed', r.error); log(s, `Failed to start deleting ${it.label}: ${r.error}`); return; }
      log(s, `Deleting ${it.label} (${it.count} resource${it.count === 1 ? '' : 's'}); this can take 5-30 minutes`);
      const end = Date.now() + 60 * 60 * 1000;
      while (Date.now() < end) {
        await new Promise(res => setTimeout(res, 10000));
        try {
          if (r.location) {
            const o = await Z().armRaw(r.location);
            if (o.status === 202) continue;
            if (o.ok) break;
            set(it, 'Failed', o.error); log(s, `Deleting ${it.label} failed: ${o.error}`); return;
          }
          const g = await Z().armRaw(path);
          if (g.status === 404) break;
        } catch (e) { /* transient; keep polling */ }
      }
      const g = await Z().armRaw(path).catch(() => ({ status: 0 }));
      if (g.status === 404) { set(it, 'Removed'); log(s, `Removed ${it.label}`); }
      else set(it, 'Deleting', 'Still deleting after an hour; check the portal.');
    }));
    const done = pick.filter(i => i.status === 'Removed').length, failed = pick.filter(i => i.status === 'Failed').length;
    s.msg = `Removed ${done} of ${pick.length}.${failed ? ` ${failed} failed; see the reasons in the table.` : ''}`; s.bad = !!failed;
    log(s, s.msg); s.busy = ''; render(w);
  }

  // ---------- view ----------
  let curW = null;
  function render(w) { const el = document.getElementById('clean'); if (el && el.dataset.w === w.id) el.innerHTML = body(w); }
  function panel(w) { curW = w; return `<div id="clean" data-w="${w.id}">${body(w)}</div>`; }
  function body(w) {
    const a = A().ans(w), pl = plan(w, a), s = st(w.id), conn = !!Z()?.state, est = C() ? C().estimate(w, a) : null;
    const pick = (s.items || []).filter(i => i.found && i.checked && !i.block?.length && i.status !== 'Removed');
    const rate = pick.reduce((t, i) => t + (i.rate || 0), 0), cur = pick.find(i => i.cur)?.cur || 'USD';
    const nres = pick.reduce((t, i) => t + (i.count || 0), 0);
    if (!pl.rgs.length && !pl.sets.length) return `<h2 tabindex="-1">Clean up</h2><p class="shelp">This wizard only writes documents. It creates nothing in Azure, so there is nothing to remove.</p>`;
    const planList = `<ul class="clplan">${pl.rgs.map(r => `<li><code>${U.esc(r.name)}</code> <span>${U.esc(r.why)}</span></li>`).join('')}${pl.sets.map(x => `<li><b>${U.esc(x.label)}</b> <span>${U.esc(x.where)}</span></li>`).join('')}${pl.flowLogs ? '<li><b>VNet flow logs fl-*</b> <span>NetworkWatcherRG in each region</span></li>' : ''}</ul>`;
    const row = i => {
      const dis = !i.found || i.block?.length || i.status === 'Removed' || s.busy;
      const info = [i.why ? `<small>${U.esc(i.why)}</small>` : '', i.count != null ? `<small>${i.count} resource${i.count === 1 ? '' : 's'}${i.count ? ': ' + Object.entries(i.types).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([t, n]) => `${n} ${t}`).join(', ') : ''}</small>` : '',
        ...(i.block || []).map(b => `<small class="err">Blocked: ${U.esc(b)}</small>`), ...(i.warn || []).map(b => `<small class="warn">${U.esc(b)}</small>`), i.err ? `<small class="err">${U.esc(i.err)}</small>` : ''].join('');
      const stt = i.status || (i.found ? (i.block?.length ? 'Blocked' : 'Found') : i.unknown ? 'Unknown' : 'Not found');
      return `<tr class="${i.found ? '' : 'gone'}"><td><input type="checkbox" data-clk="${U.esc(i.key)}" aria-label="Remove ${U.esc(i.label)}"${i.checked && !dis ? ' checked' : ''}${dis ? ' disabled' : ''}></td>
        <td><b>${U.esc(i.label)}</b>${i.other ? ' <em class="tagw">not in answers</em>' : ''}${info}</td><td class="mute">${U.esc(i.where || '')}</td>
        <td class="n">${i.rate != null ? money(i.rate, i.cur) + '<small>/month now</small>' : ''}</td><td><span class="cls ${stt.toLowerCase().replace(/\s+/g, '')}">${U.esc(stt)}</span></td></tr>`;
    };
    const items = s.items || [];
    return `<h2 tabindex="-1">Clean up</h2>
      <p class="shelp">Remove everything this wizard builds so nothing keeps running or billing once you're done. The cleanest way is <code>terraform destroy</code> from the generated code, because Terraform knows exactly what it created. Use this tab to find what is left in Azure and remove it, or download the uninstall script on the right (<code>cleanup/uninstall.sh</code> and <code>.ps1</code>).</p>
      <div class="cost"><div class="chd"><h3>What this wizard puts in Azure</h3>${est && est.monthly ? `<b>${C().usd(est.monthly)}<small>/month when built</small></b>` : ''}</div>${planList}</div>
      <div class="clact"><button type="button" class="btn primary" data-cl="scan"${conn && !s.busy ? '' : ' disabled'}>${s.busy === 'scan' ? 'Reading Azure...' : s.items ? 'Read Azure again' : 'Read Azure for what to remove'}</button>
        <span class="mute">${conn ? (s.at ? `Last read ${U.esc(new Date(s.at).toLocaleTimeString())}. Read-only.` : 'Read-only: finds the groups, settings and costs; changes nothing.') : 'Not connected. <a href="#home">Connect on Home</a> to search Azure, or use the uninstall script.'}</span></div>
      ${s.msg ? `<p class="hmsg ${s.bad ? 'bad' : 'ok'}" role="status">${U.esc(s.msg)}</p>` : ''}
      ${items.length ? `<div class="tbl cltbl"><table><thead><tr><th scope="col"><span class="sr">Remove</span></th><th scope="col">Item</th><th scope="col">Where</th><th scope="col" class="n">Running cost</th><th scope="col">Status</th></tr></thead><tbody>${items.map(row).join('')}</tbody></table></div>
      <div class="danger"><h3>Remove from Azure</h3>
        <p>${pick.length ? `Removes <b>${pick.length}</b> item${pick.length === 1 ? '' : 's'}${nres ? ` (${nres} resources inside resource groups)` : ''}${rate ? `, which stops about <b>${money(rate, cur)} a month</b> of what's running now` : ''}. Deleted resources and their data can't be recovered.` : 'Tick what to remove above.'}</p>
        <label for="clconf">Type <code>${phrase(w)}</code> to confirm</label>
        <div class="clrow"><input id="clconf" data-clc type="text" autocomplete="off" spellcheck="false" value="${U.esc(s.confirm)}"${s.busy ? ' disabled' : ''}>
        <button type="button" class="btn danger" data-cl="remove"${s.confirm.trim().toLowerCase() === phrase(w) && pick.length && !s.busy ? '' : ' disabled'}>${s.busy === 'remove' ? 'Removing...' : 'Remove'}</button></div></div>` : ''}
      ${pl.manual.length ? `<div class="cost"><div class="chd"><h3>Do these by hand</h3></div><ul class="clman">${pl.manual.map(m => `<li>${U.esc(m)}</li>`).join('')}</ul></div>` : ''}
      ${s.log.length ? `<details class="cllog"><summary>Activity (${s.log.length})</summary><ul>${s.log.map(l => `<li><time>${new Date(l.t).toLocaleTimeString()}</time> ${U.esc(l.m)}</li>`).join('')}</ul></details>` : ''}`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('#clean [data-cl]'); if (!b || !curW) return;
    if (b.dataset.cl === 'scan') scan(curW); else if (b.dataset.cl === 'remove') remove(curW);
  });
  document.addEventListener('change', e => {
    const k = e.target.closest?.('#clean [data-clk]'); if (!k || !curW) return;
    const it = st(curW.id).items?.find(i => i.key === k.dataset.clk); if (it) { it.checked = k.checked; render(curW); }
  });
  document.addEventListener('input', e => {
    if (!e.target.matches?.('#clean [data-clc]') || !curW) return;
    const s = st(curW.id); s.confirm = e.target.value;
    const pick = (s.items || []).some(i => i.found && i.checked && !i.block?.length && i.status !== 'Removed');
    const btn = document.querySelector('#clean [data-cl="remove"]'); if (btn) btn.disabled = !(s.confirm.trim().toLowerCase() === phrase(curW) && pick && !s.busy);
  });

  // ---------- uninstall scripts ----------
  function files(w, a) {
    const pl = plan(w, a);
    if (!pl.rgs.length && !pl.sets.length) return [];
    const hint = r => real(r.sub) ? r.sub : '';
    const cmds = pl.sets.slice().sort((m, n) => m.order - n.order);
    const sh = `#!/usr/bin/env bash
${U.banner(w.name + ': uninstall')}
# Removes what this wizard builds so nothing keeps running or billing.
# 1. Preferred: run "terraform destroy" in this wizard's folder first; it removes exactly what Terraform created.
# 2. Then run this script to delete whatever is left. It asks before each step; pass --yes to skip the questions.
# Deleted resources and their data can't be recovered.
set -euo pipefail
YES="\${1:-}"
ask() { [ "$YES" = "--yes" ] && return 0; read -r -p "$1 [y/N] " r; [ "$r" = "y" ] || [ "$r" = "Y" ]; }
rg_rm() {
  local sub="\${1:-$(az account show --query id -o tsv)}" rg="$2"
  if [ "$(az group exists --subscription "$sub" --name "$rg")" = "true" ]; then
    ask "Delete resource group $rg in $sub and everything in it?" && az group delete --subscription "$sub" --name "$rg" --yes --no-wait && echo "Deleting $rg (runs in the background)"
  else echo "Not found: $rg"; fi
}
${cmds.length ? `
# Settings outside resource groups
${cmds.map(x => `ask ${U.q(`Remove: ${x.label} (${x.where})?`)} && { ${x.cmd.split('\n').join('; ')}; } || true`).join('\n')}
` : ''}${pl.flowLogs ? `
# VNet flow logs: review, then delete by name
# az network watcher flow-log list --location <region> --query "[?starts_with(name,'fl-')].name" -o tsv
` : ''}
# Resource groups
${pl.rgs.map(r => `rg_rm ${U.q(hint(r))} ${U.q(r.name)}${r.def === false ? '   # keep until every other wizard is destroyed' : ''}`).join('\n')}
${pl.manual.length ? `
# By hand:
${pl.manual.map(m => '# - ' + m).join('\n')}` : ''}
`;
    const ps = `${U.banner(w.name + ': uninstall')}
# Removes what this wizard builds so nothing keeps running or billing.
# 1. Preferred: run "terraform destroy" in this wizard's folder first; it removes exactly what Terraform created.
# 2. Then run this script to delete whatever is left. It asks before each step; pass -Yes to skip the questions.
# Deleted resources and their data can't be recovered.
param([switch]$Yes)
$ErrorActionPreference = 'Stop'
function Confirm-Step([string]$Text) { if ($Yes) { return $true }; (Read-Host "$Text [y/N]") -match '^[yY]$' }
function Remove-Rg([string]$Sub, [string]$Rg) {
  if (-not $Sub) { $Sub = az account show --query id -o tsv }
  if ((az group exists --subscription $Sub --name $Rg) -eq 'true') {
    if (Confirm-Step "Delete resource group $Rg in $Sub and everything in it?") { az group delete --subscription $Sub --name $Rg --yes --no-wait; "Deleting $Rg (runs in the background)" }
  } else { "Not found: $Rg" }
}
${cmds.length ? `
# Settings outside resource groups
${cmds.map(x => `if (Confirm-Step '${`Remove: ${x.label} (${x.where})?`.replace(/'/g, "''")}') {\n${x.cmd.split('\n').map(c => '  ' + c).join('\n')}\n}`).join('\n')}
` : ''}
# Resource groups
${pl.rgs.map(r => `Remove-Rg '${hint(r)}' '${r.name}'${r.def === false ? '   # keep until every other wizard is destroyed' : ''}`).join('\n')}
${pl.manual.length ? `
# By hand:
${pl.manual.map(m => '# - ' + m).join('\n')}` : ''}
`;
    return [{ path: 'cleanup/uninstall.sh', body: sh }, { path: 'cleanup/uninstall.ps1', body: ps }];
  }

  return { plan, panel, files, scan };
})();
