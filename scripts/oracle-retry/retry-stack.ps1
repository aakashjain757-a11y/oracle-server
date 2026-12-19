param(
  [switch]$Once,
  [switch]$Loop,
  [switch]$InitDashboard,
  [int]$IntervalMinutes = 60
)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$entry = Join-Path $scriptDir "retry-stack.mjs"
$nodeArgs = @($entry)

if ($InitDashboard) {
  $nodeArgs += "--init"
} elseif ($Loop) {
  $nodeArgs += "--loop"
  $nodeArgs += "--interval"
  $nodeArgs += "$IntervalMinutes"
} else {
  $nodeArgs += "--once"
}

& node @nodeArgs
exit $LASTEXITCODE
