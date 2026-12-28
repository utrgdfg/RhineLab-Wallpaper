import './viewer.css'
import './startup/opening.css'
import './inspection-overlay.css'
import './wallpaper.css'
import {InspectionOverlay} from './inspection-overlay'
import {profileChange,profileFrame} from './scene/profile'
import {HAS_OFFICIAL_FAN_MARK,renderLabelMarkDataUrl} from './scene/brand'
import project from '../web/project.json'
import {ArchiveScene} from './scene/scene'
import {ArchiveCatalog} from './scene/data'
import {clearCoverCache} from './scene/spines'
import {ModelViewer} from './scene/model-viewer'
import {SpectrumEnvelope,ShelfSpectrum} from './scene/archive-play-motion'
import {qualityPresets} from './scene/render-quality'
import {wrap} from './scene/archive-loop'
import {BootSequence,BOOT_DURATION} from './startup/boot'
import {openingMarkup} from './startup/markup'
import {welcomeOpacity} from './startup/arrival.mjs'
import {createMedia,createShelf,origin,serial,rows} from './media.mjs'
import {sheetArtwork} from './cover.mjs'
import {createTour} from './tour.mjs'
import {createThemeSweep} from './theme-transition.ts'
import {createThemeSchedule} from './theme-schedule.mjs'

const $=s=>document.querySelector(s)
const host=$('#scene'), app=$('#archive'), status=$('#status'), opening=$('.opening')
const themeSweep=createThemeSweep(document.body)
// Only tint the pre-loader. The host remains the sole source of scene settings.
const tintKey='rhineLabWallpaper:loader:'+location.pathname
try{
  const tint=localStorage.getItem(tintKey)
  if(tint==='night'||tint==='day')status.dataset.tint=tint
}catch{} // Storage can be unavailable in a file:// web view.
const stage=$('.rhine-startup-stage')
const mark={preset:HAS_OFFICIAL_FAN_MARK?'original':'default'}
const scan=new InspectionOverlay({
  host,marks:$('.rhine-inspection-marks'),lines:$('.rhine-inspection-lines'),
  corners:$('.rhine-inspection-marks g'),point:$('.rhine-inspection-point'),
  label:$('.rhine-inspection-text'),labelValue:$('.rhine-inspection-text strong')
})
const sheet=$('.dossier'),axis=$('.section-axis'),art=$('#art'),actions=$('#detail')
// The first transformed CSS gradients stall the dossier entrance on ANGLE.
// Rasterize the static paper finishes once, independently of the album art.
function preparePaper(){
  const tile=document.createElement('canvas')
  const ctx=tile.getContext('2d',{willReadFrequently:true})
  if(!ctx)return
  function tint(name,angle,stops,width=64){
    tile.width=width
    tile.height=64
    const a=angle*Math.PI/180,x=Math.sin(a),y=-Math.cos(a)
    const r=(width*Math.abs(x)+64*Math.abs(y))/2
    const paint=ctx.createLinearGradient(width/2-r*x,32-r*y,width/2+r*x,32+r*y)
    for(const [offset,color] of stops)paint.addColorStop(offset,color)
    ctx.fillStyle=paint
    ctx.fillRect(0,0,width,64)
    app.style.setProperty('--'+name,'url('+tile.toDataURL()+')')
  }
  tint('badge-day',151,[[0,'#222e29'],[.42,'#08100f'],[.78,'#1c2522'],[1,'#080e0e']],89)
  tint('badge-night',142,[[0,'#253c4e'],[.65,'#0f1b28'],[1,'#192938']],89)
  tint('paper-day',125,[[0,'#8c9993'],[.52,'#c8c8be'],[1,'#847b6c']])
  tint('paper-night',136,[[0,'#395263'],[.56,'#192e40'],[1,'#111a25']])
  tint('kicker-day',90,[[0,'#ffffffb8'],[1,'#ffffff0f']])
  tint('kicker-night',90,[[0,'#bed7e829'],[1,'#bed7e800']])
}
preparePaper()
// Two identical runs keep the small archive notes continuous at the loop seam.
for(const roll of axis.querySelectorAll('.tick-roll'))roll.after(roll.cloneNode(true))
const artwork=sheetArtwork(art)
const specs=project.general.properties
const prefs=Object.fromEntries(Object.entries(specs).map(([k,v])=>[k,v.value]))
const themeSchedule=createThemeSchedule()
let activeDark=themeSchedule.resolve(prefs,new Date())
// Start the fallback clock alongside the model, not after all GL work.
let acceptTheme
const firstTheme=new Promise(resolve=>{acceptTheme=resolve})
const themeTimeout=(window.wallpaperRegisterAudioListener||window.wallpaperRegisterMediaPropertiesListener)
  ? setTimeout(acceptTheme,1500) : 0
