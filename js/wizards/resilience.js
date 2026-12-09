// Wizard 4: High availability, Azure Backup and Azure Site Recovery with DR test runbooks.
(() => {
  const U = window.U;
  const KIND = [['vm', 'Azure VM'], ['sqlvm', 'SQL Server on VM'], ['files', 'Azure Files'], ['iris', 'IRIS / Caché database']];
  const STRAT = [['asr', 'Site Recovery + Backup'], ['backup', 'Backup only'], ['native', 'Native replication (mirror/AG)']];
  const W = {
    id: 'resilience', name: 'HA, backup & DR', tag: 'Azure Backup, Site Recovery, RPO/RTO, DR tests',
    blurb: 'Map every workload to an RPO and RTO, choose backup, Site Recovery or native replication, and generate vaults, policies, replication, recovery plans and the DR test runbooks that prove it works.',
    steps: [
      { title: 'Regions & vaults', fields: [
        { id: 'prefix', label: 'Name prefix', type: 'text', def: 'cth', req: true },
        { id: 'primary', label: 'Primary region', type: 'select', options: () => window.LZ_REGIONS, def: 'eastus2' },
        { id: 'secondary', label: 'Recovery region', type: 'select', options: () => window.LZ_REGIONS, def: 'centralus', check: (v, a) => v === a.primary ? 'Recovery region must differ from primary' : '' },
        { id: 'vaultRed', label: 'Backup storage redundancy', type: 'select', options: [['GeoRedundant', 'Geo-redundant (GRS)'], ['ZoneRedundant', 'Zone-redundant (ZRS)'], ['LocallyRedundant', 'Locally redundant (LRS)']], def: 'GeoRedundant' },
        { id: 'crr', label: 'Cross-region restore', type: 'toggle', def: true, show: a => a.vaultRed === 'GeoRedundant' },
        { id: 'immutable', label: 'Vault immutability (ransomware protection)', type: 'select', options: [['Unlocked', 'Enabled, unlocked'], ['Locked', 'Enabled and locked (irreversible)'], ['Disabled', 'Disabled']], def: 'Unlocked' },
        { id: 'softDelete', label: 'Soft delete retention (days)', type: 'number', def: 14, min: 14, max: 180 },
      ] },
      { title: 'Workloads', help: 'Tier 0 is life-critical (EHR database); Tier 3 can wait days. RPO in minutes, RTO in hours.', fields: [
        { id: 'wl', label: 'Workloads', type: 'table', def: [
          { name: 'epic-odb-prd', tier: '0', kind: 'iris', rpo: 1, rto: 2, strat: 'native' },
          { name: 'epic-web', tier: '1', kind: 'vm', rpo: 15, rto: 4, strat: 'asr' },
          { name: 'clarity-sql', tier: '2', kind: 'sqlvm', rpo: 60, rto: 12, strat: 'native' },
          { name: 'citrix-infra', tier: '1', kind: 'vm', rpo: 15, rto: 4, strat: 'asr' },
          { name: 'print', tier: '2', kind: 'vm', rpo: 240, rto: 24, strat: 'asr' },
          { name: 'epic-files', tier: '2', kind: 'files', rpo: 240, rto: 8, strat: 'backup' },
        ], cols: [{ key: 'name', label: 'Workload', w: 14 }, { key: 'tier', label: 'Tier', type: 'select', options: ['0', '1', '2', '3'] }, { key: 'kind', label: 'Type', type: 'select', options: KIND }, { key: 'rpo', label: 'RPO min', type: 'number', w: 6 }, { key: 'rto', label: 'RTO h', type: 'number', w: 5 }, { key: 'strat', label: 'Strategy', type: 'select', options: STRAT }],
          check: rows => { if (!rows.length) return 'Add at least one workload'; for (const r of rows) { if (!/^[a-z][a-z0-9-]{1,30}$/.test(r.name || '')) return `"${r.name || ''}": use lowercase letters, digits and hyphens`; if (!(r.rpo > 0) || !(r.rto > 0)) return `${r.name}: RPO and RTO must be positive`; if (r.kind === 'iris' && r.strat === 'asr') return `${r.name}: IRIS needs native mirroring; Site Recovery is not a supported DR method for the Epic ODB`; if (r.kind === 'files' && r.strat === 'asr') return `${r.name}: Azure Files cannot use Site Recovery; use Backup or GRS`; } return ''; } },
      ] },
      { title: 'Backup policy', fields: [
        { id: 'time', label: 'Daily backup time', type: 'text', def: '01:00', check: v => /^([01]\d|2[0-3]):(00|30)$/.test(v) ? '' : 'HH:00 or HH:30' },
        { id: 'tz', label: 'Time zone', type: 'select', options: ['Eastern Standard Time', 'Central Standard Time', 'Mountain Standard Time', 'Pacific Standard Time', 'UTC'], def: 'Eastern Standard Time' },
        { id: 'hourly', label: 'Enhanced policy with 4-hourly snapshots for Tier 0-1 VMs', type: 'toggle', def: true },
        { id: 'daily', label: 'Daily retention (days)', type: 'number', def: 35, min: 7, max: 9999 },
        { id: 'weekly', label: 'Weekly retention (weeks)', type: 'number', def: 12, min: 0, max: 5163 },
        { id: 'monthly', label: 'Monthly retention (months)', type: 'number', def: 12, min: 0, max: 1188 },
        { id: 'yearly', label: 'Yearly retention (years)', type: 'number', def: 7, min: 0, max: 99, help: 'Long-term retention for medical record obligations; check state law.' },
      ] },
      { title: 'Site Recovery & testing', fields: [
        { id: 'asrRetention', label: 'Recovery point retention (hours)', type: 'number', def: 24, min: 1, max: 360 },
        { id: 'asrApp', label: 'App-consistent snapshot frequency (hours)', type: 'number', def: 4, min: 0, max: 12, check: (v, a) => v > a.asrRetention ? 'Must not exceed the recovery point retention' : '' },
        { id: 'testCidr', label: 'Isolated test-failover network', type: 'text', def: '10.90.0.0/16', check: v => U.isCidr(v) },
        { id: 'cadence', label: 'DR test cadence', type: 'select', options: [['3', 'Quarterly'], ['6', 'Twice a year'], ['12', 'Yearly']], def: '6' },
        { id: 'nextTest', label: 'Next DR test', type: 'date', def: () => U.iso(U.addDays(U.today(), 45)) },
        { id: 'restoreFreq', label: 'Restore tests', type: 'select', options: [['1', 'Monthly'], ['3', 'Quarterly']], def: '1' },
      ] },
    ],
    files: build,
  };

  function build(a) {
    const p = a.prefix, wl = a.wl.filter(r => r.name);
    const asr = wl.filter(r => r.strat === 'asr' && (r.kind === 'vm' || r.kind === 'sqlvm'));
    const vms = wl.filter(r => r.kind === 'vm' || r.kind === 'sqlvm' || r.kind === 'iris');
    const files = wl.filter(r => r.kind === 'files');
    const sqls = wl.filter(r => r.kind === 'sqlvm');
    const rgP = `rg-${p}-bcdr-${a.primary}`, rgS = `rg-${p}-bcdr-${a.secondary}`;
    const pad = list => { const n = Math.max(0, ...list.map(r => U.q(r.name).length)); return r => U.q(r.name).padEnd(n); };
    const padV = pad(vms), padA = pad(asr), padF = pad(files);
    const out = [];

    out.push({ path: 'resilience/backup.tf', body: `${U.banner('HA, backup & DR')}
terraform {
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.0" }
  }
}

provider "azurerm" {
  features {}
}

variable "vm_ids" {
  description = "Resource IDs of the VMs to protect, keyed by workload name (see terraform.tfvars.example)"
  type        = map(string)
  default     = {}
}

locals {
  tags = { workload = "bcdr", data_classification = "PHI", managed_by = "terraform" }
  # Workload tier; VMs not listed here get the daily policy.
  tier_of = {
${vms.map(v => `    ${padV(v)} = ${v.tier}`).join('\n')}
  }
}

resource "azurerm_resource_group" "primary" {
  name     = ${U.q(rgP)}
  location = ${U.q(a.primary)}
  tags     = local.tags
}

resource "azurerm_recovery_services_vault" "backup" {
  name                          = "rsv-${p}-backup-${a.primary}"
  location                      = azurerm_resource_group.primary.location
  resource_group_name           = azurerm_resource_group.primary.name
  sku                           = "Standard"
  storage_mode_type             = ${U.q(a.vaultRed)}
  cross_region_restore_enabled  = ${U.yes(a.vaultRed === 'GeoRedundant' && a.crr)}
  immutability                  = ${U.q(a.immutable)}
  public_network_access_enabled = false
  tags                          = local.tags

  monitoring {
    alerts_for_all_job_failures_enabled            = true
    alerts_for_critical_operation_failures_enabled = true
  }
}
# Soft delete is always on for new vaults (secure by default) and cannot be turned off; deleted backups are kept
# 14 days, and the vault cannot be deleted until they expire.${a.softDelete > 14 ? ` To keep them ${a.softDelete} days, set it in the
# portal after apply: vault > Properties > Security settings > Soft delete (retention beyond 14 days is billed).` : ''}

resource "azurerm_backup_policy_vm" "daily" {
  name                           = "pol-vm-daily"
  resource_group_name            = azurerm_resource_group.primary.name
  recovery_vault_name            = azurerm_recovery_services_vault.backup.name
  policy_type                    = "V2"
  timezone                       = ${U.q(a.tz)}
  instant_restore_retention_days = 7

  backup {
    frequency = "Daily"
    time      = ${U.q(a.time)}
  }

  retention_daily {
    count = ${a.daily}
  }
${a.weekly > 0 ? `
  retention_weekly {
    count    = ${a.weekly}
    weekdays = ["Sunday"]
  }
` : ''}${a.monthly > 0 ? `
  retention_monthly {
    count    = ${a.monthly}
    weekdays = ["Sunday"]
    weeks    = ["First"]
  }
` : ''}${a.yearly > 0 ? `
  retention_yearly {
    count    = ${a.yearly}
    weekdays = ["Sunday"]
    weeks    = ["First"]
    months   = ["January"]
  }
` : ''}}
${a.hourly ? `
resource "azurerm_backup_policy_vm" "hourly" {
  name                           = "pol-vm-4hourly"
  resource_group_name            = azurerm_resource_group.primary.name
  recovery_vault_name            = azurerm_recovery_services_vault.backup.name
  policy_type                    = "V2"
  timezone                       = ${U.q(a.tz)}
  instant_restore_retention_days = 7

  backup {
    frequency     = "Hourly"
    time          = ${U.q(a.time)}
    hour_interval = 4
    hour_duration = 24
  }

  retention_daily {
    count = ${a.daily}
  }
${a.yearly > 0 ? `
  retention_yearly {
    count    = ${a.yearly}
    weekdays = ["Sunday"]
    weeks    = ["First"]
    months   = ["January"]
  }
` : ''}}
` : ''}
resource "azurerm_backup_protected_vm" "vm" {
  for_each            = var.vm_ids
  resource_group_name = azurerm_resource_group.primary.name
  recovery_vault_name = azurerm_recovery_services_vault.backup.name
  source_vm_id        = each.value
  backup_policy_id    = ${a.hourly ? 'lookup(local.tier_of, each.key, 2) <= 1 ? azurerm_backup_policy_vm.hourly.id : azurerm_backup_policy_vm.daily.id' : 'azurerm_backup_policy_vm.daily.id'}
}
${files.length ? `
resource "azurerm_backup_policy_file_share" "daily" {
  name                = "pol-files-daily"
  resource_group_name = azurerm_resource_group.primary.name
  recovery_vault_name = azurerm_recovery_services_vault.backup.name
  timezone            = ${U.q(a.tz)}

  backup {
    frequency = "Daily"
    time      = ${U.q(a.time)}
  }

  retention_daily {
    count = ${Math.min(a.daily, 200)}
  }
}

variable "file_shares" {
  description = "Azure Files shares to protect: name => { storage_account_id, share_name }"
  type        = map(object({ storage_account_id = string, share_name = string }))
  default     = {}
}

resource "azurerm_backup_container_storage_account" "files" {
  for_each            = { for k, v in var.file_shares : v.storage_account_id => v... }
  resource_group_name = azurerm_resource_group.primary.name
  recovery_vault_name = azurerm_recovery_services_vault.backup.name
  storage_account_id  = each.key
}

resource "azurerm_backup_protected_file_share" "share" {
  for_each                  = var.file_shares
  resource_group_name       = azurerm_resource_group.primary.name
  recovery_vault_name       = azurerm_recovery_services_vault.backup.name
  source_storage_account_id = azurerm_backup_container_storage_account.files[each.value.storage_account_id].storage_account_id
  source_file_share_name    = each.value.share_name
  backup_policy_id          = azurerm_backup_policy_file_share.daily.id
}
` : ''}${sqls.length ? `
# SQL Server in Azure VM: workload backup (full weekly, differential daily, log every 15 minutes).
resource "azurerm_backup_policy_vm_workload" "sql" {
  name                = "pol-sql-workload"
  resource_group_name = azurerm_resource_group.primary.name
  recovery_vault_name = azurerm_recovery_services_vault.backup.name
  workload_type       = "SQLDataBase"

  settings {
    time_zone           = ${U.q(a.tz)}
    compression_enabled = true
  }

  protection_policy {
    policy_type = "Full"
    backup {
      frequency = "Weekly"
      weekdays  = ["Sunday"]
      time      = ${U.q(a.time)}
    }
    retention_weekly {
      count    = ${Math.max(a.weekly, 4)}
      weekdays = ["Sunday"]
    }
  }

  protection_policy {
    policy_type = "Differential"
    backup {
      frequency = "Weekly"
      weekdays  = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
      time      = ${U.q(a.time)}
    }
    simple_retention {
      count = 30
    }
  }

  protection_policy {
    policy_type = "Log"
    backup {
      frequency_in_minutes = 15
    }
    simple_retention {
      count = 30
    }
  }
}
# Register each SQL VM with the vault (az backup container register --workload-type MSSQL) and enable auto-protection on the instance.
` : ''}` });

    out.push({ path: 'resilience/site-recovery.tf', body: `${U.banner('HA, backup & DR')}
# Azure-to-Azure Site Recovery: ${a.primary} -> ${a.secondary}
${asr.length ? '' : '# No workloads use the Site Recovery strategy; this file only lays the foundation.\n'}
resource "azurerm_resource_group" "secondary" {
  name     = ${U.q(rgS)}
  location = ${U.q(a.secondary)}
  tags     = local.tags
}

resource "azurerm_recovery_services_vault" "asr" {
  name                          = "rsv-${p}-asr-${a.secondary}"
  location                      = azurerm_resource_group.secondary.location
  resource_group_name           = azurerm_resource_group.secondary.name
  sku                           = "Standard"
  public_network_access_enabled = false
  tags                          = local.tags
}

resource "azurerm_site_recovery_fabric" "primary" {
  name                = "fabric-${a.primary}"
  resource_group_name = azurerm_resource_group.secondary.name
  recovery_vault_name = azurerm_recovery_services_vault.asr.name
  location            = ${U.q(a.primary)}
}

resource "azurerm_site_recovery_fabric" "secondary" {
  name                = "fabric-${a.secondary}"
  resource_group_name = azurerm_resource_group.secondary.name
  recovery_vault_name = azurerm_recovery_services_vault.asr.name
  location            = ${U.q(a.secondary)}
}

resource "azurerm_site_recovery_protection_container" "primary" {
  name                 = "container-${a.primary}"
  resource_group_name  = azurerm_resource_group.secondary.name
  recovery_vault_name  = azurerm_recovery_services_vault.asr.name
  recovery_fabric_name = azurerm_site_recovery_fabric.primary.name
}

resource "azurerm_site_recovery_protection_container" "secondary" {
  name                 = "container-${a.secondary}"
  resource_group_name  = azurerm_resource_group.secondary.name
  recovery_vault_name  = azurerm_recovery_services_vault.asr.name
  recovery_fabric_name = azurerm_site_recovery_fabric.secondary.name
}

resource "azurerm_site_recovery_replication_policy" "policy" {
  name                                                 = "pol-a2a-${a.asrRetention}h"
  resource_group_name                                  = azurerm_resource_group.secondary.name
  recovery_vault_name                                  = azurerm_recovery_services_vault.asr.name
  recovery_point_retention_in_minutes                  = ${a.asrRetention * 60}
  application_consistent_snapshot_frequency_in_minutes = ${a.asrApp * 60}
}

resource "azurerm_site_recovery_protection_container_mapping" "map" {
  name                                      = "map-${a.primary}-${a.secondary}"
  resource_group_name                       = azurerm_resource_group.secondary.name
  recovery_vault_name                       = azurerm_recovery_services_vault.asr.name
  recovery_fabric_name                      = azurerm_site_recovery_fabric.primary.name
  recovery_source_protection_container_name = azurerm_site_recovery_protection_container.primary.name
  recovery_target_protection_container_id   = azurerm_site_recovery_protection_container.secondary.id
  recovery_replication_policy_id            = azurerm_site_recovery_replication_policy.policy.id
}

variable "source_vnet_id" {
  description = "Primary spoke VNet ID"
  type        = string
}

variable "target_vnet_id" {
  description = "Pre-created recovery VNet in ${a.secondary} (same address space keeps IPs on failover)"
  type        = string
}

resource "azurerm_site_recovery_network_mapping" "net" {
  name                        = "netmap-${a.primary}-${a.secondary}"
  resource_group_name         = azurerm_resource_group.secondary.name
  recovery_vault_name         = azurerm_recovery_services_vault.asr.name
  source_recovery_fabric_name = azurerm_site_recovery_fabric.primary.name
  target_recovery_fabric_name = azurerm_site_recovery_fabric.secondary.name
  source_network_id           = var.source_vnet_id
  target_network_id           = var.target_vnet_id
}

resource "azurerm_storage_account" "cache" {
  name                            = ${U.q(U.alnum(`st${p}asrcache`, 22) + '01')}
  resource_group_name             = azurerm_resource_group.primary.name
  location                        = ${U.q(a.primary)}
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  allow_nested_items_to_be_public = false
  tags                            = local.tags
}

# Isolated test-failover network: no peering, no route to production or on-premises.
resource "azurerm_virtual_network" "dr_test" {
  name                = "vnet-${p}-drtest-${a.secondary}"
  location            = azurerm_resource_group.secondary.location
  resource_group_name = azurerm_resource_group.secondary.name
  address_space       = [${U.q(a.testCidr)}]
  tags                = merge(local.tags, { purpose = "dr-test-isolated" })
}

resource "azurerm_subnet" "dr_test" {
  name                 = "snet-test"
  resource_group_name  = azurerm_resource_group.secondary.name
  virtual_network_name = azurerm_virtual_network.dr_test.name
  address_prefixes     = [${U.q(a.testCidr)}]
}

# Each VM's OS and kernel must be on the Site Recovery support list, or enabling replication fails
# (error 151141). Newest kernels lag behind: https://aka.ms/a2a_supported_linux_os_versions
variable "replicated_vms" {
  description = "VMs replicated by Site Recovery, keyed by workload name (see terraform.tfvars.example)"
  type = map(object({
    tier          = number
    vm_id         = string
    os_disk_id    = string
    nic_id        = string
    disk_type     = optional(string, "Premium_ZRS")
    target_subnet = string
  }))
  default = {}
}

resource "azurerm_resource_group" "target" {
  name     = "rg-${p}-recovered-${a.secondary}"
  location = ${U.q(a.secondary)}
  tags     = local.tags
}

resource "azurerm_site_recovery_replicated_vm" "vm" {
  for_each                                  = var.replicated_vms
  name                                      = each.key
  resource_group_name                       = azurerm_resource_group.secondary.name
  recovery_vault_name                       = azurerm_recovery_services_vault.asr.name
  source_recovery_fabric_name               = azurerm_site_recovery_fabric.primary.name
  source_vm_id                              = each.value.vm_id
  recovery_replication_policy_id            = azurerm_site_recovery_replication_policy.policy.id
  source_recovery_protection_container_name = azurerm_site_recovery_protection_container.primary.name
  target_resource_group_id                  = azurerm_resource_group.target.id
  target_recovery_fabric_id                 = azurerm_site_recovery_fabric.secondary.id
  target_recovery_protection_container_id   = azurerm_site_recovery_protection_container.secondary.id
  target_network_id                         = var.target_vnet_id
  test_network_id                           = azurerm_virtual_network.dr_test.id

  managed_disk {
    disk_id                    = each.value.os_disk_id
    staging_storage_account_id = azurerm_storage_account.cache.id
    target_resource_group_id   = azurerm_resource_group.target.id
    target_disk_type           = each.value.disk_type
    target_replica_disk_type   = "Premium_LRS"
  }

  network_interface {
    source_network_interface_id = each.value.nic_id
    target_subnet_name          = each.value.target_subnet
    failover_test_subnet_name   = azurerm_subnet.dr_test.name
  }

  depends_on = [azurerm_site_recovery_protection_container_mapping.map, azurerm_site_recovery_network_mapping.net]
}

# Recovery plan: one boot group per tier, lowest tier first.
locals {
  asr_tiers = sort(distinct([for v in values(var.replicated_vms) : format("%d", v.tier)]))
}

resource "azurerm_site_recovery_replication_recovery_plan" "plan" {
  count                     = length(var.replicated_vms) > 0 ? 1 : 0
  name                      = "rp-${p}-clinical"
  recovery_vault_id         = azurerm_recovery_services_vault.asr.id
  source_recovery_fabric_id = azurerm_site_recovery_fabric.primary.id
  target_recovery_fabric_id = azurerm_site_recovery_fabric.secondary.id

  shutdown_recovery_group {}

  failover_recovery_group {}

  dynamic "boot_recovery_group" {
    for_each = local.asr_tiers
    content {
      replicated_protected_items = [for k, v in var.replicated_vms : azurerm_site_recovery_replicated_vm.vm[k].id if format("%d", v.tier) == boot_recovery_group.value]
    }
  }
}
` });

    out.push({ path: 'resilience/terraform.tfvars.example', body: `# Copy to terraform.tfvars and replace the placeholders with real resource IDs.
${vms.length ? `
vm_ids = {
${vms.map(v => `  ${padV(v)} = "/subscriptions/<sub>/resourceGroups/<rg>/providers/Microsoft.Compute/virtualMachines/vm-${v.name}"`).join('\n')}
}
` : ''}${files.length ? `
file_shares = {
${files.map(f => `  ${padF(f)} = { storage_account_id = "<storage-account-id>", share_name = ${U.q(f.name)} }`).join('\n')}
}
` : ''}
source_vnet_id = "<primary-spoke-vnet-id>"
target_vnet_id = "<recovery-vnet-id-in-${a.secondary}>"
${asr.length ? `
replicated_vms = {
${asr.map(v => `  ${padA(v)} = { tier = ${v.tier}, vm_id = "<vm-id>", os_disk_id = "<os-disk-id>", nic_id = "<nic-id>", target_subnet = "snet-workload" } # RPO ${v.rpo}m, RTO ${v.rto}h`).join('\n')}
}
` : ''}` });

    const covers = r => {
      if (r.strat === 'native') return r.kind === 'iris' ? 'IRIS async/sync mirror to DR' : r.kind === 'sqlvm' ? 'SQL Always On AG / log shipping' : 'Native replication';
      if (r.strat === 'asr') return `ASR (~seconds-minutes) + backup`;
      return a.hourly && +r.tier <= 1 && r.kind !== 'files' ? 'Backup every 4h' : 'Backup daily';
    };
    const achievable = r => {
      if (r.strat === 'native') return r.rpo >= 1;
      if (r.strat === 'asr') return r.rpo >= 1;
      const freq = r.kind !== 'files' && a.hourly && +r.tier <= 1 ? 240 : 1440;
      return r.rpo >= freq;
    };
    out.push({ path: 'docs/rpo-rto-matrix.md', body: `# RPO / RTO matrix

Primary **${a.primary}**, recovery **${a.secondary}**. Backup vault ${a.vaultRed}${a.crr && a.vaultRed === 'GeoRedundant' ? ' with cross-region restore' : ''}, immutability ${a.immutable}.

${U.md(['Workload', 'Tier', 'Type', 'RPO target', 'RTO target', 'Mechanism', 'Meets RPO?'], wl.map(r => [r.name, r.tier, KIND.find(k => k[0] === r.kind)?.[1], `${r.rpo} min`, `${r.rto} h`, covers(r), achievable(r) ? 'Yes' : '**No**: change strategy or relax target']))}
${wl.some(r => !achievable(r)) ? '\n> Rows marked **No** cannot meet their RPO with backup alone. Move them to Site Recovery or native replication.\n' : ''}
## Notes

- **Epic ODB (IRIS/Caché):** protect with Epic-supported mirroring (sync within region across zones, async to ${a.secondary}). Do not use Site Recovery for the ODB; take backups from the mirror backup member using Epic's freeze/thaw scripts.
- **Clarity / Caboodle SQL:** Always On availability group or log shipping to ${a.secondary}; workload backup with 15-minute logs.
- Backup retention: ${a.daily} daily, ${a.weekly} weekly, ${a.monthly} monthly, ${a.yearly} yearly.
- Site Recovery keeps ${a.asrRetention} h of recovery points with app-consistent snapshots every ${a.asrApp} h.
` });

    const start = U.pd(a.nextTest) || U.today();
    const tests = Array.from({ length: Math.ceil(12 / +a.cadence) * 2 }, (_, i) => { const d = new Date(start.getFullYear(), start.getMonth() + i * +a.cadence, start.getDate()); return d; });
    const restores = Array.from({ length: Math.ceil(12 / +a.restoreFreq) }, (_, i) => new Date(start.getFullYear(), start.getMonth() + i * +a.restoreFreq, 1));
    out.push({ path: 'docs/dr-test-calendar.md', body: `# DR and restore test calendar

${U.md(['Date', 'Test', 'Scope'], [
  ...tests.map((d, i) => [U.fd(d), 'DR test failover', i % 2 === 0 ? 'Recovery plan rp-' + p + '-clinical + ODB mirror failover' : 'Tier 0-1 only']),
  ...restores.map(d => [U.fd(d), 'Restore test', 'Rotate: one VM, one file share, one SQL database']),
].sort((x, y) => new Date(x[0]) - new Date(y[0])))}
Record measured RPO and RTO for each test in the test log; HIPAA 164.308(a)(7)(ii)(D) requires periodic testing and revision of contingency plans.
` });

    out.push({ path: 'runbooks/dr-test-failover.md', body: `# DR test failover runbook

**Window:** ${U.fd(start)} · **Isolated network:** vnet-${p}-drtest-${a.secondary} (${a.testCidr}) · Production keeps running.

## Before (T-5 business days)
- [ ] Change ticket approved; clinical leadership and Epic TS informed.
- [ ] Replication health green for all items in rp-${p}-clinical: \`Get-AzRecoveryServicesAsrReplicationProtectedItem\`.
- [ ] Test domain controller / DNS available inside the test network (failover a DC or restore one).
- [ ] Test accounts ready; no real patient workflows will run.

## Run
1. Run \`scripts/Start-DrTest.ps1 -Mode Test\`. Note the start time.
2. Epic ODB: break the async mirror on the DR member into a *test* copy (snapshot clone of the DR volume), per Epic's DR testing procedure. Never promote the real DR mirror member during a test.
3. Validate in order: domain/DNS, ODB instance up, Interconnect, web/Hyperspace via test Citrix, Clarity SQL.
4. Record time-to-usable for each tier (RTO actuals) and the latest recovery point time (RPO actuals).

${U.md(['Workload', 'Target RTO', 'Actual RTO', 'Target RPO', 'Actual RPO', 'Pass'], wl.map(r => [r.name, `${r.rto} h`, '', `${r.rpo} min`, '', '☐']))}
## Clean up
1. \`scripts/Start-DrTest.ps1 -Mode Cleanup\` (cleans test failover; resources in the test network are deleted).
2. Delete the ODB test clone. Confirm replication health is back to green.
3. File the report: actuals, issues, remediation owners and dates.
` });

    out.push({ path: 'runbooks/restore-test.md', body: `# Restore test runbook

Monthly evidence that backups restore. Rotate the target each month.

1. **VM:** restore \`${vms[0]?.name || 'a VM'}\` to a new VM in an isolated subnet (Restore > Create new). Boot, log on, check application service starts. Delete after.
2. **File share:** restore a sample folder from \`${files[0]?.name || 'a share'}\` to an alternate location; compare file hashes.
3. **SQL:** restore \`${sqls[0]?.name || 'a database'}\` to a point in time 2 hours ago as a new database; run DBCC CHECKDB.
4. **Cross-region restore${a.crr && a.vaultRed === 'GeoRedundant' ? '' : ' (not enabled)'}:** once a quarter, restore one VM in ${a.secondary}.
5. Record restore duration and outcome in the test log; raise a ticket for any failure.
` });

    out.push({ path: 'scripts/Start-DrTest.ps1', body: `${U.banner('HA, backup & DR')}
#Requires -Modules Az.RecoveryServices
param(
  [ValidateSet('Test', 'Cleanup', 'Status')] [string]$Mode = 'Status',
  [string]$VaultName = 'rsv-${p}-asr-${a.secondary}',
  [string]$ResourceGroup = '${rgS}',
  [string]$PlanName = 'rp-${p}-clinical',
  [string]$TestNetworkId
)
$ErrorActionPreference = 'Stop'
$vault = Get-AzRecoveryServicesVault -Name $VaultName -ResourceGroupName $ResourceGroup
Set-AzRecoveryServicesAsrVaultContext -Vault $vault | Out-Null
$plan = Get-AzRecoveryServicesAsrRecoveryPlan -Name $PlanName

switch ($Mode) {
  'Status' {
    Get-AzRecoveryServicesAsrFabric | ForEach-Object {
      Get-AzRecoveryServicesAsrProtectionContainer -Fabric $_ | ForEach-Object {
        Get-AzRecoveryServicesAsrReplicationProtectedItem -ProtectionContainer $_ |
          Select-Object FriendlyName, ProtectionState, ReplicationHealth, @{ n = 'LastRpo'; e = { $_.LastRecoveryPointReceived } }
      }
    } | Format-Table -AutoSize
  }
  'Test' {
    if (-not $TestNetworkId) { $TestNetworkId = (Get-AzVirtualNetwork -Name 'vnet-${p}-drtest-${a.secondary}' -ResourceGroupName $ResourceGroup).Id }
    $t0 = Get-Date
    $job = Start-AzRecoveryServicesAsrTestFailoverJob -RecoveryPlan $plan -Direction PrimaryToRecovery -AzureVMNetworkId $TestNetworkId
    while ($job.State -in 'InProgress', 'NotStarted') { Start-Sleep 30; $job = Get-AzRecoveryServicesAsrJob -Job $job }
    Write-Host "Test failover $($job.State) in $([int]((Get-Date) - $t0).TotalMinutes) minutes"
  }
  'Cleanup' {
    $job = Start-AzRecoveryServicesAsrTestFailoverCleanupJob -RecoveryPlan $plan -Comment "DR test $(Get-Date -Format yyyy-MM-dd)"
    while ($job.State -in 'InProgress', 'NotStarted') { Start-Sleep 30; $job = Get-AzRecoveryServicesAsrJob -Job $job }
    Write-Host "Cleanup $($job.State)"
  }
}
` });
    return out;
  }

  window.WIZARDS.push(W);
})();
