// Compare two offline builds on the same GPU. No desktop, real media or network.
// node tests/render-parity.cjs <baseline directory> <candidate directory> [width height]
const { chromium } = require('playwright-core')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')

function fixedClock() {
  let time = 500, id = 0, seed = 461, noise = 11
  const queue = new Map()
  // Extra textures allocate UUIDs. Keep their RNG separate from SSAO sampling.
  Math.random = () => {
    if (/_generateSampleKernel|_generateRandomKernelRotations/.test(new Error().stack))
      return (noise = (Math.imul(1664525,noise)+1013904223) >>> 0) / 4294967296
    return (seed = (Math.imul(1664525,seed)+1013904223) >>> 0) / 4294967296
  }
  window.wallpaperRegisterAudioListener = f => { window.send = f }
  const hostFrame = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = f => {
    // Let the very first paint start the loader before we freeze the scene.
    if (!document.querySelector('#scene canvas')) return hostFrame(f)
    queue.set(++id,f)
    return id
  }
  window.cancelAnimationFrame = k => queue.delete(k)
  performance.now = () => time
  window.step = ({ frames, props, beat, selector, hold }) => {
    if (props) wallpaperPropertyListener.applyUserProperties(
      Object.fromEntries(Object.entries(props).map(([key,value])=>[key,{value}])))
    for (let i=0; i<frames; i++) {
      if (!hold) time += 50
      if (beat) send(Array.from({length:128},(_,j) => j%64<6 ? .75*Math.exp(-.75*(i%6)) : .06))
      const callbacks = Array.from(queue.values())
      queue.clear()
      for (const f of callbacks) f(time)
    }
    if (!selector) return
    // Read before the browser drops the drawing buffer.
    const canvas = document.querySelector(selector)
    const gl = canvas.getContext('webgl2')
    if (gl.isContextLost() || gl.getError()) throw Error('WebGL failure')
    return canvas.toDataURL().split(',')[1]
  }
}

async function render(browser, dir, viewport) {
  const page = await browser.newPage({viewport})
  const errors = [], hashes = {}
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text().slice(0,300)) })
  await page.route(/^https?:/,r=>{ errors.push('network'); return r.abort() })
  await page.addInitScript(fixedClock)
  await page.goto(pathToFileURL(path.resolve(dir,'index.html')).href)
  const step = opts => page.evaluate(o=>window.step(o),opts)
  await step({props:{bootsequence:false,dark:false,hdcover:false}})
  await page.evaluate(()=>wallpaperPropertyListener.applyGeneralProperties({fps:165}))
  await page.waitForFunction(()=>document.querySelector('#scene')?.dataset.renderQuality,null,{polling:50})
  await page.waitForTimeout(650)
  // Pending compilation may span multiple callbacks. Advance the simulated
  // clock once for the first frame, keeping that timestamp until it draws.
  await step({frames:1})
  await page.waitForFunction(()=>{
    if (!document.querySelector('#status').hidden) window.step({frames:1,hold:true})
    return document.querySelector('#status').hidden
  },null,{polling:40,timeout:10000})
  async function shot(key,frames,props,beat=false,viewer=false) {
    const selector = (viewer ? '.model-viewer' : '#scene')+' canvas'
    const data = await step({frames,props,beat,selector})
    assert.ok(data.length>50000,'blank frame: '+key)
    hashes[key] = createHash('sha256').update(data,'base64').digest('hex')
  }
  await shot('enter',15)
  await shot('idle',76)
  await shot('beat',12,null,true)
  await shot('night',26,{dark:true})
  for (const quality of ['original','performance']) {
    await shot('dark-'+quality,8,{quality},true)
    await shot('day-'+quality,26,{dark:false})
    await step({frames:25,props:{dark:true}})
  }
  await shot('detail',52,{quality:'high',dark:false,mode:'detail'})
  for (const mode of ['optics','infinity']) {
    await step({props:{mode}})
    await page.waitForTimeout(800)
    await shot(mode,mode==='optics'?64:80,null,false,true)
  }
  assert.equal(new Set(Object.values(hashes)).size,Object.keys(hashes).length,'repeated frame')
  assert.deepEqual(errors,[])
  await page.close()
  return hashes
}

;(async()=>{
  const [before,after,width=1280,height=720] = process.argv.slice(2)
  assert.ok(before && after && path.resolve(before)!==path.resolve(after),'specify two builds')
  const viewport = {width:Number(width),height:Number(height)}
  // Sharing a warmed browser changes the first asynchronous viewer pose,
  // even with two copies of the same build. Start both from a cold cache.
  async function coldRun(dir) {
    const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME||
      'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--enable-webgl']})
    try { return await render(browser,dir,viewport) }
    finally { await browser.close() }
  }
  const expected = await coldRun(before)
  const actual = await coldRun(after)
  assert.deepEqual(actual,expected)
  console.log('Identical WebGL PNGs',viewport,Object.keys(actual))
})().catch(e=>{console.error(e);process.exitCode=1})
