// Wizard 2: IaC (Terraform or Bicep) with CI/CD pipelines, OIDC auth, scanning, approvals and drift detection.
(() => {
  const U = window.U;
  const W = {
    id: 'iac-pipeline', name: 'IaC & CI/CD pipeline', tag: 'Terraform/Bicep, approvals, scanning, drift',
    blurb: 'Generate a repeatable, auditable delivery path: remote state, keyless OIDC sign-in, lint and security scans on every pull request, gated applies per environment and scheduled drift detection.',
    steps: [
      { title: 'Tooling', fields: [
        { id: 'tool', label: 'Infrastructure as code', type: 'select', options: [['terraform', 'Terraform'], ['bicep', 'Bicep']], def: 'terraform' },
        { id: 'platform', label: 'CI/CD platform', type: 'select', options: [['github', 'GitHub Actions'], ['ado', 'Azure DevOps Pipelines']], def: 'github' },
        { id: 'repo', label: 'Repository', type: 'text', def: 'contoso-health/azure-platform', req: true, help: 'owner/name for GitHub; project/repo for Azure DevOps.', check: v => /^[\w.-]+\/[\w.-]+$/.test(v) ? '' : 'Use the form owner/name' },
        { id: 'adoOrg', label: 'Azure DevOps organization', type: 'text', def: 'contoso-health', show: a => a.platform === 'ado' },
        { id: 'tfVersion', label: 'Terraform version', type: 'text', def: '1.9.8', show: a => a.tool === 'terraform' },
        { id: 'owners', label: 'Code owners', type: 'text', def: '@contoso-health/platform-engineering @contoso-health/security-review', wide: true, help: 'Required reviewers for infrastructure changes.' },
      ] },
      { title: 'Environments', help: 'Each environment gets its own state file, identity and deployment gate. Manual gates map to GitHub environment reviewers or Azure DevOps environment approvals.', fields: [
        { id: 'tenant', label: 'Entra tenant ID', type: 'text', def: '00000000-0000-0000-0000-000000000000', req: true, check: v => /^[0-9a-f-]{36}$/i.test(v) ? '' : 'Expected a GUID' },
        { id: 'envs', label: 'Environments, in promotion order', type: 'table', def: [
          { name: 'dev', sub: '11111111-1111-1111-1111-111111111111', gate: 'auto', appr: '' },
          { name: 'test', sub: '22222222-2222-2222-2222-222222222222', gate: 'manual', appr: 'platform-leads' },
          { name: 'prod', sub: '33333333-3333-3333-3333-333333333333', gate: 'manual', appr: 'platform-leads, change-advisory-board' },
        ], cols: [{ key: 'name', label: 'Name', w: 8 }, { key: 'sub', label: 'Subscription ID', w: 34 }, { key: 'gate', label: 'Apply gate', type: 'select', options: [['manual', 'Manual approval'], ['auto', 'Automatic']] }, { key: 'appr', label: 'Approvers', w: 22 }],
          check: rows => { if (!rows.length) return 'Add at least one environment'; const seen = new Set(); for (const r of rows) { if (!/^[a-z][a-z0-9]{1,9}$/.test(r.name || '')) return `Environment "${r.name || ''}" must be 2-10 lowercase letters or digits`; if (seen.has(r.name)) return `Duplicate environment ${r.name}`; seen.add(r.name); if (!/^[0-9a-f-]{36}$/i.test(r.sub || '')) return `${r.name}: subscription ID must be a GUID`; if (r.gate === 'manual' && !r.appr) return `${r.name}: name at least one approver`; } return ''; } },
      ] },
      { title: 'State & identity', fields: [
        { id: 'location', label: 'State region', type: 'select', options: () => window.LZ_REGIONS, def: 'eastus2' },
        { id: 'stateRg', label: 'State resource group', type: 'text', def: 'rg-cth-iac-state', show: a => a.tool === 'terraform' },
        { id: 'stateSa', label: 'State storage account', type: 'text', def: 'stcthiacstate01', show: a => a.tool === 'terraform', check: v => /^[a-z0-9]{3,24}$/.test(v) ? '' : '3-24 lowercase letters or digits' },
        { id: 'container', label: 'State container', type: 'text', def: 'tfstate', show: a => a.tool === 'terraform' },
        { id: 'runners', label: 'Pipeline runners', type: 'select', options: [['hosted', 'Microsoft/GitHub-hosted (state on public endpoint, Entra ID auth only)'], ['self', 'Self-hosted in a VNet (state firewall denies all else)']], def: 'hosted', help: 'Hosted runners cannot reach a storage account whose firewall denies public access.' },
        { id: 'auth', label: 'Pipeline sign-in', type: 'select', options: [['oidc', 'Workload identity federation (OIDC, no secrets)'], ['secret', 'Service principal secret (not recommended)']], def: 'oidc' },
        { id: 'role', label: 'Pipeline role on each subscription', type: 'select', options: [['Contributor', 'Contributor'], ['Owner', 'Owner (needed to assign roles)']], def: 'Contributor', help: 'With Contributor, add Role Based Access Control Administrator with a condition if the code assigns roles.' },
      ] },
      { title: 'Quality gates', fields: [
        { id: 'scanners', label: 'Scanners on every pull request', type: 'multi', options: [['checkov', 'Checkov'], ['tflint', 'TFLint'], ['trivy', 'Trivy config'], ['psrule', 'PSRule for Azure'], ['gitleaks', 'Gitleaks secrets'], ['infracost', 'Infracost cost diff']], def: ['checkov', 'tflint', 'gitleaks'] },
        { id: 'failOn', label: 'Fail the build on', type: 'select', options: [['high', 'High and critical findings'], ['any', 'Any finding'], ['none', 'Report only']], def: 'high' },
        { id: 'prComment', label: 'Post the plan / what-if as a pull request comment', type: 'toggle', def: true },
        { id: 'drift', label: 'Scheduled drift detection', type: 'toggle', def: true },
        { id: 'driftCron', label: 'Drift schedule (cron, UTC)', type: 'text', def: '0 11 * * 1-5', show: a => a.drift, check: v => v.trim().split(/\s+/).length === 5 ? '' : 'Five cron fields expected' },
      ] },
    ],
    files: build,
  };

  function build(a) {
    const envs = a.envs.filter(e => /^[a-z][a-z0-9]{1,9}$/.test(e.name || ''));
    const tf = a.tool === 'terraform', gh = a.platform === 'github', oidc = a.auth === 'oidc';
    const sc = new Set(a.scanners);
    const out = [];
    const softFail = a.failOn === 'none';
    const self = a.runners === 'self';
    // Checkov filters by severity only with a Prisma Cloud API key, so the high/critical gate is Trivy's.
    const trivy = sc.has('trivy') || (a.failOn === 'high' && sc.has('checkov'));

    // ---------- IaC skeleton ----------
    if (tf) {
      out.push({ path: 'infra/versions.tf', body: `${U.banner('IaC pipeline')}
terraform {
  required_version = "~> ${a.tfVersion.split('.').slice(0, 2).join('.')}"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id     = var.subscription_id
  storage_use_azuread = true${oidc ? `
  use_oidc            = true` : ''}
}

variable "subscription_id" {
  type = string
}

variable "environment" {
  type = string
}
` });
      out.push({ path: 'infra/backend.tf', body: `${U.banner('IaC pipeline')}
# Partial configuration: each environment supplies env/<name>.backend.hcl at init.
terraform {
  backend "azurerm" {
    use_azuread_auth = true${oidc ? `
    use_oidc         = true` : ''}
  }
}
` });
      for (const e of envs) {
        out.push({ path: `infra/env/${e.name}.backend.hcl`, body: `resource_group_name  = ${U.q(a.stateRg)}\nstorage_account_name = ${U.q(a.stateSa)}\ncontainer_name       = ${U.q(a.container)}\nkey                  = ${U.q(e.name + '.tfstate')}\nsubscription_id      = ${U.q(envs[envs.length - 1]?.sub || e.sub)}\ntenant_id            = ${U.q(a.tenant)}\n` });
        out.push({ path: `infra/env/${e.name}.tfvars`, body: `environment     = ${U.q(e.name)}\nsubscription_id = ${U.q(e.sub)}\n` });
      }
      if (sc.has('tflint')) out.push({ path: 'infra/.tflint.hcl', body: `plugin "terraform" {\n  enabled = true\n  preset  = "recommended"\n}\n\nplugin "azurerm" {\n  enabled = true\n  version = "0.27.0"\n  source  = "github.com/terraform-linters/tflint-ruleset-azurerm"\n}\n` });
    } else {
      out.push({ path: 'infra/main.bicep', body: `${U.banner('IaC pipeline', '//')}
targetScope = 'subscription'

@allowed([${envs.map(e => `'${e.name}'`).join(', ')}])
param environment string
param location string = '${a.location}'
param tags object = {
  environment: environment
  managed_by: 'bicep'
  data_classification: 'PHI'
}

resource platformRg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-platform-\${environment}-\${location}'
  location: location
  tags: tags
}

// Add modules here, e.g. module network 'modules/network.bicep' = { scope: platformRg, ... }
output resourceGroupName string = platformRg.name
` });
      for (const e of envs) out.push({ path: `infra/env/${e.name}.bicepparam`, body: `using '../main.bicep'\n\nparam environment = '${e.name}'\nparam location = '${a.location}'\n` });
      out.push({ path: 'infra/bicepconfig.json', body: JSON.stringify({ analyzers: { core: { enabled: true, rules: { 'no-hardcoded-env-urls': { level: 'error' }, 'no-unused-params': { level: 'error' }, 'secure-parameter-default': { level: 'error' }, 'outputs-should-not-contain-secrets': { level: 'error' }, 'use-recent-api-versions': { level: 'warning' }, 'use-secure-value-for-secure-inputs': { level: 'error' } } } } }, null, 2) + '\n' });
    }
    if (sc.has('psrule')) out.push({ path: 'ps-rule.yaml', body: `# PSRule for Azure: Well-Architected and Azure Security Benchmark rules\nconfiguration:\n  AZURE_BICEP_FILE_EXPANSION: ${U.yes(!tf)}\n  AZURE_PARAMETER_FILE_EXPANSION: true\n${tf ? '  # Terraform: PSRule evaluates the exported plan JSON via the Azure resource expansion of deployed state; pair with Checkov for HCL.\n' : ''}include:\n  module:\n    - PSRule.Rules.Azure\noutput:\n  culture: ['en-US']\nrule:\n  baseline: Azure.Default\n` });

    // ---------- pipelines ----------
    const cmdInit = e => `terraform init -input=false -backend-config=env/${e.name}.backend.hcl`;
    if (gh) {
      const envVars = `      ARM_CLIENT_ID: \${{ vars.AZURE_CLIENT_ID }}\n      ARM_TENANT_ID: ${U.q(a.tenant)}\n      ARM_SUBSCRIPTION_ID: \${{ vars.AZURE_SUBSCRIPTION_ID }}${oidc ? `\n      ARM_USE_OIDC: "true"` : `\n      ARM_CLIENT_SECRET: \${{ secrets.AZURE_CLIENT_SECRET }}`}`;
      const login = oidc ? `      - uses: azure/login@v3\n        with:\n          client-id: \${{ vars.AZURE_CLIENT_ID }}\n          tenant-id: ${U.q(a.tenant)}\n          subscription-id: \${{ vars.AZURE_SUBSCRIPTION_ID }}\n` : `      - uses: azure/login@v3\n        with:\n          creds: \${{ secrets.AZURE_CREDENTIALS }}\n`;
      let y = `${U.banner('IaC pipeline')}
name: infrastructure

on:
  pull_request:
    branches: [main]
    paths: ["infra/**", ".github/workflows/infrastructure.yml"]
  push:
    branches: [main]
    paths: ["infra/**"]
  workflow_dispatch:

permissions:
  contents: read
  id-token: write        # OIDC token for Azure sign-in
  pull-requests: write   # plan comments

concurrency:
  group: infrastructure-\${{ github.ref }}
  cancel-in-progress: false   # never cancel a running apply

defaults:
  run:
    working-directory: infra

jobs:
  validate:
    runs-on: ${self ? '[self-hosted, linux]' : 'ubuntu-latest'}
    steps:
      - uses: actions/checkout@v7
${tf ? `      - uses: hashicorp/setup-terraform@v4
        with:
          terraform_version: ${U.q(a.tfVersion)}
      - run: terraform fmt -check -recursive
      - run: terraform init -backend=false -input=false
      - run: terraform validate
${sc.has('tflint') ? `      - uses: terraform-linters/setup-tflint@v6
      - run: tflint --init && tflint --recursive --format compact
` : ''}` : `      - run: az bicep install
      - run: az bicep build --file main.bicep --stdout > /dev/null
      - run: az bicep lint --file main.bicep
`}
  scan:
    runs-on: ${self ? '[self-hosted, linux]' : 'ubuntu-latest'}
    permissions:
      contents: read
      actions: read            # upload-sarif reads the run on private repositories
      pull-requests: read      # gitleaks lists the pull request's commits
      security-events: write
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
${sc.has('checkov') ? `      - name: Checkov
        uses: bridgecrewio/checkov-action@v12
        with:
          directory: infra
          framework: ${tf ? 'terraform' : 'bicep'}
          soft_fail: ${U.yes(a.failOn !== 'any')}${a.failOn === 'high' ? '   # all findings reported; Trivy below fails the build on high and critical' : ''}
          output_format: cli,sarif
          output_file_path: console,checkov.sarif
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        continue-on-error: true   # needs code scanning (GitHub Advanced Security on private repositories)
        with:
          sarif_file: checkov.sarif
          category: checkov
` : ''}${trivy ? `      - name: Trivy config scan
        uses: aquasecurity/trivy-action@v0.36.0
        with:
          scan-type: config
          scan-ref: infra
          severity: ${a.failOn === 'any' ? 'LOW,MEDIUM,HIGH,CRITICAL' : 'HIGH,CRITICAL'}
          exit-code: ${softFail ? '"0"' : '"1"'}
` : ''}${sc.has('psrule') ? `      - name: PSRule for Azure
        uses: microsoft/ps-rule@v2
        with:
          modules: PSRule.Rules.Azure
          inputPath: infra/
          outcome: ${softFail ? 'Processed' : 'Fail,Error'}
` : ''}${sc.has('gitleaks') ? `      - name: Gitleaks
        uses: gitleaks/gitleaks-action@v3
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
` : ''}${sc.has('infracost') ? `      - uses: infracost/actions/setup@v5
        with:
          api-key: \${{ secrets.INFRACOST_API_KEY }}
      - run: infracost breakdown --path=. --format=json --out-file=/tmp/infracost.json
      - run: infracost comment github --path=/tmp/infracost.json --repo=\${{ github.repository }} --github-token=\${{ github.token }} --pull-request=\${{ github.event.pull_request.number }} --behavior=update
        if: github.event_name == 'pull_request'
` : ''}${!['checkov', 'trivy', 'psrule', 'gitleaks', 'infracost'].some(s => sc.has(s)) ? '      - run: echo "No scanners selected"\n' : ''}`;
      envs.forEach((e, i) => {
        const prev = envs[i - 1];
        const planCond = i === 0 ? "\${{ !cancelled() && needs.validate.result == 'success' && needs.scan.result == 'success' }}"
          : `\${{ !cancelled() && needs.validate.result == 'success' && needs.scan.result == 'success' && (github.event_name == 'pull_request' || needs.apply_${prev.name}.result == 'success') }}`;
        y += `
  plan_${e.name}:
    needs: [validate, scan${prev ? `, apply_${prev.name}` : ''}]
    if: ${planCond}
    runs-on: ${self ? '[self-hosted, linux]' : 'ubuntu-latest'}
    environment: ${e.name}-plan
    env:
${envVars}
    steps:
      - uses: actions/checkout@v7
${login}${tf ? `      - uses: hashicorp/setup-terraform@v4
        with:
          terraform_version: ${U.q(a.tfVersion)}
          terraform_wrapper: false
      - run: ${cmdInit(e)}
      - id: plan
        run: |
          set +e
          terraform plan -input=false -lock-timeout=5m -var-file=env/${e.name}.tfvars -out=tfplan -detailed-exitcode
          code=$?
          [ $code -eq 1 ] && exit 1
          echo "changes=$([ $code -eq 2 ] && echo true || echo false)" >> "$GITHUB_OUTPUT"
          terraform show -no-color tfplan > plan.txt
      - uses: actions/upload-artifact@v7
        with:
          name: tfplan-${e.name}
          path: |
            infra/tfplan
            infra/plan.txt
          retention-days: 30
` : `      - id: plan
        run: |
          az deployment sub what-if --location ${a.location} --name "${e.name}-\${{ github.run_id }}" \\
            --template-file main.bicep --parameters env/${e.name}.bicepparam --no-pretty-print > whatif.json
          az deployment sub what-if --location ${a.location} --template-file main.bicep \\
            --parameters env/${e.name}.bicepparam --result-format FullResourcePayloads > plan.txt
      - uses: actions/upload-artifact@v7
        with:
          name: whatif-${e.name}
          path: infra/plan.txt
          retention-days: 30
`}${a.prComment ? `      - uses: actions/github-script@v9
        if: github.event_name == 'pull_request'
        with:
          script: |
            const fs = require('fs');
            const body = fs.readFileSync('infra/plan.txt', 'utf8').slice(0, 60000);
            await github.rest.issues.createComment({ ...context.repo, issue_number: context.issue.number,
              body: '### ${tf ? 'Terraform plan' : 'Bicep what-if'}: ${e.name}\\n\\n<details><summary>Show</summary>\\n\\n\\\`\\\`\\\`\\n' + body + '\\n\\\`\\\`\\\`\\n</details>' });
` : ''}
  apply_${e.name}:
    needs: [plan_${e.name}]
    if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'
    runs-on: ${self ? '[self-hosted, linux]' : 'ubuntu-latest'}
    environment: ${e.name}   # ${e.gate === 'manual' ? `required reviewers: ${e.appr}` : 'no reviewers: applies automatically'}
    env:
${envVars}
    steps:
      - uses: actions/checkout@v7
${login}${tf ? `      - uses: hashicorp/setup-terraform@v4
        with:
          terraform_version: ${U.q(a.tfVersion)}
      - uses: actions/download-artifact@v8
        with:
          name: tfplan-${e.name}
          path: infra
      - run: ${cmdInit(e)}
      - run: terraform apply -input=false -lock-timeout=5m tfplan
` : `      - run: |
          az deployment sub create --location ${a.location} --name "${e.name}-\${{ github.run_id }}" \\
            --template-file main.bicep --parameters env/${e.name}.bicepparam
`}`;
      });
      out.push({ path: '.github/workflows/infrastructure.yml', body: y });

      if (a.drift) {
        out.push({ path: '.github/workflows/drift.yml', body: `${U.banner('IaC pipeline: drift detection')}
name: drift-detection

on:
  schedule:
    - cron: ${U.q(a.driftCron)}
  workflow_dispatch:

permissions:
  contents: read
  id-token: write
  issues: write

jobs:
  drift:
    runs-on: ${self ? '[self-hosted, linux]' : 'ubuntu-latest'}
    strategy:
      fail-fast: false
      matrix:
        environment: ${U.list(envs.map(e => e.name))}
    environment: \${{ matrix.environment }}-plan
    env:
${envVars}
    defaults:
      run:
        working-directory: infra
    steps:
      - uses: actions/checkout@v7
${login}${tf ? `      - uses: hashicorp/setup-terraform@v4
        with:
          terraform_version: ${U.q(a.tfVersion)}
          terraform_wrapper: false
      - run: terraform init -input=false -backend-config=env/\${{ matrix.environment }}.backend.hcl
      - id: plan
        run: |
          set +e
          terraform plan -input=false -lock=false -var-file=env/\${{ matrix.environment }}.tfvars -detailed-exitcode -no-color > drift.txt
          echo "code=$?" >> "$GITHUB_OUTPUT"
` : `      - id: plan
        run: |
          az deployment sub what-if --location ${a.location} --template-file main.bicep \\
            --parameters env/\${{ matrix.environment }}.bicepparam --no-pretty-print > drift.json
          changes=$(jq '[.changes[] | select(.changeType != "NoChange" and .changeType != "Ignore")] | length' drift.json)
          jq -r '.changes[] | select(.changeType != "NoChange" and .changeType != "Ignore") | "\\(.changeType) \\(.resourceId)"' drift.json > drift.txt
          echo "code=$([ "$changes" -gt 0 ] && echo 2 || echo 0)" >> "$GITHUB_OUTPUT"
`}      - name: Open an issue when drift is found
        if: steps.plan.outputs.code == '2'
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          gh label create drift --repo "\${{ github.repository }}" --color D93F0B --force
          gh label create infrastructure --repo "\${{ github.repository }}" --color 0E8A16 --force
          {
            echo "Scheduled drift check found changes made outside the pipeline. Review, then either codify the change or re-apply from main."
            echo
            echo '\\\`\\\`\\\`'
            head -c 60000 drift.txt
            echo
            echo '\\\`\\\`\\\`'
          } > issue.md
          gh issue create --repo "\${{ github.repository }}" \\
            --title "Drift detected in \${{ matrix.environment }} ($(date -u +%F))" \\
            --label drift,infrastructure \\
            --body-file issue.md
      - if: steps.plan.outputs.code == '1'
        run: exit 1
` });
      }
    } else {
      // Azure DevOps
      const ind = (txt, n) => txt.split('\n').map(l => ' '.repeat(n) + l).join('\n');
      const armEnv = oidc
        ? 'export ARM_CLIENT_ID=$servicePrincipalId\nexport ARM_OIDC_TOKEN=$idToken\nexport ARM_TENANT_ID=$tenantId\nexport ARM_USE_OIDC=true'
        : 'export ARM_CLIENT_ID=$servicePrincipalId\nexport ARM_CLIENT_SECRET=$servicePrincipalKey\nexport ARM_TENANT_ID=$tenantId';
      let y = `${U.banner('IaC pipeline')}
trigger:
  branches:
    include: [main]
  paths:
    include: [infra/*]

pr:
  branches:
    include: [main]
  paths:
    include: [infra/*]

pool:
  vmImage: ubuntu-latest

variables:
  isMain: $[eq(variables['Build.SourceBranch'], 'refs/heads/main')]
  isPR: $[eq(variables['Build.Reason'], 'PullRequest')]${tf ? `
  tfVersion: ${a.tfVersion}` : ''}

stages:
  - stage: Validate
    jobs:
      - job: lint_and_scan
        steps:
${tf ? `          - task: TerraformInstaller@1
            inputs:
              terraformVersion: $(tfVersion)
          - script: terraform fmt -check -recursive && terraform init -backend=false && terraform validate
            workingDirectory: infra
` : `          - script: az bicep build --file infra/main.bicep --stdout > /dev/null && az bicep lint --file infra/main.bicep
`}${sc.has('tflint') && tf ? `          - script: |
              curl -sL https://raw.githubusercontent.com/terraform-linters/tflint/master/install_linux.sh | bash
              cd infra && tflint --init && tflint --recursive
            displayName: TFLint
` : ''}${sc.has('checkov') ? `          - script: |
              pip install --quiet checkov
              checkov -d infra --framework ${tf ? 'terraform' : 'bicep'} ${a.failOn !== 'any' ? '--soft-fail ' : ''}--output cli --output junitxml --output-file-path console,$(Build.ArtifactStagingDirectory)
            displayName: Checkov
          - task: PublishTestResults@2
            condition: always()
            inputs:
              testResultsFormat: JUnit
              testResultsFiles: $(Build.ArtifactStagingDirectory)/results_junitxml.xml
` : ''}${trivy ? `          - script: |
              curl -sfL https://raw.githubusercontent.com/aquasecurity/trivy/main/contrib/install.sh | sh -s -- -b /usr/local/bin
              trivy config infra --severity ${a.failOn === 'any' ? 'LOW,MEDIUM,HIGH,CRITICAL' : 'HIGH,CRITICAL'} --exit-code ${softFail ? 0 : 1}
            displayName: Trivy
` : ''}${sc.has('psrule') ? `          - task: ps-rule-assert@2
            inputs:
              modules: PSRule.Rules.Azure
              inputPath: infra/
` : ''}${sc.has('gitleaks') ? `          - script: |
              docker run --rm -v $(Build.SourcesDirectory):/repo zricethezav/gitleaks:v8.21.2 detect --source=/repo --redact --exit-code 1
            displayName: Gitleaks
` : ''}`;
      envs.forEach((e, i) => {
        const conn = `sc-${e.name}`;
        const plan = tf
          ? `cd infra\n${cmdInit(e)}\nterraform plan -input=false -var-file=env/${e.name}.tfvars -out=tfplan\nterraform show -no-color tfplan > plan.txt`
          : `az deployment sub what-if --location ${a.location} --template-file infra/main.bicep --parameters infra/env/${e.name}.bicepparam > plan.txt`;
        const apply = tf
          ? `cd infra\n${cmdInit(e)}\nterraform apply -input=false tfplan`
          : `az deployment sub create --location ${a.location} --name ${e.name}-$(Build.BuildId) --template-file infra/main.bicep --parameters infra/env/${e.name}.bicepparam`;
        y += `
  - stage: Plan_${e.name}
    dependsOn: ${i === 0 ? 'Validate' : `Apply_${envs[i - 1].name}`}
    condition: ${i === 0 ? 'succeeded()' : `or(eq(variables.isPR, true), succeeded())`}
    jobs:
      - job: plan
        steps:
${tf ? `          - task: TerraformInstaller@1
            inputs:
              terraformVersion: $(tfVersion)
` : ''}          - task: AzureCLI@2
            displayName: Plan ${e.name}
            inputs:
              azureSubscription: ${conn}   # workload identity federation service connection
              scriptType: bash
              scriptLocation: inlineScript
              addSpnToEnvironment: true
              inlineScript: |
${ind(armEnv + `
export ARM_SUBSCRIPTION_ID=${e.sub}
` + plan, 16)}
          - publish: ${tf ? 'infra' : 'plan.txt'}
            artifact: plan-${e.name}

  - stage: Apply_${e.name}
    dependsOn: Plan_${e.name}
    condition: and(succeeded(), eq(variables.isMain, true), ne(variables.isPR, true))
    jobs:
      - deployment: apply
        environment: ${e.name}   # ${e.gate === 'manual' ? `add an Approvals check with: ${e.appr}` : 'no approval check'}
        strategy:
          runOnce:
            deploy:
              steps:
                - checkout: self
                - download: current
                  artifact: plan-${e.name}
${tf ? `                - task: TerraformInstaller@1
                  inputs:
                    terraformVersion: $(tfVersion)
                - script: cp $(Pipeline.Workspace)/plan-${e.name}/tfplan infra/tfplan
` : ''}                - task: AzureCLI@2
                  displayName: Apply ${e.name}
                  inputs:
                    azureSubscription: ${conn}
                    scriptType: bash
                    scriptLocation: inlineScript
                    addSpnToEnvironment: true
                    inlineScript: |
${ind(armEnv + `
export ARM_SUBSCRIPTION_ID=${e.sub}
` + apply, 22)}
`;
      });
      out.push({ path: 'azure-pipelines.yml', body: y });
      if (a.drift) {
        out.push({ path: 'pipelines/drift.yml', body: `${U.banner('IaC pipeline: drift detection')}
trigger: none
pr: none
schedules:
  - cron: ${U.q(a.driftCron)}
    displayName: Drift detection
    branches:
      include: [main]
    always: true

pool:
  vmImage: ubuntu-latest

jobs:
${envs.map(e => `  - job: drift_${e.name}
    steps:
${tf ? `      - task: TerraformInstaller@1
        inputs:
          terraformVersion: ${a.tfVersion}
` : ''}      - task: AzureCLI@2
        inputs:
          azureSubscription: sc-${e.name}
          scriptType: bash
          scriptLocation: inlineScript
          addSpnToEnvironment: true
          inlineScript: |
${ind(armEnv, 12)}
            export ARM_SUBSCRIPTION_ID=${e.sub}
${tf ? `            cd infra
            ${cmdInit(e)}
            set +e
            terraform plan -input=false -lock=false -var-file=env/${e.name}.tfvars -detailed-exitcode
            code=$?
            if [ $code -eq 2 ]; then echo "##vso[task.logissue type=error]Drift detected in ${e.name}"; exit 1; fi
            exit $code` : `            n=$(az deployment sub what-if --location ${a.location} --template-file infra/main.bicep --parameters infra/env/${e.name}.bicepparam --no-pretty-print | jq '[.changes[] | select(.changeType != "NoChange" and .changeType != "Ignore")] | length')
            if [ "$n" -gt 0 ]; then echo "##vso[task.logissue type=error]Drift detected in ${e.name}: $n changes"; exit 1; fi`}
`).join('')}` });
      }
    }

    // ---------- bootstrap ----------
    const subjects = e => gh
      ? [`repo:${a.repo}:environment:${e.name}-plan`, `repo:${a.repo}:environment:${e.name}`]
      : [`sc://${a.adoOrg}/${a.repo.split('/')[0]}/sc-${e.name}`];
    out.push({ path: 'bootstrap/Initialize-IacFoundation.ps1', body: `${U.banner('IaC pipeline: one-time bootstrap')}
#Requires -Version 7
<#
  Creates ${tf ? 'the Terraform state account and ' : ''}one Entra app registration per environment with
  ${oidc ? 'federated credentials for the pipeline (no client secrets).' : 'a client secret (rotate every 90 days).'}
  Run once as an Owner of each subscription:  pwsh ./bootstrap/Initialize-IacFoundation.ps1
#>
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true   # a failed az call stops the script
$TenantId = ${U.q(a.tenant)}
$Location = ${U.q(a.location)}
${gh ? '' : `$AdoOrgId = '<azure-devops-organization-guid>'   # Organization settings > Microsoft Entra; issuer for federation\n`}
az login --tenant $TenantId | Out-Null
${tf ? `
# ---- Terraform state ----
$StateSub = ${U.q(envs[envs.length - 1]?.sub || '')}
az account set --subscription $StateSub
az group create --name ${U.q(a.stateRg)} --location $Location --tags managed_by=bootstrap data_classification=Confidential | Out-Null
az storage account create --name ${U.q(a.stateSa)} --resource-group ${U.q(a.stateRg)} --location $Location \`
  --sku Standard_ZRS --kind StorageV2 --min-tls-version TLS1_2 --https-only true \`
  --allow-blob-public-access false --allow-shared-key-access false --default-action ${self ? 'Deny' : 'Allow'} --bypass AzureServices | Out-Null
az storage account blob-service-properties update --account-name ${U.q(a.stateSa)} --resource-group ${U.q(a.stateRg)} \`
  --enable-versioning true --enable-delete-retention true --delete-retention-days 30 \`
  --enable-container-delete-retention true --container-delete-retention-days 30 | Out-Null
# Management-plane create: works for an Owner without a data role and is not blocked by the storage firewall.
az storage container-rm create --name ${U.q(a.container)} --storage-account ${U.q(a.stateSa)} --resource-group ${U.q(a.stateRg)} | Out-Null
az lock create --name lock-tfstate --lock-type CanNotDelete --resource-group ${U.q(a.stateRg)} | Out-Null
$StateId = az storage account show --name ${U.q(a.stateSa)} --resource-group ${U.q(a.stateRg)} --query id -o tsv
${self ? '# Self-hosted runners: add a private endpoint for blob in the runner VNet before the first pipeline run.\n' : '# Shared keys are disabled, so only Entra identities with a data role can read state.\n'}` : ''}
# ---- Pipeline identities ----
$Envs = @(
${envs.map(e => `  @{ Name = ${U.q(e.name)}; Subscription = ${U.q(e.sub)}; Subjects = @(${subjects(e).map(U.q).join(', ')}) }`).join('\n')}
)
${gh && oidc ? `# Newer GitHub repositories sign tokens with an immutable subject (owner@id/repo@id). Trust both forms.
$Immutable = $null
try { $Immutable = gh api repos/${a.repo} --jq '"\\(.owner.login)@\\(.owner.id)/\\(.name)@\\(.id)"' } catch { Write-Warning 'gh CLI unavailable: if pipeline sign-in fails with AADSTS700213, add credentials for the subject it reports.' }
` : ''}foreach ($e in $Envs) {
  $name = "sp-iac-${U.slug(a.repo.split('/').pop())}-$($e.Name)"
  $appId = az ad app list --display-name $name --query "[0].appId" -o tsv
  if (-not $appId) { $appId = az ad app create --display-name $name --query appId -o tsv }
  $spId = az ad sp list --filter "appId eq '$appId'" --query "[0].id" -o tsv
  if (-not $spId) { $spId = az ad sp create --id $appId --query id -o tsv }
${oidc ? `
  $existing = @(az ad app federated-credential list --id $appId --query "[].subject" -o tsv)
  $subjects = $e.Subjects${gh ? ` + @(if ($Immutable) { $e.Subjects -replace '^repo:[^:]+:', "repo:$($Immutable):" })` : ''}
  foreach ($subject in $subjects | Where-Object { $_ -notin $existing }) {
    $fic = @{
      name      = ($subject -replace '[^A-Za-z0-9-]', '-').Trim('-').Substring(0, [Math]::Min(120, ($subject -replace '[^A-Za-z0-9-]', '-').Trim('-').Length))
      issuer    = ${gh ? "'https://token.actions.githubusercontent.com'" : '"https://vstoken.dev.azure.com/$AdoOrgId"'}
      subject   = $subject
      audiences = @('api://AzureADTokenExchange')
    }
    $tmp = New-TemporaryFile
    $fic | ConvertTo-Json | Set-Content $tmp
    az ad app federated-credential create --id $appId --parameters "@$tmp" | Out-Null
    Remove-Item $tmp
  }` : `
  $secret = az ad app credential reset --id $appId --display-name pipeline --years 0.25 --query password -o tsv
  Write-Warning "Store this secret for $($e.Name) in the pipeline secret store now; it is not shown again."
  Write-Host $secret`}

  # A new service principal can take a minute to replicate; retry the first role assignment.
  for ($i = 1; ; $i++) {
    try { az role assignment create --assignee-object-id $spId --assignee-principal-type ServicePrincipal \`
      --role ${U.q(a.role)} --scope "/subscriptions/$($e.Subscription)" | Out-Null; break }
    catch { if ($i -ge 6) { throw }; Start-Sleep -Seconds 15 }
  }
${tf ? `  az role assignment create --assignee-object-id $spId --assignee-principal-type ServicePrincipal \`
    --role "Storage Blob Data Contributor" --scope $StateId | Out-Null
` : ''}
  [pscustomobject]@{ Environment = $e.Name; ClientId = $appId; Subscription = $e.Subscription }
}
Write-Host "${gh ? 'Set AZURE_CLIENT_ID and AZURE_SUBSCRIPTION_ID as variables on each GitHub environment (<env> and <env>-plan).' : 'Create one Azure Resource Manager service connection per environment (workload identity federation, manual) named sc-<env>, using the client IDs above.'}"
` });

    out.push({ path: '.pre-commit-config.yaml', body: `repos:\n${tf ? `  - repo: https://github.com/antonbabenko/pre-commit-terraform\n    rev: v1.96.2\n    hooks:\n      - id: terraform_fmt\n      - id: terraform_validate\n${sc.has('tflint') ? '      - id: terraform_tflint\n' : ''}${sc.has('checkov') ? '      - id: terraform_checkov\n        args: ["--args=--quiet"]\n' : ''}` : ''}${sc.has('gitleaks') ? `  - repo: https://github.com/gitleaks/gitleaks\n    rev: v8.21.2\n    hooks:\n      - id: gitleaks\n` : ''}  - repo: https://github.com/pre-commit/pre-commit-hooks\n    rev: v5.0.0\n    hooks:\n      - id: check-merge-conflict\n      - id: end-of-file-fixer\n      - id: detect-private-key\n` });
    out.push({ path: gh ? '.github/CODEOWNERS' : 'CODEOWNERS', body: `# Every infrastructure change needs a platform and a security reviewer.\n/infra/            ${a.owners}\n/bootstrap/        ${a.owners}\n${gh ? '/.github/workflows/ ' : '/azure-pipelines.yml '}${a.owners}\n` });
    out.push({ path: 'docs/delivery-pipeline.md', body: `# Infrastructure delivery pipeline

${tf ? 'Terraform' : 'Bicep'} on ${gh ? 'GitHub Actions' : 'Azure DevOps'}, signing in to Azure with ${oidc ? 'workload identity federation (no stored secrets)' : 'a service principal secret'}.

## Flow

1. Change on a branch; pre-commit runs formatting${sc.has('gitleaks') ? ' and secret scanning' : ''} locally.
2. Pull request: validate, ${[...sc].join(', ') || 'no scanners'}, then a ${tf ? 'plan' : 'what-if'} for every environment${a.prComment ? ', posted as a comment' : ''}.
3. Merge to main: ${envs.map(e => `**${e.name}** (${e.gate === 'manual' ? 'approval by ' + e.appr : 'automatic'})`).join(' → ')}.${tf ? ' Each apply runs the exact saved plan reviewed at approval time.' : ''}
${a.drift ? `4. Drift check on cron \`${a.driftCron}\` (UTC); drift ${gh ? 'opens an issue' : 'fails the run and raises an error'}.\n` : ''}
## Environments

${U.md(['Environment', 'Subscription', 'Gate', 'Approvers', tf ? 'State key' : 'Parameters'], envs.map(e => [e.name, e.sub, e.gate, e.appr || '-', tf ? `${e.name}.tfstate` : `env/${e.name}.bicepparam`]))}
## One-time setup

1. Run \`bootstrap/Initialize-IacFoundation.ps1\`.
2. ${gh ? 'Create GitHub environments `<env>-plan` (no reviewers) and `<env>` (required reviewers as above, deployment branch: main). Add `AZURE_CLIENT_ID` and `AZURE_SUBSCRIPTION_ID` variables to each.' : 'Create service connections `sc-<env>` and pipeline environments `<env>` with Approvals checks as above.'}
3. Protect main: required reviews from CODEOWNERS, required status checks (validate, scan), no direct pushes, signed commits.

## Audit trail

Every change to Azure is traceable to a pull request, its reviewers, the scan results and the ${tf ? 'plan artifact (kept 30 days; export to immutable storage for HIPAA retention)' : 'what-if output'}. Activity Log entries show the pipeline identity \`sp-iac-*-<env>\`; humans hold no standing write access (see the Security wizard's PIM setup).
` });
    return out;
  }

  window.WIZARDS.push(W);
})();
