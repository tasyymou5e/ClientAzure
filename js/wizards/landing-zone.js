// Wizard 1: Landing zone, compute, storage, networking, hybrid connectivity (Terraform).
(() => {
  const U = window.U;
  const REGIONS = ['eastus', 'eastus2', 'centralus', 'northcentralus', 'southcentralus', 'westcentralus', 'westus2', 'westus3', 'canadacentral', 'uksouth', 'westeurope', 'northeurope'];
  window.LZ_REGIONS = REGIONS;
  const DNS_ZONES = ['privatelink.blob.core.windows.net', 'privatelink.file.core.windows.net', 'privatelink.queue.core.windows.net', 'privatelink.vaultcore.azure.net', 'privatelink.database.windows.net', 'privatelink.azurecr.io', 'privatelink.monitor.azure.com', 'privatelink.oms.opinsights.azure.com', 'privatelink.ods.opinsights.azure.com', 'privatelink.agentsvc.azure-automation.net', 'privatelink.siterecovery.windowsazure.com'];

  const spokeCheck = (rows, a) => {
    if (!rows.length) return 'Add at least one spoke';
    const names = new Set();
    for (const r of rows) {
      if (!r.name || !/^[a-z][a-z0-9-]{1,14}$/.test(r.name)) return `Spoke name "${r.name || ''}" must be 2-15 lowercase letters, digits or hyphens`;
      if (names.has(r.name)) return `Duplicate spoke name "${r.name}"`;
      names.add(r.name);
      const m = U.isCidr(r.cidr); if (m) return m;
      if (U.cidr(r.cidr).p > 26) return `${r.cidr}: spokes need /26 or larger`;
    }
    return U.overlap([a.hubCidr, ...rows.map(r => r.cidr), ...U.splitList(a.onprem)]);
  };

  const W = {
    id: 'landing-zone', name: 'Landing zone & network', tag: 'Hub, spokes, compute, storage, ExpressRoute/VPN',
    blurb: 'Lay out a hub-and-spoke or Virtual WAN landing zone with segmented spokes, zone-redundant compute and private storage, plus ExpressRoute and site-to-site VPN. Emits Terraform for the azurerm 4.x provider.',
    steps: [
      { title: 'Organization', help: 'Naming and tagging feed every resource. Tags carry the PHI classification that policy and cost reports key on.', fields: [
        { id: 'org', label: 'Organization name', type: 'text', def: 'Contoso Health', req: true },
        { id: 'prefix', label: 'Resource name prefix', type: 'text', def: 'cth', req: true, help: '2-6 lowercase letters or digits.', check: v => /^[a-z][a-z0-9]{1,5}$/.test(v) ? '' : 'Use 2-6 lowercase letters or digits, starting with a letter' },
        { id: 'sub', label: 'Platform subscription ID', type: 'text', def: '00000000-0000-0000-0000-000000000000', check: v => /^[0-9a-f-]{36}$/i.test(v) ? '' : 'Expected a subscription GUID' },
        { id: 'env', label: 'Environment', type: 'select', options: [['prod', 'Production'], ['nonprod', 'Non-production'], ['dr', 'Disaster recovery']], def: 'prod' },
        { id: 'region', label: 'Primary region', type: 'select', options: REGIONS, def: 'eastus2' },
        { id: 'region2', label: 'Secondary (DR) region', type: 'select', options: REGIONS, def: 'centralus', check: (v, a) => v === a.region ? 'Choose a region different from the primary' : '' },
        { id: 'dataClass', label: 'Data classification tag', type: 'select', options: ['PHI', 'Confidential', 'Internal'], def: 'PHI' },
        { id: 'owner', label: 'Owner tag', type: 'text', def: 'cloud-platform@contoso-health.example', req: true },
        { id: 'cost', label: 'Cost center tag', type: 'text', def: 'IT-4410' },
      ] },
      { title: 'Network', help: 'Address space must not overlap on-premises ranges. Subnets inside the hub are carved automatically.', fields: [
        { id: 'topology', label: 'Topology', type: 'select', options: [['hub', 'Hub-and-spoke with Azure Firewall'], ['vwan', 'Virtual WAN secured hub']], def: 'hub' },
        { id: 'hubCidr', label: 'Hub address space', type: 'text', def: '10.40.0.0/22', req: true, check: v => U.isCidr(v) || (U.cidr(v).p > 23 ? 'The hub needs /23 or larger' : '') },
        { id: 'fwSku', label: 'Azure Firewall tier', type: 'select', options: [['Premium', 'Premium (TLS inspection, IDPS)'], ['Standard', 'Standard']], def: 'Premium' },
        { id: 'bastion', label: 'Azure Bastion in the hub for admin access', type: 'toggle', def: true, show: a => a.topology === 'hub' },
        { id: 'ddos', label: 'DDoS Network Protection plan on all virtual networks', type: 'toggle', def: true, help: 'About $2,944/month per plan; one plan can cover every VNet in the tenant.' },
        { id: 'dns', label: 'Private DNS zones and DNS Private Resolver', type: 'toggle', def: true, help: 'Spokes resolve private endpoints through the firewall DNS proxy.' },
        { id: 'spokes', label: 'Spoke virtual networks', type: 'table', def: [
          { name: 'epic-prd', cidr: '10.41.0.0/20', purpose: 'Epic production: ODB, app and web tier' },
          { name: 'epic-nonprd', cidr: '10.42.0.0/20', purpose: 'Epic non-production environments' },
          { name: 'citrix', cidr: '10.43.0.0/21', purpose: 'Hyperspace session hosts' },
          { name: 'shared', cidr: '10.44.0.0/22', purpose: 'AD DS, monitoring, jump hosts' },
        ], cols: [{ key: 'name', label: 'Name', w: 12 }, { key: 'cidr', label: 'Address space', w: 14 }, { key: 'purpose', label: 'Purpose', w: 26 }], check: spokeCheck },
      ] },
      { title: 'Compute & storage', help: 'VM groups are spread across availability zones when marked. Storage is private-endpoint only with shared keys disabled.', fields: [
        { id: 'vms', label: 'VM groups', type: 'table', def: [
          { name: 'web', spoke: 'epic-prd', size: 'Standard_D8ds_v5', count: 4, os: 'windows', zones: true },
          { name: 'print', spoke: 'epic-prd', size: 'Standard_D4ds_v5', count: 2, os: 'windows', zones: true },
          { name: 'dc', spoke: 'shared', size: 'Standard_D2ds_v5', count: 2, os: 'windows', zones: true },
          { name: 'util', spoke: 'shared', size: 'Standard_D4ds_v5', count: 1, os: 'linux', zones: false },
        ], cols: [
          { key: 'name', label: 'Name', w: 8 }, { key: 'spoke', label: 'Spoke', type: 'select', options: a => a.spokes.map(s => s.name) },
          { key: 'size', label: 'VM size', w: 16 }, { key: 'count', label: 'Count', type: 'number', w: 5, def: 1 },
          { key: 'os', label: 'OS', type: 'select', options: [['windows', 'Windows Server 2022'], ['linux', 'RHEL 9']] }, { key: 'zones', label: 'Zones', type: 'check' },
        ], check: (rows, a) => { for (const r of rows) { if (!/^[a-z][a-z0-9]{1,9}$/.test(r.name || '')) return `VM group "${r.name || ''}" must be 2-10 lowercase letters or digits`; if (!a.spokes.some(s => s.name === r.spoke)) return `VM group ${r.name}: pick a spoke`; if (!(r.count >= 1 && r.count <= 50)) return `VM group ${r.name}: count must be 1-50`; } return ''; } },
        { id: 'admin', label: 'Local admin username', type: 'text', def: 'azadmin', check: v => /^(admin|administrator|root)$/i.test(v) ? 'Azure rejects that username' : '' },
        { id: 'storage', label: 'Storage accounts', type: 'table', def: [
          { name: 'diag', repl: 'ZRS', spoke: 'shared', purpose: 'Boot diagnostics and logs' },
          { name: 'files', repl: 'GZRS', spoke: 'epic-prd', purpose: 'Epic shared files' },
        ], cols: [
          { key: 'name', label: 'Name', w: 8 }, { key: 'repl', label: 'Redundancy', type: 'select', options: ['ZRS', 'GZRS', 'RAGZRS', 'LRS', 'GRS'] },
          { key: 'spoke', label: 'Private endpoint spoke', type: 'select', options: a => a.spokes.map(s => s.name) }, { key: 'purpose', label: 'Purpose', w: 20 },
        ], check: (rows, a) => { for (const r of rows) { if (!/^[a-z0-9]{2,8}$/.test(r.name || '')) return `Storage "${r.name || ''}" must be 2-8 lowercase letters or digits`; if ((a.prefix + r.name).length > 20) return `Storage ${r.name}: prefix + name must stay under 21 characters`; } return ''; } },
      ] },
      { title: 'Hybrid connectivity', help: 'ExpressRoute as primary with a site-to-site VPN as backup is the common pattern for clinical workloads.', fields: [
        { id: 'hybrid', label: 'Connectivity', type: 'select', options: [['both', 'ExpressRoute + VPN backup'], ['er', 'ExpressRoute only'], ['vpn', 'Site-to-site VPN only'], ['none', 'None (cloud only)']], def: 'both' },
        { id: 'onprem', label: 'On-premises address ranges', type: 'text', def: '10.0.0.0/12, 172.16.0.0/16', wide: true, show: a => a.hybrid !== 'none', help: 'Comma-separated CIDRs advertised from the datacenter.', check: v => { for (const c of U.splitList(v)) { const m = U.isCidr(c); if (m) return m; } return U.splitList(v).length ? '' : 'Add at least one range'; } },
        { id: 'erProvider', label: 'ExpressRoute provider', type: 'text', def: 'Equinix', show: a => a.hybrid === 'both' || a.hybrid === 'er' },
        { id: 'erLocation', label: 'Peering location', type: 'text', def: 'Washington DC', show: a => a.hybrid === 'both' || a.hybrid === 'er' },
        { id: 'erBw', label: 'Circuit bandwidth (Mbps)', type: 'select', options: ['50', '100', '200', '500', '1000', '2000', '5000', '10000'], def: '1000', show: a => a.hybrid === 'both' || a.hybrid === 'er' },
        { id: 'erTier', label: 'Circuit SKU', type: 'select', options: [['Standard', 'Standard'], ['Premium', 'Premium (global reach across geopolitical regions)']], def: 'Standard', show: a => a.hybrid === 'both' || a.hybrid === 'er' },
        { id: 'erGw', label: 'ExpressRoute gateway SKU', type: 'select', options: ['ErGw1AZ', 'ErGw2AZ', 'ErGw3AZ'], def: 'ErGw2AZ', show: a => a.topology === 'hub' && (a.hybrid === 'both' || a.hybrid === 'er') },
        { id: 'peerAsn', label: 'On-premises BGP ASN', type: 'number', def: 65010, show: a => a.hybrid !== 'none', check: v => (v >= 1 && v <= 4294967295 && ![65515, 65517, 65518, 65519, 65520].includes(v)) ? '' : 'Use a valid ASN not reserved by Azure (65515-65520)' },
        { id: 'erPri', label: 'Private peering primary /30', type: 'text', def: '192.168.250.0/30', show: a => a.hybrid === 'both' || a.hybrid === 'er', check: v => U.isCidr(v) || (U.cidr(v).p !== 30 ? 'Must be a /30' : '') },
        { id: 'erSec', label: 'Private peering secondary /30', type: 'text', def: '192.168.250.4/30', show: a => a.hybrid === 'both' || a.hybrid === 'er', check: v => U.isCidr(v) || (U.cidr(v).p !== 30 ? 'Must be a /30' : '') },
        { id: 'vlan', label: 'Private peering VLAN ID', type: 'number', def: 100, show: a => a.hybrid === 'both' || a.hybrid === 'er' },
        { id: 'vpnPeer', label: 'On-premises VPN device public IP', type: 'text', def: '203.0.113.10', show: a => a.hybrid === 'both' || a.hybrid === 'vpn', check: v => U.isIp(v) },
        { id: 'vpnBgp', label: 'On-premises BGP peer IP', type: 'text', def: '10.0.255.1', show: a => a.hybrid === 'both' || a.hybrid === 'vpn', check: v => U.isIp(v) },
        { id: 'vpnSku', label: 'VPN gateway SKU', type: 'select', options: ['VpnGw1AZ', 'VpnGw2AZ', 'VpnGw3AZ', 'VpnGw4AZ'], def: 'VpnGw2AZ', show: a => a.topology === 'hub' && (a.hybrid === 'both' || a.hybrid === 'vpn') },
      ] },
    ],
    files: build,
  };

  function build(a) {
    const p = a.prefix || 'x', r = a.region, hub = a.topology === 'hub';
    const er = a.hybrid === 'both' || a.hybrid === 'er', vpn = a.hybrid === 'both' || a.hybrid === 'vpn', hyb = a.hybrid !== 'none';
    const spokes = a.spokes.filter(s => s.name && !U.isCidr(s.cidr));
    const onprem = U.splitList(a.onprem).filter(c => !U.isCidr(c));
    const tags = { environment: a.env, owner: a.owner, cost_center: a.cost, data_classification: a.dataClass, managed_by: 'terraform' };
    const n = (kind, name) => `${kind}-${p}-${name}-${r}`;
    const out = [];

    // Hub subnet plan (hub topology only; vWAN hubs are Microsoft-managed)
    let hubSubnets = [];
    if (hub) {
      const req = [{ name: 'GatewaySubnet', p: 27 }, { name: 'AzureFirewallSubnet', p: 26 }];
      if (a.bastion) req.push({ name: 'AzureBastionSubnet', p: 26 });
      if (a.dns) req.push({ name: 'snet-dns-inbound', p: 28 }, { name: 'snet-dns-outbound', p: 28 });
      hubSubnets = U.carve(a.hubCidr, req);
    }
    const spokeSubnets = spokes.map(s => { const c = U.cidr(s.cidr); return { s, sub: U.carve(s.cidr, [{ name: 'snet-workload', p: c.p + 1 }, { name: 'snet-privateendpoints', p: Math.min(c.p + 2, 28) }]) }; });
    const sid = name => `azurerm_subnet.${U.ident(name)}`;

    out.push({ path: 'landing-zone/providers.tf', body: `${U.banner('Landing zone')}
terraform {
  required_version = ">= 1.6"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
  # Backend is configured by the IaC & CI/CD wizard (backend.tf + env/*.backend.hcl).
}

provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy = false
    }
  }
  subscription_id = var.subscription_id
}
` });

    out.push({ path: 'landing-zone/variables.tf', body: `${U.banner('Landing zone')}
variable "subscription_id" {
  type        = string
  description = "Connectivity / landing zone subscription ID."
}

variable "location" {
  type    = string
  default = ${U.q(r)}
}

variable "location_secondary" {
  type    = string
  default = ${U.q(a.region2)}
}

variable "admin_username" {
  type    = string
  default = ${U.q(a.admin)}
}

variable "admin_ssh_public_key" {
  type        = string
  description = "SSH public key for Linux VMs."
}

variable "windows_admin_password" {
  type        = string
  sensitive   = true
  description = "Pull from Key Vault in the pipeline; never commit."
}
${er ? `
variable "er_circuit_provisioned" {
  type        = bool
  default     = false
  description = "Set true after the provider reports the circuit as Provisioned, then re-apply to create peering and the gateway connection."
}
` : ''}${vpn ? `
variable "vpn_shared_key" {
  type      = string
  sensitive = true
}
` : ''}
locals {
  tags = {
${U.tagsHcl(tags)}
  }
}
` });

    out.push({ path: 'landing-zone/terraform.tfvars', body: `${U.banner('Landing zone')}
subscription_id      = ${U.q(a.sub)}
location             = ${U.q(r)}
location_secondary   = ${U.q(a.region2)}
admin_username       = ${U.q(a.admin)}
admin_ssh_public_key = "ssh-ed25519 AAAA... replace-me"
# windows_admin_password and vpn_shared_key come from pipeline secrets (TF_VAR_*).
` });

    // ---------- hub ----------
    let h = `${U.banner('Landing zone: connectivity')}
resource "azurerm_resource_group" "conn" {
  name     = ${U.q(n('rg', 'conn'))}
  location = var.location
  tags     = local.tags
}
${a.ddos ? `
resource "azurerm_network_ddos_protection_plan" "this" {
  name                = ${U.q(n('ddos', 'conn'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  tags                = local.tags
}
` : ''}
resource "azurerm_firewall_policy" "hub" {
  name                     = ${U.q(n('afwp', 'hub'))}
  location                 = var.location
  resource_group_name      = azurerm_resource_group.conn.name
  sku                      = ${U.q(a.fwSku)}
  threat_intelligence_mode = "Deny"
${a.fwSku === 'Premium' ? `
  intrusion_detection {
    mode = "Deny"
  }
` : ''}${a.dns ? `
  dns {
    proxy_enabled = true${hub ? `
    servers       = [azurerm_private_dns_resolver_inbound_endpoint.hub.ip_configurations[0].private_ip_address]` : ''}
  }
` : ''}  tags = local.tags
}

# Default deny. Add one rule per approved flow; keep PHI tiers segmented.
resource "azurerm_firewall_policy_rule_collection_group" "core" {
  name               = "rcg-core"
  firewall_policy_id = azurerm_firewall_policy.hub.id
  priority           = 200

  network_rule_collection {
    name     = "spoke-to-shared"
    priority = 100
    action   = "Allow"
    rule {
      name                  = "identity-dns"
      protocols             = ["TCP", "UDP"]
      source_addresses      = ${U.list(spokes.map(s => s.cidr))}
      destination_addresses = ${U.list(spokes.filter(s => s.name === 'shared').map(s => s.cidr).concat(spokes.some(s => s.name === 'shared') ? [] : [spokes[0]?.cidr || a.hubCidr]))}
      destination_ports     = ["53", "88", "123", "135", "389", "445", "464", "636", "3268-3269", "49152-65535"]
    }
  }
${hyb && onprem.length ? `
  network_rule_collection {
    name     = "spoke-to-onprem"
    priority = 200
    action   = "Allow"
    rule {
      name                  = "clinical-apps"
      protocols             = ["TCP"]
      source_addresses      = ${U.list(spokes.map(s => s.cidr))}
      destination_addresses = ${U.list(onprem)}
      destination_ports     = ["443", "1433", "2575", "6100-6199"] # HTTPS, SQL, HL7 MLLP, Epic interface range: tighten per interface
    }
  }
` : ''}}
`;
    if (hub) {
      h += `
resource "azurerm_virtual_network" "hub" {
  name                = ${U.q(n('vnet', 'hub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  address_space       = [${U.q(a.hubCidr)}]
${a.ddos ? `
  ddos_protection_plan {
    id     = azurerm_network_ddos_protection_plan.this.id
    enable = true
  }
` : ''}  tags = local.tags
}
${hubSubnets.map(s => `
resource "azurerm_subnet" ${U.q(U.ident(s.name))} {
  name                 = ${U.q(s.name)}
  resource_group_name  = azurerm_resource_group.conn.name
  virtual_network_name = azurerm_virtual_network.hub.name
  address_prefixes     = [${U.q(s.cidr)}]
${s.name.startsWith('snet-dns') ? `
  delegation {
    name = "dnsresolver"
    service_delegation {
      name    = "Microsoft.Network/dnsResolvers"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
` : ''}}
`).join('')}
resource "azurerm_public_ip" "fw" {
  name                = ${U.q(n('pip', 'afw'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  allocation_method   = "Static"
  sku                 = "Standard"
  zones               = ["1", "2", "3"]
  tags                = local.tags
}

resource "azurerm_firewall" "hub" {
  name                = ${U.q(n('afw', 'hub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  sku_name            = "AZFW_VNet"
  sku_tier            = ${U.q(a.fwSku)}
  firewall_policy_id  = azurerm_firewall_policy.hub.id
  zones               = ["1", "2", "3"]

  ip_configuration {
    name                 = "ipconfig"
    subnet_id            = azurerm_subnet.azurefirewallsubnet.id
    public_ip_address_id = azurerm_public_ip.fw.id
  }
  tags = local.tags
}

locals {
  firewall_private_ip = azurerm_firewall.hub.ip_configuration[0].private_ip_address
}
${a.bastion ? `
resource "azurerm_public_ip" "bastion" {
  name                = ${U.q(n('pip', 'bas'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  allocation_method   = "Static"
  sku                 = "Standard"
  zones               = ["1", "2", "3"]
  tags                = local.tags
}

resource "azurerm_bastion_host" "hub" {
  name                = ${U.q(n('bas', 'hub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  sku                 = "Standard"
  tunneling_enabled   = true

  ip_configuration {
    name                 = "ipconfig"
    subnet_id            = azurerm_subnet.azurebastionsubnet.id
    public_ip_address_id = azurerm_public_ip.bastion.id
  }
  tags = local.tags
}
` : ''}${a.dns ? `
resource "azurerm_private_dns_resolver" "hub" {
  name                = ${U.q(n('dnspr', 'hub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  virtual_network_id  = azurerm_virtual_network.hub.id
  tags                = local.tags
}

resource "azurerm_private_dns_resolver_inbound_endpoint" "hub" {
  name                    = "in-hub"
  private_dns_resolver_id = azurerm_private_dns_resolver.hub.id
  location                = var.location
  ip_configurations {
    private_ip_allocation_method = "Dynamic"
    subnet_id                    = azurerm_subnet.snet_dns_inbound.id
  }
}

resource "azurerm_private_dns_resolver_outbound_endpoint" "hub" {
  name                    = "out-hub"
  private_dns_resolver_id = azurerm_private_dns_resolver.hub.id
  location                = var.location
  subnet_id               = azurerm_subnet.snet_dns_outbound.id
}
` : ''}${hyb ? `
# Send spoke-bound traffic arriving from on-premises through the firewall.
resource "azurerm_route_table" "gateway" {
  name                = ${U.q(n('rt', 'gateway'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
${spokes.map(s => `
  route {
    name                   = ${U.q('to-' + s.name)}
    address_prefix         = ${U.q(s.cidr)}
    next_hop_type          = "VirtualAppliance"
    next_hop_in_ip_address = local.firewall_private_ip
  }
`).join('')}  tags = local.tags
}

resource "azurerm_subnet_route_table_association" "gateway" {
  subnet_id      = azurerm_subnet.gatewaysubnet.id
  route_table_id = azurerm_route_table.gateway.id
}
` : ''}`;
    } else {
      h += `
resource "azurerm_virtual_wan" "this" {
  name                           = ${U.q(n('vwan', 'conn'))}
  location                       = var.location
  resource_group_name            = azurerm_resource_group.conn.name
  type                           = "Standard"
  allow_branch_to_branch_traffic = true
  tags                           = local.tags
}

resource "azurerm_virtual_hub" "this" {
  name                = ${U.q(n('vhub', 'conn'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  virtual_wan_id      = azurerm_virtual_wan.this.id
  address_prefix      = ${U.q(a.hubCidr)}
  sku                 = "Standard"
  tags                = local.tags
}

resource "azurerm_firewall" "hub" {
  name                = ${U.q(n('afw', 'vhub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  sku_name            = "AZFW_Hub"
  sku_tier            = ${U.q(a.fwSku)}
  firewall_policy_id  = azurerm_firewall_policy.hub.id
  zones               = ["1", "2", "3"]

  virtual_hub {
    virtual_hub_id  = azurerm_virtual_hub.this.id
    public_ip_count = 1
  }
  tags = local.tags
}

# Routing intent sends internet and private (spoke-to-spoke, spoke-to-branch) traffic through the firewall.
resource "azurerm_virtual_hub_routing_intent" "this" {
  name           = "routing-intent"
  virtual_hub_id = azurerm_virtual_hub.this.id

  routing_policy {
    name         = "InternetTrafficPolicy"
    destinations = ["Internet"]
    next_hop     = azurerm_firewall.hub.id
  }
  routing_policy {
    name         = "PrivateTrafficPolicy"
    destinations = ["PrivateTraffic"]
    next_hop     = azurerm_firewall.hub.id
  }
}
`;
    }
    if (a.dns) {
      h += `
locals {
  private_dns_zones = ${U.list(DNS_ZONES).replace(/, /g, ',\n    ').replace('[', '[\n    ').replace(/]$/, '\n  ]')}
}

resource "azurerm_private_dns_zone" "pl" {
  for_each            = toset(local.private_dns_zones)
  name                = each.value
  resource_group_name = azurerm_resource_group.conn.name
  tags                = local.tags
}
${hub ? `
resource "azurerm_private_dns_zone_virtual_network_link" "hub" {
  for_each              = azurerm_private_dns_zone.pl
  name                  = "link-hub"
  resource_group_name   = azurerm_resource_group.conn.name
  private_dns_zone_name = each.value.name
  virtual_network_id    = azurerm_virtual_network.hub.id
  registration_enabled  = false
}
` : `
# vWAN: link zones to every spoke (no customer VNet exists in a managed hub).
resource "azurerm_private_dns_zone_virtual_network_link" "spokes" {
  for_each              = { for pair in setproduct(local.private_dns_zones, ${U.list(spokes.map(s => s.name))}) : "\${pair[1]}|\${pair[0]}" => { zone = pair[0], spoke = pair[1] } }
  name                  = "link-\${each.value.spoke}"
  resource_group_name   = azurerm_resource_group.conn.name
  private_dns_zone_name = azurerm_private_dns_zone.pl[each.value.zone].name
  virtual_network_id    = local.spoke_vnet_ids[each.value.spoke]
  registration_enabled  = false
}
`}`;
    }
    out.push({ path: 'landing-zone/connectivity.tf', body: h });

    // ---------- spokes ----------
    let sp = `${U.banner('Landing zone: spokes')}`;
    for (const { s, sub } of spokeSubnets) {
      const id = U.ident(s.name);
      sp += `
# ${s.name}: ${s.purpose || ''}
resource "azurerm_resource_group" "${id}" {
  name     = ${U.q(n('rg', s.name))}
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "${id}" {
  name                = ${U.q(n('vnet', s.name))}
  location            = var.location
  resource_group_name = azurerm_resource_group.${id}.name
  address_space       = [${U.q(s.cidr)}]${a.dns && hub ? `
  dns_servers         = [local.firewall_private_ip]` : ''}
${a.ddos ? `
  ddos_protection_plan {
    id     = azurerm_network_ddos_protection_plan.this.id
    enable = true
  }
` : ''}  tags = local.tags
}
${sub.map(x => `
resource "azurerm_subnet" "${id}_${U.ident(x.name.replace('snet-', ''))}" {
  name                              = ${U.q(x.name)}
  resource_group_name               = azurerm_resource_group.${id}.name
  virtual_network_name              = azurerm_virtual_network.${id}.name
  address_prefixes                  = [${U.q(x.cidr)}]
  private_endpoint_network_policies = ${x.name.includes('private') ? '"Enabled"' : '"Disabled"'}
  default_outbound_access_enabled   = false
}
`).join('')}
resource "azurerm_network_security_group" "${id}" {
  name                = ${U.q(n('nsg', s.name))}
  location            = var.location
  resource_group_name = azurerm_resource_group.${id}.name

  security_rule {
    name                       = "deny-internet-inbound"
    priority                   = 4000
    direction                  = "Inbound"
    access                     = "Deny"
    protocol                   = "*"
    source_port_range          = "*"
    destination_port_range     = "*"
    source_address_prefix      = "Internet"
    destination_address_prefix = "*"
  }
  tags = local.tags
}
${sub.map(x => `
resource "azurerm_subnet_network_security_group_association" "${id}_${U.ident(x.name.replace('snet-', ''))}" {
  subnet_id                 = azurerm_subnet.${id}_${U.ident(x.name.replace('snet-', ''))}.id
  network_security_group_id = azurerm_network_security_group.${id}.id
}
`).join('')}`;
      if (hub) {
        // Peering fails with ReferencedResourceNotProvisioned while a subnet update is still running on the spoke VNet.
        const settled = ['azurerm_subnet_route_table_association.' + id].concat(sub.map(x => `azurerm_subnet_network_security_group_association.${id}_${U.ident(x.name.replace('snet-', ''))}`));
        sp += `
resource "azurerm_route_table" "${id}" {
  name                          = ${U.q(n('rt', s.name))}
  location                      = var.location
  resource_group_name           = azurerm_resource_group.${id}.name
  bgp_route_propagation_enabled = false

  route {
    name                   = "default-via-firewall"
    address_prefix         = "0.0.0.0/0"
    next_hop_type          = "VirtualAppliance"
    next_hop_in_ip_address = local.firewall_private_ip
  }
  tags = local.tags
}

resource "azurerm_subnet_route_table_association" "${id}" {
  subnet_id      = azurerm_subnet.${id}_workload.id
  route_table_id = azurerm_route_table.${id}.id
}

resource "azurerm_virtual_network_peering" "hub_to_${id}" {
  name                      = ${U.q('peer-hub-to-' + s.name)}
  resource_group_name       = azurerm_resource_group.conn.name
  virtual_network_name      = azurerm_virtual_network.hub.name
  remote_virtual_network_id = azurerm_virtual_network.${id}.id
  allow_forwarded_traffic   = true
  allow_gateway_transit     = ${U.yes(hyb)}
  depends_on                = [${settled.join(', ')}]
}

resource "azurerm_virtual_network_peering" "${id}_to_hub" {
  name                      = ${U.q('peer-' + s.name + '-to-hub')}
  resource_group_name       = azurerm_resource_group.${id}.name
  virtual_network_name      = azurerm_virtual_network.${id}.name
  remote_virtual_network_id = azurerm_virtual_network.hub.id
  allow_forwarded_traffic   = true
  use_remote_gateways       = ${U.yes(hyb)}
  depends_on                = [${settled.concat(hyb ? [er && 'azurerm_virtual_network_gateway.er', vpn && 'azurerm_virtual_network_gateway.vpn'] : []).filter(Boolean).join(', ')}]
}
`;
      } else {
        sp += `
resource "azurerm_virtual_hub_connection" "${id}" {
  name                      = ${U.q('conn-' + s.name)}
  virtual_hub_id            = azurerm_virtual_hub.this.id
  remote_virtual_network_id = azurerm_virtual_network.${id}.id
  internet_security_enabled = true
}
`;
      }
    }
    sp += `
locals {
  spoke_vnet_ids = {
${spokes.map(s => `    ${U.q(s.name)} = azurerm_virtual_network.${U.ident(s.name)}.id`).join('\n')}
  }
  spoke_rg_names = {
${spokes.map(s => `    ${U.q(s.name)} = azurerm_resource_group.${U.ident(s.name)}.name`).join('\n')}
  }
  spoke_workload_subnet_ids = {
${spokes.map(s => `    ${U.q(s.name)} = azurerm_subnet.${U.ident(s.name)}_workload.id`).join('\n')}
  }
  spoke_pe_subnet_ids = {
${spokes.map(s => `    ${U.q(s.name)} = azurerm_subnet.${U.ident(s.name)}_privateendpoints.id`).join('\n')}
  }
}
`;
    out.push({ path: 'landing-zone/spokes.tf', body: sp });

    // ---------- compute ----------
    const vmMap = [];
    for (const g of a.vms) {
      if (!spokes.some(s => s.name === g.spoke)) continue;
      for (let i = 1; i <= (Number(g.count) || 0); i++) vmMap.push({ key: `${g.name}${String(i).padStart(2, '0')}`, spoke: g.spoke, size: g.size, os: g.os, zone: g.zones ? String(((i - 1) % 3) + 1) : '' });
    }
    const vmLocal = vmMap.map(v => `    ${U.q(v.key)} = { spoke = ${U.q(v.spoke)}, size = ${U.q(v.size)}, os = ${U.q(v.os)}, zone = ${v.zone ? U.q(v.zone) : 'null'} }`).join('\n');
    out.push({ path: 'landing-zone/compute.tf', body: `${U.banner('Landing zone: compute')}
locals {
  vms = {
${vmLocal}
  }
  linux_vms   = { for k, v in local.vms : k => v if v.os == "linux" }
  windows_vms = { for k, v in local.vms : k => v if v.os == "windows" }
}

resource "azurerm_network_interface" "vm" {
  for_each                       = local.vms
  name                           = "nic-${p}-\${each.key}"
  location                       = var.location
  resource_group_name            = local.spoke_rg_names[each.value.spoke]
  accelerated_networking_enabled = true

  ip_configuration {
    name                          = "ipconfig"
    subnet_id                     = local.spoke_workload_subnet_ids[each.value.spoke]
    private_ip_address_allocation = "Dynamic"
  }
  tags = local.tags
}

resource "azurerm_windows_virtual_machine" "vm" {
  for_each                   = local.windows_vms
  name                       = "vm${p}\${each.key}"
  computer_name              = "${p}\${each.key}"
  location                   = var.location
  resource_group_name        = local.spoke_rg_names[each.value.spoke]
  size                       = each.value.size
  zone                       = each.value.zone
  admin_username             = var.admin_username
  admin_password             = var.windows_admin_password
  network_interface_ids      = [azurerm_network_interface.vm[each.key].id]
  encryption_at_host_enabled = true
  secure_boot_enabled        = true
  vtpm_enabled               = true
  patch_mode                 = "AutomaticByPlatform"

  identity {
    type = "SystemAssigned"
  }
  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Premium_ZRS"
  }
  source_image_reference {
    publisher = "MicrosoftWindowsServer"
    offer     = "WindowsServer"
    sku       = "2022-datacenter-azure-edition"
    version   = "latest"
  }
  boot_diagnostics {}
  tags = local.tags
}

resource "azurerm_linux_virtual_machine" "vm" {
  for_each                        = local.linux_vms
  name                            = "vm${p}\${each.key}"
  location                        = var.location
  resource_group_name             = local.spoke_rg_names[each.value.spoke]
  size                            = each.value.size
  zone                            = each.value.zone
  admin_username                  = var.admin_username
  disable_password_authentication = true
  network_interface_ids           = [azurerm_network_interface.vm[each.key].id]
  encryption_at_host_enabled      = true
  secure_boot_enabled             = true
  vtpm_enabled                    = true
  patch_mode                      = "AutomaticByPlatform"

  admin_ssh_key {
    username   = var.admin_username
    public_key = var.admin_ssh_public_key
  }
  identity {
    type = "SystemAssigned"
  }
  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Premium_ZRS"
  }
  source_image_reference {
    publisher = "RedHat"
    offer     = "RHEL"
    sku       = "9-lvm-gen2"
    version   = "latest"
  }
  boot_diagnostics {}
  tags = local.tags
}
` });

    // ---------- storage ----------
    const st = a.storage.filter(s => /^[a-z0-9]{2,8}$/.test(s.name || '') && spokes.some(x => x.name === s.spoke));
    out.push({ path: 'landing-zone/storage.tf', body: `${U.banner('Landing zone: storage')}
locals {
  storage = {
${st.map(s => `    ${U.q(s.name)} = { name = ${U.q(U.alnum('st' + p + s.name + r.slice(0, 4), 24))}, replication = ${U.q(s.repl)}, spoke = ${U.q(s.spoke)} } # ${s.purpose || ''}`).join('\n')}
  }
}

resource "azurerm_storage_account" "this" {
  for_each                          = local.storage
  name                              = each.value.name
  location                          = var.location
  resource_group_name               = local.spoke_rg_names[each.value.spoke]
  account_tier                      = "Standard"
  account_replication_type          = each.value.replication
  account_kind                      = "StorageV2"
  min_tls_version                   = "TLS1_2"
  https_traffic_only_enabled        = true
  public_network_access_enabled     = false
  shared_access_key_enabled         = false
  allow_nested_items_to_be_public   = false
  infrastructure_encryption_enabled = true
  default_to_oauth_authentication   = true

  blob_properties {
    versioning_enabled  = true
    change_feed_enabled = true
    delete_retention_policy {
      days = 30
    }
    container_delete_retention_policy {
      days = 30
    }
  }
  tags = local.tags
}

resource "azurerm_private_endpoint" "blob" {
  for_each            = local.storage
  name                = "pe-\${each.value.name}-blob"
  location            = var.location
  resource_group_name = local.spoke_rg_names[each.value.spoke]
  subnet_id           = local.spoke_pe_subnet_ids[each.value.spoke]

  private_service_connection {
    name                           = "psc-blob"
    private_connection_resource_id = azurerm_storage_account.this[each.key].id
    subresource_names              = ["blob"]
    is_manual_connection           = false
  }
${a.dns ? `
  private_dns_zone_group {
    name                 = "default"
    private_dns_zone_ids = [azurerm_private_dns_zone.pl["privatelink.blob.core.windows.net"].id]
  }
` : ''}  tags = local.tags
}
` });

    // ---------- hybrid ----------
    if (hyb) {
      let x = `${U.banner('Landing zone: hybrid connectivity')}`;
      if (er) x += `
resource "azurerm_express_route_circuit" "this" {
  name                  = ${U.q(n('erc', 'primary'))}
  location              = var.location
  resource_group_name   = azurerm_resource_group.conn.name
  service_provider_name = ${U.q(a.erProvider)}
  peering_location      = ${U.q(a.erLocation)}
  bandwidth_in_mbps     = ${Number(a.erBw)}

  sku {
    tier   = ${U.q(a.erTier)}
    family = "MeteredData"
  }
  tags = local.tags
}

output "expressroute_service_key" {
  description = "Give this to ${a.erProvider || 'the provider'} to provision the circuit."
  value       = azurerm_express_route_circuit.this.service_key
  sensitive   = true
}

resource "azurerm_express_route_circuit_peering" "private" {
  count                         = var.er_circuit_provisioned ? 1 : 0
  peering_type                  = "AzurePrivatePeering"
  express_route_circuit_name    = azurerm_express_route_circuit.this.name
  resource_group_name           = azurerm_resource_group.conn.name
  peer_asn                      = ${Number(a.peerAsn)}
  primary_peer_address_prefix   = ${U.q(a.erPri)}
  secondary_peer_address_prefix = ${U.q(a.erSec)}
  vlan_id                       = ${Number(a.vlan)}
}
`;
      if (hub && er) x += `
# ExpressRoute gateways get an Azure-managed public IP; azurerm 4.x rejects one set here.
resource "azurerm_virtual_network_gateway" "er" {
  name                = ${U.q(n('ergw', 'hub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  type                = "ExpressRoute"
  sku                 = ${U.q(a.erGw)}

  ip_configuration {
    name      = "default"
    subnet_id = azurerm_subnet.gatewaysubnet.id
  }
  tags = local.tags
}

resource "azurerm_virtual_network_gateway_connection" "er" {
  count                      = var.er_circuit_provisioned ? 1 : 0
  name                       = ${U.q(n('cn', 'er-primary'))}
  location                   = var.location
  resource_group_name        = azurerm_resource_group.conn.name
  type                       = "ExpressRoute"
  virtual_network_gateway_id = azurerm_virtual_network_gateway.er.id
  express_route_circuit_id   = azurerm_express_route_circuit.this.id
  routing_weight             = 10
  depends_on                 = [azurerm_express_route_circuit_peering.private]
  tags                       = local.tags
}
`;
      if (hub && vpn) x += `
resource "azurerm_public_ip" "vpngw" {
  count               = 2
  name                = "${n('pip', 'vpngw')}-\${count.index + 1}"
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  allocation_method   = "Static"
  sku                 = "Standard"
  zones               = ["1", "2", "3"]
  tags                = local.tags
}

resource "azurerm_virtual_network_gateway" "vpn" {
  name                = ${U.q(n('vpngw', 'hub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  type                = "Vpn"
  vpn_type            = "RouteBased"
  sku                 = ${U.q(a.vpnSku)}
  generation          = "Generation2"
  active_active       = true
  bgp_enabled         = true

  bgp_settings {
    asn = 65515
  }
  dynamic "ip_configuration" {
    for_each = azurerm_public_ip.vpngw
    content {
      name                 = "ipconfig\${ip_configuration.key + 1}"
      public_ip_address_id = ip_configuration.value.id
      subnet_id            = azurerm_subnet.gatewaysubnet.id
    }
  }${er ? `
  depends_on = [azurerm_virtual_network_gateway.er] # ER and VPN gateways share GatewaySubnet; create sequentially` : ''}
  tags = local.tags
}

resource "azurerm_local_network_gateway" "onprem" {
  name                = ${U.q(n('lgw', 'datacenter'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  gateway_address     = ${U.q(a.vpnPeer)}

  bgp_settings {
    asn                 = ${Number(a.peerAsn)}
    bgp_peering_address = ${U.q(a.vpnBgp)}
  }
  tags = local.tags
}

resource "azurerm_virtual_network_gateway_connection" "vpn" {
  name                       = ${U.q(n('cn', 'vpn-datacenter'))}
  location                   = var.location
  resource_group_name        = azurerm_resource_group.conn.name
  type                       = "IPsec"
  virtual_network_gateway_id = azurerm_virtual_network_gateway.vpn.id
  local_network_gateway_id   = azurerm_local_network_gateway.onprem.id
  shared_key                 = var.vpn_shared_key
  bgp_enabled                = true
  connection_protocol        = "IKEv2"${er ? `
  routing_weight             = 100 # ExpressRoute preferred; VPN is the backup path` : ''}

  ipsec_policy {
    dh_group         = "DHGroup14"
    ike_encryption   = "AES256"
    ike_integrity    = "SHA256"
    ipsec_encryption = "GCMAES256"
    ipsec_integrity  = "GCMAES256"
    pfs_group        = "PFS2048"
    sa_lifetime      = 27000
  }
  tags = local.tags
}
`;
      if (!hub && er) x += `
resource "azurerm_express_route_gateway" "this" {
  name                = ${U.q(n('ergw', 'vhub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  virtual_hub_id      = azurerm_virtual_hub.this.id
  scale_units         = 1
  tags                = local.tags
}

resource "azurerm_express_route_connection" "this" {
  count                            = var.er_circuit_provisioned ? 1 : 0
  name                             = "conn-er-primary"
  express_route_gateway_id         = azurerm_express_route_gateway.this.id
  express_route_circuit_peering_id = azurerm_express_route_circuit_peering.private[0].id
}
`;
      if (!hub && vpn) x += `
resource "azurerm_vpn_gateway" "this" {
  name                = ${U.q(n('vpngw', 'vhub'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  virtual_hub_id      = azurerm_virtual_hub.this.id
  scale_unit          = 1
  tags                = local.tags
}

resource "azurerm_vpn_site" "datacenter" {
  name                = ${U.q(n('vst', 'datacenter'))}
  location            = var.location
  resource_group_name = azurerm_resource_group.conn.name
  virtual_wan_id      = azurerm_virtual_wan.this.id

  link {
    name          = "link1"
    ip_address    = ${U.q(a.vpnPeer)}
    speed_in_mbps = 1000
    bgp {
      asn             = ${Number(a.peerAsn)}
      peering_address = ${U.q(a.vpnBgp)}
    }
  }
  tags = local.tags
}

resource "azurerm_vpn_gateway_connection" "datacenter" {
  name               = "conn-datacenter"
  vpn_gateway_id     = azurerm_vpn_gateway.this.id
  remote_vpn_site_id = azurerm_vpn_site.datacenter.id

  vpn_link {
    name             = "link1"
    vpn_site_link_id = azurerm_vpn_site.datacenter.link[0].id
    shared_key       = var.vpn_shared_key
    bgp_enabled      = true
    protocol         = "IKEv2"

    ipsec_policy {
      dh_group                 = "DHGroup14"
      ike_encryption_algorithm = "AES256"
      ike_integrity_algorithm  = "SHA256"
      encryption_algorithm     = "GCMAES256"
      integrity_algorithm      = "SHA256"
      pfs_group                = "PFS14"
      sa_data_size_kb          = 102400000
      sa_lifetime_sec          = 27000
    }
  }
}
`;
      out.push({ path: 'landing-zone/hybrid.tf', body: x });
    }

    // ---------- README ----------
    const plan = [...(hub ? hubSubnets.map(s => ['hub', s.name, s.cidr, s.name === 'GatewaySubnet' ? (hyb ? 'ExpressRoute / VPN gateways' : 'Reserved') : s.name.replace('snet-', '').replace('Azure', 'Azure ').replace('Subnet', '')]) : [['vhub', '(Microsoft-managed)', a.hubCidr, 'Virtual WAN hub router, firewall, gateways']]),
      ...spokeSubnets.flatMap(({ s, sub }) => sub.map(x => [s.name, x.name, x.cidr, x.name.includes('private') ? 'Private endpoints' : (s.purpose || 'Workloads')]))];
    out.push({ path: 'landing-zone/README.md', body: `# ${a.org} landing zone (${a.env})

Generated Terraform for a ${hub ? 'hub-and-spoke network with Azure Firewall ' + a.fwSku : 'Virtual WAN secured hub with Azure Firewall ' + a.fwSku} in **${r}**, with **${a.region2}** as the paired DR region.

## What gets built

- ${spokes.length} spoke VNets, each with a workload subnet and a private-endpoint subnet, an NSG that denies inbound internet, and ${hub ? 'a route table forcing 0.0.0.0/0 through the firewall' : 'routing intent sending private and internet traffic through the hub firewall'}.
- ${vmMap.length} VMs across ${a.vms.length} groups with encryption at host, Trusted Launch and zone placement where selected.
- ${st.length} storage accounts: no public network access, no shared keys, TLS 1.2, versioning and soft delete.
- ${a.dns ? `${DNS_ZONES.length} privatelink DNS zones${hub ? ' and a DNS Private Resolver behind the firewall DNS proxy' : ''}.` : 'No private DNS (bring your own).'}
- ${a.ddos ? 'DDoS Network Protection on every VNet.' : 'No DDoS plan (basic infrastructure protection only).'}
- Hybrid: ${{ both: 'ExpressRoute primary with an active-active BGP VPN as backup', er: 'ExpressRoute only', vpn: 'active-active BGP site-to-site VPN', none: 'none' }[a.hybrid]}.

## Address plan

${U.md(['VNet', 'Subnet', 'Prefix', 'Use'], plan)}
${hyb ? `On-premises ranges: ${onprem.join(', ')} (ASN ${a.peerAsn}).\n` : ''}
## Apply order

1. \`terraform init -backend-config=env/${a.env}.backend.hcl\` (backend from the IaC & CI/CD wizard).
2. \`terraform apply\`. Gateways take 30-45 minutes.${er ? `
3. Read \`terraform output -raw expressroute_service_key\` and send it to ${a.erProvider}. When the circuit shows **Provisioned**, set \`er_circuit_provisioned = true\` and apply again to create private peering and the connection.` : ''}${vpn ? `
${er ? '4' : '3'}. Configure the datacenter VPN device: IKEv2, AES256/SHA256, DH group 14, PFS 2048, BGP to the gateway's peer addresses (\`az network vnet-gateway show\`).` : ''}

## Before production

- Replace the starter firewall rules with one rule per approved flow; log every collection to the security workspace (Security wizard).
- Confirm quota for every VM size in ${r} and ${a.region2}.
- Run the Security wizard's policy set against this subscription before workloads land.
` });
    return out;
  }

  window.WIZARDS.push(W);
})();