const shelf=createShelf(), catalog=new ArchiveCatalog(shelf.columns), media=createMedia()
const envelope=new SpectrumEnvelope()
const shelfSpectrum=new ShelfSpectrum()
let scene,viewer,ready=false,paused=false,frame=0,interval=0,last=0,previous=0,activeTime=0
let selected=origin,current=origin,detail=false,now=null,boot,bootStart=0,waving=false
let detailAfterArrival=false
let afterClose=null
let exchange=null
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
const tour=createTour()
let lastClock='',retry=0,retries=0,lastLoss=-Infinity,restoreView=null
let sessionEnded=false
let pending=false,mediaTimer=0,disposed=false,lastProgress=-1,audioPending=false
let resizePending=false
const seconds=()=>performance.now()/1000
const stopped=()=>paused||document.hidden||disposed
const selectedTrack=()=>shelf.tracks[selected]
const displayName=()=>selectedTrack().title||'ARCHIVE　/　X-'+serial(selected)

function paint(){
  const t=selectedTrack(),live=now&&selected===current
  $('#state').textContent=live?(now.playing?'NOW PLAYING':'PAUSED'):t.title?'RECENT ARCHIVE':'INTERNAL DATABASE'
  $('#title').textContent=t.title
  $('#artist').textContent=[t.artist,t.album].filter(Boolean).join('　/　')
  $('#number').textContent=serial(selected)
  $('#serial').textContent='X-'+serial(selected)
  $('#current').hidden=!now||!!live
  if(detail)paintSheet()
}
const timecode=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
function progress(song){
  const hasTime=Boolean(song?.duration)
  $('.timeline').hidden=!song
  $('.timeline').classList.toggle('live',!hasTime&&Boolean(song?.playing))
  if(!song)return
  if(hasTime){
    $('#timeline-label').textContent='TIMELINE　/　播放进度'
    $('#times').textContent=timecode(song.progress)+'　/　'+timecode(song.duration)
    $('#progress').value=Math.min(1,Math.max(0,song.progress/song.duration))
  }else{
    $('#timeline-label').textContent='SIGNAL　/　媒体通道'
    $('#times').textContent=song.playing?'SMTC　/　ACTIVE':'SMTC　/　PAUSED'
    $('#progress').value=song.playing?1:0
  }
}
function paintSheet(){
  if(exchange&&!exchange.pose.incoming)return
  const code='X-'+serial(selected)
  $('#section-code').textContent='X'+serial(selected)
  $('#plate-id').textContent=code
  $('#sheet-code').textContent='RL-OS // '+code
  $('#phase').textContent=now?(now.playing?'DECRYPTED　/　播放中':'DECRYPTED　/　已暂停'):'NO MEDIA'
  $('#name').textContent=now?.title||'暂无媒体信息'
  $('#by').textContent=now?.artist||'RHINE LAB'
  $('.album').hidden=!now
  $('#album').textContent=now?.album||now?.title||''
  $('#origin').textContent=now?(now.duration?'SYSTEM MEDIA　/　'+timecode(now.duration):'SYSTEM MEDIA　/　SMTC'):''
  $('#viz-tag').textContent=now?.playing?'VISUALIZED':'STANDBY'
  artwork.show(now,prefs.hdcover&&prefs.media&&!viewer?.isOpen&&!stopped())
  progress(now)
}
function endChange(){
  if(!exchange)return
  exchange=null
  scene.profileSlide=0
  axis.style.removeProperty('--slide')
  sheet.style.removeProperty('visibility')
}
function advanceChange(){
  if(!exchange)return
  const {start,pane,badge,index,pose}=exchange
  const next=profileChange(activeTime-start,Math.max(14,prefs.marginleft+2)/100,pane,badge,index)
  if(next.done||reducedMotion.matches||!profileFrame(innerWidth,innerHeight).enabled){
    endChange()
    paintSheet()
    return
  }
  exchange.pose=next
  scene.profileSlide=next.pane
  axis.style.setProperty('--slide',next.badge*100+'vw')
  if(next.incoming&&!pose.incoming)paintSheet()
}
function clearSheet(){
  endChange()
  sheet.hidden=axis.hidden=true
  sheet.classList.remove('ready')
  actions.classList.remove('docked')
  actions.style.removeProperty('transform')
  app.classList.remove('profile','returning')
  scan.clear()
  artwork.release()
  for(const id of ['plate-id','phase','name','by','album','origin','times'])$('#'+id).textContent=''
}
function renderSheet(t){
  const projected=scene.profileActive||scene.profileReturning
  if(!detail&&!projected){
    if(!sheet.hidden||art.hasAttribute('src'))clearSheet()
    return
  }
  sheet.hidden=false
  app.classList.toggle('profile',projected)
  app.classList.toggle('returning',!detail)
  axis.hidden=!projected
  const cue=scene.profileCue
  const blank=exchange?.pose.incoming&&activeTime-exchange.start<.8
  sheet.style.visibility=blank?'hidden':''
  sheet.classList.toggle('ready',detail&&projected&&cue.readout>.02&&!blank)
  const docked=detail&&projected&&cue.readout>.95
  actions.classList.toggle('docked',docked)
  sheet.style.opacity=String(projected?cue.readout:scene.detailVisibility)
  if(projected){
    if(cue.readout>0)sheet.style.transform=scene.profileTransform
    axis.style.opacity=String(cue.axis)
    axis.style.setProperty('--travel',1-cue.badge)
    axis.style.setProperty('--index',exchange?.pose.index??cue.index)
  }else sheet.style.removeProperty('transform')
  if(docked)actions.style.transform=sheet.style.transform
  else actions.style.removeProperty('transform')
  if(detail){
    if(cue.readout<1||!projected)scan.render(scene.decryptionFrame,(x,y)=>scene.projectCard(x,y),true)
    else if($('.rhine-inspection-marks').dataset.enabled==='true')scan.clear()
    if(!exchange&&prefs.media&&now&&t-lastProgress>=.5){progress(media.read(t));lastProgress=t}
  }
}
function select(index,nav){
  detailAfterArrival=false
  selected=index
  scene.select(index,nav)
  paint()
}
function navigate(axis,direction){
  const lane=Math.floor(selected/rows),row=selected%rows
  select(axis==='row'?lane*rows+wrap(row+direction,rows):wrap(lane+direction,shelf.columns.length)*rows+row,{axis,direction})
}
function syncMedia(timelineOnly=false){
  if(!ready||stopped()){pending=true;return}
  pending=false
  // A stop can be followed by a restart within one batch, or while paused.
  // Flush the old history before applying the newest host snapshot.
  const cleared=sessionEnded&&shelf.sync(null,false).redraw
  sessionEnded=false
  const update=shelf.sync(prefs.media?media.read(seconds()):null,prefs.history)
  if(cleared)update.redraw=true
  current=update.cursor
  if(update.changed&&detail){
    if(now&&update.now&&scene.profileActive&&scene.profileCue.readout>.999&&!viewer?.isOpen&&!reducedMotion.matches){
      artwork.cancel()
      // Coalesce rapid skips while the old sleeve is still travelling out.
      if(!exchange||exchange.pose.incoming){
        const pose=exchange?.pose??{pane:0,badge:0,index:1,incoming:false}
        exchange={start:activeTime,pane:pose.pane,badge:pose.badge,index:pose.index,pose:{...pose,incoming:false}}
      }
    }else endChange()
  }
  now=update.now
  if(update.redraw)scene.setCollections(shelf.columns)
  if(update.changed&&now)selected=current
  if(update.redraw)scene.select(selected)
  scene.setNowPlaying(now?{...now,coverUrl:''}:{title:'',id:'',listId:'',artist:'',album:'',duration:0,progress:0,playing:false,coverUrl:''})
  if(boot&&!timelineOnly)boot.setMedia(now?{title:now.title,artist:now.artist,coverUrl:now.coverUrl}:undefined)
  if(cleared||update.redraw&&(!now||!prefs.history))clearCoverCache()
  if(update.redraw&&viewer?.canReopen)viewer.setFile('X-'+serial(selected),displayName())
  if(!timelineOnly||update.redraw||update.changed)paint()
  else if(detail&&!exchange)progress(now)
}
function receive(kind,event){
  if(disposed||!event||typeof event!=='object')return
  if(media.receive(kind,event,seconds())){
    sessionEnded=true
    artwork.cancel()
  }
  if(kind==='Timeline'){
    if(!mediaTimer&&prefs.media)syncMedia(true)
    return
  }
  // Bound latency even if playback notifications never stop coming.
  if(!mediaTimer)mediaTimer=setTimeout(()=>{mediaTimer=0;syncMedia()},85)
}
function inspect(value){
  if(!ready)return
  detailAfterArrival=false
  if(value){
    clearTimeout(mediaTimer);mediaTimer=0
    syncMedia()
    if(now&&selected!==current)select(current)
    paintSheet()
  }else{endChange();artwork.cancel();scan.clear()}
  detail=value
  // Keep the shelf controls hidden between the click and the first return
  // frame. clearSheet releases the artwork when the case is back in the rack.
  app.classList.toggle('returning',!detail&&!sheet.hidden)
  app.classList.toggle('detail',detail)
  scene.setMode(value?'detail':'archive')
  if(value&&!profileFrame(innerWidth,innerHeight).enabled)scene.finishDecryption()
}
function show(mode,direct=false,keepDetail=false){
  if(!ready)return
  afterClose=null
  detailAfterArrival=false
  // The host may send the initial mode just after the shelf starts moving.
  if(mode==='detail'&&!direct&&!detail&&!viewer?.isOpen&&scene.arrivalActive){
    detailAfterArrival=true
    return
  }
  if(mode==='archive'||mode==='detail'){
    app.style.visibility=''
    const covered=viewer?.canReopen&&viewer.root.dataset.transition==='open'
    if(viewer?.isOpen)viewer.close(mode)
    inspect(mode==='detail')
    if(covered){
      if(mode==='detail')scene.resumeProfile()
      else if(scene.profileReturning)scene.snapToArchive()
    }
    if(direct&&mode==='detail')scene.finishDecryption()
    return
  }
  artwork.cancel()
  endChange()
  if(viewer?.isOpen&&!viewer.canReopen&&!viewer.needsReplacement){
    afterClose={mode,keepDetail}
    return
  }
  if(viewer?.needsReplacement){viewer.dispose();viewer=null}
  if(direct)app.style.visibility='hidden'
  if(!viewer){
    viewer=new ModelViewer(document.body,()=>{
      app.style.visibility=''
      if(detail)paintSheet()
      scene.invalidate()
    })
  }
  // Allow the outgoing cover, type and plate to travel together until the
  // study fills the screen. A manual inspection still returns to its file.
  viewer.onCovered=()=>{
    if(detail&&!keepDetail){
      inspect(false)
      scene.snapToArchive()
      clearSheet()
    }
  }
  if(!viewer.isOpen){
    viewer.setTheme(+activeDark,true)
    viewer.setMouseDrag(prefs.mousedrag)
    viewer.setCoreFollow(prefs.corefollow)
    viewer.setInfinityFollow(prefs.infinityfollow)
    viewer.setQuality(qualityPresets[prefs.quality])
    const owner=scene
    viewer.open('X-'+serial(selected),displayName(),()=>owner.createAssemblyModel(),reducedMotion.matches,
      direct?undefined:detail?'detail':'archive')
  }else if(viewer.root.dataset.transition==='open')viewer.onCovered()
  viewer.showStudy(mode)
}
function resize(){
  if(detail)artwork.resize()
  const scale=Math.min(innerWidth/1920,innerHeight/1080)||1
  stage.style.transform='translate(-50%,-50%) scale('+scale+')'
  for(const side of ['left','right']){
    const space=prefs['margin'+side]
    document.body.style.setProperty('--'+side,(space+2)+'vw')
    stage.style.setProperty('--boot-'+side,Math.max(60,960+(space/100-.48)*innerWidth/scale)+'px')
  }
  if(!ready)return
  if(stopped()){resizePending=true;return}
  resizePending=false
  scene.resize()
  if(viewer?.isOpen)viewer.resize()
}
function intro(){
  if(!ready||viewer?.isOpen)return
  inspect(false)
  host.inert=true
  stage.innerHTML=openingMarkup
  opening.hidden=false
  opening.style.opacity='1'
  boot=new BootSequence(stage,mark)
  boot.setMedia(now?{title:now.title,artist:now.artist,coverUrl:now.coverUrl}:undefined)
  bootStart=activeTime
  waving=false
  resize()
  boot.update(0)
}
function enterDestination(){
  if(restoreView){
    const {base,study}=restoreView
    restoreView=null
    show(base,true)
    if(study)show(study,true,true)
    waving=true
    return
  }
  const mode=prefs.mode==='cinema'?'archive':prefs.mode
  if(mode==='archive'||mode==='detail'){
    show('archive')
    scene.startArrivalWave()
    detailAfterArrival=mode==='detail'
  }else show(mode,true)
  waving=true
}
function finishIntro(){
  if(!waving)enterDestination()
  boot?.reset()
  boot=null
  stage.replaceChildren()
  opening.hidden=true
  host.inert=false
  tour.schedule(activeTime,prefs,true)
}
function applyDark(nextDark,{instant=false,persist=false}={}){
  const changed=nextDark!==activeDark
  activeDark=nextDark
  document.body.classList.toggle('night',activeDark)
  host.classList.toggle('is-dark',activeDark)
  $('#theme').textContent=activeDark?'亮色':'暗色'
  if(persist||changed){
    const tint=activeDark?'night':'day'
    if(status.dataset.tint!==tint){
      status.dataset.tint=tint
      try{localStorage.setItem(tintKey,tint)}catch{}
    }
  }
  if(!ready)return
  scene.setTheme(activeDark,instant)
  viewer?.setTheme(+activeDark,instant)
  if(changed&&!instant){
    themeSweep.trigger(activeDark,viewer?.activeStudy==='infinity'?0.62:0.94,false)
  }else if(instant){
    themeSweep.clear()
  }
  scene.invalidate()
}
function configure(changes,init=false){
  if(!changes||typeof changes!=='object')return
  const previousMode=prefs.mode
  for(const [key,property] of Object.entries(changes)){
    const spec=Object.hasOwn(specs,key)&&specs[key]
    if(!spec||!property||spec.type==='text')continue
    const {value}=property
    if(spec.type==='slider'){
      if(Number.isFinite(value))prefs[key]=Math.min(spec.max,Math.max(spec.min,value))
    }else if(spec.type==='bool'?typeof value==='boolean':spec.options.some(o=>o.value===value))prefs[key]=value
  }
  const scheduleChanged=Boolean(changes.autothemebytime||changes.daystart||changes.nightstart)
  const darkPropChanged=typeof changes.dark?.value==='boolean'
  if(scheduleChanged){
    themeSchedule.clearOverride()
  }else if(darkPropChanged&&prefs.autothemebytime){
    themeSchedule.setManualOverride(prefs.dark,prefs,new Date())
  }else if(darkPropChanged&&!prefs.autothemebytime){
    themeSchedule.clearOverride()
  }
  const themeTouched=init||darkPropChanged||scheduleChanged
  if(themeTouched){
    const nextDark=themeSchedule.resolve(prefs,new Date())
    clearTimeout(themeTimeout)
    document.body.classList.add('theme-ready')
    acceptTheme()
    applyDark(nextDark,{instant:init||!!boot||reducedMotion.matches,persist:true})
  }
  document.body.classList.toggle('follow',prefs.mousefollow)
  document.body.classList.toggle('drag',prefs.mousedrag)
  if(changes.marginleft||changes.marginright)resize()
  document.body.classList.toggle('minimal',!prefs.hud)
  if(init||changes.detailnotes){
    axis.querySelector('.axis-ticks').hidden=!prefs.detailnotes
  }
  document.body.classList.toggle('clean',!prefs.controls)
  if(changes.mode&&previousMode!==prefs.mode)restoreView=null
  if(changes.media&&!prefs.media){
    sessionEnded=true
    artwork.release()
  }
  if(changes.hdcover&&!prefs.hdcover)artwork.release()
  if(!ready)return
  if(init||changes.mousefollow||changes.mousedrag){
    scene.setMouseOptions(prefs.mousefollow,prefs.mousedrag)
    viewer?.setMouseDrag(prefs.mousedrag)
  }
  if(init||changes.detailtilt)scene.setDetailTilt(prefs.detailtilt)
  if(changes.corefollow)viewer?.setCoreFollow(prefs.corefollow)
  if(changes.infinityfollow)viewer?.setInfinityFollow(prefs.infinityfollow)
  if(init||changes.quality){
    // Only the blurred refraction buffer of the balanced rack needs fewer
    // pixels. Keep the scene, antialiasing and separate viewer at full size.
    const quality=qualityPresets[prefs.quality]
    scene.setQuality(prefs.quality==='original'?{...quality,transmission:.5}:quality)
    viewer?.setQuality(qualityPresets[prefs.quality])
  }
  if(init||changes.glass)scene.setGlass(prefs.glass)
  if(init||changes.rhythm)scene.setRhythmStyle(prefs.rhythm==='off'?'wave':prefs.rhythm)
  if(init||changes.rhythmrange)scene.setRhythmRange(prefs.rhythmrange/100)
  if(init||changes.idlewave||changes.idleamount)scene.setIdleAmount(prefs.idlewave?prefs.idleamount/100:0)
  if(changes.history||changes.media)syncMedia()
  if(changes.mode||changes.tourminutes||changes.tourrandom)tour.schedule(activeTime,prefs,true)
  if(changes.mode&&(!boot||waving)&&previousMode!==prefs.mode){
    show(prefs.mode==='cinema'?'archive':prefs.mode)
  }
  if(boot&&!prefs.bootsequence&&changes.bootsequence)finishIntro()
  if(changes.hdcover&&detail)paintSheet()
  if(changes.controls&&!prefs.controls&&!boot&&prefs.mode!=='cinema'){
    if(viewer?.canReopen&&viewer.activeStudy!==prefs.mode)show(prefs.mode)
    else if(!viewer?.canReopen&&detail&&prefs.mode==='archive')inspect(false)
  }
  scene.invalidate()
}

