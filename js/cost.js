// Cost: a list-price estimate for what each wizard step builds, matched to the running cost that
// Azure Cost Management reports for the same services. Estimates are USD pay-as-you-go list prices
// (730 hours a month, no reservations or savings plans) and are only a starting point for the
// Azure pricing calculator. Running cost comes from AZ.costQuery() and is read-only.
{
  const U = window.U;
  const H = 730;
  const usd = (n, d = 0) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (n, cur = 'USD') => { try { return Number(n || 0).toLocaleString(undefined, { style: 'currency', currency: cur, maximumFractionDigits: n >= 100 ? 0 : 2 }); } catch (e) { return usd(n, 2); } };

  // ---------- price book (approximate USD list prices) ----------
  const VCPU = { B: 0.0208, D: 0.048, E: 0.063, F: 0.0423, L: 0.078, M: 0.10, N: 0.25, A: 0.03 };
  const WIN = 0.046, RHEL = 0.13, SQLENT = 0.375;
  function vm(size, os = 'linux') {
    const m = /^Standard_([A-Z]+)(\d+)/i.exec(size || '');
    if (!m) return { hr: 0, vcpu: 0 };
    const vcpu = Number(m[2]), fam = m[1][0].toUpperCase();
    let hr = vcpu * (VCPU[fam] ?? 0.05);
    if (os === 'windows') hr += vcpu * WIN; else if (os === 'rhel') hr += RHEL;
    return { hr, vcpu };
  }
  const STORE = { LRS: 0.0184, ZRS: 0.023, GRS: 0.0368, GZRS: 0.0414, RAGZRS: 0.0518, RAGRS: 0.046 };
  const ER_STD = { 50: 55, 100: 100, 200: 160, 500: 300, 1000: 436, 2000: 820, 5000: 1600, 10000: 2750 };
  const ER_PREM = { 50: 75, 100: 125, 200: 200, 500: 375, 1000: 625, 2000: 1250, 5000: 2500, 10000: 4300 };
  const ERGW = { ErGw1AZ: 0.41, ErGw2AZ: 1.05, ErGw3AZ: 2.63 };
  const VPNGW = { VpnGw1AZ: 0.361, VpnGw2AZ: 0.564, VpnGw3AZ: 1.25, VpnGw4AZ: 2.10 };
  const LA_GB = 2.76, SENT_GB = 2.46, LA_RET = 0.10, ARCH = 0.02, PE = 7.30, PIP = 3.65;
  const DEF = { VirtualMachines: 15, StorageAccounts: 10, SqlServers: 15, SqlServerVirtualMachines: 15, KeyVaults: 5, Arm: 5, Containers: 7, CloudPosture: 5, AppServices: 15, OpenSourceRelationalDatabases: 15, CosmosDbs: 20 };

  // A line: what, which Cost Management service it bills under, how many, unit, monthly USD, optional note.
  const L = (item, svc, qty, unit, monthly, note = '', once = false) => ({ item, svc, qty, unit, monthly: Math.round(monthly * 100) / 100, note, once });
  const free = (item, note) => L(item, '', 0, '', 0, note);

  // Shared context: counts other wizards feed into this one.
  function ctx() {
    const A = window.APP, w = id => A.WZ.find(x => x.id === id), lz = w('landing-zone') ? A.ans(w('landing-zone')) : {};
    const vms = (lz.vms || []).reduce((s, r) => s + (Number(r.count) || 0), 0);
    return { lzVms: vms, lzStorage: (lz.storage || []).length, azVms: A.S.az?.counts?.['microsoft.compute/virtualmachines'] || 0 };
  }

  // ---------- estimators, one array per step ----------
  const EST = {
    'landing-zone': a => {
      const hub = a.topology === 'hub', er = a.hybrid === 'both' || a.hybrid === 'er', vpn = a.hybrid === 'both' || a.hybrid === 'vpn';
      const fw = { Premium: 1.75, Standard: 1.25 }[a.fwSku] || 1.25;
      const net = [
        L(`Azure Firewall ${a.fwSku}${hub ? '' : ' (secured virtual hub)'}`, 'Azure Firewall', 1, 'firewall', fw * H + 16, 'Includes 1 TB processed at $0.016/GB'),
        !hub && L('Virtual WAN hub', 'Virtual WAN', 1, 'hub', 0.25 * H),
        hub && a.bastion && L('Azure Bastion Standard', 'Azure Bastion', 1, 'host', 0.29 * H),
        a.ddos && L('DDoS Network Protection plan', 'Azure DDoS Protection', 1, 'plan', 2944, 'One plan covers up to 100 public IPs across the tenant'),
        a.dns && L('DNS Private Resolver (inbound + outbound)', 'Azure DNS', 2, 'endpoint', 360),
        a.dns && L('Private DNS zones', 'Azure DNS', 20, 'zone', 10),
        L('VNet peering hub to spokes', 'Virtual Network', (a.spokes || []).length, 'spoke', (a.spokes || []).length * 10, 'Assumes 500 GB a month each way per spoke at $0.01/GB'),
      ];
      const comp = (a.vms || []).map(r => {
        const p = vm(r.size, r.os === 'windows' ? 'windows' : 'rhel'), n = Number(r.count) || 0;
        return L(`VM group ${r.name}: ${n} x ${r.size} (${r.os === 'windows' ? 'Windows' : 'RHEL'})`, 'Virtual Machines', n, 'VM', n * (p.hr * H + 20), 'Includes a 128 GB Premium SSD OS disk per VM');
      }).concat((a.storage || []).map(r => L(`Storage ${r.name} (${r.repl}, 1 TB assumed) + private endpoint`, 'Storage', 1, 'account', (STORE[r.repl] || 0.023) * 1024 + PE)));
      const hyb = [
        er && L(`ExpressRoute ${a.erTier} metered ${a.erBw} Mbps circuit`, 'ExpressRoute', 1, 'circuit', (ER_STD[a.erBw] || 436) + (a.erTier === 'Premium' ? (ER_PREM[a.erBw] || 625) : 0) + 25, 'Includes 1 TB outbound data at $0.025/GB; provider port fees are extra'),
        er && hub && L(`ExpressRoute gateway ${a.erGw}`, 'ExpressRoute', 1, 'gateway', (ERGW[a.erGw] || 1.05) * H + PIP),
        vpn && hub && L(`VPN gateway ${a.vpnSku} (active-active)`, 'VPN Gateway', 1, 'gateway', (VPNGW[a.vpnSku] || 0.564) * H + 2 * PIP),
        !hub && (er || vpn) && L('Virtual WAN gateway scale units', er ? 'ExpressRoute' : 'VPN Gateway', 1, 'scale unit', er ? 0.42 * H : 0.361 * H),
        a.hybrid === 'none' && free('No hybrid connectivity', 'Cloud only'),
      ];
      return [[free('Naming and tags', 'No billable resources')], net, comp, hyb];
    },
    'iac-pipeline': a => [
      [free('Repository and CI/CD platform', 'GitHub or Azure DevOps billing, not Azure')],
      [free('Environments and approvals', 'No billable resources')],
      [a.tool === 'terraform' ? L('Terraform state storage account (GRS, versioned)', 'Storage', 1, 'account', 2 + PE, 'A few GB of state plus a private endpoint') : free('Bicep deployment history', 'Stored by Azure Resource Manager at no charge'),
        L('Managed identities / federated credentials', '', (a.envs || []).length, 'identity', 0, 'No charge')],
      [free('Scanners on pull requests', 'Run on CI minutes, not Azure')],
    ],
    security: a => {
      const c = ctx(), servers = Math.max(c.lzVms, c.azVms), subs = U.splitList(a.subs).length || 1, accts = Math.max(c.lzStorage, 1);
      const qty = { VirtualMachines: servers, StorageAccounts: accts, SqlServers: subs, SqlServerVirtualMachines: 2, KeyVaults: subs, Arm: subs, Containers: 16, CloudPosture: servers + accts + subs, AppServices: 2, OpenSourceRelationalDatabases: 1, CosmosDbs: 1 };
      const unit = { VirtualMachines: 'server', StorageAccounts: 'account', SqlServers: 'server', SqlServerVirtualMachines: 'server', KeyVaults: 'vault', Arm: 'subscription', Containers: 'vCore', CloudPosture: 'billable resource', AppServices: 'instance', OpenSourceRelationalDatabases: 'server', CosmosDbs: 'account' };
      const vmsGb = servers * 0.5 + 5, gb = vmsGb * 30;
      return [
        [free('Management group and scope', 'No billable resources')],
        [L('Entra ID P2 (PIM, Conditional Access)', '', 0, 'user', 0, 'Licensed per user through Microsoft 365 or Entra, not Azure consumption')],
        [a.flowLogs && L('VNet flow logs + traffic analytics', 'Network Watcher', 100, 'GB', 100 * (0.5 + 2.3), 'Assumes 100 GB of flow logs a month'),
          a.cmk && L(`Key Vault ${a.kvSku === 'premium' ? 'Premium HSM keys' : 'Standard keys'} for CMK`, 'Key Vault', 10, 'key', a.kvSku === 'premium' ? 10 + 5 : 5, 'Assumes 10 keys plus operations')],
        (a.defender || []).map(p => L(`Defender for Cloud: ${p}`, 'Microsoft Defender for Cloud', qty[p] || 1, unit[p] || 'resource', (qty[p] || 1) * (DEF[p] || 10))),
        [L('Log Analytics ingestion', 'Log Analytics', Math.round(gb), 'GB', gb * LA_GB, `Assumes ${vmsGb.toFixed(1)} GB a day (0.5 GB per server + 5 GB platform)`),
          (a.laRetention || 0) > 31 && L(`Interactive retention to ${a.laRetention} days`, 'Log Analytics', Math.round(gb), 'GB', gb * ((a.laRetention - 31) / 30) * LA_RET),
          L(`Archive to ${a.archiveYears} years`, 'Log Analytics', Math.round(gb), 'GB/month added', gb * Math.max(0, a.archiveYears * 12 - a.laRetention / 30) * ARCH / 2, 'Averaged over the archive period'),
          a.sentinel && L('Microsoft Sentinel analysis', 'Sentinel', Math.round(gb), 'GB', gb * SENT_GB),
          a.immutable && L('Immutable storage for activity logs', 'Storage', 1, 'account', 5)],
      ];
    },
    resilience: a => {
      const wl = a.wl || [], asr = wl.filter(r => r.strat === 'asr'), bk = wl.filter(r => r.strat !== 'native');
      const red = { LRS: 0.0224, ZRS: 0.028, GRS: 0.0448, RAGRS: 0.0448 }[a.vaultRed] || 0.0448;
      const factor = 1 + 0.03 * (a.daily || 0) + 0.05 * (a.weekly || 0) + 0.08 * (a.monthly || 0) + 0.1 * (a.yearly || 0);
      return [
        [free('Recovery Services vaults', 'Vaults are free; you pay for protected instances and storage')],
        wl.map(r => r.strat === 'asr' ? L(`${r.name}: Site Recovery + Backup`, 'Azure Site Recovery', 1, 'VM', 25 + 10 + 15, 'Site Recovery $25, Backup protected instance $10, replica disks ~$15')
          : r.strat === 'backup' ? L(`${r.name}: Backup ${r.kind === 'files' ? '(Azure Files)' : ''}`, 'Backup', 1, 'instance', 10)
            : L(`${r.name}: native replication`, '', 1, 'workload', 0, 'Replica compute and storage are priced in the landing zone or Epic wizard')),
        [L(`Backup storage (${a.vaultRed || 'GRS'}), ${factor.toFixed(1)}x source for this retention`, 'Backup', bk.length * 250, 'GB source', bk.length * 250 * factor * red, 'Assumes 250 GB per protected workload'),
          a.hourly && L('Enhanced policy snapshots (Tier 0-1)', 'Storage', wl.filter(r => +r.tier <= 1).length, 'workload', wl.filter(r => +r.tier <= 1).length * 12)],
        [asr.length && L('Site Recovery cache storage account', 'Storage', 1, 'account', 10),
          asr.length && L(`DR test failovers every ${a.cadence} months`, 'Virtual Machines', asr.length, 'VM', asr.length * 0.4 * 8 / (Number(a.cadence) || 6), '8 hours of test compute per VM per test, averaged per month')],
      ];
    },
    epic: a => {
      const odb = vm(a.odbSku, 'rhel'), copies = 1 + (a.zone ? 1 : 0) + (a.drMirror ? 1 : 0) + (a.shadow ? 1 : 0);
      const gib = (a.dbTb || 0) * 1024, perGib = { anf: 0.392, ultra: 0.20, pv2: 0.10 }[a.storage] || 0.2;
      const hosts = Math.ceil((a.users || 0) / Math.max(1, a.perHost || 1)), host = vm(a.hostSize, 'windows');
      const sqlVm = vm('Standard_E32ds_v5', 'windows'), sqlCost = sqlVm.hr * H + 32 * SQLENT * H;
      const clarity = a.clarity === 'sqlmi' ? L('Clarity on SQL Managed Instance (32 vCore Business Critical)', 'SQL Managed Instance', 1, 'instance', 32 * 0.68 * H / 2)
        : L(`Clarity ${a.clarity === 'oracle' ? 'Oracle (BYOL)' : 'SQL Server Enterprise'} on E32ds_v5`, 'Virtual Machines', 1, 'VM', a.clarity === 'oracle' ? sqlVm.hr * H : sqlCost);
      return [
        [free('Program and environments', 'No billable resources')],
        [L(`ODB servers: ${copies} x ${a.odbSku} (RHEL)`, 'Virtual Machines', copies, 'VM', copies * odb.hr * H, 'Production, zone mirror, DR mirror and reporting shadow as selected'),
          L(`ODB storage: ${a.dbTb} TB on ${{ anf: 'Azure NetApp Files Ultra', ultra: 'Ultra Disk', pv2: 'Premium SSD v2' }[a.storage]} x ${copies}`, a.storage === 'anf' ? 'Azure NetApp Files' : 'Storage', copies * gib, 'GiB', copies * gib * perGib, 'Capacity only; extra throughput or IOPS is billed separately')],
        [L(`Hyperspace session hosts: ${hosts} x ${a.hostSize}`, 'Virtual Machines', hosts, 'VM', hosts * (host.hr * H + 20), `${a.users} users / ${a.perHost} per host, running 24x7 (autoscaling cuts this); ${a.presentation === 'avd' ? 'AVD needs Windows E3/E5 or AVD per-user rights' : 'Citrix licensing is extra'}`),
          clarity,
          L(`Clarity storage ${a.clarityTb} TB (Premium SSD v2)`, 'Storage', a.clarityTb * 1024, 'GiB', a.clarityTb * 1024 * 0.10),
          a.caboodle && L('Caboodle SQL Server on E32ds_v5 + storage', 'Virtual Machines', 1, 'VM', sqlCost + a.clarityTb * 1024 * 0.10)],
        [free(`${(a.ifaces || []).length} interfaces`, 'Bridges and Interconnect run on the Epic app tier; interface engine hosts are not modelled')],
        [L(`${a.rehearsals || 0} dress rehearsals (72 h of ODB compute each)`, 'Virtual Machines', a.rehearsals || 0, 'rehearsal', (a.rehearsals || 0) * 72 * odb.hr, 'One-time', true),
          a.approach === 'restore' && L('Restore seeding storage', 'Storage', gib, 'GiB', gib * 0.02, 'One-time, a month of staging', true)],
      ];
    },
    handoff: () => [[free('Project setup', 'No billable resources')], [free('Stakeholders', 'No billable resources')], [free('Services', 'Monitoring cost is in the security wizard')], [free('Support model', 'No billable resources')]],
  };

  function estimate(w, a) {
    let steps = [];
    try { steps = (EST[w.id] ? EST[w.id](a) : []).map(s => s.filter(Boolean)); } catch (e) { steps = []; }
    while (steps.length < w.steps.length) steps.push([]);
    const sum = (arr, once) => arr.reduce((t, l) => t + (!!l.once === once ? l.monthly : 0), 0);
    const per = steps.map(lines => ({ lines, monthly: sum(lines, false), once: sum(lines, true), svcs: [...new Set(lines.map(l => l.svc).filter(Boolean))] }));
    return { steps: per, monthly: per.reduce((t, s) => t + s.monthly, 0), once: per.reduce((t, s) => t + s.once, 0), svcs: [...new Set(per.flatMap(s => s.svcs))] };
  }

  // ---------- running cost ----------
  const run = () => window.APP?.S.az?.cost || null;
  const norm = s => String(s || '').toLowerCase().replace(/^azure\s+/, '').replace(/\s+/g, ' ').trim();
  function running(svcs) {
    const c = run(); if (!c) return null;
    const want = new Set(svcs.map(norm)), hit = Object.entries(c.svc).filter(([k]) => want.has(norm(k)));
    const mtd = hit.reduce((t, [, v]) => t + v, 0);
    return { mtd, rate: mtd * c.scale, cur: c.currency, hit, at: c.at };
  }

  // ---------- UI ----------
  const lineRow = l => `<tr><td>${U.esc(l.item)}${l.note ? `<small>${U.esc(l.note)}</small>` : ''}</td><td class="n">${l.qty ? `${Number(l.qty).toLocaleString()} ${U.esc(l.unit)}` : ''}</td><td class="n">${l.monthly ? usd(l.monthly) : '$0'}${l.once ? ' once' : ''}</td></tr>`;
  function runLine(svcs, what) {
    const c = run();
    if (!svcs.length) return `<p class="crun">Nothing in this ${what} is billed by Azure.</p>`;
    if (!c) return `<p class="crun">Running cost: ${window.AZ?.state ? '<a href="#home">query it on Home</a>' : '<a href="#home">connect on Home</a> to compare with what you already pay'} (${svcs.map(U.esc).join(', ')}).</p>`;
    const r = running(svcs);
    return `<p class="crun"><b>Running now</b> for ${svcs.map(U.esc).join(', ')}: ${money(r.mtd, r.cur)} month to date, about ${money(r.rate, r.cur)} a month at this rate.${r.hit.length ? '' : ' Nothing billed yet.'} <span>From Cost Management, ${new Date(c.at).toLocaleDateString()}</span></p>`;
  }
  function stepPanel(w, si, a) {
    const s = estimate(w, a).steps[si];
    return `<section class="cost" aria-label="Cost of this step"><div class="chd"><h3>Cost of this step</h3><b>${usd(s.monthly)}<small>/month</small>${s.once ? ` + ${usd(s.once)} once` : ''}</b></div>
      ${s.lines.length ? `<div class="tbl"><table><tbody>${s.lines.map(lineRow).join('')}</tbody></table></div>` : ''}${runLine(s.svcs, 'step')}</section>`;
  }
  function summary(w, a, done) {
    const e = estimate(w, a), r = running(e.svcs);
    return `<section class="cost total" aria-label="Cost at completion"><div class="chd"><h3>${done ? 'Cost at completion' : 'Cost when this wizard is finished'}</h3><b>${usd(e.monthly)}<small>/month</small></b></div>
      <div class="tbl"><table><thead><tr><th>Step</th><th class="n">Monthly</th><th class="n">One-time</th><th class="n">Running now</th></tr></thead><tbody>
      ${e.steps.map((s, i) => { const rr = running(s.svcs); return `<tr><td>${i + 1}. ${U.esc(w.steps[i].title)}</td><td class="n">${usd(s.monthly)}</td><td class="n">${s.once ? usd(s.once) : ''}</td><td class="n">${rr && s.svcs.length ? money(rr.rate, rr.cur) : ''}</td></tr>`; }).join('')}
      <tr class="sum"><td>Total</td><td class="n">${usd(e.monthly)}</td><td class="n">${e.once ? usd(e.once) : ''}</td><td class="n">${r ? money(r.rate, r.cur) : ''}</td></tr></tbody></table></div>
      <p class="crun">About <b>${usd(e.monthly * 12)}</b> a year at list price${e.once ? `, plus ${usd(e.once)} one-time` : ''}. ${r ? `You already run about ${money(r.rate, r.cur)} a month on these services, so the change is roughly ${usd(Math.max(0, e.monthly - r.rate))} a month more if the build replaces nothing.` : ''}</p>
      <p class="fine">USD pay-as-you-go list prices, 730 hours a month, no reservations, savings plans or Hybrid Benefit. Running now is a monthly rate from month-to-date cost; shared services such as Storage and Virtual Machines may count in more than one step. Check final numbers in the Azure pricing calculator.</p></section>`;
  }

  // ---------- generated files ----------
  function files(w, a) {
    const e = estimate(w, a), c = run();
    const md = [`# Cost estimate: ${w.name}`, '', `Generated by Azure Build Wizards on ${U.iso(U.today())}. USD pay-as-you-go list prices, 730 hours a month, no discounts. Verify in the Azure pricing calculator before you commit.`, '',
      '| Step | Monthly | One-time | Running now (monthly rate) |', '|---|---:|---:|---:|',
      ...e.steps.map((s, i) => { const r = running(s.svcs); return `| ${i + 1}. ${w.steps[i].title} | ${usd(s.monthly)} | ${s.once ? usd(s.once) : ''} | ${r && s.svcs.length ? money(r.rate, r.cur) : ''} |`; }),
      `| **Total at completion** | **${usd(e.monthly)}** | ${e.once ? `**${usd(e.once)}**` : ''} | ${c ? money(running(e.svcs).rate, c.currency) : 'not queried'} |`, '',
      `Annual run rate at completion: ${usd(e.monthly * 12)}.`, '',
      ...e.steps.flatMap((s, i) => s.lines.length ? [`## ${i + 1}. ${w.steps[i].title}`, '', '| Item | Quantity | Monthly | Billed as | Notes |', '|---|---|---:|---|---|', ...s.lines.map(l => `| ${l.item} | ${l.qty ? `${l.qty} ${l.unit}` : ''} | ${usd(l.monthly)}${l.once ? ' once' : ''} | ${l.svc} | ${l.note} |`), ''] : []),
      c ? `Running cost read from Azure Cost Management on ${new Date(c.at).toLocaleString()} (${c.currency}, month to date, scaled to a full month).` : 'Running cost was not queried. Run cost/running-cost.sh or connect on the Home page.', ''].join('\n');
    const svcs = e.svcs.length ? e.svcs : ['Virtual Machines'];
    const sh = `#!/usr/bin/env bash
${U.banner(w.name + ' running cost')}# Read-only: queries Azure Cost Management for month-to-date cost of the services this wizard builds.
# Needs Cost Management Reader (or Reader) on each subscription. Usage: ./running-cost.sh <subscription-id> [more ids]
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: $0 <subscription-id> [...]" >&2; exit 1; }
SERVICES='${JSON.stringify(svcs)}'
for SUB in "$@"; do
  echo "== $SUB"
  az rest --method post \\
    --url "https://management.azure.com/subscriptions/$SUB/providers/Microsoft.CostManagement/query?api-version=2023-11-01" \\
    --body "{\\"type\\":\\"ActualCost\\",\\"timeframe\\":\\"MonthToDate\\",\\"dataset\\":{\\"granularity\\":\\"None\\",\\"aggregation\\":{\\"totalCost\\":{\\"name\\":\\"Cost\\",\\"function\\":\\"Sum\\"}},\\"grouping\\":[{\\"type\\":\\"Dimension\\",\\"name\\":\\"ServiceName\\"}],\\"filter\\":{\\"dimensions\\":{\\"name\\":\\"ServiceName\\",\\"operator\\":\\"In\\",\\"values\\":$SERVICES}}}}" \\
    --query "properties.rows" -o table
done
# Estimated monthly cost at completion: ${usd(e.monthly)} (see cost/estimate.md).
`;
    return [{ path: 'cost/estimate.md', body: md }, { path: 'cost/running-cost.sh', body: sh }];
  }

  window.COST = { estimate, running, stepPanel, summary, files, usd, money };
}
