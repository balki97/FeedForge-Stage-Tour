const { contextBridge, ipcRenderer } = require('electron')
const channels = [
  'begin',
  'gameGroups',
  'attach',
  'save',
  'separate',
  'bytes',
  'cancel',
  'reveal',
  'external',
  'browse',
  'chooseWine',
  'locations',
  'installGameSupport',
  'copyLaunchOption',
  'removeGameSupport',
  'gameTools',
  'launchGame',
  'writeGameTools',
  'instrumentMix',
  'showGameConfig',
  'chooseGame',
  'batchFolder',
  'batchSources',
  'startBatch',
  'convertBatchItem',
  'endBatch',
  'revealDestination',
  'linkFile',
  'recording',
  'preview',
  'reference',
  'checkUpdate',
  'installUpdate',
  'cancelUpdate',
]
contextBridge.exposeInMainWorld('studio', {
  ...Object.fromEntries(channels.map((name) => [name, (...args) => ipcRenderer.invoke(name, ...args)])),
  gamePlatform: ['win32', 'darwin', 'linux'].includes(process.platform),
  stockPlatform: ['win32', 'linux'].includes(process.platform) && process.arch === 'x64',
  platform: process.platform,
  dirty: () => ipcRenderer.send('dirty'),
  onDownloadedSongs: (fn) => {
    const handler = (_, count) => fn(count)
    ipcRenderer.on('downloadedSongs', handler)
    return () => ipcRenderer.removeListener('downloadedSongs', handler)
  },
  onProgress: (fn) => {
    const handler = (_, pct) => fn(pct)
    ipcRenderer.on('downloadProgress', handler)
    return () => ipcRenderer.removeListener('downloadProgress', handler)
  },
})