function pause(){
  cancelAnimationFrame(frame)
  frame=last=previous=0
  scene?.setPaused(stopped())
  axis.classList.toggle('paused',stopped())
  if(!stopped()&&ready){
    if(prefs.autothemebytime&&!boot){
      const scheduled=themeSchedule.resolve(prefs,new Date())
      if(scheduled!==activeDark)applyDark(scheduled,{instant:reducedMotion.matches,persist:true})
    }
    if(pending)syncMedia()
    else if(detail)paintSheet()
    scene.invalidate()
    frame=requestAnimationFrame(tick)
  }
}
window.wallpaperPropertyListener={
  applyUserProperties:changes=>configure(changes),
  applyGeneralProperties(p){
    if(!Number.isFinite(p?.fps))return
    interval=p.fps>0?1000/p.fps:0
    last=0
  },
  setPaused(value){paused=!!value;pause()}
}
for(const kind of ['Status','Properties','Thumbnail','Playback','Timeline'])
  window['wallpaperRegisterMedia'+kind+'Listener']?.(event=>receive(kind,event))
window.wallpaperRegisterAudioListener?.(samples=>{
  if(stopped()||(prefs.rhythm==='off'&&!prefs.infinityrhythm)||samples?.length!==128)return
  const time=seconds()
  envelope.ingest(samples,time)
  shelfSpectrum.ingest(samples,time)
  audioPending=true
})

