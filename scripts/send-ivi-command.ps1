[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet("reset", "offer", "offer-manual", "driving", "ab", "distance-alert", "icjc", "notification", "destination", "kill", "report")]
    [string]$Command,

    [switch]$Local,

    [string]$JetsonDestination = "user@192.168.219.100",

    [ValidateRange(1, 65535)]
    [int]$Port = 4174
)

$ErrorActionPreference = "Stop"
$uri = "http://127.0.0.1:$Port/mock/trigger"
$payload = @{ event = $Command } | ConvertTo-Json -Compress

if ($Local) {
    $null = Invoke-RestMethod -Method Post -Uri $uri -ContentType "application/json" -Body $payload
    Write-Host "[IVI DIRECT] command=$Command destination=local"
    exit 0
}

$payloadBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($payload))
$remoteCommand = "printf '%s' '$payloadBase64' | base64 --decode | curl --fail --silent --show-error -X POST -H 'Content-Type: application/json' --data-binary '@-' '$uri'"

Write-Host "[IVI DIRECT] command=$Command destination=$JetsonDestination"
& ssh $JetsonDestination $remoteCommand
if ($LASTEXITCODE -ne 0) {
    throw "Jetson IVI Direct Trigger command failed with exit code $LASTEXITCODE"
}
