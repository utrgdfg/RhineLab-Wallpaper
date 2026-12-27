// One independent callback per channel. Keep the cover when two tracks share artwork.
export function createMedia(){
  let enabled=true, content={}, cover='', playing=false, stopped=false
  let position=0, duration=0, stamp=0, lastTimeline=-Infinity, lastThumbnail=-Infinity
  const progress=t=>duration ? Math.min(duration,position+(playing?Math.max(0,t-stamp):0)) : 0
  const text=x=>typeof x==='string'?x.trim().slice(0,240):''
  function endSession(){
    cover=''
    playing=false
    position=duration=0
    lastTimeline=lastThumbnail=-Infinity
    return true
  }
  function receive(kind,event,t){
    if(!event||typeof event!=='object'||!Number.isFinite(t))return
    if(kind==='Status'){
      if(typeof event.enabled!=='boolean')return
      enabled=!!event.enabled
      if(!enabled){content={};stopped=false;return endSession()}
      return
    }
    if(!enabled)return
    if(kind==='Properties'){
      const next={title:text(event.title),artist:text(event.artist)||text(event.albumArtist),album:text(event.albumTitle)}
      // A new track may not supply a timeline. Accept an early timeline from the
      // same delivery burst, but never keep the old progress bar indefinitely.
      if(!next.title){content={};return endSession()}
      const differentAlbum=content.album&&next.album&&content.album!==next.album
      if(content.title&&(content.title!==next.title||content.artist!==next.artist||differentAlbum)){
        if(t-lastTimeline>.085)position=duration=0
        // Some players send art just before metadata, others reuse one image
        // across an album. Keep either, but don't carry an old album forward.
        if(t-lastThumbnail>.085&&(differentAlbum||(!next.album&&content.artist!==next.artist)))cover=''
      }
      if(!content.title||next.title!==content.title||next.artist!==content.artist||differentAlbum)
        lastTimeline=lastThumbnail=-Infinity
      content=next
    }
    if(kind==='Thumbnail'){
      const url=event.thumbnail
      lastThumbnail=t
      cover=typeof url==='string'&&url.length<=4*1024*1024&&/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]/.test(url)?url:''
    }
    if(kind==='Playback'){
      if(![0,1,2].includes(event.state))return
      position=progress(t); stamp=t
      playing=event.state===1
      stopped=event.state===0
      if(stopped)return endSession()
    }
    if(kind==='Timeline'){
      lastTimeline=t
      position=Number.isFinite(event.position)?Math.max(0,event.position):0
      duration=Number.isFinite(event.duration)?Math.max(0,event.duration):0
      stamp=t
    }
  }
  function read(t){
    if(!enabled||!content.title||stopped)return null
    return {...content,coverUrl:cover,playing,duration,progress:progress(t)}
  }
  return {receive,read}
}

export const rows=32
export const origin=2*rows+10
export const serial=i=>String(i+1).padStart(3,'0')
export function archiveSlots(){
  return Array.from({length:5},(_,lane)=>({
    id:String(lane),name:'RHINE LAB',kind:'local',
    tracks:Array.from({length:rows},(_,row)=>({
      id:serial(lane*rows+row),listId:String(lane),title:'',artist:'',album:'',
      coverUrl:'',duration:0,source:'desktop'
    }))
  }))
}
export function createShelf(){
  const columns=archiveSlots()
  const tracks=columns.flatMap(c=>c.tracks)
  let cursor=origin, key='', occupied=false
  function sync(media,history){
    const identity=media?JSON.stringify([media.title,media.artist,media.album]):''
    const changed=identity!==key
    let redraw=false
    if(!media||!history){
      for(const [i,item] of tracks.entries()){
        if(item.title&&(!media||i!==cursor||changed)){
          Object.assign(item,{title:'',artist:'',album:'',coverUrl:'',duration:0})
          redraw=true
        }
      }
    }
    if(!media){key='';occupied=false;return {redraw,changed,now:null,cursor}}
    if(changed){
      if(occupied)cursor=2*rows+(cursor+1)%rows
      occupied=true
    }
    key=identity
    const item=tracks[cursor]
    redraw ||= changed
    const {title,artist,album,coverUrl,duration}=media
    // Only the extracted sheet owns artwork. Never upload it to the 3D atlas
    // or retain it in the history of previously played titles.
    Object.assign(item,{title,artist,album,duration})
    return {redraw,changed,cursor,now:{...item,coverUrl,playing:media.playing,progress:media.progress}}
  }
  return {sync,tracks,columns}
}
