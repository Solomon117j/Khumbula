param(
    [string]$UserId = "user_035d6d9a574",
    [string]$PlanId = "premium-monthly",
    [string]$SessionId = "bill_98501076d05dbbbb",
    [string]$Status = "paid",
    [string]$WebhookSecret = "replace-me",
    [string]$Url = "http://127.0.0.1:8001/v1/webhooks/billing"
)

$headers = @{
    "X-Khumbuto-Webhook-Secret" = $WebhookSecret
    "Content-Type" = "application/json"
}

$payload = @{
    userId = $UserId
    planId = $PlanId
    sessionId = $SessionId
    status = $Status
}

$body = $payload | ConvertTo-Json -Depth 5

Write-Host "Posting billing webhook to $Url" -ForegroundColor Cyan
Write-Host $body

$response = Invoke-RestMethod -Uri $Url -Method Post -Headers $headers -Body $body

Write-Host ""
Write-Host "Webhook response:" -ForegroundColor Green
$response | ConvertTo-Json -Depth 10
