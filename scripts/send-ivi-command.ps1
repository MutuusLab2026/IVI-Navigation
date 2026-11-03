[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet("reset", "offer", "offer-manual", "driving", "start", "start-ab", "distance-alert", "icjc", "notification", "destination", "kill", "report")]
    [string]$Command,

    [switch]$Local,

    [ValidateSet("default", "a", "b", "all")]
    [string]$Target = "default",

    [string]$JetsonDestination = "user@192.168.219.100",

    [ValidateRange(1, 65535)]
    [int]$ControlPort = 4176,

    [ValidateRange(0, 100)]
    [double]$AbRatioA = 55.5555555556
)

$ErrorActionPreference = "Stop"

# 모든 명령은 Operation Web과 같은 dispatcher 제어 포트(4176)를 사용한다.
# start는 기능제어 화면(p1), start-ab는 A/B 화면 9대를 대상으로 한다.
$sends = @(switch ($Command) {
    "start" {
        @{ Port = $ControlPort; Body = @{ event = "driving"; instance = "p1" } }
    }
    "start-ab" {
        @{ Port = $ControlPort; Body = @{ event = "ab"; ratio = @{ a = $AbRatioA; b = (100 - $AbRatioA) } } }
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
