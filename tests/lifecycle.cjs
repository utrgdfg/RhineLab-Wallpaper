// Exercise the actual bundle offline. Only generated media and page-local input.
const {chromium}=require('playwright-core')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const assert=require('node:assert/strict')

;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--enable-webgl']})
  const failures=[]
  const check=(name,ok)=>{console.log(ok?'PASS':'FAIL',name);if(!ok)failures.push(name)}
  try{
    const p=await browser.newPage({viewport:{width:1120,height:700}})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.route(/^https?:/,r=>{errors.push('unexpected network request');return r.abort()})
    await p.addInitScript(()=>{
      window.channel={}
      for(const name of ['Properties','Status','Playback','Thumbnail','Timeline'])
        window['wallpaperRegisterMedia'+name+'Listener']=fn=>channel[name]=fn
      window.configure=values=>wallpaperPropertyListener.applyUserProperties(
        Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}])))
      const gl=WebGL2RenderingContext.prototype,location=gl.getUniformLocation,send=gl.uniform1f
      const frames=new WeakSet()
      gl.getUniformLocation=function(program,name){
        const loc=location.call(this,program,name)
        if(loc&&name==='frame')frames.add(loc)
        return loc
      }
      gl.uniform1f=function(loc,v){
        if(frames.has(loc))window.shot=v
        return send.call(this,loc,v)
      }
    })
    const personal=process.env.RHINE_LOCAL==='1'
    await p.goto(pathToFileURL(path.resolve('dist/RhineLab-Wallpaper'+(personal?'-local':'')+'/index.html')).href)
    const configure=values=>p.evaluate(v=>configure(v),values)
    const wait=ms=>p.waitForTimeout(ms)
    const title=()=>p.textContent('#title')
    const viewer='.model-viewer:not([hidden])'
    const ready=()=>p.waitForSelector(viewer+' .viewer-loading[hidden]',{state:'attached'})
    await wait(320)
    const awaitingTheme=()=>p.evaluate(()=>{
      const body=getComputedStyle(document.body)
      const surface=getComputedStyle(document.querySelector('#status'))
      return body.backgroundColor==='rgba(0, 0, 0, 0)'&&
        getComputedStyle(document.querySelector('#archive')).visibility==='hidden'&&
        surface.visibility==='visible'&&surface.display!=='none'&&
        !['rgba(0, 0, 0, 0)','rgb(0, 0, 0)'].includes(surface.backgroundColor)
    })
    check('opaque loader before settings, no premature scene',await awaitingTheme())
    await configure({quality:'performance',hdcover:false,dark:false})
    await p.waitForSelector('.opening:not([hidden])')
    check('first light intro uses day colours',await p.evaluate(()=>
      getComputedStyle(document.body).backgroundColor==='rgb(236, 233, 227)'&&
      getComputedStyle(document.querySelector('.opening')).getPropertyValue('--boot-bg-1').trim()==='#ece7e4'))
    await p.reload()
    await configure({quality:'performance'})
    await wait(320)
    check('unrelated properties cannot expose the scene before night settings',await awaitingTheme())
    await configure({quality:'performance',hdcover:false,dark:true})
    await p.waitForSelector('.opening:not([hidden])')
    check('first intro and welcome wipe use the night palette',await p.evaluate(()=>
      document.body.classList.contains('night')&&getComputedStyle(document.querySelector('.welcome-panel')).backgroundColor==='rgb(39, 59, 76)'))
    await configure({bootsequence:false,dark:false,controls:true})
    await p.waitForSelector('#inspect')
    await p.waitForSelector('#status[hidden]',{state:'attached'})
    const width=()=>p.evaluate(()=>document.querySelector('#scene canvas').width)
    await p.evaluate(()=>wallpaperPropertyListener.setPaused(true))
    const held=await width()
    await p.setViewportSize({width:960,height:600})
    await wait(180)
    check('paused resize preserves the previous buffer',held===1120&&await width()===held)
    await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
    await p.waitForFunction(()=>document.querySelector('#scene canvas').width===960)
    check('resume repaints at the new size',await p.isHidden('#status')&&await width()===960)
    await p.setViewportSize({width:1120,height:700})
    await p.evaluate(()=>{channel.Properties({title:'First'});channel.Playback({state:1})})
    await p.waitForFunction(()=>document.querySelector('#title').textContent==='First')
    await p.evaluate(()=>{
      channel.Properties({title:'Streaming'})
      window.events=setInterval(()=>channel.Playback({state:1}),25)
    })
    await wait(450)
    check('continuous callbacks do not starve metadata',await title()==='Streaming')
    await p.evaluate(()=>clearInterval(events))
    await wait(200)
    await p.evaluate(()=>{
      wallpaperPropertyListener.setPaused(true)
      channel.Playback({state:0})
      channel.Properties({title:'Restarted'})
      channel.Playback({state:1})
    })
    await wait(160)
    await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
    await p.waitForFunction(()=>document.querySelector('#title').textContent==='Restarted')
    await p.click('#prev')
    check('stop while paused ends the old history',await title()==='')
    await p.click('#current')
    await configure({hud:false})
    check('hiding text preserves shelf controls',await p.isVisible('#prev')&&await p.isVisible('#inspect')&&!await p.isVisible('#title'))
    await p.click('nav [data-mode=case]')
    await ready()
    check('hiding text preserves viewer controls',await p.isVisible('[data-viewer=explode]'))
    await configure({hud:true})
    await configure({controls:false})
    await p.waitForSelector(viewer,{state:'hidden'})
    check('disabling controls does not trap a manual viewer',!await p.isVisible(viewer))
    await configure({controls:true,mousedrag:true,mode:'infinity'})
    await ready()
    await p.waitForFunction(()=>window.shot>0)
    await p.mouse.move(680,390)
    await p.mouse.down()
    await p.mouse.move(740,350,{steps:4})
    await p.mouse.up()
    const a=await p.evaluate(()=>shot)
    await wait(600)
    check('infinity dolly continues after a gesture',await p.evaluate(()=>shot)>a)
    await p.evaluate(()=>{
      configure({mode:'archive'})
      document.querySelector('.viewer-canvas canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
    })
    await wait(850)
    check('closing viewer cannot reopen on context loss',!await p.isVisible(viewer))
    await configure({mode:'detail'})
    await p.waitForSelector('main.detail')
    await configure({mode:'optics'})
    await ready()
    await p.waitForSelector(viewer+'[data-transition="open"]')
    await p.click('[data-viewer=close]')
    await p.waitForSelector(viewer,{state:'hidden'})
    check('explicit viewer mode does not keep a stale detail page',!await p.isVisible('main.detail'))
    await configure({mode:'archive'})
    await p.waitForSelector('#prev')
    await p.click('nav [data-mode=optics]')
    await ready()
    await p.evaluate(()=>{
      window.old=document.querySelector('#scene canvas')
      old.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
    })
    await p.waitForSelector('#status:not([hidden])')
    check('lost context is covered during reconstruction',await p.isVisible('#status'))
    await p.waitForFunction(()=>document.querySelector('#scene canvas')!==old&&document.querySelector('#status').hidden)
    await wait(1200)
    check('restores the visible study after losing the underlying scene',await p.isVisible(viewer+'[data-study=optics]'))
    await p.evaluate(()=>{
      for(const fn of Object.values(channel))try{fn(null)}catch{window.badEvent=true}
    })
    check('empty host callbacks are safe',!await p.evaluate(()=>window.badEvent))
    // Apply the launch preference before the first scene frame, as the host does.
    await p.addInitScript(()=>{
      Object.defineProperty(window,'wallpaperPropertyListener',{configurable:true,set(listener){
        Object.defineProperty(window,'wallpaperPropertyListener',{configurable:true,value:listener})
        configure({mode:'detail',bootsequence:false,quality:'performance',hdcover:true,controls:true})
      }})
      const observer=new MutationObserver(()=>{
        if(!document.querySelector('#status')?.hidden)return
        window.firstPose=document.querySelector('#scene')?.dataset.inspection
        observer.disconnect()
      })
      observer.observe(document,{subtree:true,attributes:true,attributeFilter:['hidden']})
    })
    const startDetail=async()=>{
      await p.reload()
      await p.waitForSelector('#status[hidden]',{state:'attached'})
      assert.equal(await p.evaluate(()=>window.firstPose),'preview')
      assert.ok(await p.isVisible('#inspect'))
    }
    await startDetail()
    await p.evaluate(()=>wallpaperPropertyListener.setPaused(true))
    await wait(4100)
    await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
    await wait(600)
    check('paused time does not skip the arrival wave',await p.isVisible('#inspect'))
    await p.evaluate(()=>channel.Properties({title:'Arrival'}))
    await p.waitForSelector('main.detail')
    await wait(800)
    check('startup uses the normal extraction shot',await p.locator('.dossier').evaluate(el=>el.style.opacity==='0'))
    await p.waitForFunction(()=>document.querySelector('.dossier').style.opacity==='1')
    check('automatic file uses current media',await p.textContent('#name')==='Arrival')
    await startDetail()
    await configure({mode:'archive'})
    await wait(4400)
    check('changing mode cancels automatic extraction',await p.isVisible('#inspect'))
    await startDetail()
    await p.click('#next')
    await wait(4400)
    check('manual navigation cancels automatic extraction',await p.isVisible('#inspect'))
    assert.deepEqual(errors,[])
    assert.deepEqual(failures,[])
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
