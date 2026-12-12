# Requires the desktop dependencies, playback DLL and Python with Pillow.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $env:FEEDFORGE_CAPTURE_GUIDE = Join-Path $root '.qa/guide-captures'
    $env:FEEDFORGE_GUIDE_FRAMES = Join-Path $root '.qa/guide-frames'
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'Editor build failed.' }
    & node_modules/.bin/electron.cmd . --smoke
    if ($LASTEXITCODE) { throw 'Guide acceptance check failed.' }
    @'
from pathlib import Path
from PIL import Image
frames = [Image.open(path).convert('RGB') for path in sorted(Path('.qa/guide-frames').glob('draw-*.png'))]
assert len(frames) == 9
frames[0].save('docs/images/draw-notes.gif', save_all=True, append_images=frames[1:], duration=[700]+[450]*7+[2000], loop=0, optimize=True)
'@ | python -
    if ($LASTEXITCODE) { throw 'Generating the animated figure failed.' }
} finally {
    Remove-Item Env:FEEDFORGE_CAPTURE_GUIDE,Env:FEEDFORGE_GUIDE_FRAMES -ErrorAction SilentlyContinue
    Pop-Location
}
