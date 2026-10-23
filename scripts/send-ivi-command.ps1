[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet("reset", "offer", "offer-manual", "driving", "start", "a", "b", "ab", "distance-alert", "icjc", "notification", "destination", "kill", "report")]
    [string]$Command,

    [switch]$Local,

    [ValidateSet("default", "a", "b", "all")]
    [string]$Target = "default",

    [string]$JetsonDestination = "user@192.168.219.100",

    [ValidateRange(1, 65535)]
    [int]$PortA = 4174,

    [ValidateRange(1, 65535)]
    [int]$PortB = 4175,

    [ValidateRange(1, 65535)]
    [int]$ControlPort = 4176
)

$ErrorActionPreference = "Stop"

# a/b/ab는 Operation Web과 같은 외부 entry(4174/4175)를 시험한다.
# start와 공통 시나리오 이벤트는 dispatcher 제어 포트(4176)로 보내 대상(variant)을 지정한다.
$sends = @(switch ($Command) {
    "a" { @{ Port = $PortA; Body = @{ event = "a" } } }
    "b" { @{ Port = $PortB; Body = @{ event = "b" } } }
    "ab" {
        @{ Port = $PortA; Body = @{ event = "a" } }
        @{ Port = $PortB; Body = @{ event = "b" } }
    }
    "start" {
        if ($Target -eq "default") {
            throw "start requires -Target a, b, or all."
        }
        if ($Target -eq "all") {
            @{ Port = $ControlPort; Body = @{ event = "start"; variant = "a" } }
            @{ Port = $ControlPort; Body = @{ event = "start"; variant = "b" } }
        } else {
            @{ Port = $ControlPort; Body = @{ event = "start"; variant = $Target } }
        }
    }
    default {
        if ($Target -eq "a" -or $Target -eq "b") {
            @{ Port = $ControlPort; Body = @{ event = $Command; variant = $Target } }
        } else {
            @{ Port = $ControlPort; Body = @{ event = $Command } }
        }
    }
})

if ($Local) {
    $failed = $false
    foreach ($send in $sends) {
        try {
            $uri = "http://127.0.0.1:$($send.Port)/mock/trigger"
            $payload = $send.Body | ConvertTo-Json -Compress
            $null = Invoke-RestMethod -Method Post -Uri $uri -ContentType "application/json" -Body $payload
            Write-Host "[IVI DIRECT] destination=local port=$($send.Port) body=$payload"
        } catch {
            $failed = $true
            Write-Host "[IVI DIRECT][ERROR] port=$($send.Port) body=$payload`: $($_.Exception.Message)"
        }
    }
    if ($failed) { exit 1 }
    exit 0
}

$failed = $false
foreach ($send in $sends) {
    $uri = "http://127.0.0.1:$($send.Port)/mock/trigger"
    $payload = $send.Body | ConvertTo-Json -Compress
    $payloadBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($payload))
    $remoteCommand = "printf '%s' '$payloadBase64' | base64 --decode | curl --fail --silent --show-error -X POST -H 'Content-Type: application/json' --data-binary '@-' '$uri'"

    Write-Host "[IVI DIRECT] destination=$JetsonDestination port=$($send.Port) body=$payload"
    & ssh $JetsonDestination $remoteCommand
    if ($LASTEXITCODE -ne 0) {
        $failed = $true
        Write-Host "[IVI DIRECT][ERROR] port=$($send.Port) body=$payload`: ssh exit code $LASTEXITCODE"
    }
}
if ($failed) {
    throw "One or more IVI Direct Trigger commands failed."
}
