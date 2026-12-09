// Wizard 3: HIPAA-aligned security controls and DevSecOps (identity, segmentation, encryption, Defender, monitoring).
(() => {
  const U = window.U;
  const DEFENDER = [
    ['VirtualMachines', 'Servers (Plan 2)'], ['StorageAccounts', 'Storage'], ['SqlServers', 'Azure SQL'], ['SqlServerVirtualMachines', 'SQL on VMs'],
    ['KeyVaults', 'Key Vault'], ['Arm', 'Resource Manager'], ['Containers', 'Containers'], ['CloudPosture', 'CSPM (Defender CSPM)'],
    ['AppServices', 'App Service'], ['OpenSourceRelationalDatabases', 'Open-source DBs'], ['CosmosDbs', 'Cosmos DB'],
  ];
  // Azure fills in a default sub-plan when none is sent; name it so plans do not show a replacement on every run.
  const SUBPLAN = { VirtualMachines: 'P2', StorageAccounts: 'DefenderForStorageV2', KeyVaults: 'PerKeyVault', Arm: 'PerSubscription' };
  const W = {
    id: 'security', name: 'HIPAA security & DevSecOps', tag: 'Identity, segmentation, encryption, Defender, monitoring',
    blurb: 'Lay down the technical safeguards HIPAA expects (164.312): least-privilege identity with PIM and Conditional Access, deny-by-default networking, customer-managed keys, Defender for Cloud and six-year audit retention, plus a control matrix you can hand to compliance.',
    steps: [
      { title: 'Scope', fields: [
        { id: 'prefix', label: 'Name prefix', type: 'text', def: 'cth', req: true, check: v => /^[a-z][a-z0-9]{1,5}$/.test(v) ? '' : '2-6 lowercase letters or digits' },
        { id: 'mgId', label: 'Management group for policy', type: 'text', def: 'mg-contoso-health', req: true, help: 'Policies assigned here inherit to every landing zone subscription.' },
        { id: 'secSub', label: 'Security subscription ID', type: 'text', def: '44444444-4444-4444-4444-444444444444', check: v => /^[0-9a-f-]{36}$/i.test(v) ? '' : 'Expected a GUID' },
        { id: 'subs', label: 'Subscriptions to protect', type: 'textarea', def: '11111111-1111-1111-1111-111111111111\n22222222-2222-2222-2222-222222222222\n33333333-3333-3333-3333-333333333333', help: 'One per line. Defender plans are enabled on each.', check: v => U.splitList(v).every(s => /^[0-9a-f-]{36}$/i.test(s)) ? '' : 'Each line must be a subscription GUID' },
        { id: 'region', label: 'Primary region', type: 'select', options: () => window.LZ_REGIONS, def: 'eastus2' },
        { id: 'regions', label: 'Allowed regions', type: 'multi', options: () => window.LZ_REGIONS, def: ['eastus2', 'centralus'], check: v => v.length ? '' : 'Pick at least one region' },
      ] },
      { title: 'Identity', help: 'HIPAA 164.312(a)(1) access control and (d) person or entity authentication.', fields: [
        { id: 'tenantDomain', label: 'Tenant domain', type: 'text', def: 'contosohealth.onmicrosoft.com' },
        { id: 'adminGroup', label: 'Platform admins group', type: 'text', def: 'grp-azure-platform-admins' },
        { id: 'readerGroup', label: 'Security operations group', type: 'text', def: 'grp-secops' },
        { id: 'breakGlass', label: 'Break-glass accounts', type: 'number', def: 2, min: 1, max: 4, help: 'Cloud-only, excluded from Conditional Access, monitored on every sign-in.' },
        { id: 'pim', label: 'Use PIM for privileged roles (no standing Owner/Contributor)', type: 'toggle', def: true },
        { id: 'pimHours', label: 'Maximum activation (hours)', type: 'number', def: 8, min: 1, max: 24, show: a => a.pim },
        { id: 'caMfa', label: 'Conditional Access: MFA for all users', type: 'toggle', def: true },
        { id: 'caLegacy', label: 'Conditional Access: block legacy authentication', type: 'toggle', def: true },
        { id: 'caDevice', label: 'Conditional Access: compliant device for Azure management', type: 'toggle', def: true },
        { id: 'caMode', label: 'Conditional Access state', type: 'select', options: [['enabledForReportingButNotEnforced', 'Report-only (start here)'], ['enabled', 'On']], def: 'enabledForReportingButNotEnforced' },
      ] },
      { title: 'Network & data', help: 'Transmission security 164.312(e) and encryption at rest 164.312(a)(2)(iv).', fields: [
        { id: 'publicBlock', label: 'Deny public network access on PaaS data services', type: 'toggle', def: true },
        { id: 'pe', label: 'Require private endpoints', type: 'toggle', def: true },
        { id: 'flowLogs', label: 'VNet flow logs with traffic analytics', type: 'toggle', def: true },
        { id: 'tls', label: 'Minimum TLS', type: 'select', options: [['TLS1_2', 'TLS 1.2'], ['TLS1_3', 'TLS 1.3 where supported']], def: 'TLS1_2' },
        { id: 'cmk', label: 'Customer-managed keys (disks, storage)', type: 'toggle', def: true },
        { id: 'kvSku', label: 'Key Vault SKU', type: 'select', options: [['premium', 'Premium (HSM-backed keys)'], ['standard', 'Standard']], def: 'premium', show: a => a.cmk },
        { id: 'rotateDays', label: 'Key rotation (days)', type: 'number', def: 365, min: 30, max: 730, show: a => a.cmk },
      ] },
      { title: 'Defender & policy', fields: [
        { id: 'defender', label: 'Defender for Cloud plans', type: 'multi', options: DEFENDER, def: ['VirtualMachines', 'StorageAccounts', 'SqlServers', 'SqlServerVirtualMachines', 'KeyVaults', 'Arm', 'CloudPosture'] },
        { id: 'hipaa', label: 'Assign the HITRUST/HIPAA regulatory initiative', type: 'toggle', def: true },
        { id: 'enforce', label: 'Policy enforcement', type: 'select', options: [['Default', 'Enforce (deny)'], ['DoNotEnforce', 'Audit only (what-if)']], def: 'DoNotEnforce', help: 'Start in audit, review compliance for two weeks, then enforce.' },
        { id: 'contactEmail', label: 'Security alert email', type: 'text', def: 'secops@contosohealth.example', check: v => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? '' : 'Enter an email address' },
        { id: 'contactPhone', label: 'Security alert phone', type: 'text', def: '+1-555-0100' },
      ] },
      { title: 'Monitoring', help: 'Audit controls 164.312(b). HIPAA documentation must be kept six years; keep audit logs at least that long.', fields: [
        { id: 'laRetention', label: 'Interactive retention (days)', type: 'number', def: 90, min: 30, max: 730 },
        { id: 'archiveYears', label: 'Total retention (years)', type: 'number', def: 6, min: 1, max: 12, check: v => v < 6 ? 'Under six years falls short of HIPAA documentation retention' : '' },
        { id: 'sentinel', label: 'Onboard Microsoft Sentinel', type: 'toggle', def: true },
        { id: 'immutable', label: 'Copy activity logs to immutable (WORM) storage', type: 'toggle', def: true },
      ] },
    ],
    files: build,
  };

  function build(a) {
    const p = a.prefix, subs = U.splitList(a.subs);
    const rg = `rg-${p}-security-${a.region}`, law = `log-${p}-security-${a.region}`;
    // Log Analytics accepts total retention up to 730 days, then only whole years (leap days included).
    const days = [365, 730, 1095, 1460, 1826, 2191, 2556, 2922, 3288, 3653, 4018, 4383][Math.min(12, Math.max(1, Math.round(a.archiveYears))) - 1];
    const out = [];
    const deny = a.enforce === 'Default';
    const sa = U.alnum(`st${p}audit${a.region}`, 22) + '01';
    const kv = `kv-${p}-cmk-${a.region}`.slice(0, 24);

    out.push({ path: 'security/providers.tf', body: `${U.banner('HIPAA security')}
terraform {
  required_version = ">= 1.9"
  required_providers {
    azurerm = { source = "hashicorp/azurerm", version = "~> 4.42" }
    azuread = { source = "hashicorp/azuread", version = "~> 3.0" }
  }
}

provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy = false
    }
  }
  subscription_id     = ${U.q(a.secSub)}
  storage_use_azuread = true # shared keys are disabled on the audit account
}

provider "azuread" {}

data "azurerm_client_config" "current" {}

data "azurerm_management_group" "root" {
  name = ${U.q(a.mgId)}
}

locals {
  tags = {
    workload            = "security"
    data_classification = "PHI"
    compliance          = "HIPAA"
    managed_by          = "terraform"
  }
  protected_subscriptions = ${U.list(subs)}
}

resource "azurerm_resource_group" "security" {
  name     = ${U.q(rg)}
  location = ${U.q(a.region)}
  tags     = local.tags
}
` });

    out.push({ path: 'security/policy.tf', body: `${U.banner('HIPAA security')}
# Enforcement: ${deny ? 'Default (deny effects are live)' : 'DoNotEnforce (audit only; switch to "Default" after review)'}
${a.hipaa ? `
# Built-in "HITRUST/HIPAA" regulatory compliance initiative.
# Verify the ID in your tenant: az policy set-definition list --query "[?displayName=='HITRUST/HIPAA'].name"
resource "azurerm_management_group_policy_assignment" "hipaa" {
  name                 = "hipaa-hitrust"
  display_name         = "HITRUST/HIPAA"
  management_group_id  = data.azurerm_management_group.root.id
  policy_definition_id = "/providers/Microsoft.Authorization/policySetDefinitions/a169a624-5599-4385-a696-c8d643089fab"
  location             = ${U.q(a.region)}
  enforce              = ${U.yes(deny)}

  identity {
    type = "SystemAssigned"
  }
}
` : ''}
resource "azurerm_management_group_policy_assignment" "allowed_locations" {
  name                 = "allowed-locations"
  display_name         = "Allowed locations"
  management_group_id  = data.azurerm_management_group.root.id
  policy_definition_id = "/providers/Microsoft.Authorization/policyDefinitions/e56962a6-4747-49cd-b67b-bf8b01975c4c"
  enforce              = ${U.yes(deny)}
  parameters = jsonencode({
    listOfAllowedLocations = { value = ${U.list(a.regions)} }
  })
}

resource "azurerm_policy_definition" "storage_secure" {
  name                = "${p}-deny-storage-insecure"
  display_name        = "Storage: deny public access, shared keys and old TLS"
  policy_type         = "Custom"
  mode                = "Indexed"
  management_group_id = data.azurerm_management_group.root.id
  metadata            = jsonencode({ category = "Storage", hipaa = "164.312(a)(1), 164.312(e)(1)" })

  policy_rule = jsonencode({
    if = {
      allOf = [
        { field = "type", equals = "Microsoft.Storage/storageAccounts" },
        { anyOf = [
          { field = "Microsoft.Storage/storageAccounts/allowBlobPublicAccess", notEquals = false },
          { field = "Microsoft.Storage/storageAccounts/minimumTlsVersion", notEquals = ${U.q(a.tls === 'TLS1_3' ? 'TLS1_2' : a.tls)} }${a.publicBlock ? `,
          { field = "Microsoft.Storage/storageAccounts/publicNetworkAccess", notEquals = "Disabled" }` : ''}
        ] }
      ]
    }
    then = { effect = "[parameters('effect')]" }
  })

  parameters = jsonencode({
    effect = { type = "String", allowedValues = ["Audit", "Deny", "Disabled"], defaultValue = "Deny" }
  })
}

resource "azurerm_management_group_policy_assignment" "storage_secure" {
  name                 = "deny-storage-insecure"
  management_group_id  = data.azurerm_management_group.root.id
  policy_definition_id = azurerm_policy_definition.storage_secure.id
  enforce              = ${U.yes(deny)}
  parameters           = jsonencode({ effect = { value = "Deny" } })
}
${a.pe ? `
# Audit PaaS services that are reachable without a private endpoint.
resource "azurerm_management_group_policy_assignment" "kv_private_link" {
  name                 = "audit-kv-private-link"
  display_name         = "Key vaults should use private link"
  management_group_id  = data.azurerm_management_group.root.id
  policy_definition_id = "/providers/Microsoft.Authorization/policyDefinitions/a6abeaec-4d90-4a02-805f-6b26c4d3fbe9"
}
` : ''}` });

    out.push({ path: 'security/defender.tf', body: `${U.banner('HIPAA security')}
# Defender for Cloud plans, applied to every protected subscription.
# Pricing is subscription-scoped: run this per subscription (provider alias or a pipeline matrix).
locals {
  defender_plans = {
${a.defender.map(d => `    ${d.padEnd(Math.max(...a.defender.map(x => x.length)))} = ${SUBPLAN[d] ? U.q(SUBPLAN[d]) : 'null'}`).join('\n')}
  }
}

resource "azurerm_security_center_subscription_pricing" "plan" {
  for_each      = local.defender_plans
  tier          = "Standard"
  resource_type = each.key
  subplan       = each.value
}

resource "azurerm_security_center_contact" "secops" {
  name                = "default"
  email               = ${U.q(a.contactEmail)}
  phone               = ${U.q(a.contactPhone)}
  alert_notifications = true
  alerts_to_admins    = true
}

resource "azurerm_security_center_workspace" "law" {
  scope        = "/subscriptions/${a.secSub}"
  workspace_id = azurerm_log_analytics_workspace.security.id
}
` });

    out.push({ path: 'security/monitoring.tf', body: `${U.banner('HIPAA security')}
resource "azurerm_log_analytics_workspace" "security" {
  name                       = ${U.q(law)}
  location                   = azurerm_resource_group.security.location
  resource_group_name        = azurerm_resource_group.security.name
  sku                        = "PerGB2018"
  retention_in_days          = ${a.laRetention}
  internet_ingestion_enabled = false
  internet_query_enabled     = true
  tags                       = local.tags
}

# Total (interactive + archive) retention: ${a.archiveYears} years = ${days} days.
# Only tables that exist up front: AzureDiagnostics appears with its first record, and the
# Security* tables appear once Sentinel or Defender is connected to the workspace.
resource "azurerm_log_analytics_workspace_table" "long_retention" {
  for_each                = toset(["AzureActivity", "SigninLogs", "AuditLogs"${a.sentinel ? ', "SecurityEvent", "SecurityAlert"' : ''}])
  workspace_id            = azurerm_log_analytics_workspace.security.id
  name                    = each.key
  retention_in_days       = ${a.laRetention}
  total_retention_in_days = ${days}${a.sentinel ? `
  depends_on              = [azurerm_sentinel_log_analytics_workspace_onboarding.sentinel]` : ''}
}
${a.sentinel ? `
resource "azurerm_sentinel_log_analytics_workspace_onboarding" "sentinel" {
  workspace_id = azurerm_log_analytics_workspace.security.id
}
` : ''}
# Subscription activity log -> workspace${a.immutable ? ' and immutable storage' : ''}.
resource "azurerm_monitor_diagnostic_setting" "activity" {
  for_each                   = toset(local.protected_subscriptions)
  name                       = "activity-to-security"
  target_resource_id         = "/subscriptions/\${each.key}"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.security.id${a.immutable ? `
  storage_account_id         = azurerm_storage_account.audit.id` : ''}

  dynamic "enabled_log" {
    for_each = ["Administrative", "Security", "Policy", "Alert", "ServiceHealth", "Recommendation", "ResourceHealth", "Autoscale"]
    content {
      category = enabled_log.value
    }
  }
}
${a.immutable ? `
resource "azurerm_storage_account" "audit" {
  name                            = ${U.q(sa)}
  resource_group_name             = azurerm_resource_group.security.name
  location                        = azurerm_resource_group.security.location
  account_tier                    = "Standard"
  account_replication_type        = "GZRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
  shared_access_key_enabled       = false
  public_network_access_enabled   = false
  tags                            = local.tags

  blob_properties {
    versioning_enabled = true
  }

  immutability_policy {
    allow_protected_append_writes = true
    state                         = "Unlocked" # lock after validation; a locked policy cannot be shortened
    period_since_creation_in_days = ${days}
  }
}
` : ''}${a.flowLogs ? `
# VNet flow logs (NSG flow logs are retired for new deployments after June 2025).
variable "flow_log_vnets" {
  description = "VNet resource IDs to log, e.g. the hub and spokes from the landing zone wizard"
  type        = map(string)
  default     = {}
}
${a.immutable ? '' : `
variable "flow_log_storage_id" {
  description = "Storage account resource ID for flow logs (same region as the VNets)"
  type        = string
}
`}
resource "azurerm_network_watcher_flow_log" "vnet" {
  for_each             = var.flow_log_vnets
  name                 = "fl-\${each.key}"
  network_watcher_name = "NetworkWatcher_${a.region}"
  resource_group_name  = "NetworkWatcherRG"
  target_resource_id   = each.value
  storage_account_id   = ${a.immutable ? 'azurerm_storage_account.audit.id' : 'var.flow_log_storage_id'}
  enabled              = true
  version              = 2

  retention_policy {
    enabled = true
    days    = 365
  }

  traffic_analytics {
    enabled               = true
    workspace_id          = azurerm_log_analytics_workspace.security.workspace_id
    workspace_region      = azurerm_log_analytics_workspace.security.location
    workspace_resource_id = azurerm_log_analytics_workspace.security.id
    interval_in_minutes   = 10
  }
}
` : ''}
# Entra ID sign-in and audit logs feed the break-glass alert. Sign-in logs need Entra ID P1 or P2.
resource "azurerm_monitor_aad_diagnostic_setting" "entra" {
  name                       = "entra-to-security"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.security.id

  dynamic "enabled_log" {
    for_each = ["SignInLogs", "AuditLogs", "NonInteractiveUserSignInLogs", "ServicePrincipalSignInLogs"]
    content {
      category = enabled_log.value
    }
  }
}

resource "azurerm_monitor_action_group" "secops" {
  name                = "ag-${p}-secops"
  resource_group_name = azurerm_resource_group.security.name
  short_name          = "secops"

  email_receiver {
    name          = "secops"
    email_address = ${U.q(a.contactEmail)}
  }
}

# Every break-glass sign-in pages the security team.
resource "azurerm_monitor_scheduled_query_rules_alert_v2" "break_glass" {
  name                 = "alert-break-glass-signin"
  resource_group_name  = azurerm_resource_group.security.name
  location             = azurerm_resource_group.security.location
  scopes               = [azurerm_log_analytics_workspace.security.id]
  severity             = 0
  evaluation_frequency = "PT5M"
  window_duration      = "PT5M"

  criteria {
    query                   = "SigninLogs | where UserPrincipalName startswith 'bg-'"
    time_aggregation_method = "Count"
    operator                = "GreaterThan"
    threshold               = 0
  }

  action {
    action_groups = [azurerm_monitor_action_group.secops.id]
  }
}
` });

    if (a.cmk) out.push({ path: 'security/keyvault.tf', body: `${U.banner('HIPAA security')}
resource "azurerm_key_vault" "cmk" {
  name                          = ${U.q(kv)}
  location                      = azurerm_resource_group.security.location
  resource_group_name           = azurerm_resource_group.security.name
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = ${U.q(a.kvSku)}
  rbac_authorization_enabled    = true
  purge_protection_enabled      = true # required by disk encryption sets
  soft_delete_retention_days    = 90
  public_network_access_enabled = ${a.publicBlock ? 'length(var.kv_allowed_ips) > 0' : 'true'}
  tags                          = local.tags

  network_acls {
    default_action = "Deny"
    bypass         = "AzureServices"
    ip_rules       = var.kv_allowed_ips
  }
}

variable "kv_allowed_ips" {
  description = "Public IPs or CIDRs allowed to reach the vault (the deployment runner). ${a.publicBlock ? 'Leave empty only when Terraform runs inside the network with a private endpoint to the vault.' : ''}"
  type        = list(string)
  default     = []
}

# Terraform creates the key through the data plane, so its identity needs a key role on the vault.
resource "azurerm_role_assignment" "deployer_crypto" {
  scope                = azurerm_key_vault.cmk.id
  role_definition_name = "Key Vault Crypto Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_key_vault_key" "disk" {
  name         = "cmk-disk"
  key_vault_id = azurerm_key_vault.cmk.id
  key_type     = ${U.q(a.kvSku === 'premium' ? 'RSA-HSM' : 'RSA')}
  key_size     = 3072
  key_opts     = ["wrapKey", "unwrapKey"]
  depends_on   = [azurerm_role_assignment.deployer_crypto]

  rotation_policy {
    automatic {
      time_before_expiry = "P30D"
    }
    expire_after         = "P${a.rotateDays + 30}D"
    notify_before_expiry = "P30D"
  }
}

resource "azurerm_disk_encryption_set" "cmk" {
  name                      = "des-${p}-${a.region}"
  resource_group_name       = azurerm_resource_group.security.name
  location                  = azurerm_resource_group.security.location
  key_vault_key_id          = azurerm_key_vault_key.disk.versionless_id
  auto_key_rotation_enabled = true
  encryption_type           = "EncryptionAtRestWithPlatformAndCustomerKeys" # double encryption
  tags                      = local.tags

  identity {
    type = "SystemAssigned"
  }
}

resource "azurerm_role_assignment" "des_crypto" {
  scope                = azurerm_key_vault.cmk.id
  role_definition_name = "Key Vault Crypto Service Encryption User"
  principal_id         = azurerm_disk_encryption_set.cmk.identity[0].principal_id
}

output "disk_encryption_set_id" {
  description = "Pass to VM os_disk.disk_encryption_set_id"
  value       = azurerm_disk_encryption_set.cmk.id
}
` });

    const caPolicies = [];
    if (a.caMfa) caPolicies.push(['mfa_all', 'CA001: Require MFA for all users', `["All"]`, '', `["mfa"]`, '', 'All']);
    if (a.caLegacy) caPolicies.push(['block_legacy', 'CA002: Block legacy authentication', `["All"]`, `["exchangeActiveSync", "other"]`, `["block"]`, '', 'All']);
    if (a.caDevice) caPolicies.push(['device_azure', 'CA003: Compliant device for Azure management', `["797f4846-ba00-4fd7-ba43-dac1f8f63013"]`, '', `["compliantDevice", "domainJoinedDevice"]`, 'OR', 'All']);
    out.push({ path: 'security/identity.tf', body: `${U.banner('HIPAA security')}
# Break-glass accounts: create the users by hand (cloud-only, FIDO2, long random password in a safe),
# name them bg-01@${a.tenantDomain} ... and add them to this group. They are excluded from every CA policy.
resource "azuread_group" "break_glass" {
  display_name     = "grp-break-glass"
  security_enabled = true
  description      = "Emergency access accounts (${a.breakGlass}). Sign-ins alert SecOps."
}

data "azuread_group" "secops" {
  display_name = ${U.q(a.readerGroup)}
}

resource "azurerm_role_assignment" "secops_reader" {
  for_each             = toset(local.protected_subscriptions)
  scope                = "/subscriptions/\${each.key}"
  role_definition_name = "Security Reader"
  principal_id         = data.azuread_group.secops.object_id
}
${caPolicies.map(([id, name, apps, clients, controls, op]) => `
resource "azuread_conditional_access_policy" "${id}" {
  display_name = ${U.q(name)}
  state        = ${U.q(a.caMode)}

  conditions {
    client_app_types = ${clients || '["all"]'}

    applications {
      included_applications = ${apps}
    }

    users {
      included_users  = ["All"]
      excluded_groups = [azuread_group.break_glass.object_id]
    }
  }

  grant_controls {
    operator          = ${U.q(op || 'OR')}
    built_in_controls = ${controls}
  }
}
`).join('')}${a.pim ? `
# PIM: eligible (not active) assignments. Members activate for up to ${a.pimHours}h with MFA and justification.
data "azurerm_role_definition" "contributor" {
  name = "Contributor"
}

data "azuread_group" "admins" {
  display_name = ${U.q(a.adminGroup)}
}

resource "azurerm_pim_eligible_role_assignment" "admins" {
  for_each           = toset(local.protected_subscriptions)
  scope              = "/subscriptions/\${each.key}"
  role_definition_id = "/subscriptions/\${each.key}\${data.azurerm_role_definition.contributor.id}"
  principal_id       = data.azuread_group.admins.object_id
  justification      = "Platform administration via PIM"

  schedule {
    expiration {
      duration_days = 365
    }
  }
}

# Set the activation maximum (${a.pimHours}h), MFA and approval in the PIM role settings for each subscription.
` : `
# PIM disabled: standing access is harder to defend in a HIPAA risk analysis.
`}` });

    const st = ok => ok ? 'Implemented' : 'Gap';
    const rows = [
      ['164.308(a)(1)(ii)(D)', 'Information system activity review', 'Sentinel / Log Analytics, Defender alerts', st(a.sentinel || a.defender.length > 0)],
      ['164.308(a)(3)(ii)(A)', 'Authorization and supervision', `PIM eligible assignments, ${a.pimHours || '-'}h activation`, st(a.pim)],
      ['164.308(a)(4)', 'Information access management', 'Azure RBAC on groups, management group policy', 'Implemented'],
      ['164.308(a)(5)(ii)(C)', 'Log-in monitoring', 'SigninLogs retained, break-glass alert', 'Implemented'],
      ['164.308(a)(6)', 'Security incident procedures', `Defender alerts to ${a.contactEmail}, action group`, 'Implemented'],
      ['164.308(a)(7)', 'Contingency plan', 'See the HA, backup & DR wizard', 'See resilience'],
      ['164.308(a)(8)', 'Evaluation', `HITRUST/HIPAA initiative compliance (${deny ? 'enforced' : 'audit'})`, st(a.hipaa)],
      ['164.312(a)(1)', 'Access control (unique user, emergency access)', `Entra ID, ${a.breakGlass} break-glass accounts`, 'Implemented'],
      ['164.312(a)(2)(iv)', 'Encryption and decryption', a.cmk ? `CMK in Key Vault ${a.kvSku}, double encryption on disks` : 'Platform-managed keys only', a.cmk ? 'Implemented' : 'Partial'],
      ['164.312(b)', 'Audit controls', `${a.archiveYears}-year retention${a.immutable ? ', WORM copy' : ''}`, a.archiveYears >= 6 ? 'Implemented' : 'Gap'],
      ['164.312(c)(1)', 'Integrity', a.immutable ? 'Immutable storage, versioning' : 'Versioning only', a.immutable ? 'Implemented' : 'Partial'],
      ['164.312(d)', 'Person or entity authentication', [a.caMfa && 'MFA', a.caLegacy && 'legacy auth blocked', a.caDevice && 'compliant device'].filter(Boolean).join(', ') || 'none', a.caMfa ? (a.caMode === 'enabled' ? 'Implemented' : 'Report-only') : 'Gap'],
      ['164.312(e)(1)', 'Transmission security', `${a.tls.replace('_', '.')} minimum${a.pe ? ', private endpoints' : ''}${a.publicBlock ? ', public access denied' : ''}`, st(a.pe && a.publicBlock)],
    ];
    out.push({ path: 'docs/hipaa-control-matrix.md', body: `# HIPAA technical safeguard matrix

Generated ${U.iso(U.today())}. Status reflects the wizard answers; confirm each control with evidence before an audit. A Business Associate Agreement with Microsoft (covered by the Microsoft Products and Services DPA) must be in place.

${U.md(['Citation', 'Requirement', 'Azure control', 'Status'], rows)}
**Gaps:** ${rows.filter(r => r[3] !== 'Implemented' && r[3] !== 'See resilience').map(r => `${r[0]} (${r[3]})`).join(', ') || 'none'}.

## Evidence to collect

- Defender for Cloud > Regulatory compliance > HITRUST/HIPAA: export the report monthly.
- PIM activation history and access reviews (quarterly) for ${a.adminGroup}.
- Conditional Access sign-in log insights workbook (report-only impact before enabling).
- Key rotation history for \`cmk-disk\`.
- Activity log retention setting screenshots and immutable policy state.
` });

    out.push({ path: 'docs/devsecops-gates.md', body: `# DevSecOps gates

| Stage | Gate | Blocks on |
|---|---|---|
| Developer workstation | pre-commit: fmt, validate, gitleaks | any secret, format drift |
| Pull request | Checkov / TFLint / PSRule, plan review by CODEOWNERS | high and critical findings |
| Pre-apply | Environment approval (prod: CAB) | missing approval |
| Runtime | Azure Policy (${deny ? 'deny' : 'audit'}), Defender for Cloud recommendations | non-compliant resources |
| Continuous | Drift detection, Defender secure score, Sentinel analytics | drift issue, new high alert |

## Rules

1. No human holds standing write access to production; changes flow through the pipeline identity.
2. Secrets live only in Key Vault; pipelines use workload identity federation.
3. Policy exemptions need a ticket, an owner and an expiry date (max 90 days).
4. Defender high-severity recommendations on PHI workloads are fixed within 30 days; critical within 7.
5. Suppressed scanner findings carry an inline justification (\`#checkov:skip=CKV_...:reason\`).
` });

    out.push({ path: 'runbooks/break-glass.md', body: `# Break-glass access

**When:** Entra ID MFA outage, Conditional Access misconfiguration locking out admins, or federation failure.

1. Retrieve credentials from the physical safe (two-person rule). Log who and when.
2. Sign in from a known workstation as \`bg-01@${a.tenantDomain}\`. SecOps is paged automatically (alert-break-glass-signin).
3. Fix only the blocking issue. Record every change in the incident ticket.
4. Sign out. Rotate the password and re-seal. Review the account's AuditLogs entries with SecOps within 24 hours.

Test quarterly: sign in, confirm the alert fired, sign out, rotate.
` });

    out.push({ path: 'scripts/Test-SecurityBaseline.ps1', body: `${U.banner('HIPAA security')}
#Requires -Modules Az.Accounts, Az.Security, Az.PolicyInsights, Az.Storage, Az.KeyVault
param([string[]]$SubscriptionId = @(${subs.map(U.q).join(', ')}))
$ErrorActionPreference = 'Stop'
$results = foreach ($sub in $SubscriptionId) {
  Set-AzContext -Subscription $sub | Out-Null
  $plans = Get-AzSecurityPricing
  foreach ($want in @(${a.defender.map(U.q).join(', ')})) {
    $p = $plans | Where-Object Name -eq $want
    [pscustomobject]@{ Subscription = $sub; Check = "Defender $want"; Pass = $p.PricingTier -eq 'Standard' }
  }
  foreach ($s in Get-AzStorageAccount) {
    [pscustomobject]@{ Subscription = $sub; Check = "Storage $($s.StorageAccountName) secure"; Pass = (-not $s.AllowBlobPublicAccess) -and $s.MinimumTlsVersion -eq 'TLS1_2' -and $s.AllowSharedKeyAccess -eq $false${a.publicBlock ? " -and $s.PublicNetworkAccess -eq 'Disabled'" : ''} }
  }
  foreach ($v in Get-AzKeyVault) {
    $d = Get-AzKeyVault -VaultName $v.VaultName
    [pscustomobject]@{ Subscription = $sub; Check = "Key Vault $($v.VaultName) purge protection"; Pass = [bool]$d.EnablePurgeProtection }
  }
  $nc = (Get-AzPolicyState -Filter "ComplianceState eq 'NonCompliant'" -Top 1000).Count
  [pscustomobject]@{ Subscription = $sub; Check = "Policy non-compliant resources = $nc"; Pass = $nc -eq 0 }
}
$results | Format-Table -AutoSize
$failed = @($results | Where-Object { -not $_.Pass }).Count
Write-Host "$failed failing checks"
exit [int]($failed -gt 0)
` });
    return out;
  }

  window.WIZARDS.push(W);
})();
