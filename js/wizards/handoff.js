// Wizard 6: Stakeholder partnering, RACI, communications, runbooks and handoff to support.
// Project type 'general' (any IT / cloud project) or 'epic' (Epic on Azure, healthcare wording).
(() => {
  const U = window.U;

  // Defaults that change with the project type. Switching type replaces a field only while it still holds the other type's defaults.
  const PRESET = {
    epic: {
      project: 'Epic on Azure',
      chat: 'Teams: #epic-azure-ops',
      people: [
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
      ],
      cadence: ['daily', 'weekly', 'biweekly', 'clinical', 'security'],
      services: [
        { svc: 'Epic ODB (IRIS)', owner: 'Epic ODB team', crit: 'P1', runbook: true, mon: true },
        { svc: 'Hyperspace (Citrix)', owner: 'End-user computing', crit: 'P1', runbook: true, mon: true },
        { svc: 'Interconnect / web', owner: 'Epic technical', crit: 'P1', runbook: true, mon: true },
        { svc: 'Interfaces (Bridges)', owner: 'Integration team', crit: 'P1', runbook: true, mon: false },
        { svc: 'Clarity / Caboodle', owner: 'Reporting team', crit: 'P3', runbook: false, mon: true },
        { svc: 'Azure network & ExpressRoute', owner: 'Cloud platform team', crit: 'P1', runbook: true, mon: true },
        { svc: 'Backup & DR', owner: 'Cloud platform team', crit: 'P2', runbook: true, mon: true },
        { svc: 'Print', owner: 'End-user computing', crit: 'P2', runbook: false, mon: false },
      ],
      tiers: [
        { tier: 'Tier 1', team: 'Service desk', hours: '24x7', scope: 'Triage, known-error fixes, password/Citrix sessions' },
        { tier: 'Tier 2', team: 'Cloud operations / EUC', hours: '24x7 on-call', scope: 'Runbook execution, Azure resource health, Citrix hosts' },
        { tier: 'Tier 3', team: 'Platform engineering, Epic ODB', hours: 'On-call', scope: 'Root cause, IaC changes, IRIS issues' },
        { tier: 'Vendor', team: 'Epic, Microsoft Unified, Citrix', hours: '24x7 Sev A', scope: 'Product defects, platform incidents' },
      ],
    },
    general: {
      project: 'Azure migration',
      chat: 'Teams: #project-ops',
      people: [
        { name: 'Business owner', group: 'business', role: 'Requirements, priorities, business sign-off', contact: 'Product owner' },
        { name: 'Key users', group: 'business', role: 'User acceptance testing and go-live validation', contact: 'Business lead' },
        { name: 'Application team', group: 'it', role: 'Application build, configuration and testing', contact: 'App lead' },
        { name: 'Information security', group: 'security', role: 'Risk assessment, control evidence', contact: 'CISO' },
        { name: 'Privacy office', group: 'security', role: 'Personal data handling, data processing agreements', contact: 'Privacy officer' },
        { name: 'Cloud platform team', group: 'it', role: 'Azure landing zone, IaC, pipelines', contact: 'Platform lead' },
        { name: 'Service desk', group: 'it', role: 'Tier 1 support', contact: 'Service desk manager' },
        { name: 'Integration team', group: 'it', role: 'APIs, integrations and partner connectivity', contact: 'Integration lead' },
        { name: 'Software vendor', group: 'vendor', role: 'Product support and defects', contact: 'Account manager' },
      ],
      cadence: ['daily', 'weekly', 'biweekly', 'business', 'security'],
      services: [
        { svc: 'Web application', owner: 'Application team', crit: 'P1', runbook: true, mon: true },
        { svc: 'Database', owner: 'Application team', crit: 'P1', runbook: true, mon: true },
        { svc: 'APIs & integrations', owner: 'Integration team', crit: 'P2', runbook: true, mon: false },
        { svc: 'Identity & SSO', owner: 'Cloud platform team', crit: 'P1', runbook: true, mon: true },
        { svc: 'Reporting', owner: 'Application team', crit: 'P3', runbook: false, mon: true },
        { svc: 'Azure network & ExpressRoute', owner: 'Cloud platform team', crit: 'P1', runbook: true, mon: true },
        { svc: 'Backup & DR', owner: 'Cloud platform team', crit: 'P2', runbook: true, mon: true },
      ],
      tiers: [
        { tier: 'Tier 1', team: 'Service desk', hours: '24x7', scope: 'Triage, known-error fixes, password resets, access requests' },
        { tier: 'Tier 2', team: 'Cloud operations / application support', hours: '24x7 on-call', scope: 'Runbook execution, Azure resource health, application restarts' },
        { tier: 'Tier 3', team: 'Platform engineering, application team', hours: 'On-call', scope: 'Root cause, IaC and code changes' },
        { tier: 'Vendor', team: 'Software vendor, Microsoft Unified', hours: '24x7 Sev A', scope: 'Product defects, platform incidents' },
      ],
    },
  };
  const kind = a => a.type === 'general' ? 'general' : 'epic'; // answers saved before the type field existed are Epic
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const clone = x => JSON.parse(JSON.stringify(x));
  function switchType(a, prev) {
    const from = PRESET[prev === 'general' ? 'general' : 'epic'], to = PRESET[kind(a)];
    for (const k of Object.keys(to)) if (same(a[k], from[k])) a[k] = clone(to[k]);
    const swap = kind(a) === 'general' ? ['clinical', 'business'] : ['business', 'clinical'];
    a.cadence = a.cadence.map(c => c === swap[0] ? swap[1] : c);
    return true; // redraw: tables and option lists changed
  }

  const GROUP = { epic: 'Epic', business: 'Business', security: 'Security', clinical: 'Clinical', it: 'IT', vendor: 'Vendor', exec: 'Executive' };
  const groupOpts = a => Object.entries(GROUP).filter(([g]) => kind(a) === 'epic' ? g !== 'business' : g !== 'epic' && g !== 'clinical');
  const MEET = [['daily', 'Daily stand-up'], ['weekly', 'Weekly technical sync'], ['biweekly', 'Biweekly steering'], ['clinical', 'Monthly clinical advisory'], ['business', 'Monthly business review'], ['security', 'Monthly security review']];

  const W = {
    id: 'handoff', name: 'Stakeholders, runbooks & handoff', tag: 'RACI, comms plan, runbooks, support model',
    blurb: 'Line up technical teams, security and business (or clinical) stakeholders for any IT project, with an Epic / healthcare option; generate a RACI, communication cadence, support model and one runbook per service, then gate the handoff with an operational readiness checklist.',
    steps: [
      { title: 'Project', fields: [
        { id: 'type', label: 'Project type', type: 'select', options: [['general', 'General IT / cloud project'], ['epic', 'Epic / healthcare']], def: 'epic', onSet: switchType,
          help: 'Sets the default stakeholders, services and wording. Tables you have already edited are kept.' },
        { id: 'project', label: 'Project name', type: 'text', def: PRESET.epic.project, req: true },
        { id: 'sponsor', label: 'Executive sponsor', type: 'text', def: 'CIO' },
        { id: 'handoffDate', label: 'Support handoff date', type: 'date', def: () => U.iso(U.addDays(U.today(), 201)) },
        { id: 'itsm', label: 'ITSM tool', type: 'select', options: ['ServiceNow', 'Jira Service Management', 'Cherwell', 'Ivanti'], def: 'ServiceNow' },
        { id: 'oncall', label: 'On-call / paging', type: 'select', options: ['PagerDuty', 'ServiceNow On-Call', 'Opsgenie', 'xMatters'], def: 'PagerDuty' },
        { id: 'chat', label: 'Team channel', type: 'text', def: PRESET.epic.chat },
      ] },
      { title: 'Stakeholders', fields: [
        { id: 'people', label: 'Stakeholder register', type: 'table', def: PRESET.epic.people,
          cols: [{ key: 'name', label: 'Stakeholder', w: 18 }, { key: 'group', label: 'Group', type: 'select', options: groupOpts }, { key: 'role', label: 'Role', w: 30 }, { key: 'contact', label: 'Contact', w: 16 }],
          check: rows => rows.length ? '' : 'Add at least one stakeholder' },
        { id: 'cadence', label: 'Meetings', type: 'multi', options: a => MEET.filter(([m]) => m !== (kind(a) === 'epic' ? 'business' : 'clinical')), def: PRESET.epic.cadence },
      ] },
      { title: 'Services', help: 'Each service gets an owner, a runbook and monitoring before support accepts it.', fields: [
        { id: 'services', label: 'Services handed to support', type: 'table', def: PRESET.epic.services,
          cols: [{ key: 'svc', label: 'Service', w: 20 }, { key: 'owner', label: 'Owner', w: 18 }, { key: 'crit', label: 'Priority', type: 'select', options: ['P1', 'P2', 'P3', 'P4'] }, { key: 'runbook', label: 'Runbook', type: 'check' }, { key: 'mon', label: 'Monitored', type: 'check' }],
          check: rows => rows.some(r => !r.svc) ? 'Every row needs a service name' : '' },
      ] },
      { title: 'Support model', fields: [
        { id: 'tiers', label: 'Support tiers', type: 'table', def: PRESET.epic.tiers,
          cols: [{ key: 'tier', label: 'Tier', w: 7 }, { key: 'team', label: 'Team', w: 22 }, { key: 'hours', label: 'Hours', w: 12 }, { key: 'scope', label: 'Scope', w: 36 }] },
        { id: 'p1', label: 'P1 response target (minutes)', type: 'number', def: 15, min: 1 },
        { id: 'p2', label: 'P2 response target (minutes)', type: 'number', def: 30, min: 1 },
        { id: 'hypercare', label: 'Hypercare before steady state (days)', type: 'number', def: 21, min: 0 },
        { id: 'criteria', label: 'Acceptance criteria for handoff', type: 'multi', options: [['runbooks', 'Runbooks reviewed by support'], ['monitoring', 'Monitoring and alert routing live'], ['training', 'Support staff trained / shadowed'], ['kb', 'Knowledge articles published'], ['dr', 'DR test passed'], ['access', 'Support access via PIM granted'], ['incidents', 'No open P1/P2 for 7 days'], ['docs', 'Architecture and IaC repo documented']], def: ['runbooks', 'monitoring', 'training', 'kb', 'dr', 'access', 'incidents', 'docs'] },
      ] },
    ],
    files: build,
  };

  // Runbook content by service name, first match wins: [pattern, overview, common incidents].
  const NETWORK = [/network|expressroute/i, 'Hub-and-spoke network, Azure Firewall, ExpressRoute with VPN failover, and private DNS. Every Azure workload depends on it.',
    ['Check ExpressRoute circuit and BGP status (Get-AzExpressRouteCircuitPeeringConfig)', 'Check VPN failover tunnel state', 'Review Azure Firewall logs for denies on the affected flow', 'Open Sev A with Microsoft and the carrier if the circuit is down']];
  const BACKUP_TIPS = ['Check vault job failures and replication health', 'Retry failed backup job; check VM agent and snapshot extension', 'If replication is critical, re-enable protection', 'Never run a production failover without the incident commander'];
  const RUNBOOKS = {
    epic: [
      [/odb|iris/i, 'Epic production database (InterSystems IRIS) with a synchronous mirror. Every Epic client, interface and report depends on it.',
        ['Check mirror status: `iris list` and the Mirror Monitor; confirm primary and backup members', 'Check journal space and WIJ volume free space', 'Review SystemPerformance (pButtons) for latency spikes', 'Never fail over the mirror without the Epic ODB on-call']],
      [/citrix|hyperspace|avd/i, 'Delivers the Hyperspace client to clinical and business users through published desktops and apps. Depends on the session hosts, profile storage, Entra ID and the Epic app tier.',
        ['Check Director/AVD Insights for failed logons and host load', 'Put unhealthy hosts in maintenance mode; reboot drained hosts', 'Verify autoscale schedule and minimum hosts', 'Check Hyperdrive version consistency across the catalog']],
      [/interconnect|web/i, 'Web services layer for MyChart, Haiku/Canto/Rover, and web-service interfaces. Depends on the web servers, the load balancer and their certificates, and the ODB.',
        ['Check load balancer backend health and which web servers are out of rotation', 'Check the Interconnect service and IIS app pools on the failing servers; recycle one server at a time', 'Check TLS certificate expiry on the listener and the web servers', 'Confirm the ODB is reachable from the web tier before escalating to Epic']],
      [/interface|bridges/i, 'HL7 and API interfaces between Epic and partner systems (labs, radiology, billing). Depends on the interface engine, firewall rules and partner endpoints.',
        ['Find the stopped interface in Bridges monitor; note queue depth', 'Test partner connectivity across the firewall (Test-NetConnection to port)', 'Restart the interface; confirm ACKs resume', 'Escalate to the partner if the remote end is down; record message backlog']],
      [/clarity|caboodle|report/i, 'Nightly ETL from the ODB to the Clarity and Caboodle reporting databases. Depends on the ODB, the ETL servers and SQL Server.',
        ['Check the ETL run status in the Clarity console; note the failed package', 'Check SQL Server free space and blocking on the reporting databases', 'Re-run the failed package after the cause is fixed', 'Tell report owners about data latency if the ETL misses its window']],
      NETWORK,
      [/backup|dr/i, 'Azure Backup and Site Recovery for the Epic estate, with DR to the secondary region.', BACKUP_TIPS],
      [/print/i, 'Clinical printing (labels, wristbands, orders) through Epic Print Service and the print servers. Depends on printer drivers, queues and network reachability to the units.',
        ['Find whether one printer, one unit or all printing is failing', 'Check the Epic Print Service and the print spooler on the print servers', 'Clear stuck jobs and restart the queue', 'Switch the unit to its backup printer while fixing']],
    ],
    general: [
      NETWORK,
      [/backup|\bdr\b|disaster/i, 'Azure Backup and Site Recovery for the project workloads, with DR to the secondary region.', BACKUP_TIPS],
      [/database|\bsql\b|\bdb\b|postgres|mysql|cosmos/i, 'Production database for the application. The application, integrations and reports depend on it.',
        ['Check database health, CPU / DTU use, storage free space and failover group state', 'Look for blocking, long-running queries and connection-pool exhaustion', 'Confirm the latest automated backup and the point-in-time restore window', 'Never fail over or restore production without the incident commander and the application owner']],
      [/identity|sso|entra|login|auth/i, 'Sign-in for users and services through Microsoft Entra ID: single sign-on, conditional access and managed identities. Every service depends on it.',
        ['Check Entra sign-in logs for the failing user or app; note the error code', 'Check the audit log for recently changed conditional access policies', 'Check app registration secrets and certificates for expiry', 'Check Entra service health before escalating']],
      [/interface|integration|\bapis?\b|queue|service bus/i, 'APIs and integrations between the application and partner systems. Depends on the integration platform, firewall rules and partner endpoints.',
        ['Find the failing flow (API Management analytics, Logic App runs or the Service Bus dead-letter queue); note the backlog', 'Test partner connectivity across the firewall (Test-NetConnection to port)', 'Resubmit failed messages after the cause is fixed', 'Escalate to the partner if the remote end is down; record the backlog']],
      [/report|\bbi\b|analytics|warehouse/i, 'Scheduled data loads into the reporting store and the reports built on it. Depends on the database, the pipelines and the reporting platform.',
        ['Check the pipeline or refresh run history; note the failed step', 'Check source and target database free space and blocking', 'Re-run the failed load after the cause is fixed', 'Tell report owners about data latency if the load misses its window']],
      [/web|app|portal|site/i, 'User-facing application tier. Depends on the app hosts, the load balancer or Application Gateway and their certificates, identity, and the database.',
        ['Check Application Insights for failed requests, exceptions and dependency failures', 'Check load balancer / Application Gateway backend health; restart one instance at a time', 'Check TLS certificate expiry on the listener', 'Roll back the last release through the pipeline if errors started with a deployment']],
      [/print/i, 'Printing through the print servers or Universal Print. Depends on printer drivers, queues and network reachability to the sites.',
        ['Find whether one printer, one site or all printing is failing', 'Check the print spooler or the Universal Print connector', 'Clear stuck jobs and restart the queue', 'Point users to a backup printer while fixing']],
    ],
  };

  function build(a) {
    const out = [];
    const epicType = kind(a) === 'epic';
    const people = a.people.filter(r => r.name);
    const services = a.services.filter(s => s.svc);
    const by = g => people.filter(p => p.group === g).map(p => p.name);
    const pick = (g, fb) => by(g)[0] || fb;
    const named = (re, fb) => people.find(p => re.test(p.name))?.name || fb;
    const plat = named(/platform|cloud/i, 'Cloud platform team');
    const sec = pick('security', 'Information security');
    const desk = named(/desk/i, 'Service desk');
    // lead = the application's technical team; biz = the people who validate it works (clinical or business)
    const lead = epicType ? pick('epic', 'Epic team') : named(/applica|\bapp\b|product|develop/i, 'Application team');
    const biz = epicType ? pick('clinical', 'Clinical lead') : pick('business', 'Business owner');

    const acts = [
      ['Landing zone, network, ExpressRoute', 'R', plat, 'A', 'Infrastructure manager', 'C', sec, 'I', lead],
      ['IaC repository and pipelines', 'R', plat, 'A', 'Infrastructure manager', 'C', sec, 'I', desk],
      epicType ? ['HIPAA controls and evidence', 'R', sec, 'A', 'CISO', 'C', plat, 'I', a.sponsor]
        : ['Security and compliance controls and evidence', 'R', sec, 'A', 'CISO', 'C', plat, 'I', a.sponsor],
      epicType ? ['Epic sizing and architecture sign-off', 'R', lead, 'A', 'Epic TS', 'C', plat, 'I', a.sponsor]
        : ['Solution sizing and architecture sign-off', 'R', lead, 'A', 'Solution architect', 'C', plat, 'I', a.sponsor],
      ['Backup, DR design and tests', 'R', plat, 'A', 'Infrastructure manager', 'C', lead, 'I', biz],
      epicType ? ['Downtime procedures and clinical validation', 'R', biz, 'A', 'CMIO', 'C', lead, 'I', desk]
        : ['User acceptance testing and business validation', 'R', named(/key user|tester|uat/i, biz), 'A', biz, 'C', lead, 'I', desk],
      ['Cutover go/no-go', 'R', 'Cutover lead', 'A', a.sponsor, 'C', `${lead}, ${biz}, ${sec}`, 'I', 'All staff'],
      ['Runbooks and knowledge articles', 'R', plat, 'A', 'Service owner', 'C', desk, 'I', lead],
      ['Steady-state support', 'R', desk, 'A', 'IT operations manager', 'C', plat, 'I', a.sponsor],
    ];
    out.push({ path: 'handoff/docs/raci.md', body: `# RACI: ${a.project}

R = responsible, A = accountable (one per row), C = consulted, I = informed.

${U.md(['Activity', 'Responsible', 'Accountable', 'Consulted', 'Informed'], acts.map(r => [r[0], r[2], r[4], r[6], r[8]]))}
## Stakeholders by group

${Object.entries(GROUP).filter(([g]) => by(g).length).map(([g, n]) => `- **${n}:** ${by(g).join(', ')}`).join('\n')}
` });

    const meet = {
      daily: ['Daily stand-up', 'Daily, 15 min', epicType ? 'Project team, platform, Epic technical' : 'Project team, platform, application team', 'Blockers, today\'s changes'],
      weekly: ['Technical sync', 'Weekly, 60 min', `${lead}, ${plat}, integration`, 'Design decisions, test results, risks'],
      biweekly: ['Steering committee', 'Every 2 weeks, 45 min', `${a.sponsor}, leads of each group`, 'Status, decisions, budget, go/no-go gates'],
      clinical: ['Clinical advisory', 'Monthly, 60 min', `${by('clinical').join(', ') || biz}`, 'Downtime plans, validation scripts, training'],
      business: ['Business review', 'Monthly, 60 min', `${by('business').join(', ') || biz}`, 'Scope, acceptance tests, training, change impact'],
      security: ['Security review', 'Monthly, 45 min', `${by('security').join(', ') || sec}, ${plat}`, 'Control evidence, findings, exceptions'],
    };
    const golive = epicType ? [
      ['T-30d', 'All clinical staff', 'Go-live date, downtime window, what changes', 'Email + intranet', 'Communications'],
      ['T-14d', 'Unit managers', 'Downtime procedures, BCA report locations, super-user roster', 'Manager huddles', biz],
      ['T-3d', 'All staff', 'Reminder, downtime start time, help line', 'Email + screensaver', 'Communications'],
      ['T-0 start', 'All staff', 'Downtime started; use downtime procedures', 'Overhead page + Teams', 'Command center'],
      ['T-0 end', 'All staff', 'Epic available; back-load downtime documentation', 'Overhead page + Teams', 'Command center'],
      ['Daily during hypercare', 'Steering + unit managers', 'Issues fixed, open issues, known workarounds', 'Email', 'Cutover lead'],
    ] : [
      ['T-30d', 'All users', 'Go-live date, outage window, what changes', 'Email + intranet', 'Communications'],
      ['T-14d', 'Managers and key users', 'Cutover plan, workarounds during the outage, key-user roster', 'Manager briefings', biz],
      ['T-3d', 'All users', 'Reminder, outage start time, help line', 'Email + intranet banner', 'Communications'],
      ['T-0 start', 'All users', 'Outage started; use the agreed workarounds', 'Teams + status page', 'Command center'],
      ['T-0 end', 'All users', `${a.project} available; report issues to the service desk`, 'Teams + status page', 'Command center'],
      ['Daily during hypercare', 'Steering + managers', 'Issues fixed, open issues, known workarounds', 'Email', 'Cutover lead'],
    ];
    out.push({ path: 'handoff/docs/communication-plan.md', body: `# Communication plan

Channel: ${a.chat} · Tickets: ${a.itsm} · Paging: ${a.oncall}

## Meetings

${U.md(['Forum', 'Cadence', 'Attendees', 'Purpose'], a.cadence.map(c => meet[c]).filter(Boolean))}
## Go-live communications

${U.md(['When', 'Audience', 'Message', 'Channel', 'Owner'], golive)}
## Escalation

1. ${desk} (Tier 1) → 2. on-call Tier 2 via ${a.oncall} → 3. service owner / Tier 3 → 4. incident commander → 5. ${a.sponsor} for ${epicType ? 'clinical-impacting' : 'business-critical'} P1 over 60 minutes.
` });

    out.push({ path: 'handoff/docs/support-model.md', body: `# Support model

Handoff **${(U.pd(a.handoffDate) && U.fd(U.pd(a.handoffDate))) || a.handoffDate}** after ${a.hypercare} days of hypercare.

${U.md(['Tier', 'Team', 'Hours', 'Scope'], a.tiers.map(t => [t.tier, t.team, t.hours, t.scope]))}
## Priorities

${U.md(['Priority', 'Definition', 'Response', 'Update cadence'], [
  ['P1', epicType ? 'Clinical care impacted: Epic down or unusable for a unit/site, critical interface stopped' : 'Business-critical service down or unusable for a site or many users, critical integration stopped', `${a.p1} min`, 'Every 30 min'],
  ['P2', epicType ? 'Degraded: slow Hyperspace, one non-critical interface down, DR replication unhealthy' : 'Degraded: slow application, one non-critical integration down, DR replication unhealthy', `${a.p2} min`, 'Every 2 h'],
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
      const rule = RUNBOOKS[kind(a)].find(([re]) => re.test(s.svc));
      const about = rule ? rule[1] : `${s.svc} as handed to ${s.owner}.`;
      const tips = rule ? rule[2] : ['Check Azure Resource Health and Service Health', 'Review recent changes in the pipeline history', 'Check logs in the security workspace', 'Escalate to the service owner'];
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
