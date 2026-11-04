[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet("reset", "offer", "offer-manual", "deactivate", "deactivated-confirm", "driving", "start", "start-ab", "distance-alert", "icjc", "notification", "destination", "kill", "report")]
    [string]$Command,

    [switch]$Local,

    [ValidateSet("default", "a", "b", "all")]
    [string]$Target = "default",

    [string]$JetsonDestination = "user@192.168.219.100",

    [ValidateRange(1, 65535)]
    [int]$ControlPort = 4176,

    [ValidateRange(0, 100)]
    [double]$AbRatioA = 55.5555555556,

    # deactivate only: policy name shown in the p1 banner title.
    [string]$PolicyName = "",

    # Touch actions (deactivated-confirm) go to the p1 screen server itself.
    [ValidateRange(1, 65535)]
    [int]$PrimaryPort = 4200
)

$ErrorActionPreference = "Stop"

# p1 touch action: same as touching the OK button on the policy deactivation notice.
if ($Command -eq "deactivated-confirm") {
    $uri = "http://127.0.0.1:$PrimaryPort/mock/action/deactivated-confirm"
    if ($Local) {
        try {
            $result = Invoke-RestMethod -Method Post -Uri $uri
            Write-Host "[IVI DIRECT] destination=local action=$Command state=$($result.state)"
            exit 0
        } catch {
            Write-Host "[IVI DIRECT][ERROR] action=$Command`: $($_.Exception.Message)"
            exit 1
        }
    }
    Write-Host "[IVI DIRECT] destination=$JetsonDestination action=$Command"
    & ssh $JetsonDestination "curl --fail --silent --show-error -X POST '$uri'"
    if ($LASTEXITCODE -ne 0) { throw "IVI Direct touch action $Command failed (ssh exit code $LASTEXITCODE)." }
    exit 0
}

# Every command goes to the dispatcher control port (4176), the same port Operation Web uses.
# start targets the feature control screen (p1); start-ab targets the 9 A/B screens.
$sends = @(switch ($Command) {
    "start" {
        @{ Port = $ControlPort; Body = @{ event = "driving"; instance = "p1" } }
    }
    "start-ab" {
        @{ Port = $ControlPort; Body = @{ event = "ab"; ratio = @{ a = $AbRatioA; b = (100 - $AbRatioA) } } }
    }
    default {
        if ($Command -eq "deactivate" -and $PolicyName.Trim()) {
            @{ Port = $ControlPort; Body = @{ event = $Command; policyName = $PolicyName.Trim() } }
        } elseif ($Target -eq "a" -or $Target -eq "b") {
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
            # UTF-8 bytes: Windows PowerShell 5.1 would send a string body as ISO-8859-1 (non-ASCII policy names).
            $null = Invoke-RestMethod -Method Post -Uri $uri -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($payload))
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
