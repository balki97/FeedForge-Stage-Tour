import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { dialog } from 'electron'
import os from 'node:os'
import path from 'node:path'
import { openSong } from './library.mjs'
export async function run(win, capture) {
  if (process.env.FEEDFORGE_TEST_MIX_GAME) {
    const { checkLiveMix } = await import('./mix-check.mjs')
    return checkLiveMix(win,process.env.FEEDFORGE_TEST_MIX_GAME,process.env.FEEDFORGE_MIX_REPORT)
  }
  const page = win.webContents
  const js = async (code) => {
    try {
      return await page.executeJavaScript(code, true)
    } catch (e) {
      const screen = await page.executeJavaScript('document.body.innerText.slice(-1250)')
      throw Error('Desktop check failed at ' + code.slice(0, 220) + '\n' + screen, { cause: e })
    }
  }
  const click = (selector) => js('document.querySelector(' + JSON.stringify(selector) + ').click()')
  const shot = async (name) => {
    if (!capture) return
    await wait(350)
    await fs.writeFile('.qa/' + name + '.png', (await page.capturePage()).toPNG())
  }
  if (capture) await fs.mkdir('.qa', { recursive: true })
  for (
    let i = 0;
    i < 80 && (await js('!document.querySelector(".gem")||!!document.querySelector(".busy")'));
    i++
  )
    await wait(100)
  await shot('desktop')
  if (process.env.FEEDFORGE_SCREENSHOT)
    await fs.writeFile(process.env.FEEDFORGE_SCREENSHOT, (await page.capturePage()).toPNG())
  if (capture) {
    const region = { x: 0, y: 0, width: 205, height: 76 }
    await fs.writeFile('.qa/logo.png', (await page.capturePage(region)).toPNG())
  }
  assert.equal(
    await js(
      "document.querySelector('header .primary').scrollWidth<=document.querySelector('header .primary').clientWidth",
    ),
    true,
  )
  assert.equal(await js('document.querySelectorAll(".lane").length'), 6)
  const toolbarFits = () => js('document.querySelector(".toolbar").scrollWidth <= document.querySelector(".toolbar").clientWidth')
  assert.ok(await toolbarFits())
  const technique = (lane) =>
    js(`document.querySelector('[data-lane="${lane}"] .gem:not(.ghost)').dataset.technique`)
  async function mark(tool, lane) {
    await click(`[title="${tool}"]`)
    await js(`(() => {
      const note = document.querySelector('[data-lane="${lane}"] .gem:not(.ghost) span')
      const rect = note.getBoundingClientRect()
      note.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX:rect.x+rect.width/2}))
    })()`)
  }
  assert.equal(await technique(2), 'Strum')
  await mark('Flip HOPO / strum', 2)
  assert.equal(await technique(2), 'HOPO')
  await mark('Toggle tap', 3)
  assert.equal(await technique(3), 'Tap')
  await shot('techniques')
  await click('[title=Undo]')
  await click('[title=Undo]')
  assert.equal(await technique(2), 'Strum')
  assert.equal(await technique(3), 'Strum')
  await click('[title=Draw]')
  // Insert a sixteenth between two eighth notes. Both attacks become HOPOs.
  await js(`(() => {
    const lane = document.querySelector('[data-lane="4"]')
    const {left, width} = lane.getBoundingClientRect()
    lane.setPointerCapture = () => {}
    lane.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX:left + width/64}))
  })()`)
  await js(`document.querySelector('[data-lane="4"]').dispatchEvent(new PointerEvent('pointerup', {bubbles:true}))`)
  assert.equal(await technique(4), 'HOPO')
  assert.equal(await technique(2), 'HOPO')
  await mark('Flip HOPO / strum', 2)
  assert.equal(await technique(2), 'Strum')
  await click('[title=Undo]')
  assert.equal(await technique(2), 'HOPO')
  await click('[title=Undo]')
  assert.equal(await technique(2), 'Strum')
  await click('[title=Draw]')
  assert.equal(await js('document.querySelectorAll(".stem").length'), 3)
  assert.equal(await js('document.querySelectorAll("nav button").length'), 3)
  assert.deepEqual(await js("Promise.all(['hub','discord','support'].map(k=>window.studio.external(k)))"), [
    'https://feedforge.org/',
    'https://discord.gg/9cUe6cacQN',
    'https://ko-fi.com/feedforge',
  ])
  await click('[title=Play]')
  await wait(450)
  assert.ok(await js('document.querySelector("[title=Pause]")!==null'))
  await click('[title=Pause]')
  await click('[title=Stop]')
  await click('[title="Check for updates"]')
  await wait(100)
  assert.ok(await js('document.querySelector("[role=dialog]").innerText.includes("FeedForge Stage Tour")'))
  await click('[title=Close]')
  const pickLevel = (level) => click('[data-level="' + level + '"]')
  const active = () => js('document.querySelector(".heading [aria-pressed=true]").dataset.level')
  for (const level of ['Easy', 'Medium', 'Hard', 'Expert']) {
    await pickLevel(level)
    assert.equal(await active(), level)
    assert.ok(await js('document.querySelectorAll(".gem").length>0'))
  }
  const count = await js('document.querySelector(".heading span").textContent')
  await js('window.dispatchEvent(new KeyboardEvent("keydown",{key:"1"}))')
  assert.notEqual(await js('document.querySelector(".heading span").textContent'), count)
  const edited = await js('document.querySelector(".heading span").textContent')
  const originalPicker = dialog.showOpenDialog
  let filters,
    selection = []
  dialog.showOpenDialog = async (_win, options) => {
    filters = options.filters
    return { filePaths: selection }
  }
  const open = async () => {
    await click('header button[title*="Ctrl+O"]')
    await wait(100)
    for (let i = 0; i < 60 && (await js('!!document.querySelector(".busy")')); i++) await wait(100)
  }
  try {
    await open()
    assert.ok(filters[0].extensions.includes('pac') && filters[0].extensions.includes('chart'))
    for (const ext of ['gp5', 'feedpak', 'psarc']) assert.ok(filters[0].extensions.includes(ext))
    assert.ok(filters.some((f) => f.extensions.join() === 'pac'))
    assert.equal(await js('document.querySelector("[role=dialog]")===null'), true)
    if (process.env.FEEDFORGE_TEST_LIBRARY) {
      selection = [process.env.FEEDFORGE_TEST_LIBRARY]
      await open()
      assert.ok((await js('document.querySelectorAll(".catalogList button").length')) >= 128)
      assert.ok(await js('document.querySelector(".catalogList").innerText.includes("Metallica")'))
      await click('[title=Close]')
    }
    selection = ['unsaved-test.chart']
    await open()
    assert.equal(await js('document.querySelector("[role=dialog]").ariaLabel'), 'Unsaved changes')
    await click('[title=Close]')
    assert.equal(await js('document.querySelector(".heading span").textContent'), edited)
  } finally {
    dialog.showOpenDialog = originalPicker
  }
  await click('[title=Undo]')
  assert.equal(await js('document.querySelector(".heading span").textContent'), count)
  await click('header .primary')
  await wait(100)
  for (const selector of ['[data-export=game]', '.gameToolsButton', '.gameInstallButton'])
    assert.ok(await js('!!document.querySelector(' + JSON.stringify(selector) + ')'))
  const destination = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-transfer-'))
  try {
    dialog.showOpenDialog = async () => ({ filePaths: [destination] })
    await click('[data-export=transfer]')
    for (let i = 0; i < 150 && await js('!!document.querySelector(".busy, [role=dialog]")'); i++) await wait(100)
    const [folder] = await fs.readdir(destination)
    const files = await fs.readdir(path.join(destination, folder))
    for (const name of ['feedforge.json','chart.bin','song.dat','guitar.wav','bass.wav','drums.wav'])
      assert.ok(files.includes(name), name)
    const project = await openSong(path.join(destination, folder, 'song.dat'))
    assert.equal(project.source.song.meta.name, 'Midnight Circuit')
  } finally {
    dialog.showOpenDialog = originalPicker
    await fs.rm(destination, {recursive: true, force: true})
  }
  async function checkHero(stock = false) {
    const keep = stock && process.env.FEEDFORGE_TEST_HERO
    const root = keep || await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-hero-'))
    try {
      dialog.showOpenDialog = async () => ({ filePaths: [root] })
      await click('header .primary')
      await shot('hero-export')
      await click('[data-export=hero]')
      for (let i = 0; i < 300 && await js('!!document.querySelector(".busy, [role=dialog]")'); i++) await wait(100)
      const folders = await fs.readdir(root)
      assert.equal(folders.length, 1, await js('document.body.innerText.slice(-480)'))
      const files = await fs.readdir(path.join(root, folders[0]))
      for (const name of ['song.ini', 'guitar.wav', 'bass.wav', 'drums.wav', stock ? 'notes.mid' : 'notes.chart'])
        assert.ok(files.includes(name), name)
      assert.ok(!files.some((name) => /^(feedforge|chart[.]bin|song[.]dat|countin)/.test(name)))
      console.log('Clone Hero / YARG folder verified', files.join(', '))
    } finally {
      dialog.showOpenDialog = originalPicker
      if (!keep) await fs.rm(root, { recursive: true, force: true })
    }
  }
  await checkHero()
  const shareDir = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-share-'))
  const saveDialog = dialog.showSaveDialog
  const archive = path.join(shareDir, 'Midnight Circuit.zip')
  try {
    let saveOptions
    dialog.showSaveDialog = async (_window, options) => {
      saveOptions = options
      return { filePath: archive }
    }
    await click('header .primary')
    await click('[data-export=zip]')
    for (let i = 0; i < 150 && await js('!!document.querySelector(".busy, [role=dialog]")'); i++) await wait(100)
    assert.equal(path.extname(saveOptions.defaultPath), '.zip')
    assert.deepEqual(saveOptions.filters[0].extensions, ['zip'])
    const shared = await openSong(archive)
    assert.equal(shared.source.song.meta.name, 'Midnight Circuit')
    for (const stem of ['guitar.wav', 'bass.wav', 'drums.wav']) assert.ok(shared.assets.has(stem), stem)
  } finally {
    dialog.showSaveDialog = saveDialog
    await fs.rm(shareDir, { recursive: true, force: true })
  }
  if (capture && process.env.FEEDFORGE_TEST_LIBRARY) {
    await click('[title="Browse Stage Tour and local songs"]')
    for (let i = 0; i < 60 && !(await js("document.querySelector('.catalogList')!==null")); i++)
      await wait(100)
    await shot('library')
    assert.ok((await js('document.querySelectorAll(".catalogList button").length')) >= 128)
    await js(
      'Array.from(document.querySelectorAll(".catalogList button")).find(b=>b.innerText.includes("Lux") && b.innerText.includes("Metallica")).click()',
    )
    await wait(150)
    await shot('metallica')
    await click('.pacInfo summary')
    assert.ok(await js("document.querySelector('.pacInfo').innerText.includes('2116026368')"))
    await shot('package')
    await click('.pacInfo summary')
    await click('.catalogDetail .listen')
    for (let i = 0; i < 160 && !(await js('!!document.querySelector(".catalogDetail iframe")')); i++)
      await wait(100)
    assert.ok(
      await js("document.querySelector('.catalogDetail iframe')?.src.includes('1655432393')"),
      await js("document.querySelector('.catalogDetail').innerText"),
    )
    await wait(6000)
    await shot('preview')
    if (process.env.FEEDFORGE_TEST_PREVIEW) {
      const frame = page.mainFrame.frames.find((f) => f.url.startsWith('https://embed.music.apple.com/'))
      page.setAudioMuted(true)
      let played = false
      page.once('media-started-playing', () => {
        played = true
      })
      const playPreview = () =>
        frame.executeJavaScript(
          `(()=>{
        let b=document.elementFromPoint(90,115)
        while(b?.shadowRoot){
          const nested=b.shadowRoot.elementFromPoint(90,115)
          if(nested===b)break
          b=nested
        }
        const button=b?.closest('button')
        if(!button||!/play/i.test(button.ariaLabel||button.innerText))return false
        button.click()
        return true
      })()`,
          true,
        )
      for (let i = 0; i < 100; i++) {
        if (await playPreview()) break
        await wait(100)
      }
      for (let i = 0; i < 120 && !played; i++) await wait(100)
      await wait(1400)
      await shot('preview-play')
      assert.ok(played, 'Apple Music did not start playback')
    }
    await click('.catalogDetail .diagram')
    for (let i = 0; i < 120 && !(await js("document.querySelector('.sheet img')?.naturalWidth>0")); i++)
      await wait(100)
    assert.ok(
      await js("document.querySelector('.sheet img')?.naturalWidth>0"),
      await js('document.querySelector(".study").innerText'),
    )
    assert.equal(await js("document.querySelectorAll('.cueList button').length"), 4)
    for (const part of ['guitar', 'bass', '4lpad', '5lpad']) {
      await js(
        `(()=>{const p=document.querySelector('.study select');p.value="${part}";p.dispatchEvent(new Event('change',{bubbles:true}))})()`,
      )
      for (const level of ['Easy', 'Medium', 'Hard', 'Expert']) {
        await click('.study [data-level="' + level + '"]')
        const expected = part + '_' + level.toLowerCase()
        const loaded = () =>
          js(
            `(()=>{const img=document.querySelector('.sheet img');return img?.naturalWidth>0&&img.src.includes("${expected}")})()`,
          )
        for (let i = 0; i < 70 && !(await loaded()); i++) await wait(80)
        assert.ok(await loaded(), expected)
      }
    }
    await click('[title=Close]')
  }
  win.setContentSize(1080, 680)
  await shot('compact')
  assert.ok(await toolbarFits())
  await js('document.querySelectorAll(".track")[3].click()')
  assert.equal(await js('document.querySelector("h1").textContent'), 'Drums')
  await js("document.querySelector('header button').click()")
  await wait(100)
  await js("document.querySelector('footer .outline').click()")
  await wait(180)
  assert.equal(await js("document.querySelector('h2').innerText"), 'Song details')
  await click('[title=Close]')
  assert.equal(await js("document.querySelectorAll('.gem').length"), 0)
  await js(`(()=>{
 const lane=document.querySelector('[data-lane="1"]'),rect=lane.getBoundingClientRect()
 lane.setPointerCapture=()=>{}
 function pointer(type,fraction){lane.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:9,clientX:rect.left+rect.width*fraction}))}
 pointer('pointerdown',.25)
 })()`)
  await wait(50)
  await js(`(()=>{
 const lane=document.querySelector('[data-lane="1"]'),rect=lane.getBoundingClientRect()
 lane.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:9,clientX:rect.left+rect.width*.375}))
 })()`)
  await wait(50)
  await js(
    "document.querySelector('[data-lane=\\\"1\\\"]').dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:9}))",
  )
  await wait(50)
  assert.ok(await js("document.querySelector('.gem:not(.ghost)').getBoundingClientRect().width>20"))
  await pickLevel('Easy')
  assert.equal(await js("document.querySelectorAll('.gem:not(.ghost)').length"), 0)
  await js(
    `(()=>{let s=document.querySelector('.heading select');s.value="Expert";s.dispatchEvent(new Event('change',{bubbles:true}))})()`,
  )
  assert.equal(await js("document.querySelectorAll('.gem:not(.ghost)').length"), 1)
  await click('[title=Undo]')
  assert.equal(await js("document.querySelectorAll('.gem:not(.ghost)').length"), 0)
  await pickLevel('Expert')
  assert.equal(await js("document.querySelectorAll('.gem:not(.ghost)').length"), 1)
  if (process.env.FEEDFORGE_TEST_STOCK === '1' && process.env.FEEDFORGE_TEST_LIBRARY) {
    await click('[title="Browse Stage Tour and local songs"]')
    for (let i = 0; i < 100 && !(await js("!!document.querySelector('.catalogList')")); i++) await wait(100)
    await js(
      "Array.from(document.querySelectorAll('.catalogList button')).find(b=>b.textContent.includes('Lux') && b.textContent.includes('Metallica')).click()",
    )
    if (process.platform === 'linux' && (await js('document.querySelector(".catalogDetail").innerText.includes("Native Linux")'))) {
      assert.ok(await js('!!document.querySelector(".stockOpen:not(:disabled)") && !document.querySelector(".runner")'))
      console.log('Native Linux reader selected without Wine.')
    } else if (process.platform === 'linux') {
      if (process.env.FEEDFORGE_TEST_WINE) {
        dialog.showOpenDialog = async () => ({ filePaths: [process.env.FEEDFORGE_TEST_WINE] })
        try {
          await click('.catalogDetail .runner')
          for (let i = 0; i < 100 && await js('document.querySelector(".runner").disabled'); i++) await wait(50)
          assert.ok(!await js('document.querySelector(".catalogDetail [role=alert]") !== null'))
        } finally {
          dialog.showOpenDialog = originalPicker
        }
      }
      assert.ok(await js('!!document.querySelector(".stockOpen:not(:disabled)")'), await js('document.body.innerText.slice(-600)'))
      assert.ok(await js('document.body.innerText.includes("Change runner")'))
      console.log(await js('document.querySelector(".catalogDetail .runner").innerText'))
    }
    await click('.stockOpen')
    if (await js('document.querySelector("[role=dialog]")?.ariaLabel === "Unsaved changes"'))
      await click('[role=dialog] footer .outline')
    for (
      let i = 0;
      i < 1800 &&
      !(await js(
        "document.querySelector('[title=\"Solo vocals\"]') && !document.querySelector('.busy') && document.querySelector('[data-level=Expert]')?.title.includes('1,528')",
      ));
      i++
    )
      await wait(100)
    assert.ok(
      await js('!!document.querySelector(\'[title="Solo vocals"]\')'),
      await js('document.body.innerText.slice(-1000)'),
    )
    for (const [level, count] of Object.entries({ Easy: 449, Medium: 750, Hard: 1121, Expert: 1528 })) {
      await pickLevel(level)
      assert.equal(
        await js("document.querySelector('[data-level=" + level + "] small').textContent.replaceAll(',','')"),
        String(count),
      )
    }
    for (const stem of ['bass', 'countin', 'drums', 'guitar', 'song', 'vocals'])
      assert.ok(await js('!!document.querySelector(\'[title="Solo ' + stem + '"]\')'))
    assert.equal(
      await js(
        `document.querySelector('[title="Play lane sounds on each note"]').getAttribute('aria-pressed')`,
      ),
      'false',
    )
    await click('[title=Play]')
    let heard = false
    for (let i = 0; i < 120 && !heard; i++) {
      await wait(100)
      heard = page.isCurrentlyAudible()
    }
    await click('[title=Pause]')
    assert.ok(heard, 'Electron did not report audible game audio')
    await checkHero(true)
    console.log(
      'Lux Æterna opened in the editor. Four guitar levels, six stems and audible playback verified.',
    )
  }
  if (process.env.FEEDFORGE_TEST_TAB) {
    dialog.showOpenDialog = async () => ({ filePaths: [process.env.FEEDFORGE_TEST_TAB] })
    try {
      await open()
      if (await js('document.querySelector("[role=dialog]")?.ariaLabel === "Unsaved changes"'))
        await click('[role=dialog] footer .outline')
      for (
        let i = 0;
        i < 150 && !(await js("document.querySelector('[data-level=Easy] small')?.textContent==='365'"));
        i++
      )
        await wait(100)
      await pickLevel('Easy')
      assert.equal(await js("document.querySelector('[data-level=Easy] small').textContent"), '365')
      console.log('Opened the converted Metallica chart on Easy through the desktop file picker.')
    } finally {
      dialog.showOpenDialog = originalPicker
    }
  }
  if (process.env.FEEDFORGE_BATCH_QA_ROOT) {
    const { join } = await import('node:path'),
      root = process.env.FEEDFORGE_BATCH_QA_ROOT
    let choice
    dialog.showOpenDialog = async () => ({ filePaths: [choice] })
    const action = (label) =>
      js(
        'Array.from(document.querySelectorAll(".batch button")).find(b=>b.textContent.trim()===' +
          JSON.stringify(label) +
          ').click()',
      )
    const until = async (expr) => {
      for (let i = 0; i < 180; i++) {
        if (await js(expr)) return
        await wait(100)
      }
      throw Error('Batch check timed out: ' + expr)
    }
    try {
      await click('header .batchButton')
      await js(
        "const s=document.querySelector('#batch-target');s.value='folder';s.dispatchEvent(new Event('change',{bubbles:true}));",
      )
      choice = join(root, 'converted')
      await action('Choose folder')
      await until(
        "!document.querySelector('.batch .outline').disabled && document.querySelector('.batchPath').textContent.includes('converted')",
      )
      choice = join(root, 'source')
      await action('Choose source folder')
      await until(
        "document.querySelectorAll('.batchItem').length===2 && !document.querySelector('.batch footer .primary').disabled",
      )
      await action('Convert 2 songs')
      await until(
        "document.querySelector('.batch [aria-live]')?.textContent.includes('1 converted · 0 skipped · 1 need attention') && !!document.querySelector('.batch footer .primary')",
      )
      await action('Convert 2 songs')
      await until(
        "document.querySelector('.batch [aria-live]')?.textContent.includes('0 converted · 1 skipped · 1 need attention') && !!document.querySelector('.batch footer .primary')",
      )
      await shot('batch')
      await click('[title=Close]')
      console.log(
        'Batch folder, mixed Opus stems, partial failure, duplicate protection and destination verified.',
      )
    } finally {
      dialog.showOpenDialog = originalPicker
    }
  }
}
