import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { platform, arch } from 'node:process'

const require = createRequire(import.meta.url)
const targets = { win32: ['x64'], darwin: ['x64', 'arm64'], linux: ['x64'] }
if (!targets[platform]?.includes(arch)) throw Error('Unsupported release architecture: ' + platform + '/' + arch)
execFileSync(process.execPath, [require.resolve('electron-builder/cli.js'), '--publish', 'never', ...process.argv.slice(2)], { stdio: 'inherit' })
