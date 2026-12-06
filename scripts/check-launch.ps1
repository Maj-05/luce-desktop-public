param([Parameter(Mandatory)][string]$Portable)
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path $Portable).Path
$profile = Join-Path $env:RUNNER_TEMP ('luce-first-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $profile | Out-Null
# --user-data-dir is a Chromium switch. Use a disposable OS app-data directory as well.
$env:APPDATA = $profile
$env:LOCALAPPDATA = $profile
$previous = @(Get-Process -Name Luce -ErrorAction SilentlyContinue | ForEach-Object Id)
$launcher = Start-Process -FilePath $exe -ArgumentList ('--user-data-dir="' + $profile + '"') -PassThru
try {
  $deadline = [DateTime]::UtcNow.AddSeconds(75)
  do {
    $pet = Get-Process -Name Luce -ErrorAction SilentlyContinue | Where-Object {
      $_.Id -notin $previous -and $_.MainWindowTitle -eq 'Luce' -and $_.MainWindowHandle -ne 0
    } | Select-Object -First 1
    if ($pet) { break }
    Start-Sleep -Milliseconds 300
  } while ([DateTime]::UtcNow -lt $deadline -and !$launcher.HasExited)
  if (!$pet) { throw 'The portable launcher did not open a Luce desktop window.' }
  if (Get-ChildItem -LiteralPath $profile -Recurse -Filter settings.json -ErrorAction SilentlyContinue) {
    throw 'First launch unexpectedly created an API configuration.'
  }
  if (!$pet.CloseMainWindow()) { throw 'Could not close the fresh Luce window.' }
  if (!$launcher.WaitForExit(20000)) { throw 'Portable launcher did not exit.' }
  if ($launcher.ExitCode -ne 0) { throw 'Portable launcher reported a failure.' }
  $digest = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
  $name = Split-Path $exe -Leaf
  "$digest  $name" | Set-Content (Join-Path (Split-Path $exe) SHA256SUMS.txt) -Encoding ascii
  Write-Host "Fresh portable EXE opened and closed. SHA-256 $digest  $name"
} finally {
  if (!$launcher.HasExited) { taskkill /PID $launcher.Id /T /F | Out-Null }
}