function tick(){
  if(stopped()||!ready)return
  frame=requestAnimationFrame(tick)
  // Wallpaper Engine can offset the RAF timestamp by over a second relative
  // to performance.now(). Sample the same clock as audio and media callbacks.
  const ms=performance.now()
  // Don't force the first draw to synchronously finish outstanding GPU work.
  // Keep the original launch clock at zero until it can actually be drawn.
  if(!status.hidden&&!viewer?.isOpen&&scene.warmingUp(ms))return
  // A slightly early host frame should not defer a beat for a full interval.
  // When a fresh 30 Hz audio callback just arrived, widen tolerance slightly
  // so an incoming beat never sits idle for an extra 16-33 ms frame.
  const tolerance=audioPending ? Math.min(6,interval*.18) : Math.min(4,interval*.12)
  if(last&&ms-last<interval-tolerance)return
  audioPending=false
  const dt=previous?Math.min(.15,(ms-previous)/1000):0
  previous=ms
  last=interval&&last&&ms-last<interval*3?last+Math.floor((ms-last+tolerance)/interval)*interval:ms
  activeTime+=dt
  themeSweep.update(dt)
  const t=ms/1000
  // Resizing clears the back buffer. Do it on the first frame that can
  // repaint it, never while a paused wallpaper is showing the last frame.
  if(resizePending)resize()
  const bands=envelope.update(dt,t,prefs.rhythm!=='off')
  const accents=shelfSpectrum.update(dt,t,prefs.rhythm!=='off'||prefs.infinityrhythm)
  if(boot){
    const elapsed=activeTime-bootStart
    boot.update(Math.min(elapsed,BOOT_DURATION))
    if(elapsed<BOOT_DURATION){scene.stepPreload(2);return}
    if(!waving)enterDestination()
    opening.style.opacity=String(welcomeOpacity(elapsed-BOOT_DURATION))
    if(elapsed>=BOOT_DURATION+.88)finishIntro()
  }
  if(!boot&&prefs.mode==='cinema'){
    const currentMode=viewer?.canReopen ? viewer.activeStudy : detail?'detail':'archive'
    const next=tour.next(activeTime,currentMode,prefs)
    if(next)show(next)
  }
  const clock=new Date().toTimeString().slice(0,5)
  if(clock!==lastClock){
    $('#clock').textContent=lastClock=clock
    if(prefs.autothemebytime&&!boot){
      const scheduled=themeSchedule.resolve(prefs,new Date())
      if(scheduled!==activeDark)applyDark(scheduled,{instant:reducedMotion.matches,persist:true})
    }
  }
  const active=bands.activity>.01
  if(afterClose&&!viewer?.isOpen)show(afterClose.mode,false,afterClose.keepDetail)
  if(viewer?.isOpen){
    if(viewer.root.dataset.transition==='closing')app.style.visibility=''
    if(viewer.needsReplacement){
      const mode=viewer.canReopen?viewer.activeStudy:null
      viewer.dispose();viewer=null
      if(mode)show(mode,false,true)
      else{app.style.visibility='';scene.invalidate()}
      return
    }
    viewer.loopLabels=prefs.infinitylabels
    viewer.labelMarginLeft=prefs.marginleft
    viewer.labelMarginRight=prefs.marginright
    viewer.setPlaybackState(active,bands,accents,prefs.infinityrhythm,prefs.ringidle)
    viewer.update(t)
    if(!status.hidden&&(viewer.root.dataset.transition==='open'||
       viewer.root.querySelector('.viewer-loading button:not([hidden])')))status.hidden=true
    if(!viewer.spindleShot&&viewer.root.dataset.transition!=='closing'&&
       (viewer.root.dataset.transition!=='opening'||app.style.visibility==='hidden'))return
  }
  // Let the last shelf pose render before starting the pull.
  // The scene clock can run slower than wall time on cold starts or after pauses.
  if(detailAfterArrival&&!boot&&!scene.arrivalActive)inspect(true)
  advanceChange()
  scene.setPlayfield(active,bands,prefs.rhythmstrength/100,0,null,true,accents)
  scene.setShowMusic(false,false)
  scene.update(t,undefined,viewer?.spindleShot)
  if(!status.hidden)status.hidden=true
  if(detail&&!sheet.hidden){
    const s=active?1:0
    sheet.style.setProperty('--v-low',(bands.low*s).toFixed(3))
    sheet.style.setProperty('--v-mid',(bands.mid*s).toFixed(3))
    sheet.style.setProperty('--v-high',(bands.high*s).toFixed(3))
  }
  renderSheet(t)
}

