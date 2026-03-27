param(
    [Parameter(Mandatory = $true)]
    [string]$SubscriptionKey,

    [Parameter(Mandatory = $true)]
    [string]$CallbackHost,

    [string]$BaseUrl = "https://sandbox.momodeveloper.mtn.com",
    [string]$TargetEnvironment = "sandbox",
    [string]$Currency = "EUR",
    [string]$EnvOutputPath = ".env.mtn-sandbox"
)

$ErrorActionPreference = "Stop"

function Invoke-MomoRequest {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Uri,

        [Parameter(Mandatory = $true)]
        [string]$Method,

        [hashtable]$Headers,
        [string]$Body
    )

    try {
        if ($PSBoundParameters.ContainsKey("Body")) {
            return Invoke-RestMethod -Uri $Uri -Method $Method -Headers $Headers -Body $Body
        }
        return Invoke-RestMethod -Uri $Uri -Method $Method -Headers $Headers
    } catch {
        $message = $_.Exception.Message
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
            $message = $_.ErrorDetails.Message
        }

        if ($message -match "invalid subscription key") {
            throw "MTN rejected the subscription key. Replace the placeholder with a real active Collection subscription key from your MTN MoMo sandbox portal."
        }

        throw $message
    }
}

if ($SubscriptionKey -eq "YOUR_COLLECTION_SUBSCRIPTION_KEY") {
    throw "Replace YOUR_COLLECTION_SUBSCRIPTION_KEY with your real MTN MoMo Collection sandbox subscription key."
}

$apiUser = [guid]::NewGuid().ToString()

$createHeaders = @{
    "X-Reference-Id" = $apiUser
    "Ocp-Apim-Subscription-Key" = $SubscriptionKey
    "Content-Type" = "application/json"
}

$createBody = @{
    providerCallbackHost = $CallbackHost
} | ConvertTo-Json -Depth 3

Write-Host "Creating MTN MoMo sandbox API user..." -ForegroundColor Cyan
Invoke-MomoRequest -Uri "$BaseUrl/v1_0/apiuser" -Method Post -Headers $createHeaders -Body $createBody | Out-Null

Write-Host "Generating MTN MoMo sandbox API key..." -ForegroundColor Cyan
$keyHeaders = @{
    "Ocp-Apim-Subscription-Key" = $SubscriptionKey
}
$apiKeyResponse = Invoke-MomoRequest -Uri "$BaseUrl/v1_0/apiuser/$apiUser/apikey" -Method Post -Headers $keyHeaders
$apiKey = $apiKeyResponse.apiKey

$basicAuth = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${apiUser}:${apiKey}"))
$tokenHeaders = @{
    "Authorization" = "Basic $basicAuth"
    "Ocp-Apim-Subscription-Key" = $SubscriptionKey
}

Write-Host "Requesting access token..." -ForegroundColor Cyan
$tokenResponse = Invoke-MomoRequest -Uri "$BaseUrl/collection/token/" -Method Post -Headers $tokenHeaders

$envContent = @(
    "MTN_MOMO_COLLECTION_BASE_URL=$BaseUrl"
    "MTN_MOMO_TARGET_ENVIRONMENT=$TargetEnvironment"
    "MTN_MOMO_COLLECTION_SUBSCRIPTION_KEY=$SubscriptionKey"
    "MTN_MOMO_API_USER=$apiUser"
    "MTN_MOMO_API_KEY=$apiKey"
    "MTN_MOMO_CURRENCY=$Currency"
    "MTN_MOMO_CALLBACK_BASE_URL="
) -join [Environment]::NewLine

$envContent | Set-Content -Path $EnvOutputPath -Encoding ascii

Write-Host ""
Write-Host "MTN MoMo sandbox credentials created." -ForegroundColor Green
Write-Host "API User: $apiUser"
Write-Host "API Key: $apiKey"
Write-Host "Access Token: $($tokenResponse.access_token)"
Write-Host "Token Expires In: $($tokenResponse.expires_in)"
Write-Host "Saved env template to: $EnvOutputPath"
Write-Host ""
Write-Host "Next:" -ForegroundColor Yellow
Write-Host "1. Copy values from $EnvOutputPath into your backend env file."
Write-Host "2. Set MTN_MOMO_CALLBACK_BASE_URL once you expose a reachable callback host."
Write-Host "3. Restart the backend."
