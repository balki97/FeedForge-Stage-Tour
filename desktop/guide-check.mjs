import { currentSongFolder } from './revisions.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { dialog } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import { exercise } from '../core/demo.mjs'
import { openSong } from './library.mjs'

// Opt-in desktop acceptance check. Picker responses point to an isolated game tree.
export async function captureGuide(win, out) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-guide-'))
  const game = path.join(tmp, 'steamapps', 'common', 'Stage Tour'),
    songs = path.join(game, 'FeedForge', 'Songs')
  const output = path.join(songs, 'FeedForge - First Light')
  const web = win.webContents,
    js = (code) => web.executeJavaScript(code, true)
  const click = (sel) => js('document.querySelector(' + JSON.stringify(sel) + ').click()')
  const named = (sel, txt) =>
    js(
      'Array.from(document.querySelectorAll(' +
        JSON.stringify(sel) +
        ')).find(b=>b.textContent.includes(' +
        JSON.stringify(txt) +
        ')).click()',
    )
  async function until(code) {
    for (let i = 0; i < (process.env.FEEDFORGE_QA_DOWNLOAD_HOST ? 2200 : 180); i++) {
      if (await js(code)) return
      await wait(75)
    }
    throw Error('Guide timed out: ' + code + ' ' + (await js('document.body.innerText.slice(-550)')))
  }
  const snap = async (name, selector, dir = out) => {
    await wait(250)
    const rect = selector
      ? await js(
          '(()=>{const nodes=document.querySelectorAll(' +
            JSON.stringify(selector) +
            '),r=nodes[0].getBoundingClientRect(),end=(nodes[0].classList.contains("catalogDetail") ? nodes[0].querySelector("button:last-of-type") : nodes[nodes.length-1]).getBoundingClientRect();return {x:Math.floor(r.x),y:Math.floor(r.y),width:Math.ceil(r.width),height:Math.min(Math.ceil(r.height)+(nodes.length>1?Math.ceil(end.bottom-r.bottom):0),Math.ceil(end.bottom-r.top+10))}})()',
        )
      : undefined
    const screen = await web.capturePage()
    const { width, height } = screen.getSize()
    if (rect) {
      rect.x = Math.max(0, rect.x)
      rect.y = Math.max(0, rect.y)
      rect.width = Math.min(rect.width, width - rect.x)
      rect.height = Math.min(rect.height, height - rect.y)
    }
    assert.ok(!screen.isEmpty(), 'Empty screenshot: ' + name)
    await fs.writeFile(path.join(dir, name + '.png'), (rect ? screen.crop(rect) : screen).toPNG())
  }
  const open = dialog.showOpenDialog,
    save = dialog.showSaveDialog,
    message = dialog.showMessageBox
  let chosen,
    updates = 0
  try {
    await fs.mkdir(game, { recursive: true })
    const native = process.platform === 'linux' && !process.env.FEEDFORGE_QA_PROTON
    await fs.writeFile(path.join(game, native ? 'StageTour' : 'StageTour.exe'), '', { mode: 0o755 })
    const plugins = path.join(game, 'BepInEx', 'plugins')
    await fs.mkdir(plugins, { recursive: true })
    const core = path.join(game, 'BepInEx', 'core')
    await fs.mkdir(core)
    if (!process.env.FEEDFORGE_QA_DOWNLOAD_HOST) {
      await fs.writeFile(path.join(core, 'BepInEx.Unity.IL2CPP.dll'), 'fixture')
      if (native) await fs.writeFile(path.join(game,'run_bepinex.sh'), '#!/bin/sh\n', { mode: 0o755 })
    }
    await fs.writeFile(path.join(plugins, 'OtherMod.dll'), 'existing plugin')
    const wav = path.join(tmp, 'First Light.wav')
    await fs.writeFile(wav, exercise().assets.get('guitar.wav'))
    await fs.mkdir(out, { recursive: true })
    win.setContentSize(1340, 820)
    dialog.showOpenDialog = async () => ({ filePaths: [chosen] })
    dialog.showMessageBox = async (_win, opt) => {
      if (opt.message.startsWith('Update the installed')) updates++
      return {
        response: opt.message === 'Choose your Stage Tour installation' ? opt.buttons.indexOf('Browse…') : 0,
      }
    }
    await until('document.querySelector(".gem") && !document.querySelector(".busy")')
    await click('button[title^="New chart"]')
    await until('document.querySelector(".fields input")')
    for (const [i, value] of ['First Light', 'FeedForge'].entries()) {
      await js(
        '(()=>{const el=document.querySelectorAll(".fields input")[' +
          i +
          '];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,' +
          JSON.stringify(value) +
          ');el.dispatchEvent(new Event("input",{bubbles:true}))})()',
      )
    }
    await snap('01-song-details', '[role=dialog]')
    await named('footer button', 'Apply')
    chosen = wav
    await named('aside button', 'Add audio')
    await until('document.querySelector(".stem") && !document.querySelector(".busy")')
    await click('[data-level=Easy]')
    async function note(lane, x) {
      const { px, py } = await js(
        '(()=>{const r=document.querySelector(\'[data-lane="' +
          lane +
          '"]\').getBoundingClientRect();return {px:Math.round(r.x+r.width*' +
          x +
          '),py:Math.round(r.y+r.height/2)}})()',
      )
      for (const type of ['mouseDown', 'mouseUp'])
        web.sendInputEvent({ type, x: px, y: py, button: 'left', clickCount: 1 })
      await wait(80)
    }
    const frames = process.env.FEEDFORGE_GUIDE_FRAMES
    if (frames) {
      await fs.mkdir(frames, { recursive: true })
      await snap('draw-00', '.center', frames)
    }
    for (const [i, lane] of [0, 1, 2, 1, 0, 2, 1, 0].entries()) {
      await note(lane, 0.12 + i * 0.09)
      if (frames) await snap('draw-0' + (i + 1), '.center', frames)
    }
    await until('document.querySelectorAll(".gem:not(.ghost)").length>=7')
    await snap('02-chart-editor')
    chosen = game
    await click('header .primary')
    await until('document.querySelector(".exportRow")')
    await named('[role=dialog] button', 'Choose game folder')
    await until('document.querySelector(".batchPath").textContent.includes("FeedForge")')
    await snap('03-install-action', '.exportRow')
    const zip = path.join(tmp, 'First Light.zip')
    dialog.showSaveDialog = async (_window, options) => {
      assert.equal(options.title, 'Export Stage Tour song ZIP')
      return { filePath: zip }
    }
    await click('[data-export=zip]')
    await until('!document.querySelector("[role=dialog], .busy")')
    chosen = zip
    await click('button[title^="Open a song"]')
    await until('!document.querySelector("[role=dialog], .busy") && document.querySelector(".gem")')
    await click('.gameInstallButton')
    await until('!document.querySelector("[role=dialog]") && !document.querySelector(".busy")')
    const project = path.join(output, '.feedforge-project.zip')
    assert.ok((await fs.stat(path.join(plugins, 'FeedForge.StageTour.dll'))).size > 0)
    assert.equal(await fs.readFile(path.join(plugins, 'OtherMod.dll'), 'utf8'), 'existing plugin')
    const count = async (file) => (await openSong(file)).source.song.notes.EasySingle.length
    const before = await count(project)
    assert.ok(before >= 7)
    await note(2, 0.93)
    await js('window.dispatchEvent(new KeyboardEvent("keydown",{key:"S",ctrlKey:true,shiftKey:true}))')
    await until('!document.querySelector(".busy") && !document.querySelector("[role=dialog]")')
    for (let n = 0; n < 80 && updates === 0; n++) await wait(100)
    assert.equal(updates, 1)
    const latestCount = async () =>
      count(path.join(await currentSongFolder(output), '.feedforge-project.zip'))
    for (let n = 0; n < 80 && (await latestCount().catch(() => 0)) !== before + 1; n++) await wait(100)
    assert.equal(await latestCount(), before + 1)
    assert.equal(await count(project), before)
    await click('[title="Browse Stage Tour and local songs"]')
    await until('document.querySelector(".catalogList")?.innerText.includes("First Light")')
    await named('.catalogList button', 'First Light')
    await snap('04-installed-song', '.catalogDetail')
    await named('.catalogDetail button', 'Open in editor')
    await until('!document.querySelector("[role=dialog]") && !document.querySelector(".busy")')
    assert.equal(await js('document.querySelectorAll(".gem:not(.ghost)").length'), before + 1)
    await click('[title="Game tools"]')
    await until('!!document.querySelector("[data-option=MissSounds]")')
    await click('[data-option=MissSounds]')
    const setOption = async (key,value) => js(
      '(()=>{const el=document.querySelector("[data-option=' + key + ']");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,' +
      JSON.stringify(value) + ');el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await setOption('PreviewVolumePercent','37')
    await named('.toolsGroups button','Appearance')
    await setOption('LyricColor','#ffc85a')
    await setOption('HeadingColor','#64dcc8')
    await named('.gameTools button','Save changes')
    await until('document.querySelector(".gameTools > [role=status]")?.textContent.includes("saved")')
    const cfg = path.join(game,'BepInEx','config','org.feedforge.stagetour.songs.cfg')
    const saved = await fs.readFile(cfg,'utf8')
    for (const setting of ['MissSounds = false','PreviewVolumePercent = 37','LyricColor = #FFC85A','HeadingColor = #64DCC8'])
      assert.ok(saved.includes(setting), setting)
    await named('.gameTools button','Reload')
    await until('document.querySelector("[data-option=LyricColor]")?.value === "#ffc85a" && !document.querySelector(".gameTools fieldset").disabled')
    await snap('05-game-settings','.gameTools form')
    await named('.toolsGroups button','Instrument mix')
    await until('!!document.querySelector("[data-mix=DrumsVolumePercent]") && !document.querySelector("[data-mix=DrumsVolumePercent]").disabled')
    await js('(()=>{const el=document.querySelector("[data-mix=DrumsVolumePercent]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,73); el.dispatchEvent(new Event("input",{bubbles:true}))})()')
    await until('!document.querySelector("[title=Close]").disabled && document.querySelector("[data-mix=DrumsVolumePercent]").value==="73"')
    assert.ok((await fs.readFile(cfg,'utf8')).includes('DrumsVolumePercent = 73'))
    await snap('06-instrument-mix','.instrumentMixer')
    if (process.env.FEEDFORGE_BINDING_QA) await fs.copyFile(cfg,process.env.FEEDFORGE_BINDING_QA + '.cfg')
    if (process.platform !== 'win32') {
      await snap('07-platform', '.toolsInstall')
      const label = native ? 'Native Linux' : process.platform === 'darwin' ? 'CrossOver / Wine' : 'Steam Proton'
      assert.ok(await js('document.querySelector(".runtimeHelp").textContent.includes(' + JSON.stringify(label) + ')'))
    }
    await click('[title=Close]')
    if (process.env.FEEDFORGE_GUIDE_SONG_ROOT) {
      await fs.cp(output, path.join(process.env.FEEDFORGE_GUIDE_SONG_ROOT, path.basename(output)), {
        recursive: true,
      })
    }
    console.log(
      'Guide passed: opened the shared song ZIP, installed it with first-time playback setup, updated a note and reopened the revision.',
    )
  } finally {
    dialog.showOpenDialog = open
    dialog.showSaveDialog = save
    dialog.showMessageBox = message
    await fs.rm(tmp, { recursive: true, force: true })
  }
}
