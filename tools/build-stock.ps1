$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$out = Join-Path $root 'dist-native'
[IO.Directory]::CreateDirectory($out) | Out-Null
& $compiler /nologo /target:exe /platform:x64 /optimize+ "/out:$out\StockReader.exe" (Join-Path $PSScriptRoot 'StockReader.cs')
if ($LASTEXITCODE) {throw 'Stock reader compilation failed.'}
