[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet("reset", "offer", "offer-manual", "driving", "a", "b", "ab", "distance-alert", "icjc", "notification", "destination", "kill", "report")]
    [string]$Command,

    [switch]$Local,

    [ValidateSet("both", "a", "b")]
    [string]$Target = "both",

    [string]$JetsonDestination = "user@192.168.219.100",

    [ValidateRange(1, 65535)]
    [int]$PortA = 4174,

    [ValidateRange(1, 65535)]
    [int]$PortB = 4175
)

$ErrorActionPreference = "Stop"

# a/b select their own server; ab starts both variants. Other events go to both
# servers by default so the two full-screen variants stay in the same state.
$sends = @(switch ($Command) {
    "a" { @{ Event = "a"; Port = $PortA } }
    "b" { @{ Event = "b"; Port = $PortB } }
    "ab" {
        @{ Event = "a"; Port = $PortA }
        @{ Event = "b"; Port = $PortB }
    }
    default {
        if ($Target -eq "a") {
            @{ Event = $Command; Port = $PortA }
        } elseif ($Target -eq "b") {
            @{ Event = $Command; Port = $PortB }
        } else {
            @{ Event = $Command; Port = $PortA }
            @{ Event = $Command; Port = $PortB }
        }
    }
})

if ($Local) {
    $failed = $false
    foreach ($send in $sends) {
        try {
            $uri = "http://127.0.0.1:$($send.Port)/mock/trigger"
            $payload = @{ event = $send.Event } | ConvertTo-Json -Compress
            $null = Invoke-RestMethod -Method Post -Uri $uri -ContentType "application/json" -Body $payload
            Write-Host "[IVI DIRECT] command=$($send.Event) destination=local port=$($send.Port)"
        } catch {
            $failed = $true
            Write-Host "[IVI DIRECT][ERROR] command=$($send.Event) port=$($send.Port): $($_.Exception.Message)"
        }
    }
    if ($failed) { exit 1 }
    exit 0
}

$failed = $false
foreach ($send in $sends) {
    $uri = "http://127.0.0.1:$($send.Port)/mock/trigger"
    $payload = @{ event = $send.Event } | ConvertTo-Json -Compress
    $payloadBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($payload))
    $remoteCommand = "printf '%s' '$payloadBase64' | base64 --decode | curl --fail --silent --show-error -X POST -H 'Content-Type: application/json' --data-binary '@-' '$uri'"

    Write-Host "[IVI DIRECT] command=$($send.Event) destination=$JetsonDestination port=$($send.Port)"
    & ssh $JetsonDestination $remoteCommand
    if ($LASTEXITCODE -ne 0) {
        $failed = $true
        Write-Host "[IVI DIRECT][ERROR] command=$($send.Event) port=$($send.Port): ssh exit code $LASTEXITCODE"
    }
}
if ($failed) {
    throw "One or more Jetson IVI Direct Trigger commands failed."
}
