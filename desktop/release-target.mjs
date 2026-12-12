const targets = {
  'win32-x64': ['feedforge-stage-tour.json', v => 'FeedForge-Stage-Tour-Setup-' + v + '.exe'],
  'darwin-arm64': ['feedforge-stage-tour-darwin-arm64.json', v => 'FeedForge-Stage-Tour-' + v + '-mac-arm64.dmg'],
  'darwin-x64': ['feedforge-stage-tour-darwin-x64.json', v => 'FeedForge-Stage-Tour-' + v + '-mac-x64.dmg'],
  'linux-x64': ['feedforge-stage-tour-linux-x64.json', v => 'FeedForge-Stage-Tour-' + v + '-linux-x64.AppImage'],
}
export function releaseTarget(platform = process.platform, arch = process.arch) {
  const id = platform + '-' + arch
  if (!Object.hasOwn(targets, id)) throw Error('Updates are unavailable for ' + id + '.')
  const [manifest, filename] = targets[id]
  return { id, manifest, filename }
}
