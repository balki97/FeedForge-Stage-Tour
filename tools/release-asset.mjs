import { releaseTarget } from '../desktop/release-target.mjs'
const [id, version] = process.argv.slice(2)
const target = releaseTarget(...id.split('-'))
console.log(JSON.stringify({manifest: target.manifest, filename: target.filename(version)}))
