param([string]$GameDir=$env:STAGE_TOUR_GAME_DIR)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
if (!$GameDir) {
  $location=Join-Path $env:APPDATA 'FeedForge Stage Tour/game-folder.json'
  if(Test-Path -LiteralPath $location){$GameDir=Get-Content -LiteralPath $location -Raw | ConvertFrom-Json}
}
if(!$GameDir -or !(Test-Path -LiteralPath (Join-Path $GameDir 'BepInEx/interop/RebirthCommon.Package.dll'))){throw 'Set STAGE_TOUR_GAME_DIR to an initialized Stage Tour installation.'}
dotnet build (Join-Path $projectRoot 'game/FeedForge.StageTour.csproj') -c Release "-p:GameDir=$GameDir" --nologo
if($LASTEXITCODE){throw 'Game extension compilation failed.'}
[IO.Directory]::CreateDirectory((Join-Path $projectRoot 'resources/windows-x64')) | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'game/bin/Release/net6.0/FeedForge.StageTour.dll') -Destination (Join-Path $projectRoot 'resources/windows-x64/FeedForge.StageTour.dll') -Force

