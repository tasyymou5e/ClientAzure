// Wizard 5: Epic on Azure migration: ODB (IRIS/Caché), Hyperspace (Citrix/AVD), Clarity, interfaces, cutover and validation.
(() => {
  const U = window.U;
  const W = {
    id: 'epic', name: 'Epic migration & cutover', tag: 'IRIS/Caché, Hyperspace/Citrix, Clarity, interfaces',
    blurb: 'Plan the move of Epic to Azure: size the ODB, presentation and reporting tiers, inventory interfaces, then produce a dated migration plan, a minute-by-minute cutover runbook with go/no-go and rollback, and technical plus clinical validation checklists.',
    steps: [
      { title: 'Program', fields: [
        { id: 'org', label: 'Organization', type: 'text', def: 'Contoso Health', req: true },
        { id: 'prefix', label: 'Name prefix', type: 'text', def: 'cth', req: true },
        { id: 'goLive', label: 'Go-live date', type: 'date', def: () => U.iso(U.addDays(U.today(), 180)), req: true, check: v => { const d = U.pd(v); return !d ? 'Pick a date' : (d - U.today()) / 864e5 < 60 ? 'Allow at least 60 days to plan, build and rehearse' : ''; } },
        { id: 'current', label: 'Current hosting', type: 'select', options: [['onprem', 'On-premises data center'], ['epic-hosted', 'Epic Hosting'], ['other-cloud', 'Another cloud / colo']], def: 'onprem' },
        { id: 'version', label: 'Epic version', type: 'text', def: 'November 2025' },
        { id: 'primary', label: 'Primary region', type: 'select', options: () => window.LZ_REGIONS, def: 'eastus2' },
        { id: 'secondary', label: 'DR region', type: 'select', options: () => window.LZ_REGIONS, def: 'centralus' },
        { id: 'envs', label: 'Environments moving', type: 'multi', options: ['PRD', 'RPT', 'SUP', 'REL', 'TST', 'POC', 'PLY', 'TRN', 'MST', 'DR'], def: ['PRD', 'RPT', 'SUP', 'REL', 'TST', 'TRN', 'DR'] },
      ] },
      { title: 'Operational database', help: 'Values must come from Epic\'s Hardware Configuration Guide for your organization; these defaults are placeholders.', fields: [
        { id: 'db', label: 'Database platform', type: 'select', options: [['iris', 'InterSystems IRIS'], ['cache', 'Caché (upgrade to IRIS before or during move)']], def: 'iris' },
        { id: 'odbSku', label: 'ODB VM size', type: 'select', options: ['Standard_M128s', 'Standard_M192is_v2', 'Standard_M208ms_v2', 'Standard_M416s_v2', 'Standard_E104ids_v5', 'Standard_E96ds_v5'], def: 'Standard_M192is_v2' },
        { id: 'storage', label: 'ODB storage', type: 'select', options: [['anf', 'Azure NetApp Files Ultra'], ['ultra', 'Ultra Disk'], ['pv2', 'Premium SSD v2']], def: 'anf' },
        { id: 'dbTb', label: 'Database size (TB)', type: 'number', def: 18, min: 1, max: 200 },
        { id: 'growth', label: 'Annual growth (%)', type: 'number', def: 12, min: 0, max: 100 },
        { id: 'zone', label: 'Production mirror in a second zone', type: 'toggle', def: true },
        { id: 'drMirror', label: 'Async DR mirror in DR region', type: 'toggle', def: true },
        { id: 'shadow', label: 'Reporting shadow (RPT) server', type: 'toggle', def: true },
        { id: 'rhel', label: 'Operating system', type: 'select', options: ['RHEL 9.4', 'RHEL 8.10', 'AIX (rehost not possible: replatform to RHEL)'], def: 'RHEL 9.4' },
      ] },
      { title: 'Presentation & reporting', fields: [
        { id: 'presentation', label: 'Hyperspace delivery', type: 'select', options: [['citrix-cloud', 'Citrix DaaS on Azure'], ['citrix-iaas', 'Citrix Virtual Apps (self-managed) on Azure'], ['avd', 'Azure Virtual Desktop (RemoteApp)']], def: 'citrix-cloud' },
        { id: 'users', label: 'Peak concurrent Hyperspace users', type: 'number', def: 4500, min: 10 },
        { id: 'perHost', label: 'Users per session host', type: 'number', def: 18, min: 1, max: 60 },
        { id: 'hostSize', label: 'Session host size', type: 'select', options: ['Standard_D16ads_v5', 'Standard_D32ads_v5', 'Standard_E16ads_v5', 'Standard_D16as_v6'], def: 'Standard_D16ads_v5' },
        { id: 'clarity', label: 'Clarity database', type: 'select', options: [['sqlvm', 'SQL Server on Azure VM'], ['sqlmi', 'Azure SQL Managed Instance (confirm Epic support)'], ['oracle', 'Oracle on Azure VM']], def: 'sqlvm' },
        { id: 'clarityTb', label: 'Clarity size (TB)', type: 'number', def: 22, min: 1 },
        { id: 'caboodle', label: 'Caboodle / Cogito data warehouse', type: 'toggle', def: true },
        { id: 'etl', label: 'Nightly ETL window', type: 'text', def: '22:00-05:00' },
      ] },
      { title: 'Interfaces', help: 'Every feed that touches Epic: HL7, FHIR, APIs, file drops, devices. Each needs a connectivity test and an owner.', fields: [
        { id: 'ifaces', label: 'Interface inventory', type: 'table', def: [
          { name: 'ADT outbound', proto: 'HL7v2/MLLP', engine: 'Bridges', dir: 'out', partner: 'Integration engine (Rhapsody)', crit: 'critical' },
          { name: 'Lab results', proto: 'HL7v2/MLLP', engine: 'Bridges', dir: 'in', partner: 'Reference lab', crit: 'critical' },
          { name: 'Pharmacy dispensing', proto: 'HL7v2/MLLP', engine: 'Bridges', dir: 'both', partner: 'Omnicell', crit: 'critical' },
          { name: 'PACS orders/results', proto: 'HL7v2/MLLP', engine: 'Bridges', dir: 'both', partner: 'PACS vendor', crit: 'high' },
          { name: 'Patient portal API', proto: 'FHIR R4', engine: 'Interconnect', dir: 'both', partner: 'MyChart / apps', crit: 'high' },
          { name: 'Claims 837', proto: 'X12 SFTP', engine: 'Bridges', dir: 'out', partner: 'Clearinghouse', crit: 'high' },
          { name: 'Device integration', proto: 'HL7v2/MLLP', engine: 'Bridges', dir: 'in', partner: 'Capsule / bedside devices', crit: 'critical' },
          { name: 'HIE / Care Everywhere', proto: 'IHE XCA', engine: 'Interconnect', dir: 'both', partner: 'Carequality', crit: 'medium' },
        ], cols: [{ key: 'name', label: 'Interface', w: 16 }, { key: 'proto', label: 'Protocol', w: 11 }, { key: 'engine', label: 'Epic side', type: 'select', options: ['Bridges', 'Interconnect', 'Kuiper', 'Other'] }, { key: 'dir', label: 'Dir', type: 'select', options: [['in', 'In'], ['out', 'Out'], ['both', 'Both']] }, { key: 'partner', label: 'Partner / system', w: 18 }, { key: 'crit', label: 'Criticality', type: 'select', options: ['critical', 'high', 'medium', 'low'] }],
          check: rows => rows.some(r => !r.name) ? 'Every interface needs a name' : '' },
      ] },
      { title: 'Cutover', fields: [
        { id: 'approach', label: 'Data move approach', type: 'select', options: [['mirror', 'Async mirror to Azure, then role switch (minutes of data movement)'], ['restore', 'Backup/restore or storage replication (longer downtime)']], def: 'mirror' },
        { id: 'downtime', label: 'Planned downtime (hours)', type: 'number', def: 6, min: 1, max: 48 },
        { id: 'start', label: 'Downtime starts at', type: 'text', def: '00:00', check: v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? '' : 'HH:MM, 24-hour' },
        { id: 'rehearsals', label: 'Dress rehearsals', type: 'number', def: 2, min: 1, max: 5 },
        { id: 'freeze', label: 'Change freeze before go-live (days)', type: 'number', def: 14, min: 0, max: 60 },
        { id: 'hypercare', label: 'Hypercare (days)', type: 'number', def: 21, min: 0, max: 90 },
        { id: 'commandCenter', label: 'Command center bridge', type: 'text', def: 'Teams: Epic Azure Cutover Bridge' },
      ] },
    ],
    files: build,
  };

  // Windows time zone for the primary region's shift schedule (US regions; others default to UTC).
  const tz = r => /^(eastus|eastus2|eastus3|canadaeast)$/.test(r) ? 'Eastern Standard Time'
    : /^(centralus|northcentralus|southcentralus|canadacentral)$/.test(r) ? 'Central Standard Time'
    : /^westcentralus$/.test(r) ? 'Mountain Standard Time'
    : /^(westus|westus2|westus3)$/.test(r) ? 'Pacific Standard Time' : 'UTC';

  function build(a) {
    const gl = U.pd(a.goLive) || U.addDays(U.today(), 180);
    const d = n => U.fd(U.addDays(gl, n));
    const p = a.prefix;
    const hosts = Math.ceil(a.users / a.perHost), hostsN1 = Math.ceil(hosts * 1.15);
    const dbFuture = +(a.dbTb * (1 + a.growth / 100) ** 3).toFixed(1);
    const out = [];
    const disclaimer = '> Sizing and topology must be confirmed against Epic\'s Hardware Configuration Guide and reviewed by your Epic Technical Services (TS) team and Epic\'s Azure guidance. Values here are planning placeholders.\n';

    const phases = [
      [-180, -150, 'Mobilize', 'Epic TS engagement, Hardware Configuration Guide request, BAA confirmed, landing zone and ExpressRoute ordered'],
      [-150, -105, 'Build foundation', 'Landing zone, connectivity, identity, security baseline, backup and DR (other wizards)'],
      [-105, -75, 'Build Epic tiers', `ODB ${a.odbSku} on ${a.storage.toUpperCase()}, ${hostsN1} ${a.presentation === 'avd' ? 'AVD' : 'Citrix'} hosts, Clarity, Interconnect, print`],
      [-75, -60, 'Non-production move', `${a.envs.filter(e => !['PRD', 'DR', 'RPT'].includes(e)).join(', ') || 'non-prod'} moved and tested; interfaces pointed to Azure test endpoints`],
      [-60, -45, 'Performance & failover tests', 'Epic GenIO storage test, ODB mirror failover, Citrix load test, DR test'],
      [-45, -7, `Dress rehearsals (${a.rehearsals})`, 'Full cutover rehearsals against a refreshed copy; timings fed back into the runbook'],
      [-a.freeze, 0, 'Change freeze', `No non-emergency changes for ${a.freeze} days`],
      [0, 0, 'Go-live', `${a.downtime}h downtime from ${a.start}`],
      [1, a.hypercare, 'Hypercare', `Command center, daily defect review, on-premises kept warm for rollback`],
      [a.hypercare + 1, a.hypercare + 45, 'Decommission', 'Final backups archived, on-premises Epic hardware retired, support handoff completed'],
    ];
    out.push({ path: 'epic/docs/migration-plan.md', body: `# ${a.org}: Epic to Azure migration plan

Go-live **${U.fd(gl)}** · ${a.db === 'iris' ? 'InterSystems IRIS' : 'Caché → IRIS'} · ${a.primary} (DR ${a.secondary}) · Epic ${a.version}

${disclaimer}
## Phases

${U.md(['Phase', 'Start', 'End', 'Outcome'], phases.map(([s, e, n, o]) => [n, d(s), d(e), o]))}
## Rehearsals

${U.md(['#', 'Date', 'Goal'], Array.from({ length: a.rehearsals }, (_, i) => { const off = -45 + Math.round((38 / a.rehearsals) * i); return [i + 1, d(off), i === a.rehearsals - 1 ? `Final: within ${a.downtime}h with clinical validation sign-off` : 'Measure each step; fix failures; update runbook timings']; }))}
## Environments

${a.envs.map(e => `- **${e}**${e === 'PRD' ? ` on ${a.odbSku}${a.zone ? ', synchronous mirror in a second zone' : ''}` : e === 'DR' ? ` async mirror in ${a.secondary}` : e === 'RPT' ? ' reporting shadow' : ''}`).join('\n')}

## Key risks

${U.md(['Risk', 'Mitigation'], [
  ['Storage latency misses Epic\'s ODB requirement', `GenIO test on ${a.storage.toUpperCase()} at -60 days; keep fallback disk layout`],
  ['Interface partner cannot reach new endpoints', `${a.ifaces.length} interfaces in inventory; partner connectivity tests during rehearsals`],
  ['Citrix logon storms at shift change', `${hostsN1} hosts (N+15%), autoscale pre-warmed before 06:30 and 18:30`],
  ['Rollback after go-live loses data', 'Reverse mirror back to on-premises kept until end of hypercare'],
  ['AIX source platform', a.rhel.startsWith('AIX') ? 'Replatform to RHEL first: separate project' : 'Not applicable: already on Linux'],
])}` });

    const [sh, sm] = a.start.split(':').map(Number);
    const t0 = sh * 60 + sm;
    const at = m => U.hm(((t0 + m) % 1440 + 1440) % 1440);
    const dt = a.downtime * 60;
    const mirror = a.approach === 'mirror';
    const steps = [
      [-7 * 1440, 'Go/no-go #1 (T-7d): rehearsal results, open defects, partner readiness', 'Program lead'],
      [-1440, 'Go/no-go #2 (T-24h): mirror in sync, backups verified, staffing confirmed', 'Program lead'],
      [-240, 'Downtime procedures distributed to units; BCA (business continuity access) reports run and verified', 'Clinical ops'],
      [-120, 'Final mirror lag check (< 1 min); freeze interface configuration changes', 'Epic ODB'],
      [-30, `Open command center: ${a.commandCenter}`, 'Cutover lead'],
      [0, 'Downtime begins: users logged off Hyperspace, Citrix/AVD access disabled', 'Presentation'],
      [10, 'Stop inbound interfaces at the engine; queue messages (do not drop)', 'Integration'],
      [20, 'Confirm ODB journal quiet; stop on-premises Epic services', 'Epic ODB'],
      ...(mirror ? [
        [30, 'Verify Azure mirror member caught up to final journal file', 'Epic ODB'],
        [40, 'Promote Azure mirror member to primary; establish zone mirror and DR mirror', 'Epic ODB'],
      ] : [
        [30, 'Take final backup / storage snapshot; start transfer to Azure', 'Epic ODB'],
        [Math.round(dt * 0.45), 'Restore complete; integrity check; start instance', 'Epic ODB'],
      ]),
      [Math.round(dt * 0.35), 'Repoint DNS (CNAMEs for Hyperspace, Interconnect, print, web) to Azure', 'Network'],
      [Math.round(dt * 0.4), 'Start Interconnect, web services, print, background jobs', 'Epic app'],
      [Math.round(dt * 0.5), 'Technical validation (checklist part A)', 'Technical team'],
      [Math.round(dt * 0.6), 'Release interface queues; verify ACKs per interface', 'Integration'],
      [Math.round(dt * 0.7), 'Clinical validation by super-users (checklist part B)', 'Clinical'],
      [Math.round(dt * 0.85), 'Go/no-go #3: proceed or roll back (last safe rollback point)', 'Exec sponsor'],
      [dt, 'Downtime ends: open access to all users; announce', 'Cutover lead'],
      [dt + 60, 'Back-load downtime documentation; Clarity ETL resumes next window', 'Clinical / reporting'],
    ];
    out.push({ path: 'epic/runbooks/cutover-runbook.md', body: `# Cutover runbook: ${U.fd(gl)}

Downtime **${at(0)} to ${at(dt)}** (${a.downtime}h) · Approach: ${mirror ? 'async mirror role switch' : 'backup/restore'} · Bridge: ${a.commandCenter}

${disclaimer}
${U.md(['T', 'Clock', 'Step', 'Owner', 'Done'], steps.map(([m, s, o]) => [m <= -1440 ? `T-${Math.round(-m / 1440)}d` : m < 0 ? `T-${-m}m` : `T+${m}m`, m <= -1440 ? d(Math.round(m / 1440)) : at(m), s, o, '☐']))}
## Go / no-go criteria

- All Tier 0 validations pass; no open severity-1 defects.
- Every **critical** interface (${a.ifaces.filter(i => i.crit === 'critical').map(i => i.name).join(', ') || 'none'}) shows message flow and ACKs.
- ODB mirror healthy (${a.zone ? 'zone mirror synchronous' : 'single node'}${a.drMirror ? `, DR async to ${a.secondary}` : ''}).
- Hyperspace logon under 30 seconds on 3 sample workstations per site.

## Rollback (decision by ${at(Math.round(dt * 0.85))})

1. Exec sponsor calls rollback on the bridge; log the reason and time.
2. Stop Azure Epic services and interfaces; queue inbound messages.
3. ${mirror ? 'Promote the on-premises member (kept as async mirror of Azure) back to primary.' : 'Restart on-premises instance from the untouched pre-cutover state.'}
4. Revert DNS records (TTL lowered to 300s at T-48h).
5. Re-enable on-premises Citrix; release interface queues to on-premises; validate with checklist part A.
6. Any data entered in Azure after promotion must be reconciled manually from downtime logs.
` });

    const tech = [
      'ODB instance up; mirror status shows primary/backup/async as designed',
      'Journal and WIJ on correct volumes; latency within Epic target (pButtons/SystemPerformance)',
      'Interconnect: test web service calls return 200; MyChart login works',
      'Hyperspace launch from Citrix/AVD at each site; printing to 3 printers per site (labels, wristbands, scripts)',
      'Clarity: ETL connection test; one report runs',
      'Each interface: test message sent and ACK received (see inventory)',
      'Backups: first ODB backup from the mirror backup member scheduled and freeze/thaw tested',
      'Monitoring: alerts firing to on-call; dashboards show Azure endpoints',
      'Security: Defender shows no new high alerts; PHI storage private only',
      'Time sync (chrony) and DNS resolution correct on all Epic servers',
    ];
    const clin = [
      'Register a test patient, admit, transfer, discharge (ADT flows to downstream)',
      'Place and result a lab order end to end',
      'Medication order, verify, dispense (pharmacy cabinet receives)',
      'Radiology order reaches PACS; result returns',
      'Barcode medication administration on a test patient',
      'Clinical documentation: note, flowsheet, sign',
      'Ambulatory: schedule, check-in, e-prescribe (test pharmacy)',
      'ED tracking board updates in real time',
      'Charge drops and claim generation in a test batch',
      'Care Everywhere query returns outside records',
    ];
    out.push({ path: 'epic/checklists/validation.md', body: `# Validation checklist

Use in every rehearsal and at go-live. Record initials and time.

## A. Technical

${tech.map(t => `- [ ] ${t}`).join('\n')}

## B. Clinical (super-users, test patients only)

${clin.map(t => `- [ ] ${t}`).join('\n')}

## C. Interfaces

${U.md(['Interface', 'Protocol', 'Direction', 'Partner', 'Criticality', 'Test msg', 'ACK', 'Initials'], a.ifaces.map(i => [i.name, i.proto, i.dir, i.partner, i.crit, '☐', '☐', '']))}
Sign-off: Technical lead ______ · Clinical lead (CMIO/CNIO) ______ · Time ______
` });

    out.push({ path: 'epic/inventory/interfaces.csv', body: U.csv([['interface', 'protocol', 'epic_side', 'direction', 'partner', 'criticality', 'source_endpoint', 'azure_endpoint', 'firewall_rule', 'owner', 'tested'], ...a.ifaces.map(i => [i.name, i.proto, i.engine, i.dir, i.partner, i.crit, '', '', '', '', 'no'])]) });

    // ANF volumes per ODB node: [name, TiB, MiB/s]. Ultra gives 128 MiB/s per provisioned TiB.
    const vols = a.storage === 'anf'
      ? [['db', Math.ceil(dbFuture * 1.2), 2048], ['jrn', Math.max(2, Math.ceil(a.dbTb * 0.15)), 512], ['wij', 1, 256]]
      : [];
    const nodeCount = 1 + (a.zone ? 1 : 0) + (a.shadow ? 1 : 0);
    const poolTb = Math.max(vols.reduce((s, v) => s + v[1], 0) * nodeCount, Math.ceil(vols.reduce((s, v) => s + v[2], 0) * nodeCount / 128));
    const diskGb = Math.ceil((dbFuture * 1.2 * 1024) / 8);
    const gen2 = a.rhel.startsWith('RHEL 8') ? '810-gen2' : '94_gen2';
    out.push({ path: 'epic/terraform/providers.tf', body: `${U.banner('Epic migration')}
terraform {
  required_version = ">= 1.6"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }${a.presentation === 'avd' ? `
    azuread = { source = "hashicorp/azuread", version = "~> 3.0" }` : ''}
  }
}

provider "azurerm" {
  features {}
  subscription_id = var.subscription_id
}

variable "subscription_id" { type = string }
` });
    out.push({ path: 'epic/terraform/odb.tf', body: `${U.banner('Epic migration')}
# ODB tier. Confirm VM size, storage layout and throughput with Epic's Hardware Configuration Guide.
# Before the first apply, register host encryption once per subscription (takes about 15 minutes):
#   az feature register --namespace Microsoft.Compute --name EncryptionAtHost
#   az provider register -n Microsoft.Compute${a.storage === 'anf' ? '\n#   az provider register -n Microsoft.NetApp' : ''}
variable "odb_subnet_id" { type = string }
variable "admin_ssh_key" { type = string }
${a.storage === 'anf' ? `variable "anf_subnet_id" {
  description = "Subnet delegated to Microsoft.NetApp/volumes"
  type        = string
}

variable "odb_subnet_cidr" {
  description = "Address range of the ODB subnet: the only clients allowed to mount the database volumes"
  type        = string
}
` : ''}
locals {
  tags = { workload = "epic-odb", data_classification = "PHI", managed_by = "terraform" }
  # The nodes sit in different zones, so a proximity placement group would conflict; zone pinning keeps latency low.
  nodes = {
    "odb-prd-a" = { zone = "1", role = "primary" }${a.zone ? `
    "odb-prd-b" = { zone = "2", role = "mirror-backup" }` : ''}${a.shadow ? `
    "odb-rpt"   = { zone = "3", role = "reporting-shadow" }` : ''}
  }
}

resource "azurerm_resource_group" "odb" {
  name     = "rg-${p}-epic-odb-${a.primary}"
  location = ${U.q(a.primary)}
  tags     = local.tags
}

resource "azurerm_network_interface" "odb" {
  for_each                       = local.nodes
  name                           = "nic-\${each.key}"
  location                       = azurerm_resource_group.odb.location
  resource_group_name            = azurerm_resource_group.odb.name
  accelerated_networking_enabled = true
  tags                           = local.tags

  ip_configuration {
    name      = "ipconfig1"
    subnet_id = var.odb_subnet_id
    # Azure keeps a dynamic address for the life of the NIC; record it in DNS for the mirror configuration.
    private_ip_address_allocation = "Dynamic"
  }
}

resource "azurerm_linux_virtual_machine" "odb" {
  for_each                        = local.nodes
  name                            = "vm-${p}-\${each.key}"
  location                        = azurerm_resource_group.odb.location
  resource_group_name             = azurerm_resource_group.odb.name
  size                            = ${U.q(a.odbSku)}
  zone                            = each.value.zone
  admin_username                  = "epicadmin"
  network_interface_ids           = [azurerm_network_interface.odb[each.key].id]
  encryption_at_host_enabled      = true
  disable_password_authentication = true
  tags                            = merge(local.tags, { epic_role = each.value.role })
${a.storage === 'ultra' ? `
  additional_capabilities {
    ultra_ssd_enabled = true
  }
` : ''}
  admin_ssh_key {
    username   = "epicadmin"
    public_key = var.admin_ssh_key
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Premium_ZRS"
    disk_size_gb         = 256
  }

  source_image_reference {
    publisher = "RedHat"
    offer     = "RHEL"
    sku       = ${U.q(gen2)} # ${a.rhel}, Generation 2 (M-series v2 runs only Generation 2 images)
    version   = "latest"
  }
}
${a.storage === 'anf' ? `
resource "azurerm_netapp_account" "epic" {
  name                = "anf-${p}-epic"
  location            = azurerm_resource_group.odb.location
  resource_group_name = azurerm_resource_group.odb.name
  tags                = local.tags
}

resource "azurerm_netapp_pool" "ultra" {
  name                = "pool-ultra"
  account_name        = azurerm_netapp_account.epic.name
  location            = azurerm_resource_group.odb.location
  resource_group_name = azurerm_resource_group.odb.name
  service_level       = "Ultra"
  size_in_tb          = ${poolTb} # covers both capacity and throughput (128 MiB/s per TiB) of every volume
  qos_type            = "Manual"
  tags                = local.tags
}

locals {
  # Per ODB node: size in TiB (projected 3-year database ${dbFuture} TB + 20%) and throughput in MiB/s
  odb_volumes = {
${vols.map(([n, s, t]) => `    ${n.padEnd(3)} = { tib = ${s}, mibps = ${t} }`).join('\n')}
  }
}

resource "azurerm_netapp_volume" "odb" {
  for_each                   = { for pair in setproduct(keys(local.nodes), keys(local.odb_volumes)) : "\${pair[0]}-\${pair[1]}" => { node = pair[0], vol = pair[1] } }
  name                       = "vol-\${each.key}"
  location                   = azurerm_resource_group.odb.location
  resource_group_name        = azurerm_resource_group.odb.name
  account_name               = azurerm_netapp_account.epic.name
  pool_name                  = azurerm_netapp_pool.ultra.name
  volume_path                = replace(each.key, "-", "")
  service_level              = "Ultra"
  subnet_id                  = var.anf_subnet_id
  protocols                  = ["NFSv4.1"]
  storage_quota_in_gb        = local.odb_volumes[each.value.vol].tib * 1024
  throughput_in_mibps        = local.odb_volumes[each.value.vol].mibps
  zone                       = local.nodes[each.value.node].zone
  snapshot_directory_visible = false
  tags                       = local.tags

  export_policy_rule {
    rule_index          = 1
    allowed_clients     = [var.odb_subnet_cidr]
    protocols_enabled   = ["NFSv4.1"]
    unix_read_write     = true
    root_access_enabled = true
  }
}
` : `
# ${a.storage === 'ultra' ? 'Ultra Disk' : 'Premium SSD v2'} data disks: stripe with LVM per Epic guidance (separate db, journal, WIJ volume groups).
resource "azurerm_managed_disk" "db" {
  for_each             = { for pair in setproduct(keys(local.nodes), range(8)) : "\${pair[0]}-db\${pair[1]}" => { node = pair[0], lun = pair[1] } }
  name                 = "disk-\${each.key}"
  location             = azurerm_resource_group.odb.location
  resource_group_name  = azurerm_resource_group.odb.name
  storage_account_type = ${U.q(a.storage === 'ultra' ? 'UltraSSD_LRS' : 'PremiumV2_LRS')}
  create_option        = "Empty"
  disk_size_gb         = ${diskGb}
  disk_iops_read_write = 20000
  disk_mbps_read_write = 600
  zone                 = local.nodes[each.value.node].zone
  tags                 = local.tags
}

resource "azurerm_virtual_machine_data_disk_attachment" "db" {
  for_each           = azurerm_managed_disk.db
  managed_disk_id    = each.value.id
  virtual_machine_id = azurerm_linux_virtual_machine.odb[split("-db", each.key)[0]].id
  lun                = tonumber(split("-db", each.key)[1])
  caching            = "None"
}
`}` });

    out.push({ path: 'epic/terraform/hyperspace.tf', body: `${U.banner('Epic migration')}
# Presentation tier: ${hosts} hosts for ${a.users} users at ${a.perHost}/host; ${hostsN1} with N+15% headroom.
${a.presentation === 'avd' ? `variable "session_subnet_id" { type = string }

variable "time_zone" {
  description = "Windows time zone the shift schedule follows"
  type        = string
  default     = ${U.q(tz(a.primary))}
}

resource "azurerm_resource_group" "avd" {
  name     = "rg-${p}-epic-avd-${a.primary}"
  location = ${U.q(a.primary)}
}

# Start VM on connect and the scaling plan need the Azure Virtual Desktop service to power hosts on and off.
data "azuread_service_principal" "avd" {
  client_id = "9cdead84-a844-4324-93f2-b2e6bb768d07" # Azure Virtual Desktop
}

resource "azurerm_role_assignment" "avd_power" {
  scope                = azurerm_resource_group.avd.id
  role_definition_name = "Desktop Virtualization Power On Off Contributor"
  principal_id         = data.azuread_service_principal.avd.object_id
}

resource "azurerm_virtual_desktop_host_pool" "hyperspace" {
  name                     = "hp-${p}-hyperspace"
  location                 = azurerm_resource_group.avd.location
  resource_group_name      = azurerm_resource_group.avd.name
  type                     = "Pooled"
  load_balancer_type       = "BreadthFirst"
  maximum_sessions_allowed = ${a.perHost}
  preferred_app_group_type = "RailApplications"
  start_vm_on_connect      = true
  custom_rdp_properties    = "drivestoredirect:s:;redirectclipboard:i:1;redirectprinters:i:1;audiocapturemode:i:1;camerastoredirect:s:*;" # trailing ; matches what Azure stores (avoids a diff on every plan)
}

resource "azurerm_virtual_desktop_application_group" "hyperspace" {
  name                = "ag-${p}-hyperspace"
  location            = azurerm_resource_group.avd.location
  resource_group_name = azurerm_resource_group.avd.name
  type                = "RemoteApp"
  host_pool_id        = azurerm_virtual_desktop_host_pool.hyperspace.id
  friendly_name       = "Epic Hyperspace"
}

resource "azurerm_virtual_desktop_application" "hyperspace" {
  name                         = "hyperspace"
  application_group_id         = azurerm_virtual_desktop_application_group.hyperspace.id
  friendly_name                = "Epic Hyperspace"
  path                         = "C:\\\\Program Files (x86)\\\\Epic\\\\Hyperdrive\\\\Hyperdrive.exe"
  command_line_argument_policy = "DoNotAllow"
  show_in_portal               = true
}

resource "azurerm_virtual_desktop_workspace" "epic" {
  name                = "ws-${p}-epic"
  location            = azurerm_resource_group.avd.location
  resource_group_name = azurerm_resource_group.avd.name
  friendly_name       = ${U.q(a.org + ' Epic')}
}

resource "azurerm_virtual_desktop_workspace_application_group_association" "epic" {
  workspace_id         = azurerm_virtual_desktop_workspace.epic.id
  application_group_id = azurerm_virtual_desktop_application_group.hyperspace.id
}

resource "azurerm_virtual_desktop_scaling_plan" "shifts" {
  name                = "sp-${p}-hyperspace"
  location            = azurerm_resource_group.avd.location
  resource_group_name = azurerm_resource_group.avd.name
  time_zone           = var.time_zone
  depends_on          = [azurerm_role_assignment.avd_power]

  schedule {
    name                                 = "clinical-24x7"
    days_of_week                         = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    ramp_up_start_time                   = "05:30"
    ramp_up_load_balancing_algorithm     = "BreadthFirst"
    ramp_up_minimum_hosts_percent        = 60
    ramp_up_capacity_threshold_percent   = 70
    peak_start_time                      = "06:30"
    peak_load_balancing_algorithm        = "BreadthFirst"
    ramp_down_start_time                 = "20:00"
    ramp_down_load_balancing_algorithm   = "DepthFirst"
    ramp_down_minimum_hosts_percent      = 35 # night shift is still clinical
    ramp_down_capacity_threshold_percent = 85
    ramp_down_force_logoff_users         = false
    ramp_down_notification_message       = ""
    ramp_down_wait_time_minutes          = 30
    ramp_down_stop_hosts_when            = "ZeroSessions"
    off_peak_start_time                  = "23:00"
    off_peak_load_balancing_algorithm    = "DepthFirst"
  }

  host_pool {
    hostpool_id          = azurerm_virtual_desktop_host_pool.hyperspace.id
    scaling_plan_enabled = true
  }
}
# Session hosts: ${hostsN1} x ${a.hostSize}, built from a golden image with Hyperdrive, FSLogix and device drivers; register with the host pool token.
` : `# Citrix ${a.presentation === 'citrix-cloud' ? 'DaaS' : 'Virtual Apps and Desktops'}: build ${hostsN1} x ${a.hostSize} VDAs in a machine catalog
# (MCS provisioning into the Citrix spoke), ${a.presentation === 'citrix-cloud' ? 'two or more Cloud Connectors per resource location' : 'Delivery Controllers, StoreFront and SQL in Azure'}, and NetScaler ADC (HA pair) for external access.
# Autoscale: pre-warm 60% of hosts before 06:30 and 18:30 shift changes; never drop below 35% overnight.
locals {
  citrix_vda = {
    count = ${hostsN1}
    size  = ${U.q(a.hostSize)}
    zones = ["1", "2", "3"]
  }
}
`}` });

    out.push({ path: 'epic/docs/sizing.md', body: `# Sizing worksheet

${disclaimer}
${U.md(['Tier', 'Input', 'Result'], [
  ['ODB', `${a.dbTb} TB, ${a.growth}%/yr growth`, `${dbFuture} TB in 3 years; ${a.odbSku}; ${a.zone ? '2 nodes across zones' : '1 node'}${a.shadow ? ' + reporting shadow' : ''}${a.drMirror ? ` + DR mirror in ${a.secondary}` : ''}`],
  ['ODB storage', a.storage.toUpperCase(), a.storage === 'anf' ? vols.map(v => `${v[0]} ${v[1]} TiB`).join(', ') : `8 x ${Math.ceil((dbFuture * 1.2 * 1024) / 8)} GiB striped`],
  ['Hyperspace', `${a.users} peak users, ${a.perHost}/host`, `${hosts} hosts, ${hostsN1} with N+15% (${a.hostSize})`],
  ['Clarity', `${a.clarityTb} TB on ${a.clarity}`, `ETL window ${a.etl}`],
  ['Caboodle', a.caboodle ? 'yes' : 'no', a.caboodle ? 'Separate SQL VM; size with Cogito guidance' : '-'],
  ['Interfaces', `${a.ifaces.length} feeds`, `${a.ifaces.filter(i => i.crit === 'critical').length} critical`],
])}` });
    return out;
  }

  window.WIZARDS.push(W);
})();
