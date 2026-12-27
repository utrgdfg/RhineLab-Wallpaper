// Opt-in, real-time stress test of a built wallpaper. No host, audio device,
// external media, persistent browser profile or system input is needed.
const {chromium}=require('playwright-core')
const path=require('node:path')
const fs=require('node:fs')
const {pathToFileURL}=require('node:url')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const assert=require('node:assert/strict')

async function memory(cdp){
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
  const ids=processInfo.map(p=>p.id).filter(n=>Number.isSafeInteger(n)&&n>0)
  const gpu=processInfo.find(p=>p.type==='GPU')?.id
  if(process.platform!=='win32'||!ids.length||!Number.isSafeInteger(gpu))return {}
  // Only the isolated browser's processes, never a user's browser or desktop.
  const cmd=`$ErrorActionPreference='Stop'
  $p=Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue
  $result=@{privateMB=[math]::Round(($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB,1)}
  $mem=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -Filter "Name LIKE 'pid[_]${gpu}[_]%'"
  if($mem){$result.vramMB=[math]::Round(($mem|Measure-Object DedicatedUsage -Sum).Sum / 1MB,1);$result.sharedMB=[math]::Round(($mem|Measure-Object SharedUsage -Sum).Sum / 1MB,1)}
  $eng=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE 'pid[_]${gpu}[_]%engtype[_]3D'"
  if($eng){$result.gpu3D=($eng|Measure-Object UtilizationPercentage -Maximum).Maximum}
  $result|ConvertTo-Json -Compress`
  const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:12000})
  return JSON.parse(stdout)
}

