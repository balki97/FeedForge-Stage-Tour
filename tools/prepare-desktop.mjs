import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(import.meta.url)
execFileSync(process.execPath, [path.join(path.dirname(require.resolve('electron/package.json')), 'install.js')], { stdio: 'inherit' })
if (process.platform === 'win32' && process.arch === 'x64') {
  execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'tools/build-stock.ps1'], { stdio: 'inherit' })
}
