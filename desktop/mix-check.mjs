import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { dialog } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'

// Drive the packaged sliders against the opt-in game acceptance check.
export async function checkLiveMix(win, root, report) {
  if (!report) throw Error('Select the game mixer acceptance report.')
  const js = (code) => win.webContents.executeJavaScript(code, true)
  const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const read = () => fs.readFile(report, 'utf8').catch(() => '')
  async function until(probe) {
    const end = Date.now() + 60000
    while (!(await probe())) {
      const text = await read()
      if (text.includes('FAIL ') || Date.now() > end) throw Error('Live mix check: ' + text.slice(-850))
      await wait(80)
    }
  }
  const open = dialog.showOpenDialog,
    message = dialog.showMessageBox
  try {
    dialog.showOpenDialog = async () => ({ filePaths: [root] })
    dialog.showMessageBox = async (_win, options) => ({ response: options.buttons.indexOf('Browse…') })
    await until(() => js('!!document.querySelector(".gem") && !document.querySelector(".busy")'))
    await js('window.studio.chooseGame()')
    await click('[title="Game tools"]')
    await until(() => js('!!document.querySelector(".toolsGroups")'))
    await js(
      'Array.from(document.querySelectorAll(".toolsGroups button")).find(b => b.textContent==="Instrument mix").click()',
    )
    await until(() =>
      js('document.querySelector(".instrumentMixer [role=status]")?.textContent.includes("Connected")'),
    )
    for (const stem of ['Guitar', 'Bass', 'Drums', 'Vocals'])
      for (const value of [50, 0, 100]) {
        await until(async () => (await read()).split(/\r?\n/).includes('WAIT ' + stem + ' ' + value))
        const input = '[data-mix=' + stem + 'VolumePercent]'
        await js(
          '(()=>{const el=document.querySelector(' +
            JSON.stringify(input) +
            '); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,' +
            value +
            ');el.dispatchEvent(new Event("input",{bubbles:true}));})()',
        )
      }
    await until(async () => (await read()).trimEnd().endsWith('PASS'))
    const status = await js('document.querySelector(".instrumentMixer [role=status]").textContent')
    assert.ok(status.includes('Connected'))
    console.log(
      'Lux Æterna: all four desktop sliders, gameplay mute/reset, live silence and recovery passed.',
    )
  } finally {
    dialog.showOpenDialog = open
    dialog.showMessageBox = message
  }
}
