param(
  [Parameter(Mandatory=$true)][ValidateSet("offer", "kill", "ab", "reset")][string]$Command,
  [string]$A,
  [string]$B
)
$ForwardArgs = @($Command)
if ($PSBoundParameters.ContainsKey("A")) { $ForwardArgs += $A }
if ($PSBoundParameters.ContainsKey("B")) { $ForwardArgs += $B }
& node (Join-Path $PSScriptRoot "direct-trigger.mjs") @ForwardArgs
exit $LASTEXITCODE
