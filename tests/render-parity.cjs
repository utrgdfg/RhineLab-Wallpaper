// Compare two offline builds on the same GPU. No desktop, real media or network.
// node tests/render-parity.cjs <baseline directory> <candidate directory> [width height]
const { chromium } = require('playwright-core')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')

function fixedClock() {
  // Record full-size storage requests, without querying or stalling the driver per frame.
  window.targets = {}
  const gl2=WebGL2RenderingContext.prototype
  // The viewer waits for asynchronous shader links before advancing its
  // camera. Synchronous links keep the same pose at the same simulated tick.
  // The regular browser and lifecycle tests keep native parallel compilation.
  const extension=gl2.getExtension
  gl2.getExtension=function(name){
    return name==='KHR_parallel_shader_compile' ? null : extension.call(this,name)
  }
  const store=gl2.texStorage2D, image=gl2.texImage2D, multi=gl2.renderbufferStorageMultisample
  function count(gl,format,w,h,samples) {
    if(w<640||h<360)return
    const name=['RGBA16F','RG16F','R16F','R8','RGBA8','DEPTH_COMPONENT24'].find(k=>gl[k]===format)
    if(!name)return
    const key=Math.trunc(w)+'x'+Math.trunc(h)+' '+name+' x'+samples
    targets[key]=(targets[key]||0)+1
  }
  gl2.texStorage2D=function(target,levels,format,w,h){
    count(this,format,w,h,1)
    return store.apply(this,arguments)
  }
  gl2.texImage2D=function(target,level,format,w,h){
    if(level===0&&arguments.length>=9&&arguments[8]===null)count(this,format,w,h,1)
    return image.apply(this,arguments)
  }
  gl2.renderbufferStorageMultisample=function(target,samples,format,w,h){
    count(this,format,w,h,samples)
    return multi.apply(this,arguments)
  }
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

async function render(browser, dir, viewport, label) {
  const page = await browser.newPage({viewport})
  const errors = [], hashes = {}
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if (m.type()==='error') errors.push(m.text().slice(0,300)) })
  await page.route(/^https?:/,r=>{ errors.push('network'); return r.abort() })
  await page.addInitScript(fixedClock)
  await page.goto(pathToFileURL(path.resolve(dir,'index.html')).href)
  const step = opts => page.evaluate(o=>window.step(o),opts)
  await step({props:{bootsequence:false,autothemebytime:false,dark:false,hdcover:false}})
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
    if(process.env.RHINE_CAPTURE){
      const out=path.join(process.env.RHINE_CAPTURE,label)
      fs.mkdirSync(out,{recursive:true})
      fs.writeFileSync(path.join(out,key+'.png'),Buffer.from(data,'base64'))
    }
  }
  await shot('enter',15)
  await shot('idle',76)
  await shot('beat',12,null,true)
  for (const glass of ['clear','frost','crystal']) {
    await shot('glass-'+glass,16,{glass},true)
  }
  await step({frames:16,props:{glass:'classic'}})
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
  await shot('infinity-settled',90,null,false,true)
  assert.equal(new Set(Object.values(hashes)).size,Object.keys(hashes).length,'repeated frame')
  assert.deepEqual(errors,[])
  console.log(label,await page.evaluate(()=>window.targets))
  await page.close()
  return hashes
}

;(async()=>{
  const [before,after,width=1280,height=720] = process.argv.slice(2)
  assert.ok(before && after && path.resolve(before)!==path.resolve(after),'specify two builds')
  const viewport = {width:Number(width),height:Number(height)}
  // Start both builds with separate browser profiles.
  async function coldRun(dir,label) {
    const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME||
      'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--enable-webgl']})
    try { return await render(browser,dir,viewport,label) }
    finally { await browser.close() }
  }
  const expected = await coldRun(before,'before')
  const actual = await coldRun(after,'after')
  assert.deepEqual(actual,expected)
  console.log('Identical WebGL PNGs',viewport,Object.keys(actual))
})().catch(e=>{console.error(e);process.exitCode=1})
