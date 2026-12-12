# Run in PowerShell 7 on the release maintainer's Windows account.
param([switch]$Initialize, [ValidateSet('win32-x64','darwin-x64','darwin-arm64','linux-x64')][string]$Target='win32-x64', [string]$Directory='release')
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
$dir = Join-Path $env:LOCALAPPDATA 'FeedForge Stage Tour Publishing'
$keyFile = Join-Path $dir 'release-key.dpapi'
$public = 'desktop/release-key.pem'
$rsa = [System.Security.Cryptography.RSA]::Create()
try {
  if ($Initialize) {
    if ((Test-Path -LiteralPath $keyFile) -or (Test-Path -LiteralPath $public)) { throw 'A key already exists. Refusing to replace it.' }
    $rsa.KeySize = 3072
    New-Item -ItemType Directory -Force $dir | Out-Null
    $protected = [System.Security.Cryptography.ProtectedData]::Protect($rsa.ExportPkcs8PrivateKey(),$null,'CurrentUser')
    [IO.File]::WriteAllBytes($keyFile, $protected)
    Set-Content -LiteralPath $public -Value $rsa.ExportSubjectPublicKeyInfoPem() -Encoding ascii
    return
  }
  $raw = [System.Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyFile),$null,'CurrentUser')
  $read = 0
  $rsa.ImportPkcs8PrivateKey($raw,[ref]$read)
  if ((Get-Content -Raw $public).Trim() -cne $rsa.ExportSubjectPublicKeyInfoPem()) { throw 'Public key mismatch.' }
  $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
  $asset = node tools/release-asset.mjs $Target $version | ConvertFrom-Json
  if ($LASTEXITCODE) { throw 'Unknown release asset.' }
  $file = Get-Item (Join-Path $Directory $asset.filename)
  $notes = (Get-Content RELEASE-NOTES.md -Raw -Encoding utf8).Trim()
  $payload = [ordered]@{
    product = 'org.feedforge.stagetour'
    target = $Target
    version = $version
    size = $file.Length
    sha256 = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    notes = $notes
  } | ConvertTo-Json -Compress
  $signature = $rsa.SignData([Text.Encoding]::UTF8.GetBytes($payload),[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pss)
  @{payload=$payload;signature=[Convert]::ToBase64String($signature)} | ConvertTo-Json | Set-Content (Join-Path $Directory $asset.manifest) -Encoding utf8NoBOM
} finally {
  $rsa.Dispose()
}
