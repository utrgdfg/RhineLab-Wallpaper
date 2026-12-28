// Offline regression of the actual bundle. All metadata, art and HTTP replies are synthetic.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--enable-webgl']})
  try{
    const p=await browser.newPage({viewport:{width:1920,height:1080}})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))})
    await p.route(/^https?:/,r=>{errors.push('external request');return r.abort()})
    await p.addInitScript(()=>{
      window.wallpaperRegisterMediaPropertiesListener=f=>window.song=f
      window.wallpaperRegisterMediaThumbnailListener=f=>window.thumb=f
      window.artwork=(n,width=n)=>{
        const c=document.createElement('canvas');c.width=width;c.height=n
        const g=c.getContext('2d');g.translate((width-n)/2,0);g.scale(n/1000,n/1000)
        g.fillStyle='#dde6e8';g.fillRect(0,0,1000,1000)
        g.fillStyle='#132c39';g.beginPath();g.arc(460,678,394,0,Math.PI*2);g.fill()
        g.fillStyle='#dc733f';g.beginPath();g.arc(325,675,228,0,Math.PI*2);g.fill()
        g.fillStyle='#dae5dd';for(let i=0;i<13;i++)g.fillRect(0,800+i*12,1000,4)
        g.fillStyle='#132c39';g.font='64px Arial';g.fillText('D A Y B R E A K',405,136)
        g.font='32px Arial';g.fillText('S I G N A L   /   0 1',410,207)
        return c.toDataURL()
      }
      window.req=[]
      const original=fetch
      window.fetch=async(url,opt)=>{
        if(typeof url!=='string'||!url.startsWith('https://'))return original(url,opt)
        req.push(new URL(url).hostname)
        if(window.unavailable)throw Error('offline')
        if(url.startsWith('https://music.163.com/api/cloudsearch'))return Response.json({code:200,result:{songs:[{name:'Morning Signal',ar:[{name:'Rhine Lab'}],al:{name:'Telemetry',picUrl:'https://p2.music.126.net/abc/123.jpg'}}]}})
        if(url.startsWith('https://p2.music.126.net/'))return original(artwork(1000))
        throw Error('Unexpected query')
      }
    })
    const cdp=await p.context().newCDPSession(p)
    await cdp.send('DOM.enable');await cdp.send('CSS.enable')
    async function font(selector){
      const {root}=await cdp.send('DOM.getDocument')
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector})
      console.log(selector,(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts.map(f=>f.familyName))
    }
    const conf=values=>p.evaluate(v=>wallpaperPropertyListener.applyUserProperties(Object.fromEntries(Object.entries(v).map(([k,value])=>[k,{value}]))),values)
    const wait=t=>p.waitForTimeout(t)
    const box=selector=>p.locator(selector).boundingBox()
    const capture=async(name,clip)=>{
      if(process.env.RHINE_CAPTURE)await p.screenshot({path:path.join(process.env.RHINE_CAPTURE,name+'.png'),clip})
    }
    const local=process.env.RHINE_LOCAL==='1'
    await p.goto(pathToFileURL(path.resolve('dist/RhineLab-Wallpaper'+(local?'-local':'')+'/index.html')).href)
    await conf({bootsequence:false,controls:true,infinitylabels:false,idlewave:false,quality:'original'})
    await p.waitForSelector('#inspect')
    await wait(6100)
    await font('#inspect')
    if(process.argv.includes('--compile')){
      // Force unfinished links only on the viewer's GL context. The shelf
      // must keep drawing and a quick return must cancel polling.
      await conf({hdcover:false,idlewave:true})
      const supported=await p.evaluate(()=>{
        const gl=document.querySelector('#scene canvas').getContext('webgl2')
        const ext=gl.getExtension('KHR_parallel_shader_compile')
        if(!ext)return false
        const proto=WebGL2RenderingContext.prototype
        const query=proto.getProgramParameter,clear=proto.clear
        window.probe={polls:0,frames:0}
        proto.getProgramParameter=function(program,key){
          if(this!==gl&&key===ext.COMPLETION_STATUS_KHR){
            probe.polls++
            return false
          }
          return query.call(this,program,key)
        }
        proto.clear=function(...args){
          if(this===gl)probe.frames++
          return clear.apply(this,args)
        }
        return true
      })
      if(!supported){console.log('SKIP no parallel shader extension');return}
      await wait(800)
      await conf({mode:'optics'})
      await p.waitForFunction(()=>probe.polls>1,null,{timeout:4000})
      const first=await p.evaluate(()=>probe.frames)
      await wait(200)
      assert.ok(await p.evaluate(()=>probe.frames)>first)
      assert.equal(await p.locator('[data-passage="archive-optics"]').evaluate(el=>el.style.opacity),'0')
      await conf({mode:'archive'})
      await p.waitForSelector('.model-viewer',{state:'hidden'})
      const stopped=await p.evaluate(()=>probe.polls)
      await wait(160)
      assert.equal(await p.evaluate(()=>probe.polls),stopped)
      assert.equal(await p.locator('#archive').evaluate(el=>el.inert),false)
      await conf({mode:'infinity'})
      await p.waitForFunction(n=>probe.polls>n,stopped,{timeout:4000})
      await p.waitForSelector('.model-viewer[data-study=infinity][data-transition=open]',{timeout:8000})
      await conf({mode:'archive'})
      await p.waitForSelector('.model-viewer',{state:'hidden'})
      assert.equal(await p.locator('.study-plate,.passage-rim,#archive.passing').count(),0)
      assert.deepEqual(errors,[])
      console.log('PASS live shelf, interrupted shader wait, bounded fallback and cleanup')
      return
    }
    if(process.argv.includes('--displays')){
      await conf({hdcover:false,detailnotes:true,infinitylabels:true})
      await p.evaluate(()=>{
        song({title:'Morning Signal · 夜间广播 / '+ '测试长标题 '.repeat(16),artist:'Rhine Lab / '+ 'Artist '.repeat(15),albumTitle:'Telemetry'})
        thumb({thumbnail:artwork(1000)})
      })
      await wait(600)
      const issues=[]
      const sizes=[[1920,1080],[2560,1440],[3072,1920],[3840,2160],[3440,1440],[3840,1080],[1080,1920],[1280,720]]
      const sample=async (width,height,name)=>{
        await wait(650)
        const result=await p.evaluate(()=>{
          const top=document.querySelector('.model-viewer:not([hidden])')||document.querySelector('#archive')
          const problems=[],buttons=[]
          for(const el of top.querySelectorAll('button')){
            const r=el.getBoundingClientRect()
            const style=getComputedStyle(el)
            if(!r.width||!r.height||style.visibility==='hidden')continue
            const tag=el.id||el.dataset.viewer||el.dataset.mode
            if(r.left < -1||r.right>innerWidth+1||r.top < -1||r.bottom>innerHeight+1)problems.push('outside '+tag)
            if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))problems.push('covered '+tag)
            for(const [key,a] of buttons){
              if(Math.min(r.right,a.right)-Math.max(r.left,a.left)>1&&Math.min(r.bottom,a.bottom)-Math.max(r.top,a.top)>1)
                problems.push('overlap '+tag+' '+key)
            }
            buttons.push([tag,r])
          }
          const canvas=top.querySelector('canvas')
          if(!canvas?.width||!canvas?.height||canvas.getContext('webgl2').isContextLost())problems.push('canvas')
          if(top.matches('main.detail')){
            const pane=top.querySelector('.dossier')
            if(pane.hidden||Number(getComputedStyle(pane).opacity)<.95)problems.push('file hidden after resize')
          }
          return {problems,buttons:buttons.length,render:[canvas.width,canvas.height]}
        })
        console.log(name,width,height,result)
        if(result.problems.length)issues.push({width,height,name,...result})
        if(process.env.RHINE_CAPTURE){
          const {data}=await cdp.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width,height,scale:Math.min(620/width,420/height)}})
          require('node:fs').writeFileSync(path.join(process.env.RHINE_CAPTURE,name+'-'+width+'x'+height+'.png'),Buffer.from(data,'base64'))
        }
      }
      for(const name of ['archive','detail','case','optics','infinity']){
        if(name==='detail')await open()
        if(name==='case')await p.click('#detail [data-mode=case]')
        if(name==='optics'||name==='infinity')await p.click('[data-viewer='+name+']')
        if(['case','optics','infinity'].includes(name))await p.waitForSelector('.model-viewer[data-study='+name+'][data-transition=open]:not([data-passage])')
        if(name==='infinity')await p.waitForSelector('.model-viewer.crossing',{timeout:45000})
        for(const [width,height] of sizes){
          await p.setViewportSize({width,height})
          await sample(width,height,name)
        }
      }
      assert.deepEqual(errors,[])
      assert.deepEqual(issues,[])
      console.log('Display checks passed')
      return
    }
    if(process.argv.includes('--passages')){
      await conf({hdcover:false})
      await p.evaluate(()=>{
        song({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry'})
        thumb({thumbnail:artwork(1000)})
      })
      await wait(600)
      const viewer='.model-viewer:not([hidden])'
      const settle=async mode=>{
        if(mode==='archive'||mode==='detail'){
          await p.waitForSelector(viewer,{state:'hidden'})
          if(mode==='detail')await p.waitForFunction(()=>document.querySelector('main.profile .dossier')?.style.opacity==='1')
          else await p.waitForSelector('#inspect')
        }else{
          await p.waitForSelector(viewer+'[data-transition="open"][data-study="'+mode+'"]:not([data-passage])')
        }
        assert.equal(await p.locator('.study-plate,.passage-rim,#archive.passing').count(),0)
        assert.equal(await p.locator('#archive').evaluate(el=>el.style.transform),'')
        assert.equal(await p.locator('#hud').evaluate(el=>el.style.opacity),'')
        const root=p.locator('.model-viewer')
        if(await root.count())assert.equal(await root.evaluate(el=>el.style.maskImage+el.style.opacity+el.style.clipPath+el.style.backgroundColor+el.querySelector('.viewer-canvas').style.opacity),'')
      }
      // Euler circuit through all directed pairs, including both directions
      // of the in-scene extraction/filing shot.
      let from='archive'
      const routes=new Set()
      for(const mode of ['detail','archive','optics','detail','optics','archive',
                         'infinity','optics','infinity','detail','infinity','archive']){
        if(routes.size===6){await conf({dark:true});await wait(1500)}
        const key=from+'-'+mode
        await conf({mode})
        if(routes.size<2){
          await p.waitForSelector(mode==='detail'?'main.detail':'main.returning')
          await wait(650)
        }else{
          await p.waitForFunction(route=>document.querySelector('.model-viewer')?.dataset.passage===route,key)
          const rim=p.locator('.passage-rim')
          const internal=from==='optics'&&mode==='infinity'
          assert.equal(await p.locator('.study-plate').count(),internal?1:0)
          const clip=()=>p.locator(internal?'.viewer-canvas':'.model-viewer').evaluate(el=>el.style.clipPath)
          if(mode==='infinity'){
            const gate=p.locator(internal?'.viewer-canvas':viewer)
            await p.waitForFunction(selector=>document.querySelector(selector)?.style.opacity==='1',internal?'.viewer-canvas':viewer)
            assert.equal(await rim.count(),0)
            assert.equal(await clip(),'')
            assert.equal(await gate.evaluate(el=>el.style.maskImage),'')
            assert.equal(await p.locator(viewer).evaluate(el=>el.style.backgroundColor),'transparent')
            assert.equal(await p.locator(internal?'.study-plate':'#archive').evaluate(el=>el.style.transform),'')
          }else if(from==='infinity'){
            assert.equal(await rim.count(),0)
            assert.equal(await clip(),'')
            await p.waitForFunction(()=>Number(document.querySelector('.model-viewer').style.opacity)<.85)
            assert.equal(await p.locator('#archive').evaluate(el=>getComputedStyle(el).visibility),'visible')
            assert.equal(await p.locator('#archive').evaluate(el=>el.style.transform),'')
            assert.equal(await p.locator('#hud').evaluate(el=>el.style.opacity),'0')
            assert.equal(await p.locator(viewer).evaluate(el=>el.style.maskImage),'')
          }else{
            assert.ok(key.includes('optics'))
            await p.waitForFunction(()=>{
              const a=Number(document.querySelector('.model-viewer').style.opacity)
              return a>.08&&a<.92
            })
            const mix=()=>p.locator(viewer).evaluate(el=>Number(el.style.opacity))
            assert.equal(await rim.count(),0)
            assert.equal(await clip(),'')
            assert.equal(await p.locator(viewer).evaluate(el=>el.style.maskImage),'')
            assert.equal(await p.locator('#archive').evaluate(el=>el.style.transform),'')
            if(routes.size===2){
              await p.evaluate(()=>wallpaperPropertyListener.setPaused(true))
              const held=await mix()
              await wait(230)
              assert.equal(await mix(),held)
              await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
            }
            const start=await mix()
            await wait(90)
            assert.ok(mode==='optics' ? await mix()>start : await mix()<start)
          }
        }
        await capture(key)
        await settle(mode)
        console.log('PASS',key)
        routes.add(key)
        from=mode
      }
      assert.equal(routes.size,12)
      // Cancel the bank mid-flight, including a pause before the glass covers the rack.
      await conf({mode:'infinity'})
      await p.waitForFunction(()=>{
        const el=document.querySelector('[data-passage="archive-infinity"]')
        return el && el.style.opacity==='1' && Number(document.querySelector('#focus').style.opacity)>0
      })
      await p.evaluate(()=>wallpaperPropertyListener.setPaused(true))
      const held=await p.locator('#focus').evaluate(el=>el.style.opacity)
      await wait(220)
      assert.equal(await p.locator('#focus').evaluate(el=>el.style.opacity),held)
      await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
      await conf({mode:'archive'})
      await settle('archive')
      assert.equal(await p.locator('#focus').evaluate(el=>el.style.opacity),'')
      console.log('PASS infinity entry pause and early return')
      await conf({mode:'optics'})
      await p.waitForSelector('[data-passage="archive-optics"]')
      await wait(230)
      await conf({mode:'archive'})
      await conf({mode:'infinity'})
      await settle('infinity')
      await conf({mode:'optics'})
      await p.waitForSelector('[data-passage="infinity-optics"]')
      await p.waitForFunction(()=>Number(document.querySelector('.model-viewer').style.opacity)<.84)
      assert.equal(await p.locator('.study-plate,.passage-rim').count(),0)
      await conf({mode:'infinity'})
      await conf({mode:'archive'})
      await settle('archive')
      assert.deepEqual(await p.evaluate(()=>req),[])
      assert.deepEqual(errors,[])
      console.log('PASS interruptions, pause and release')
      return
    }
    // Optional full-resolution contact checks for changes to shared materials.
    // Keep the normal regression short and use only local generated media.
    if(process.argv.includes('--audit')){
      assert.ok(process.env.RHINE_CAPTURE,'Set RHINE_CAPTURE to an output directory')
      const props=require('../web/project.json').general.properties
      await conf({hdcover:false})
      await p.evaluate(()=>{
        song({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry'})
        thumb({thumbnail:artwork(1000)})
      })
      await wait(1400)
      const pair=async label=>{
        for(const dark of [false,true]){
          await conf({dark});await wait(1450)
          await capture(label+'-'+(dark?'night':'day'))
        }
      }
      for(const dark of [false,true]){
        await conf({dark});await wait(1500)
        for(const {value:quality} of props.quality.options){
          await conf({quality})
          for(const {value:glass} of props.glass.options){
            await conf({glass});await wait(450)
            await capture([dark?'night':'day',quality,glass].join('-'))
          }
        }
      }
      await conf({quality:'original',glass:'classic',dark:false,idlewave:true})
      await wait(1600)
      for(let i=0;i<6;i++){
        await capture('moving-edge-'+i,{x:580,y:390,width:390,height:305})
        await wait(90)
      }
      await open()
      await pair('sheet')
      await p.click('#detail [data-mode=case]')
      await p.waitForSelector('.viewer-loading[hidden]',{state:'attached'})
      await pair('case')
      for(const mode of ['frosted','explode','assemble','optics','infinity']){
        await p.click('[data-viewer='+mode+']')
        if(mode==='infinity')await p.waitForSelector('.model-viewer.crossing',{timeout:45000})
        else await wait(1400)
        await pair(mode)
      }
      assert.deepEqual(await p.evaluate(()=>req),[])
      assert.deepEqual(errors,[])
      console.log('Audit frames ready for visual review')
      return
    }
    await capture('wall',{x:710,y:448,width:245,height:300})
    await capture('nav',{x:1400,y:70,width:520,height:100})
    await capture('day')
    const markers=async name=>{
      const rail=await box('.ruler')
      const coords=await p.locator('.ruler').evaluate(el=>{
        const points=[getComputedStyle(el,'::before'),getComputedStyle(el.firstElementChild)]
        return points.map(s=>[parseFloat(s.left),parseFloat(s.width),s.boxShadow.replace(/rgba?\([^)]+\)/,'').trim()])
      })
      assert.equal(coords[0][0],0)
      assert.equal(coords[0][2],coords[1][2])
      assert.match(coords[1][2],/^0px -[\d.]+px/)
      assert.ok(coords[1][0]>0&&coords[1][0]+coords[1][1]<=rail.width+.1)
      await capture(name,{x:rail.x-12,y:rail.y-120,width:Math.min(rail.width+12,530),height:146})
    }
    await markers('points')
    await conf({marginright:28});await markers('points-inset')
    await p.setViewportSize({width:540,height:860})
    await markers('points-portrait')
    await p.setViewportSize({width:1920,height:1080})
    await conf({marginright:0})
    await p.evaluate(()=>{
      // A different album label requires matching the actual visible crop.
      song({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry EP'})
      thumb({thumbnail:artwork(100)});window.unavailable=true
    })
    await wait(250)
    async function open(){
      await p.click('#inspect')
      await p.waitForFunction(()=>document.querySelector('main.profile .dossier')?.style.opacity==='1')
      await wait(1100)
    }
    const detail=async(name,size)=>{
      const cover=await box('#art'),info=await box('#name')
      console.log(name,cover.width,await p.evaluate(()=>[art.naturalWidth,req]))
      assert.equal(await p.evaluate(()=>art.naturalWidth),size)
      assert.ok(cover.x+cover.width<info.x,'sleeve covered by title')
      assert.ok(cover.width>=(size===100?350:400))
      assert.ok(await p.evaluate(()=>{
        const badge=document.querySelector('.sheet-hatch')
        const label=document.querySelector('.sheet-heading')
        const panel=document.querySelector('.sheet-info')
        return label.offsetTop+label.offsetHeight<badge.offsetTop&&
          badge.offsetTop+badge.offsetHeight<panel.offsetTop
      }),'archive mark must fit between the artist and album panels')
      await capture(name,{x:700,y:55,width:1220,height:975})
    }
    await open();await detail('low',100)
    const checkNotes=async visible=>{
      assert.equal(await p.locator('.tick-window:visible').count(),visible?2:0)
      assert.equal(await p.locator('.tick-pill:visible').count(),visible?2:0)
      for(const sel of ['.tick-dash','.tick-base'])assert.equal(await p.isVisible(sel),visible)
      const card=await box('.section-badge'),point=await box('.section-axis i')
      const line=await p.locator('.section-axis').evaluate(el=>{
        const s=getComputedStyle(el,'::before')
        return parseFloat(s.left)+parseFloat(s.marginLeft)+parseFloat(s.width)/2
      })
      assert.ok(Math.abs(card.x+card.width/2-line)<.1&&Math.abs(point.x+point.width/2-line)<.1)
    }
    await checkNotes(false)
    await capture('plain-axis',{x:0,y:180,width:710,height:710})
    await conf({marginleft:28})
    await checkNotes(false)
    await conf({marginleft:9})
    await conf({detailnotes:true})
    await checkNotes(true)
    await capture('notes-axis',{x:0,y:180,width:710,height:710})
    const feeds=()=>p.locator('.tick-window').evaluateAll(windows=>windows.map(el=>{
      const [a,b]=el.children
      return {y:a.getBoundingClientRect().top,gap:b.getBoundingClientRect().top-a.getBoundingClientRect().bottom,
        fits:a.scrollWidth<=el.clientWidth}
    }))
    const before=await feeds()
    assert.equal(before.length,2)
    assert.ok(before.every(f=>f.fits&&Math.abs(f.gap)<.1))
    if(!await p.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)){
      await wait(600)
      const after=await feeds()
      assert.ok(before[0].y-after[0].y>before[1].y-after[1].y && after[1].y<before[1].y)
      await p.evaluate(()=>wallpaperPropertyListener.setPaused(true))
      await wait(150)
      const held=await feeds()
      await wait(250)
      assert.deepEqual(await feeds(),held)
      await p.evaluate(()=>wallpaperPropertyListener.setPaused(false))
    }
    await conf({hud:false})
    assert.equal(await p.isVisible('.axis-ticks'),false)
    await conf({hud:true})
    await checkNotes(true)
    await conf({detailnotes:false})
    await checkNotes(false)
    await p.click('#back');await p.waitForSelector('#inspect')
    await p.evaluate(()=>{window.unavailable=false;thumb({thumbnail:artwork(160,1200)})})
    await wait(180)
    await open();await detail('hd',1000)
    assert.deepEqual(await p.evaluate(()=>req),['music.163.com','music.163.com','p2.music.126.net'])
    await p.click('#detail [data-mode=case]')
    await p.waitForSelector('.viewer-loading[hidden]',{state:'attached'});await wait(1400)
    await font('.viewer-back span');await font('[data-viewer=explode]')
    await capture('ctrl',{x:0,y:875,width:1920,height:205})
    await capture('menu',{x:160,y:30,width:330,height:355})
    await capture('case')
    await p.evaluate(()=>song({title:'Hidden',artist:'Test'}))
    await wait(300)
    assert.equal(await p.evaluate(()=>req.length),3)
    await p.evaluate(()=>{song({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry'});thumb({thumbnail:artwork(100)})})
    await wait(300)
    assert.equal(await p.evaluate(()=>req.length),3)
    const overlap=(a,b)=>a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height
    for(const [width,height,left,right] of [[1920,1080,9,0],[1920,1080,0,28],[1440,900,28,28],[1120,700,9,0],[1120,700,28,0],[540,860,9,0],[540,860,28,28],[390,844,28,28]]){
      await p.setViewportSize({width,height})
      await conf({marginleft:left,marginright:right})
      const [a,b,l,r]=await Promise.all(['[data-viewer=explode]','[data-viewer=assemble]','.viewer-help','.viewer-reset'].map(box))
      console.log(width,left,right,a.x,a.width,b.width,l.x,l.width,r.x,r.width)
      assert.ok(Math.abs(b.x-width/2)<1&&Math.abs(a.width-b.width)<1)
      assert.ok(!overlap(a,l)&&!overlap(b,r)&&!overlap(l,r))
      assert.ok(l.x>=width*(left+2)/100-.02&&r.x+r.width<=width*(98-right)/100+.02)
      if(width===540&&left===28)await capture('compact-controls')
    }
    await p.setViewportSize({width:1920,height:1080})
    await conf({dark:true,marginleft:9,marginright:0})
    await wait(1500)
    await capture('nightcase')
    await p.click('[data-viewer=close]');await wait(2400)
    await p.waitForFunction(()=>art.naturalWidth===1000)
    assert.equal(await p.evaluate(()=>req.length),5)
    await capture('nighthd')
    await p.evaluate(()=>{window.unavailable=true;song({title:'Test'.repeat(48),artist:'Artist'.repeat(30),albumTitle:'New album'})})
    await p.waitForFunction(()=>document.querySelector('.section-badge').getBoundingClientRect().x<innerWidth*.12)
    assert.equal(await p.textContent('#name'),'Morning Signal')
    await p.waitForFunction(()=>document.querySelector('.section-badge').getBoundingClientRect().x>innerWidth*.65)
    assert.ok((await box('.dossier')).x>p.viewportSize().width)
    await p.waitForSelector('#art',{state:'hidden'})
    await p.waitForFunction(()=>req.length===6)
    assert.ok(await p.locator('#name').evaluate(e=>e.scrollWidth>e.clientWidth&&getComputedStyle(e).textOverflow==='ellipsis'))
    await wait(1300)
    await p.evaluate(()=>{window.unavailable=false;song({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry'})})
    await p.waitForFunction(()=>art.naturalWidth===1000)
    await wait(1250)
    await checkNotes(false)
    assert.equal(await p.evaluate(()=>req.length),8)
    await conf({hdcover:false})
    assert.equal(await p.isVisible('#art'),false)
    await p.click('#back');await p.waitForSelector('#inspect');await wait(2300)
    await conf({hdcover:true})
    await wait(300)
    assert.equal(await p.evaluate(()=>req.length),8)
    await conf({mode:'detail'})
    await p.waitForFunction(()=>art.naturalWidth===1000)
    assert.equal(await p.evaluate(()=>req.length),10)
    await p.waitForFunction(()=>document.querySelector('.dossier').style.opacity==='1')
    // Different album alias. Before a thumbnail arrives the search cannot
    // safely identify the edition. The late thumbnail must re-arm matching.
    await p.evaluate(()=>{
      song({title:'Morning Signal',artist:'Rhine Lab',albumTitle:'Telemetry EP'})
      thumb({thumbnail:''})
    })
    await p.waitForFunction(()=>req.length===12&&art.hidden)
    await wait(250)
    await p.evaluate(()=>thumb({thumbnail:artwork(100)}))
    await p.waitForFunction(()=>!art.hidden&&art.naturalWidth===1000)
    await wait(1800)
    await capture('late-sleeve')
    await p.evaluate(()=>thumb({thumbnail:artwork(100)}))
    await wait(300)
    assert.equal(await p.evaluate(()=>req.length),14)
    await conf({mode:'archive'})
    await wait(2300)
    await capture('night')
    await conf({mode:'infinity',quality:'performance',dark:false})
    await p.waitForSelector('.model-viewer.crossing',{timeout:45000})
    assert.equal(await p.locator('.loop-labels').count(),0)
    await conf({infinitylabels:true})
    await p.waitForSelector('.loop-labels circle')
    await wait(420);await capture('line')
    const checkLabel=async(index,description)=>{
      await p.waitForFunction(([i,text])=>document.querySelectorAll('.loop-labels .section-description')[i]?.textContent===text,[index,description])
      const detail=p.locator('.loop-labels .section-description').nth(index)
      assert.ok(await detail.evaluate(el=>el.getComputedTextLength()<=262 && el.getBoundingClientRect().right<=innerWidth))
    }
    await checkLabel(1,'Mechanical design & R&D')
    await checkLabel(0,'Public affairs & outreach')
    await capture('labels')
    assert.equal(await p.locator('.loop-labels > g:visible').count(),2)
    await conf({dark:true})
    await wait(650);await capture('labelsdark')
    await p.setViewportSize({width:540,height:860})
    await wait(200);await capture('labelscompact')
    await checkLabel(0,'Public affairs & outreach')
    await checkLabel(1,'Mechanical design & R&D')
    await p.waitForSelector('.loop-labels > g:visible',{state:'hidden',timeout:20000})
    await p.setViewportSize({width:1920,height:1080})
    await checkLabel(2,'Security operations')
    await capture('labelsone')
    // The anchor projects a sleeve's center. Spin alone cannot move it.
    const anchor=()=>p.locator('.loop-labels circle').nth(2).evaluate(el=>{
      const m=el.getScreenCTM()
      return [m.e,m.f]
    })
    const delta=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
    const neutral=await anchor()
    await p.mouse.move(1750,200);await wait(220)
    assert.ok(delta(neutral,await anchor())<.1,'loop follow must default to off')
    await conf({infinityfollow:true,corefollow:false})
    await p.mouse.move(200,870);await wait(550)
    const left=await anchor()
    await capture('tilt-left')
    await p.mouse.move(1750,200);await wait(650)
    const right=await anchor()
    await capture('tilt-right')
    console.log('loop anchor',neutral,left,right)
    assert.ok(delta(left,right)>1,'loop must follow without mouse drag or core follow')
    await conf({infinityfollow:false})
    await wait(1000)
    assert.ok(delta(neutral,await anchor())<.5,'loop must return to the same focus')
    await checkLabel(3,'Personnel management')
    await conf({infinitylabels:false})
    await p.waitForSelector('.loop-labels',{state:'hidden'})
    await conf({mode:'case'})
    assert.equal(await p.locator('.loop-labels:visible').count(),0)
    assert.deepEqual(errors,[])
    console.log('Visual regression passed')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
