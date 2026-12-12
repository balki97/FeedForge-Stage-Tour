import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const feedRoot = path.join(process.env.APPDATA || os.homedir(), 'FeedForge', 'demucs-server')
export function interpreter() {
  const bin = process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
  return [
    process.env.FEEDFORGE_DEMUCS_PYTHON,
    path.join(feedRoot, '.demucs-venv', bin),
    path.join(os.homedir(), '.feedforge-stage-tour', bin),
  ].find((p) => p && path.isAbsolute(p) && existsSync(p))
}
export async function split(name, bytes, signal) {
  const python = interpreter()
  if (!python) throw Error('Install the FeedForge stem tools to split a recording.')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-stems-'))
  try {
    const source = path.join(dir, 'input' + path.extname(name))
    await fs.writeFile(source, bytes)
    const code = await fs.readFile(new URL('./separate.py', import.meta.url), 'utf8')
    const env = { ...process.env }
    if (python.startsWith(feedRoot)) {
      env.HF_HOME = path.join(feedRoot, 'model-cache', 'huggingface')
      if (existsSync(path.join(env.HF_HOME, 'hub', 'models--adefossez--HTDemucs-6s', 'refs', 'main')))
        env.HF_HUB_OFFLINE = '1'
    }
    await new Promise((resolve, reject) => {
      const child = spawn(python, ['-I', '-c', code, source], {
        cwd: dir,
        env,
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      })
      let error = ''
      child.stderr.on('data', (data) => (error = (error + data).slice(-1500)))
      const abort = () => child.kill()
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) abort()
      child.on('error', reject)
      child.on('close', (status) => {
        signal?.removeEventListener('abort', abort)
        if (status === 0) resolve()
        else reject(Error(signal?.aborted ? 'Split canceled.' : error || 'Demucs stopped.'))
      })
    })
    const files = new Map()
    for (const key of ['song', 'guitar', 'bass', 'drums', 'vocals', 'keys']) {
      const name = key + '.wav'
      files.set(name, await fs.readFile(path.join(dir, name)))
    }
    return files
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}
