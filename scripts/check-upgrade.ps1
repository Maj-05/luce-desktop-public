param([Parameter(Mandatory)][string]$NewResources)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:RUNNER_TEMP ('luce-upgrade-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
try {
  # Pin the public v0.4.4 release and its published, independently verified SHA-256.
  $zip = Join-Path $dir 'old.zip'
  Invoke-WebRequest -Uri 'https://github.com/Maj-05/luce-desktop-public/releases/download/v0.4.4/Luce-0.4.4-Windows-x64.zip' -OutFile $zip
  if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne '303d41602aeb33bc661ea8701523efe1179d4fcc0149417a9cdb714ba6587336') { throw 'Old release ZIP checksum mismatch' }
  Expand-Archive -Path $zip -DestinationPath $dir
  $exe = Join-Path $dir 'Luce-0.4.4-x64.exe'
  if ((Get-FileHash $exe -Algorithm SHA256).Hash.ToLowerInvariant() -ne '939af256413331493177dd28a598405990ebb50df2b27f3e533225582c5089eb') { throw 'Old release EXE checksum mismatch' }
  7z x -y "-o$dir/old" $exe | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Old portable extraction failed' }
  $inner = Get-ChildItem "$dir/old" -Recurse -File | Where-Object Name -in 'app-64.7z','app-64.zip'
  if ($inner) {
    7z x -y "-o$dir/old/payload" $inner.FullName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Old payload extraction failed' }
  }
  $archives = @(Get-ChildItem "$dir/old" -Recurse -Filter app.asar -File)
  if ($archives.Count -ne 1) { throw 'Expected one old application archive' }
  node scripts/check-upgrade.cjs $archives[0].Directory.FullName $NewResources
  if ($LASTEXITCODE -ne 0) { throw 'Packaged upgrade verification failed' }
} finally {
  Remove-Item -LiteralPath $dir -Recurse -Force
}
