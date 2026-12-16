<#
.SYNOPSIS
  Compila y despliega NODIA OPS (Next.js Standalone + SalvaOrden IA + CRM Kanban) en GCP Cloud Run Gen 2.
#>
param(
    [string]$ProjectId = "avipetapp",
    [string]$Region    = "us-central1",
    [string]$RepoName  = "avipetapp-docker",
    [string]$Service   = "nodia-ops"
)

$ErrorActionPreference = "Continue"
$env:CLOUDSDK_METRICS_ENVIRONMENT = (@($env:CLOUDSDK_METRICS_ENVIRONMENT, 'datacloud.antigravity') | Where-Object { $_ }) -join ' '

function Assert-Ok([string]$Step) {
    if ($LASTEXITCODE -ne 0) { throw "Fallo comando en: $Step (exit $LASTEXITCODE)" }
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$SaEmail  = "avipetapp-run-sa@$ProjectId.iam.gserviceaccount.com"
$gitSha   = (git -C $RepoRoot rev-parse --short HEAD 2>$null)
if ([string]::IsNullOrWhiteSpace($gitSha)) { $gitSha = "manual" }
$ImageTag = "$(Get-Date -Format 'yyyyMMdd-HHmm')-$gitSha"
$RepoUri  = "$Region-docker.pkg.dev/$ProjectId/$RepoName/$Service"
$ImageUri = "${RepoUri}:${ImageTag}"

Write-Host "=== [1/4] Compilando imagen Next.js Standalone en Cloud Build: $ImageUri ===" -ForegroundColor Cyan
Push-Location $RepoRoot
try {
    gcloud builds submit `
        --project=$ProjectId `
        --region=$Region `
        --config=cloudbuild.cloudrun.yaml `
        --substitutions="_IMAGE=$ImageUri" `
        --quiet .
    Assert-Ok "builds submit"
} finally {
    Pop-Location
}

$envVars = "^|^" + (@(
    "NODE_ENV=production",
    "CEO_EMAIL=contacto@avipetapp.com",
    "OPS_EMAIL=operaciones@avipetapp.com",
    "BIOLAB_PANEL_URL=https://biolab.avipetapp.com/biolab/pedidos",
    "N8N_DROPI_SYNC_URL=https://n8n.avipetapp.com/webhook/dropi-sync-orders",
    "N8N_BIOLAB_WEBHOOK_URL=https://n8n.avipetapp.com/webhook/biolab-evento"
) -join "|")

$secretsArg = (@(
    "DB_URL=avi-db-url-prod:latest",
    "META_AD_ACCOUNT_ID=nodia-ops-meta-ad-account:latest",
    "META_ACCESS_TOKEN=nodia-ops-meta-access-token:latest",
    "AUTH_SECRET=nodia-ops-auth-secret:latest",
    "CEO_PASSWORD=nodia-ops-ceo-password:latest",
    "OPS_PASSWORD=nodia-ops-ops-password:latest",
    "BIOLAB_PANEL_PIN=nodia-ops-biolab-pin:latest",
    "N8N_BIOLAB_WEBHOOK_SECRET=nodia-ops-n8n-secret:latest"
) -join ",")

Write-Host "=== [2/4] Desplegando Cloud Run Gen 2 '$Service' (Direct VPC Egress a PG17, min=0) ===" -ForegroundColor Cyan
gcloud run deploy $Service `
    --project=$ProjectId `
    --region=$Region `
    --image=$ImageUri `
    --platform=managed `
    --execution-environment=gen2 `
    --service-account=$SaEmail `
    --network=avipetapp-vpc `
    --subnet=avipetapp-subnet-usc1 `
    --vpc-egress=private-ranges-only `
    --allow-unauthenticated `
    --port=8080 `
    --memory=512Mi `
    --cpu=1 `
    --cpu-throttling `
    --concurrency=40 `
    --timeout=60 `
    --min-instances=0 `
    --max-instances=2 `
    --set-env-vars="$envVars" `
    --set-secrets="$secretsArg" `
    --quiet
Assert-Ok "run deploy $Service"

$latestRev = gcloud run services describe $Service --project=$ProjectId --region=$Region --format="value(status.latestReadyRevisionName)" --quiet
$trafficRev = gcloud run services describe $Service --project=$ProjectId --region=$Region --format="value(status.traffic[0].revisionName)" --quiet
$trafficPct = gcloud run services describe $Service --project=$ProjectId --region=$Region --format="value(status.traffic[0].percent)" --quiet
if ($trafficRev -ne $latestRev -or $trafficPct -ne "100") {
    Write-Host "  Promoviendo 100% trafico hacia $latestRev..." -ForegroundColor Yellow
    gcloud run services update-traffic $Service `
        --project=$ProjectId `
        --region=$Region `
        --to-revisions="$latestRev=100" `
        --clear-tags `
        --quiet
} else {
    Write-Host "  Trafico confirmado: 100% -> $latestRev" -ForegroundColor Green
}

Write-Host "=== [3/4] Limpieza FinOps Artifact Registry ===" -ForegroundColor Cyan
$oldDigests = gcloud artifacts docker images list $RepoUri --include-tags --sort-by="~UPDATE_TIME" --format="value(version)" --quiet 2>$null
if ($oldDigests) {
    $digestList = @($oldDigests -split "`r?`n" | Where-Object { $_ -ne "" })
    if ($digestList.Count -gt 1) {
        for ($i = 1; $i -lt $digestList.Count; $i++) {
            gcloud artifacts docker images delete "$RepoUri@$($digestList[$i])" --delete-tags --quiet 2>$null
        }
    }
}

Write-Host "=== [4/4] Smoke test Cloud Run ===" -ForegroundColor Cyan
$serviceUrl = gcloud run services describe $Service --project=$ProjectId --region=$Region --format="value(status.url)" --quiet
Write-Host "SERVICE_URL=$serviceUrl" -ForegroundColor Green
$h = curl.exe -s -w " [HTTP %{http_code}]" "$serviceUrl/api/health"
Write-Host "HEALTH=$h" -ForegroundColor Green
$unauth = curl.exe -s -w " [HTTP %{http_code}]" "$serviceUrl/api/fetch"
Write-Host "UNAUTH_API_CHECK=$unauth" -ForegroundColor Yellow
