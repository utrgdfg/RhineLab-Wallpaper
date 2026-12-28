const {chromium}=require('playwright-core')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const assert=require('node:assert/strict')
const folder=process.env.RHINE_CAPTURE
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--enable-webgl']})
  try{
    const p=await browser.newPage({viewport:{width:1920,height:1080}})
    const errors=[]
    const requests=[]
    await p.route(/^https?:/,r=>{requests.push(new URL(r.request().url()).hostname);return r.abort()})
    p.on('pageerror',e=>{console.log(e.message,e.stack?.slice(0,420));errors.push(e.message)})
    p.on('console',m=>{if(m.type()==='error'){console.log(m.text().slice(0,480));errors.push(m.text())}})
    p.setDefaultTimeout(16000)
    await p.addInitScript(()=>{
      // A transparent shelf label has three indexed quads. If still submitted,
      // the depth override treats it as solid even when the colour pass is clear.
      const draw=WebGL2RenderingContext.prototype.drawElementsInstanced
      window.shelfDraws=new Set()
      WebGL2RenderingContext.prototype.drawElementsInstanced=function(mode,count,type,offset,n){
        if(n>30&&mode===this.TRIANGLES)window.shelfDraws.add(count)
        return draw.call(this,mode,count,type,offset,n)
      }
      // Reproduce Wallpaper Engine's RAF offset without changing the audio clock.
      const raf=window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame=callback=>raf(stamp=>callback(stamp+1115))
      window.channel={}
      for(const name of ['Audio','MediaPlayback','MediaProperties','MediaThumbnail','MediaTimeline','MediaStatus'])
        window['wallpaperRegister'+name+'Listener']=callback=>channel[name]=callback
      window.configure=(key,value)=>wallpaperPropertyListener.applyUserProperties({[key]:{value}})
    })
    const personal=process.env.RHINE_LOCAL==='1'
    await p.goto(pathToFileURL(path.resolve('dist/RhineLab-Wallpaper'+(personal?'-local':'')+'/index.html')).href)
    const wait=t=>p.waitForTimeout(t)
    const click=s=>p.locator(s).click()
    const capture=async(name,t=900)=>{
      await wait(t)
      if(folder)await p.screenshot({path:path.join(folder,name+'.jpg'),quality:89})
      console.log(name,await p.evaluate(()=>[document.querySelector('#title').innerText,document.querySelector('#serial').textContent,document.querySelector('.model-viewer')?.dataset.study,document.querySelectorAll('canvas').length]))
    }
    await p.waitForSelector('#status[hidden]',{state:'attached'})
    // Regression songs must not be sent to an external catalogue.
    // A layout description can appear alongside settings in a host snapshot.
    await p.evaluate(()=>wallpaperPropertyListener.applyUserProperties({
      repository:{type:'text'},hdcover:{value:false}
    }))
    await p.waitForSelector('.boot-logo',{state:'attached'})
    await capture('logo',5200)
    assert.equal(await p.locator('.boot-logo svg>path').count(),personal?3:5)
    assert.ok((await p.locator('.brand').boundingBox()).x>152)
    assert.equal(await p.locator('#skip').count(),0)
    assert.equal(await p.locator('.tick-rule').count(),0)
    if(personal){
      await p.waitForFunction(()=>Number(document.querySelector('.rhine-startup-stage').dataset.bootFrame)>600)
      await capture('welcome',120)
      await p.waitForSelector('.opening',{state:'hidden'})
    }else{
      await p.evaluate(()=>configure('bootsequence',false))
      await p.waitForSelector('.opening',{state:'hidden'})
      await p.evaluate(()=>configure('bootsequence',true))
    }
    await capture('archive',4600)
    assert.ok(await p.isHidden('#inspect')&&await p.isHidden('#prev')&&await p.isVisible('#clock'))
    const expectedNight=await p.evaluate(()=>{const h=new Date().getHours();return h<7||h>=19})
    assert.ok(await p.evaluate(n=>document.body.matches('.clean.follow:not(.drag)')&&document.body.classList.contains('night')===n,expectedNight))
    assert.equal(await p.evaluate(()=>document.body.style.getPropertyValue('--left')),'8vw')
    // Switch to manual day mode so the amber-insert pixel tracker runs in its expected lighting.
    await p.evaluate(()=>wallpaperPropertyListener.applyUserProperties({autothemebytime:{value:false},dark:{value:false}}))
    await wait(1400)
    await p.evaluate(()=>configure('controls',true))
    for(const sel of ['.wordmark','#prev','#inspect','nav.tools'])
      assert.ok((await p.locator(sel).boundingBox()).x>152,sel)
    await p.mouse.dblclick(80,540)
    await p.mouse.click(632,470)
    await p.mouse.move(500,380)
    await p.mouse.down()
    await p.mouse.move(860,250,{steps:14})
    await p.mouse.up()
    await wait(1800)
    assert.equal(await p.textContent('#serial'),'X-075','canvas gestures must have no effect')
    assert.equal(await p.locator('main.detail').count(),0)
    await click('#next')
    assert.equal(await p.textContent('#serial'),'X-076')
    await p.evaluate(()=>{configure('marginleft',17);configure('marginright',12)})
    assert.ok((await p.locator('#prev').boundingBox()).x>325)
    const nav=await p.locator('nav.tools').boundingBox()
    assert.ok(nav.x+nav.width<1690)
    await p.evaluate(()=>{configure('marginleft',9);configure('marginright',0)})
    await p.evaluate(()=>{configure('mousefollow',true);configure('mousedrag',true)})
    assert.equal(await p.evaluate(()=>document.elementFromPoint(90,540).tagName==='CANVAS'),false)
    assert.equal(await p.evaluate(()=>document.elementFromPoint(500,380).tagName),'CANVAS')
    await p.mouse.dblclick(500,380)
    await p.mouse.move(90,540);await p.mouse.down();await p.mouse.move(180,540,{steps:5});await p.mouse.up()
    assert.equal(await p.textContent('#serial'),'X-076')
    assert.equal(await p.locator('main.detail').count(),0)
    await p.mouse.move(500,380);await p.mouse.down();await p.mouse.move(890,260,{steps:15});await p.mouse.up()
    await wait(1200)
    assert.notEqual(await p.textContent('#serial'),'X-076','optional drag')
    await p.evaluate(()=>{configure('mousefollow',false);configure('mousedrag',false)})
    await p.evaluate(()=>{
      const tile=document.createElement('canvas'),ctx=tile.getContext('2d')
      tile.width=tile.height=160;ctx.fillStyle='#dd5521';ctx.fillRect(0,0,160,160)
      ctx.fillStyle='#131415';ctx.beginPath();ctx.arc(80,80,52,0,Math.PI*2);ctx.fill()
      channel.MediaThumbnail({thumbnail:tile.toDataURL()})
      channel.MediaProperties({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry'})
      channel.MediaPlayback({state:1})
      channel.MediaTimeline({duration:240,position:42})
      wallpaperPropertyListener.applyGeneralProperties({fps:30})
    })
    // Measure the beat against a stationary rack. Idle motion alone shifts
    // the insert several pixels during the one-second settling interval.
    await p.evaluate(()=>configure('idlewave',false))
    await capture('music',2200)
    const rack=await p.evaluate(()=>Array.from(shelfDraws))
    assert.ok(rack.includes(36),'single-volume shelf shell was not rendered')
    assert.ok(!rack.includes(18),'hidden shelf decal entered a render pass')
    assert.equal(await p.textContent('#title'),'Morning Signal')
    // Track the amber insert on the raised file, not the album cover. The
    // generated orange image must never appear on the 3D shelf.
    // Read in the same RAF as drawing because preserveDrawingBuffer is false.
    const insertY=()=>p.evaluate(()=>new Promise((resolve,reject)=>{
      const source=document.querySelector('#scene canvas')
      const tile=document.createElement('canvas')
      tile.width=480;tile.height=270
      const ctx=tile.getContext('2d',{willReadFrequently:true})
      let tries=0
      function sample(){
        ctx.drawImage(source,0,0,480,270)
        const {data}=ctx.getImageData(134,0,12,90)
        let top=Infinity,n=0
        for(let i=0;i<data.length;i+=4){
          const [r,g,b]=[data[i],data[i+1],data[i+2]]
          if(r>120&&r>g*1.65&&r>b*2)return reject(Error('Cover leaked onto the shelf'))
          const x=(i/4)%12
          if(x>=5&&x<=7&&r>135&&r<220&&r-b>30&&g-b>10){
            top=Math.min(top,Math.floor(i/48));n++
          }
        }
        if(n>5)return resolve(top)
        if(++tries>90)return reject(Error('Index insert was not drawn'))
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }))
    assert.ok(!await p.getAttribute('#art','src'))
    await insertY()
    await p.evaluate(()=>{
      const signal=new Float32Array(128)
      for(const start of [0,64]){
        signal.fill(.18,start,start+7)
      }
      window.bed=signal
      window.musicTimer=setInterval(()=>channel.Audio(signal),33)
    })
    // Wave mode modulates the selected file by .72+.28*cos(2.25*t).
    // Compare the hit at the same phase on cold and warm launches. The
    // incoming bed still runs for at least a second, with the real RAF clock.
    await p.evaluate(async()=>{
      const period=2000*Math.PI/2.25
      const earliest=performance.now()+1000
      const crest=Math.ceil((earliest+60)/period)*period
      await new Promise(done=>setTimeout(done,crest-60-performance.now()))
    })
    const sustained=await insertY()
    await p.evaluate(()=>{
      for(const start of [0,64])bed.fill(.86,start,start+7)
      channel.Audio(bed)
    })
    const peak=Math.min(await insertY(),await insertY(),await insertY())
    const lift=sustained-peak
    console.log('1115ms clock skew, kick above continuous bass at 480x270:',lift)
    assert.ok(lift>=3,'a kick must lift the insert above sustained bass')
    await capture('beat',20)
    await wait(800)
    const settled=await insertY()
    console.log('insert positions',{sustained,peak,settled})
    assert.ok(settled>=peak+2,'a sustained bass must settle below the hit')
    await p.evaluate(()=>{configure('idlewave',true);configure('rhythmstrength',180);configure('rhythmrange',18)})
    await capture('near',680)
    await p.evaluate(()=>{configure('rhythmrange',100)})
    await capture('wide',680)
    await p.evaluate(()=>{
      clearInterval(musicTimer);configure('rhythmstrength',100);configure('rhythmrange',76)
      const signal=new Float32Array(128)
      let i=0
      window.musicTimer=setInterval(()=>{
        const bass=.34*Math.exp(-(i%15)/2)
        for(const start of [0,64]){
          signal.fill(bass,start,start+7)
          signal.fill(.04+.02*Math.sin(i*.5),start+7,start+26)
          signal.fill(i%8===0?.065:.005,start+26,start+64)
        }
        channel.Audio(signal)
        i++
      },1000/30)
    })
    await wait(2700)
    await p.evaluate(()=>clearInterval(musicTimer))
    await click('#prev')
    await click('#inspect')
    await capture('scan',1300)
    await p.waitForFunction(()=>document.querySelector('main.profile .dossier')?.style.opacity==='1')
    await capture('dossier',300)
    assert.equal(await p.textContent('#name'),'Morning Signal')
    assert.equal(await p.textContent('#album'),'Telemetry')
    assert.equal(await p.textContent('#phase'),'DECRYPTED　/　播放中')
    assert.deepEqual(await p.evaluate(()=>{
      const s=getComputedStyle(document.querySelector('.section-axis'),'::before')
      return [s.top,s.bottom]
    }),['0px','0px'])
    // Verify profile card tilts smoothly with horizontal mouse position.
    await p.mouse.move(160,540)
    await wait(550)
    const tiltLeft=await p.locator('.dossier').evaluate(el=>el.style.transform)
    await p.mouse.move(1760,540)
    await wait(550)
    const tiltRight=await p.locator('.dossier').evaluate(el=>el.style.transform)
    assert.notEqual(tiltLeft,tiltRight,'detail card must tilt with mouse')
    await p.mouse.move(960,540)
    await wait(300)
    assert.ok(await p.isVisible('#art'))
    assert.equal(await p.locator('#art').evaluate(el=>el.naturalWidth),160)
    assert.ok(Math.abs((await p.locator('#art').boundingBox()).width-(await p.locator('.cover').boundingBox()).width)<1)
    assert.equal(await p.locator('.cover').evaluate(el=>getComputedStyle(el,'::before').content),'none')
    assert.ok(await p.evaluate(()=>document.querySelector('#progress').value>=42/240))
    await p.evaluate(()=>{channel.MediaProperties({title:'夜航',artist:'示例歌手'});channel.MediaPlayback({state:2});channel.MediaThumbnail({thumbnail:'data:image/png;base64,'})})
    await p.waitForFunction(()=>document.querySelector('#phase').textContent==='DECRYPTED　/　已暂停')
    assert.equal(await p.textContent('#name'),'夜航')
    assert.ok(!await p.isVisible('#art'))
    assert.equal(await p.textContent('#times'),'SMTC　/　PAUSED')
    assert.equal(await p.evaluate(()=>document.querySelector('#progress').value),0)
    await capture('without-cover')
    await click('#back')
    await p.waitForSelector('#prev')
    assert.ok(!await p.getAttribute('#art','src'))
    await p.setViewportSize({width:1366,height:768})
    await p.evaluate(()=>{
      for(let i=0;i<28;i++)channel.MediaProperties({title:'Signal '+i,artist:'TEST'})
      channel.Audio(new Float32Array(128).fill(.36))
    })
    await wait(400)
    assert.equal(await p.textContent('#title'),'Signal 27')
    await click('#prev');await wait(400)
    assert.equal(await p.textContent('#title'),'夜航')
    await click('#current')
    await p.evaluate(()=>{wallpaperPropertyListener.setPaused(true);channel.MediaProperties({title:'Paused test'});channel.MediaThumbnail({thumbnail:'data:image/png;base64,'})})
    await wait(300)
    assert.equal(await p.textContent('#title'),'Signal 27')
    await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
    await wait(400)
    assert.equal(await p.textContent('#title'),'Paused test')
    await click('#inspect');await capture('extract',3500)
    await click('#back');await p.waitForSelector('#prev')
    await click('nav [data-mode=case]')
    await p.waitForSelector('.viewer-loading[hidden]',{state:'attached'})
    assert.equal(await p.locator('.viewer-canvas canvas').evaluate(c=>getComputedStyle(c).pointerEvents),'none')
    await p.evaluate(()=>configure('mousedrag',true))
    assert.equal(await p.locator('.viewer-canvas canvas').evaluate(c=>getComputedStyle(c).pointerEvents),'auto')
    await p.evaluate(()=>configure('mousedrag',false))
    await click('[data-viewer=left]');await wait(500);await click('[data-viewer=right]')
    await click('[data-viewer=explode]');await capture('split',1600)
    const parts=await p.locator('.viewer-parts').boundingBox()
    assert.ok(parts.y+parts.height<(await p.locator('.viewer-footer').boundingBox()).y)
    await click('[data-viewer=assemble]')
    await click('[data-viewer=optics]');await capture('optics',2400)
    await click('[data-viewer=infinity]');await capture('loop',6800)
    await p.evaluate(()=>{
      configure('history',false)
      window.currentViewer=document.querySelector('.model-viewer')
      channel.MediaProperties({title:'Viewer test',artist:'Test'})
    })
    await p.waitForFunction(()=>document.querySelector('#viewer-title').textContent==='Viewer test')
    assert.ok(await p.evaluate(()=>document.querySelector('.model-viewer')===currentViewer))
    await p.evaluate(()=>configure('media',false))
    assert.ok((await p.textContent('#viewer-title')).startsWith('ARCHIVE'))
    await p.evaluate(()=>configure('media',true))
    await click('[data-viewer=close]');await wait(1300)
    const wasNight=await p.evaluate(()=>document.body.classList.contains('night'))
    await click('#theme');await capture('dark',2000)
    assert.equal(await p.evaluate(()=>document.body.classList.contains('night')),!wasNight)
    assert.equal(await p.evaluate(()=>document.querySelector('#scene').classList.contains('is-dark')),!wasNight)
    assert.ok(!await p.getAttribute('#art','src'))
    await p.evaluate(()=>{
      const tile=document.createElement('canvas')
      tile.getContext('2d').fillRect(0,0,150,150)
      channel.MediaThumbnail({thumbnail:tile.toDataURL()})
    })
    await click('#inspect')
    await p.waitForFunction(()=>document.querySelector('main.profile .dossier')?.style.opacity==='1')
    assert.ok(await p.isVisible('#art'))
    assert.equal(await p.locator('.cover').evaluate(el=>getComputedStyle(el,'::after').content),'none')
    await click('#back')
    await p.waitForSelector('#prev')
    assert.ok(!await p.getAttribute('#art','src'))
    await click('#intro');await capture('opening',1850)
    await p.evaluate(()=>configure('bootsequence',false))
    await p.waitForSelector('.opening',{state:'hidden'})
    await p.evaluate(()=>configure('bootsequence',true))
    await p.evaluate(()=>{configure('media',false);configure('quality','performance');configure('glass','clear');configure('mode','infinity')})
    await p.waitForSelector('.model-viewer[data-study=infinity]',{state:'visible'})
    const loopCanvas=p.locator('.model-viewer[data-study=infinity] .viewer-canvas canvas')
    await loopCanvas.focus()
    assert.equal(await loopCanvas.evaluate(c=>getComputedStyle(c).outlineStyle),'none')
    await p.evaluate(()=>configure('mode','archive'))
    await wait(1300)
    await p.setViewportSize({width:540,height:860})
    await capture('portrait')
    assert.equal(await p.textContent('#title'),'')
    await click('#inspect');await capture('compact',1700)
    assert.equal(await p.textContent('#name'),'暂无媒体信息')
    const compact=await p.locator('.cover').boundingBox()
    assert.ok(Math.abs(compact.width-compact.height)<1)
    assert.ok(compact.x+compact.width<=(await p.locator('#name').boundingBox()).x)
    assert.ok((await p.locator('.dossier').boundingBox()).height<200)
    await click('#back')
    await p.setViewportSize({width:1280,height:720})
    await p.evaluate(()=>{
      window.beforeLoss=document.querySelector('#scene canvas')
      window.beforeLoss.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
    })
    await p.waitForFunction(()=>document.querySelector('#scene canvas')!==beforeLoss&&document.querySelector('#status').hidden)
    await wait(1300)
    assert.equal(await p.locator('#scene canvas').count(),1)
    assert.equal(await p.locator('.rhine-inspection-marks').count(),1)
    assert.ok(!await p.isVisible('.opening'))
    if(personal){
      // Count scene updates and actual WebGL frames on either side of the former idle cap.
      const samples=await p.evaluate(async()=>{
        const gl=document.querySelector('#scene canvas').getContext('webgl2')
        const clear=gl.clear
        let drew=false,frames=0,ticks=0
        gl.clear=function(...args){drew=true;return clear.apply(this,args)}
        const observer=new MutationObserver(()=>{ticks++;if(drew)frames++;drew=false})
        observer.observe(document.querySelector('#scene'),{attributes:true,attributeFilter:['data-inspection']})
        async function sample(ms){
          ticks=frames=0
          const t=performance.now()
          await new Promise(done=>setTimeout(done,ms))
          const s=(performance.now()-t)/1000
          return [Math.round(ticks/s),Math.round(frames/s)]
        }
        const early=await sample(3000)
        await sample(7400)
        const late=await sample(3500)
        observer.disconnect()
        gl.clear=clear
        return {early,late}
      })
      console.log('idle [updates, draws] per second',samples)
      assert.ok(samples.late[0]>12&&samples.late[1]>0)
    }
    await p.evaluate(()=>{
      wallpaperPropertyListener.applyUserProperties({unknown:null,quality:null})
      configure('controls',false);configure('media',true);configure('hdcover',false)
      channel.MediaProperties({title:'Offline tour',artist:'Example'})
    })
    await p.waitForFunction(()=>document.querySelector('#title').textContent==='Offline tour')
    await p.evaluate(()=>configure('mode','detail'))
    await p.waitForFunction(()=>document.querySelector('main.profile .dossier')?.style.opacity==='1')
    assert.ok(!await p.isVisible('#back'))
    await p.evaluate(()=>{configure('controls',true);configure('tourminutes',1);configure('mode','cinema')})
    await p.waitForSelector('main:not(.detail)')
    await p.waitForSelector('main.detail',{timeout:75000})
    await p.evaluate(()=>configure('mode','archive'))
    await p.waitForSelector('main:not(.detail)')
    // Deliver the initial mode before the GLB finishes loading, as the host
    // does on launch. Neither skipping nor finishing the intro may expose the shelf.
    await p.addInitScript(()=>{
      Object.defineProperty(window,'wallpaperPropertyListener',{configurable:true,set(listener){
        Object.defineProperty(window,'wallpaperPropertyListener',{value:listener,configurable:true})
        listener.applyUserProperties({mode:{value:'infinity'},hdcover:{value:false}})
      }})
      window.leakedShelf=false
      function observe(){
        const intro=document.querySelector('.opening')
        if(intro&&document.querySelector('#status')?.hidden&&
           (intro.hidden||Number(getComputedStyle(intro).opacity)<1)&&
           getComputedStyle(document.querySelector('#archive')).visibility!=='hidden')window.leakedShelf=true
        requestAnimationFrame(observe)
      }
      requestAnimationFrame(observe)
    })
    await p.reload()
    await p.waitForSelector('.opening:not([hidden])')
    if(!personal)await p.evaluate(()=>configure('bootsequence',false))
    await p.waitForSelector('.model-viewer[data-study=infinity]',{timeout:60000})
    await p.waitForSelector('.opening',{state:'hidden'})
    await wait(350)
    assert.equal(await p.evaluate(()=>window.leakedShelf),false)
    assert.equal(await p.locator('#archive').evaluate(el=>getComputedStyle(el).visibility),'hidden')
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    console.log('PASS')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