function recover(){
  if(disposed||retry)return
  const loss=performance.now()
  if(loss-lastLoss>30000)retries=0
  lastLoss=loss
  if(ready&&!boot&&!detailAfterArrival)restoreView={base:detail?'detail':'archive',study:viewer?.canReopen?viewer.activeStudy:null}
  ready=false
  themeSweep.clear()
  cancelAnimationFrame(frame)
  status.hidden=false
  retry=setTimeout(()=>{
    retry=0
    if(disposed)return
    if(++retries>3){fail(new Error('WebGL repeatedly interrupted'));return}
    start()
  },600)
}
function fail(error){
  console.error(error)
  ready=false
  themeSweep.clear()
  document.body.classList.add('theme-ready')
  viewer?.dispose();viewer=null
  app.style.visibility=''
  status.hidden=false
  status.textContent='三维档案未能载入　/　点击重试'
  status.onclick=()=>{status.onclick=null;retries=0;start()}
}
async function mount(){
  if(disposed)return
  ready=false
  themeSweep.clear()
  status.hidden=false
  status.textContent='RHINE LAB　/　正在载入档案'
  afterClose=null
  app.style.visibility=''
  viewer?.dispose();viewer=null
  scene?.dispose()
  if(boot){boot.reset();boot=null;stage.replaceChildren();opening.hidden=true;host.inert=false}
  host.querySelector('canvas')?.remove()
  clearSheet()
  detail=false
  app.classList.remove('detail')
  const next=new ArchiveScene(host,undefined,false,'baseline',catalog)
  scene=next
  next.onContextLost=next.onBlankReturn=()=>{if(scene===next)recover()}
  next.onSelect=(index,cell)=>select(index,cell?{cell}:undefined)
  next.onNavigate=navigate
  next.setLogoMark(renderLabelMarkDataUrl(mark))
  next.setMode('archive')
  next.select(selected)
  await next.load()
  if(themeTimeout&&!document.body.classList.contains('theme-ready'))await firstTheme
  if(disposed||next!==scene||next.isContextLost)return
  next.setFilmLayout(true)
  next.setProfile(true)
  ready=true
  configure({},true)
  syncMedia()
  resize()
  next.snapToArchive()
  next.warmUp()
  next.flushSpines()
  waving=false
  if(prefs.bootsequence&&!retries&&!restoreView)intro()
  else finishIntro()
  // An opaque WebGL canvas is black until its first draw. Keep the loading
  // layer through that draw unless the intro or a separate viewer covers it.
  if(boot)status.hidden=true
  pause()
}
const start=()=>mount().catch(fail)
for(const btn of document.querySelectorAll('[data-mode]'))btn.onclick=()=>show(btn.dataset.mode,false,true)
$('#inspect').onclick=()=>inspect(true)
$('#back').onclick=()=>inspect(false)
$('#intro').onclick=intro
$('#current').onclick=()=>select(current)
$('#theme').onclick=()=>{
  if(prefs.autothemebytime){
    const next=themeSchedule.setManualOverride(!activeDark,prefs,new Date())
    applyDark(next,{instant:!!boot||reducedMotion.matches,persist:true})
  }else{
    configure({dark:{value:!prefs.dark}})
  }
}
$('#prev').onclick=()=>navigate('row',-1)
$('#next').onclick=()=>navigate('row',1)
document.addEventListener('click',event=>{
  if(prefs.mode==='cinema'&&event.target.closest('button'))tour.schedule(activeTime,prefs)
},true)
window.addEventListener('resize',()=>{
  if(ready&&!boot)resizePending=true
  else resize()
})
document.addEventListener('visibilitychange',pause)
window.addEventListener('pagehide',()=>{
  disposed=true
  artwork.release()
  clearTimeout(mediaTimer);clearTimeout(retry);clearTimeout(themeTimeout)
  cancelAnimationFrame(frame)
  scan.dispose();themeSweep.dispose();viewer?.dispose();scene?.dispose()
},{once:true})
// Let the host deliver its initial settings and the compositor display
// the loading surface before constructing WebGL and the environment maps.
window.addEventListener('load',()=>requestAnimationFrame(()=>setTimeout(start,0)),{once:true})
