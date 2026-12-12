// Run with Electron after capturing the editor with FEEDFORGE_SCREENSHOT.
import { app, BrowserWindow, nativeImage } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'

const [source, destination] = process.argv.slice(2)
app.whenReady().then(async () => {
  const shot = nativeImage.createFromPath(path.resolve(source))
  if (shot.isEmpty()) throw Error('Choose a captured editor PNG.')
  const { width, height } = shot.getSize()
  const pad = 36
  const frame = new BrowserWindow({
    width: width + 2 * pad, height: height + 2 * pad, useContentSize: true,
    show: false, enableLargerThanScreen: true, frame: false,
    webPreferences: { offscreen: true, sandbox: true, backgroundThrottling: false },
  })
  const html = '<style>*{box-sizing:border-box}body{margin:0;padding:36px;background:linear-gradient(120deg,#383c40,#191c20 65%,#34342e)}img{display:block;width:100%;border-radius:9px;box-shadow:0 9px 22px #08090bc4,0 0 0 1px #7778}</style><img alt="" src="' + shot.toDataURL() + '">'
  await frame.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  await frame.webContents.executeJavaScript('document.images[0].decode()')
  await fs.writeFile(destination, (await frame.webContents.capturePage()).toPNG())
  frame.destroy()
}).then(() => app.exit(0), error => { console.error(error); app.exit(1) })
