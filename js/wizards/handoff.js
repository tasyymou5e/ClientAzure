// Wizard 6: Stakeholder partnering, RACI, communications, runbooks and handoff to support.
(() => {
  const U = window.U;
  const W = {
    id: 'handoff', name: 'Stakeholders, runbooks & handoff', tag: 'RACI, comms plan, runbooks, support model',
    blurb: 'Line up Epic technical teams, security and clinical stakeholders; generate a RACI, communication cadence, support model and one runbook per service, then gate the handoff with an operational readiness checklist.',
    steps: [
      { title: 'Project', fields: [
        { id: 'project', label: 'Project name', type: 'text', def: 'Epic on Azure', req: true },
        { id: 'sponsor', label: 'Executive sponsor', type: 'text', def: 'CIO' },
        { id: 'handoffDate', label: 'Support handoff date', type: 'date', def: () => U.iso(U.addDays(U.today(), 201)) },
        { id: 'itsm', label: 'ITSM tool', type: 'select', options: ['ServiceNow', 'Jira Service Management', 'Cherwell', 'Ivanti'], def: 'ServiceNow' },
        { id: 'oncall', label: 'On-call / paging', type: 'select', options: ['PagerDuty', 'ServiceNow On-Call', 'Opsgenie', 'xMatters'], def: 'PagerDuty' },
        { id: 'chat', label: 'Team channel', type: 'text', def: 'Teams: #epic-azure-ops' },
      ] },
      { title: 'Stakeholders', fields: [
        { id: 'people', label: 'Stakeholder register', type: 'table', def: [
          { name: 'Epic TS', group: 'epic', role: 'Epic Technical Services, sizing and architecture review', contact: 'Epic TS lead' },
          { name: 'Epic ODB team', group: 'epic', role: 'IRIS administration, mirroring, backups', contact: 'ODB lead' },
          { name: 'Epic application analysts', group: 'epic', role: 'Application build and testing', contact: 'Apps manager' },
          { name: 'Information security', group: 'security', role: 'HIPAA risk analysis, control evidence', contact: 'CISO' },
          { name: 'Privacy office', group: 'security', role: 'PHI handling, BAA', contact: 'Privacy officer' },
          { name: 'CMIO / CNIO', group: 'clinical', role: 'Clinical validation, downtime procedures', contact: 'CMIO' },
          { name: 'Nursing super-users', group: 'clinical', role: 'Validation scripts at go-live', contact: 'Nursing informatics' },
          { name: 'Cloud platform team', group: 'it', role: 'Azure landing zone, IaC, pipelines', contact: 'Platform lead' },
          { name: 'Service desk', group: 'it', role: 'Tier 1 support', contact: 'Service desk manager' },
          { name: 'Integration team', group: 'it', role: 'Interface engine and partner connectivity', contact: 'Integration lead' },
        ], cols: [{ key: 'name', label: 'Stakeholder', w: 18 }, { key: 'group', label: 'Group', type: 'select', options: [['epic', 'Epic'], ['security', 'Security'], ['clinical', 'Clinical'], ['it', 'IT'], ['vendor', 'Vendor'], ['exec', 'Executive']] }, { key: 'role', label: 'Role', w: 30 }, { key: 'contact', label: 'Contact', w: 16 }],
          check: rows => rows.length ? '' : 'Add at least one stakeholder' },
        { id: 'cadence', label: 'Meetings', type: 'multi', options: [['daily', 'Daily stand-up'], ['weekly', 'Weekly technical sync'], ['biweekly', 'Biweekly steering'], ['clinical', 'Monthly clinical advisory'], ['security', 'Monthly security review']], def: ['daily', 'weekly', 'biweekly', 'clinical', 'security'] },
      ] },
      { title: 'Services', help: 'Each service gets an owner, a runbook and monitoring before support accepts it.', fields: [
        { id: 'services', label: 'Services handed to support', type: 'table', def: [
          { svc: 'Epic ODB (IRIS)', owner: 'Epic ODB team', crit: 'P1', runbook: true, mon: true },
          { svc: 'Hyperspace (Citrix)', owner: 'End-user computing', crit: 'P1', runbook: true, mon: true },
          { svc: 'Interconnect / web', owner: 'Epic technical', crit: 'P1', runbook: true, mon: true },
          { svc: 'Interfaces (Bridges)', owner: 'Integration team', crit: 'P1', runbook: true, mon: false },
          { svc: 'Clarity / Caboodle', owner: 'Reporting team', crit: 'P3', runbook: false, mon: true },
          { svc: 'Azure network & ExpressRoute', owner: 'Cloud platform team', crit: 'P1', runbook: true, mon: true },
          { svc: 'Backup & DR', owner: 'Cloud platform team', crit: 'P2', runbook: true, mon: true },
          { svc: 'Print', owner: 'End-user computing', crit: 'P2', runbook: false, mon: false },
        ], cols: [{ key: 'svc', label: 'Service', w: 20 }, { key: 'owner', label: 'Owner', w: 18 }, { key: 'crit', label: 'Priority', type: 'select', options: ['P1', 'P2', 'P3', 'P4'] }, { key: 'runbook', label: 'Runbook', type: 'check' }, { key: 'mon', label: 'Monitored', type: 'check' }],
          check: rows => rows.some(r => !r.svc) ? 'Every row needs a service name' : '' },
      ] },
      { title: 'Support model', fields: [
        { id: 'tiers', label: 'Support tiers', type: 'table', def: [
          { tier: 'Tier 1', team: 'Service desk', hours: '24x7', scope: 'Triage, known-error fixes, password/Citrix sessions' },
          { tier: 'Tier 2', team: 'Cloud operations / EUC', hours: '24x7 on-call', scope: 'Runbook execution, Azure resource health, Citrix hosts' },
          { tier: 'Tier 3', team: 'Platform engineering, Epic ODB', hours: 'On-call', scope: 'Root cause, IaC changes, IRIS issues' },
          { tier: 'Vendor', team: 'Epic, Microsoft Unified, Citrix', hours: '24x7 Sev A', scope: 'Product defects, platform incidents' },
        ], cols: [{ key: 'tier', label: 'Tier', w: 7 }, { key: 'team', label: 'Team', w: 22 }, { key: 'hours', label: 'Hours', w: 12 }, { key: 'scope', label: 'Scope', w: 36 }] },
        { id: 'p1', label: 'P1 response target (minutes)', type: 'number', def: 15, min: 1 },
        { id: 'p2', label: 'P2 response target (minutes)', type: 'number', def: 30, min: 1 },
        { id: 'hypercare', label: 'Hypercare before steady state (days)', type: 'number', def: 21, min: 0 },
        { id: 'criteria', label: 'Acceptance criteria for handoff', type: 'multi', options: [['runbooks', 'Runbooks reviewed by support'], ['monitoring', 'Monitoring and alert routing live'], ['training', 'Support staff trained / shadowed'], ['kb', 'Knowledge articles published'], ['dr', 'DR test passed'], ['access', 'Support access via PIM granted'], ['incidents', 'No open P1/P2 for 7 days'], ['docs', 'Architecture and IaC repo documented']], def: ['runbooks', 'monitoring', 'training', 'kb', 'dr', 'access', 'incidents', 'docs'] },
      ] },
    ],
    files: build,
  };

  const GROUP = { epic: 'Epic', security: 'Security', clinical: 'Clinical', it: 'IT', vendor: 'Vendor', exec: 'Executive' };

  function build(a) {
    const out = [];
    const people = a.people.filter(r => r.name);
    const services = a.services.filter(s => s.svc);
    const by = g => people.filter(p => p.group === g).map(p => p.name);
    const pick = (g, fb) => by(g)[0] || fb;
    const plat = people.find(p => /platform|cloud/i.test(p.name))?.name || 'Cloud platform team';
    const epic = pick('epic', 'Epic team'), sec = pick('security', 'Information security'), clin = pick('clinical', 'Clinical lead');
    const desk = people.find(p => /desk/i.test(p.name))?.name || 'Service desk';

    const acts = [
      ['Landing zone, network, ExpressRoute', 'R', plat, 'A', 'Infrastructure manager', 'C', sec, 'I', epic],
      ['IaC repository and pipelines', 'R', plat, 'A', 'Infrastructure manager', 'C', sec, 'I', desk],
      ['HIPAA controls and evidence', 'R', sec, 'A', 'CISO', 'C', plat, 'I', a.sponsor],
      ['Epic sizing and architecture sign-off', 'R', epic, 'A', 'Epic TS', 'C', plat, 'I', a.sponsor],
      ['Backup, DR design and tests', 'R', plat, 'A', 'Infrastructure manager', 'C', epic, 'I', clin],
      ['Downtime procedures and clinical validation', 'R', clin, 'A', 'CMIO', 'C', epic, 'I', desk],
      ['Cutover go/no-go', 'R', 'Cutover lead', 'A', a.sponsor, 'C', `${epic}, ${clin}, ${sec}`, 'I', 'All staff'],
      ['Runbooks and knowledge articles', 'R', plat, 'A', 'Service owner', 'C', desk, 'I', epic],
      ['Steady-state support', 'R', desk, 'A', 'IT operations manager', 'C', plat, 'I', a.sponsor],
    ];
    out.push({ path: 'handoff/docs/raci.md', body: `# RACI: ${a.project}

R = responsible, A = accountable (one per row), C = consulted, I = informed.

${U.md(['Activity', 'Responsible', 'Accountable', 'Consulted', 'Informed'], acts.map(r => [r[0], r[2], r[4], r[6], r[8]]))}
## Stakeholders by group

${Object.entries(GROUP).filter(([g]) => by(g).length).map(([g, n]) => `- **${n}:** ${by(g).join(', ')}`).join('\n')}
` });

    const meet = {
      daily: ['Daily stand-up', 'Daily, 15 min', 'Project team, platform, Epic technical', 'Blockers, today\'s changes'],
      weekly: ['Technical sync', 'Weekly, 60 min', `${epic}, ${plat}, integration`, 'Design decisions, test results, risks'],
      biweekly: ['Steering committee', 'Every 2 weeks, 45 min', `${a.sponsor}, leads of each group`, 'Status, decisions, budget, go/no-go gates'],
      clinical: ['Clinical advisory', 'Monthly, 60 min', `${by('clinical').join(', ') || clin}`, 'Downtime plans, validation scripts, training'],
      security: ['Security review', 'Monthly, 45 min', `${by('security').join(', ') || sec}, ${plat}`, 'Control evidence, findings, exceptions'],
    };
    out.push({ path: 'handoff/docs/communication-plan.md', body: `# Communication plan

Channel: ${a.chat} · Tickets: ${a.itsm} · Paging: ${a.oncall}

## Meetings

${U.md(['Forum', 'Cadence', 'Attendees', 'Purpose'], a.cadence.map(c => meet[c]).filter(Boolean))}
## Go-live communications

${U.md(['When', 'Audience', 'Message', 'Channel', 'Owner'], [
  ['T-30d', 'All clinical staff', 'Go-live date, downtime window, what changes', 'Email + intranet', 'Communications'],
  ['T-14d', 'Unit managers', 'Downtime procedures, BCA report locations, super-user roster', 'Manager huddles', clin],
  ['T-3d', 'All staff', 'Reminder, downtime start time, help line', 'Email + screensaver', 'Communications'],
  ['T-0 start', 'All staff', 'Downtime started; use downtime procedures', 'Overhead page + Teams', 'Command center'],
  ['T-0 end', 'All staff', 'Epic available; back-load downtime documentation', 'Overhead page + Teams', 'Command center'],
  ['Daily during hypercare', 'Steering + unit managers', 'Issues fixed, open issues, known workarounds', 'Email', 'Cutover lead'],
])}
## Escalation

1. ${desk} (Tier 1) → 2. on-call Tier 2 via ${a.oncall} → 3. service owner / Tier 3 → 4. incident commander → 5. ${a.sponsor} for clinical-impacting P1 over 60 minutes.
` });

    out.push({ path: 'handoff/docs/support-model.md', body: `# Support model

Handoff **${(U.pd(a.handoffDate) && U.fd(U.pd(a.handoffDate))) || a.handoffDate}** after ${a.hypercare} days of hypercare.

${U.md(['Tier', 'Team', 'Hours', 'Scope'], a.tiers.map(t => [t.tier, t.team, t.hours, t.scope]))}
## Priorities

${U.md(['Priority', 'Definition', 'Response', 'Update cadence'], [
  ['P1', 'Clinical care impacted: Epic down or unusable for a unit/site, critical interface stopped', `${a.p1} min`, 'Every 30 min'],
  ['P2', 'Degraded: slow Hyperspace, one non-critical interface down, DR replication unhealthy', `${a.p2} min`, 'Every 2 h'],
  ['P3', 'Single user or reporting delay', '4 h', 'Daily'],
  ['P4', 'Request / question', '1 business day', 'On change'],
])}
## Services

${U.md(['Service', 'Owner', 'Priority', 'Runbook', 'Monitored', 'Ready'], services.map(s => [s.svc, s.owner, s.crit, s.runbook ? 'Yes' : 'No', s.mon ? 'Yes' : 'No', s.runbook && s.mon ? 'Yes' : '**No**']))}
` });

    const gaps = services.filter(s => !s.runbook || !s.mon);
    const known = people.map(p => p.name.toLowerCase());
    const strays = [...new Set(services.map(s => s.owner).filter(o => o && !known.includes(o.toLowerCase())))];
    const crit = {
      runbooks: 'Runbooks reviewed and walked through by Tier 1 and Tier 2', monitoring: 'Alerts route to the right on-call group; test page acknowledged',
      training: 'Support staff completed training and shadowed at least one change and one incident', kb: `Knowledge articles published in ${a.itsm}`,
      dr: 'DR test passed and report filed', access: 'Support roles granted via PIM (eligible, not standing)',
      incidents: 'No open P1/P2 incidents for 7 consecutive days', docs: 'Architecture diagrams, IaC repository and pipeline docs handed over',
    };
    out.push({ path: 'handoff/checklists/operational-readiness.md', body: `# Operational readiness review

Hold on ${(U.pd(a.handoffDate) && U.fd(U.addDays(U.pd(a.handoffDate), -7))) || 'handoff - 7 days'}. Support accepts only when every box is checked.

## Acceptance criteria

${a.criteria.map(c => `- [ ] ${crit[c]}`).join('\n')}

## Per service

${services.map(s => `- [ ] **${s.svc}** (${s.owner}, ${s.crit}): runbook ${s.runbook ? '✓' : '✗ missing'}, monitoring ${s.mon ? '✓' : '✗ missing'}`).join('\n')}
${gaps.length ? `\n> **Blocking gaps:** ${gaps.map(s => s.svc).join(', ')}. Assign owners and dates before the review.\n` : ''}${strays.length ? `\n> **Owners missing from the stakeholder register:** ${strays.join(', ')}. Add a named contact for each before the review.\n` : ''}
Signed: Service owner ______ · Support manager ______ · ${a.sponsor} ______
` });

    const respond = { P1: `${a.p1} minutes`, P2: `${a.p2} minutes`, P3: '4 hours', P4: '1 business day' };
    for (const s of services) {
      const slug = U.slug(s.svc);
      const about = /odb|iris/i.test(s.svc) ? 'Epic production database (InterSystems IRIS) with a synchronous mirror. Every Epic client, interface and report depends on it.' :
        /citrix|hyperspace|avd/i.test(s.svc) ? 'Delivers the Hyperspace client to clinical and business users through published desktops and apps. Depends on the session hosts, profile storage, Entra ID and the Epic app tier.' :
        /interconnect|web/i.test(s.svc) ? 'Web services layer for MyChart, Haiku/Canto/Rover, and web-service interfaces. Depends on the web servers, the load balancer and their certificates, and the ODB.' :
        /interface|bridges/i.test(s.svc) ? 'HL7 and API interfaces between Epic and partner systems (labs, radiology, billing). Depends on the interface engine, firewall rules and partner endpoints.' :
        /clarity|caboodle|report/i.test(s.svc) ? 'Nightly ETL from the ODB to the Clarity and Caboodle reporting databases. Depends on the ODB, the ETL servers and SQL Server.' :
        /network|expressroute/i.test(s.svc) ? 'Hub-and-spoke network, Azure Firewall, ExpressRoute with VPN failover, and private DNS. Every Azure workload depends on it.' :
        /backup|dr/i.test(s.svc) ? 'Azure Backup and Site Recovery for the Epic estate, with DR to the secondary region.' :
        /print/i.test(s.svc) ? 'Clinical printing (labels, wristbands, orders) through Epic Print Service and the print servers. Depends on printer drivers, queues and network reachability to the units.' :
        `${s.svc} as handed to ${s.owner}.`;
      const tips = /odb|iris/i.test(s.svc) ? ['Check mirror status: `iris list` and the Mirror Monitor; confirm primary and backup members', 'Check journal space and WIJ volume free space', 'Review SystemPerformance (pButtons) for latency spikes', 'Never fail over the mirror without the Epic ODB on-call'] :
        /citrix|hyperspace|avd/i.test(s.svc) ? ['Check Director/AVD Insights for failed logons and host load', 'Put unhealthy hosts in maintenance mode; reboot drained hosts', 'Verify autoscale schedule and minimum hosts', 'Check Hyperdrive version consistency across the catalog'] :
        /interface|bridges/i.test(s.svc) ? ['Find the stopped interface in Bridges monitor; note queue depth', 'Test partner connectivity across the firewall (Test-NetConnection to port)', 'Restart the interface; confirm ACKs resume', 'Escalate to the partner if the remote end is down; record message backlog'] :
        /network|expressroute/i.test(s.svc) ? ['Check ExpressRoute circuit and BGP status (Get-AzExpressRouteCircuitPeeringConfig)', 'Check VPN failover tunnel state', 'Review Azure Firewall logs for denies on the affected flow', 'Open Sev A with Microsoft and the carrier if the circuit is down'] :
        /backup|dr/i.test(s.svc) ? ['Check vault job failures and replication health', 'Retry failed backup job; check VM agent and snapshot extension', 'If replication is critical, re-enable protection', 'Never run a production failover without the incident commander'] :
        /interconnect|web/i.test(s.svc) ? ['Check load balancer backend health and which web servers are out of rotation', 'Check the Interconnect service and IIS app pools on the failing servers; recycle one server at a time', 'Check TLS certificate expiry on the listener and the web servers', 'Confirm the ODB is reachable from the web tier before escalating to Epic'] :
        /clarity|caboodle|report/i.test(s.svc) ? ['Check the ETL run status in the Clarity console; note the failed package', 'Check SQL Server free space and blocking on the reporting databases', 'Re-run the failed package after the cause is fixed', 'Tell report owners about data latency if the ETL misses its window'] :
        /print/i.test(s.svc) ? ['Find whether one printer, one unit or all printing is failing', 'Check the Epic Print Service and the print spooler on the print servers', 'Clear stuck jobs and restart the queue', 'Switch the unit to its backup printer while fixing'] :
        ['Check Azure Resource Health and Service Health', 'Review recent changes in the pipeline history', 'Check logs in the security workspace', 'Escalate to the service owner'];
      out.push({ path: `handoff/runbooks/${slug}.md`, body: `# Runbook: ${s.svc}

**Owner:** ${s.owner} · **Priority:** ${s.crit} · **Tickets:** ${a.itsm} queue \`${slug}\` · **Paging:** ${a.oncall}
${s.runbook ? '' : '\n> Status: draft. The owner must complete and review this runbook before handoff.\n'}
## Service overview

${about}

${s.owner} confirms the user groups and upstream and downstream systems at the readiness review.

## Health checks

${s.mon ? `- Azure Monitor alerts for this service page ${a.oncall} and post in ${a.chat}.\n- Dashboard: the service's workbook in the security Log Analytics workspace.\n` : '- **No monitoring yet: blocking item for handoff**\n'}- Daily: confirm green status at shift start.

## Common incidents

${tips.map((t, i) => `${i + 1}. ${t}`).join('\n')}

## Escalation

Tier 2 on-call → ${s.owner} → vendor support. ${s.crit} target response ${respond[s.crit] || respond.P3}; bridge in ${a.chat}.

## Changes

All infrastructure changes go through the IaC pipeline; emergency changes need the incident commander and a follow-up pull request within 24 hours.
` });
    }

    out.push({ path: 'handoff/docs/stakeholder-register.csv', body: U.csv([['name', 'group', 'role', 'contact', 'raci_rows'], ...people.map(p => [p.name, GROUP[p.group] || p.group, p.role, p.contact, acts.filter(r => [r[2], r[4], r[6], r[8]].some(x => String(x).includes(p.name))).length])]) });
    return out;
  }

  window.WIZARDS.push(W);
})();