async function run(){
  const log=process.env.RHINE_SOAK_LOG
  const duration=Number(process.argv[2])
  assert.ok(log&&Number.isInteger(duration)&&duration>=1&&duration<=240,'Set RHINE_SOAK_LOG and pass 1–240 minutes')
  fs.writeFileSync(log,'',{flag:'wx'})
  const write=entry=>fs.appendFileSync(log,JSON.stringify({time:new Date().toISOString(),...entry})+'\n')
  const root=path.resolve('dist/RhineLab-Wallpaper'+(process.env.RHINE_LOCAL==='1'?'-local':''))
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--enable-webgl']})
  try{
    const p=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'no-preference'})
    const cdp=await browser.newBrowserCDPSession()
    const page=await p.context().newCDPSession(p)
    await page.send('Performance.enable')
    let errors=0
    const problem=type=>{errors++;if(errors<12)write({problem:type})}
    p.on('pageerror',e=>problem(e.message.slice(0,180)))
    p.on('console',m=>{if(m.type()==='error')problem(m.text().slice(0,180))})
    await p.route(/^https?:/,r=>{problem('external request');return r.abort()})
    await p.addInitScript(()=>{
      for(const name of ['Audio','MediaProperties','MediaThumbnail','MediaPlayback'])
        window['wallpaperRegister'+name+'Listener']=f=>window['send'+name]=f
      window.configure=values=>wallpaperPropertyListener.applyUserProperties(Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value}])))
      const gl=WebGL2RenderingContext.prototype
      const resources={}
      for(const kind of ['Buffer','Texture','Framebuffer','Renderbuffer','Program','VertexArray']){
        const live=new WeakSet()
        const make=gl['create'+kind],drop=gl['delete'+kind]
        resources[kind]=0
        gl['create'+kind]=function(...args){
          const item=make.apply(this,args)
          if(item){live.add(item);resources[kind]++}
          return item
        }
        gl['delete'+kind]=function(item){
          if(live.delete(item))resources[kind]--
          return drop.call(this,item)
        }
      }
      let painted=false,last=0,begin=0,lost=0,intervals=[]
      const clear=gl.clear
      gl.clear=function(...args){painted=true;return clear.apply(this,args)}
      document.addEventListener('webglcontextlost',()=>lost++,true)
      const frame=()=>{
        if(painted){
          const now=performance.now()
          if(last)intervals.push(now-last)
          last=now
          painted=false
        }
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      window.sample=()=>{
        const now=performance.now(),span=(now-begin)/1000
        const v=document.querySelector('.model-viewer:not([hidden])')
        const mode=v?.dataset.study||(document.querySelector('main.detail')?'detail':'archive')
        intervals.sort((a,b)=>a-b)
        const entry={mode,span:+span.toFixed(2),draws:intervals.length,fps:+(intervals.length/span).toFixed(2),
          p95ms:Math.round(intervals[Math.floor(intervals.length*.95)]||0),maxms:Math.round(intervals.at(-1)||0),
          stale:Math.round(now-last),lost,resources:{...resources},canvas:document.querySelectorAll('canvas').length,
          leftover:document.querySelectorAll('.passage-rim,.study-plate,#archive.passing').length,
          loaded:!!document.querySelector('#status[hidden]')&&(!v||!!v.querySelector('.viewer-loading[hidden]'))}
        intervals=[];begin=now
        return entry
      }
    })
    await p.goto(pathToFileURL(path.join(root,'index.html')).href)
    await p.evaluate(()=>{
      configure({bootsequence:false,hdcover:false,quality:'original',mode:'archive',infinityrhythm:true,infinitylabels:true})
      wallpaperPropertyListener.applyGeneralProperties({fps:30})
      const bins=Array(128).fill(0)
      let k=0
      setInterval(()=>{
        k++
        bins.fill(0)
        if(k%900<720){
          bins[2]=bins[66]=k%15===0?.85:.06
          bins[12]=bins[76]=.15+.13*Math.sin(k*.16)
          bins[42]=bins[106]=k%6===0?.3:0
        }
        sendAudio(bins)
      },1000/30)
      const c=document.createElement('canvas')
      c.width=c.height=128
      const g=c.getContext('2d')
      window.track=i=>{
        g.fillStyle='hsl('+i*37%360+' 42% 53%)'
        g.fillRect(0,0,128,128)
        sendMediaProperties({title:'Signal '+i,artist:'Demo',albumTitle:'Test'})
        sendMediaThumbnail({thumbnail:i%5?c.toDataURL():''})
      }
      track(0)
    })
    await p.waitForSelector('#status[hidden]',{state:'attached'})
    await p.waitForTimeout(5500)
    const info=await cdp.send('SystemInfo.getInfo')
    write({event:'start',duration,gpu:info.gpu.auxAttributes?.glRenderer,webgl:info.gpu.featureStatus?.webgl})
    const cycle=['archive','detail','archive','optics','detail','optics','archive','infinity','optics','infinity','detail','infinity']
    await p.evaluate(()=>sample())
    const start=performance.now()
    let checkpoint=start
    for(let i=0;i<duration*3;i++){
      const mode=cycle[i%cycle.length]
      const round=Math.floor(i/cycle.length)
      await p.evaluate(({mode,i,round})=>{
        configure({mode,dark:round%2===1,glass:['classic','clear','frost','crystal'][Math.floor(round/2)%4],
          rhythm:['wave','lift','legacy'][round%3],detailnotes:round%2===1})
        setTimeout(()=>track(i*2+1),6000)
        setTimeout(()=>track(i*2+2),13000)
      },{mode,i,round})
      checkpoint=Math.max(checkpoint+20000,performance.now()+16500)
      await p.waitForTimeout(Math.max(0,checkpoint-performance.now()))
      const s=await p.evaluate(()=>sample())
      const {metrics}=await page.send('Performance.getMetrics')
      const metric=name=>metrics.find(m=>m.name===name)?.value
      const extra=i%12===0||i===duration*3-1?await memory(cdp).catch(()=>({memoryUnavailable:true})):{}
      const bad=mode!==s.mode||s.leftover||!s.loaded||s.lost||s.stale>2000||!s.draws||s.canvas>2
      if(bad)problem('unsettled '+mode)
      write({i,expected:mode,...s,heapMB:+(metric('JSHeapUsedSize')/1048576).toFixed(2),nodes:metric('Nodes'),listeners:metric('JSEventListeners'),...extra,errors})
      if(errors>=10||extra.privateMB>5000||extra.vramMB>3500)throw Error('Stopped at resource or error limit')
    }
    const seconds=(performance.now()-start)/1000
    write({event:'end',seconds,errors})
    console.log({seconds,errors})
    assert.equal(errors,0)
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
