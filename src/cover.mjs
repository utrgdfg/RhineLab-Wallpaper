const normalize=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'')
const artistKey=s=>normalize(String(s??'').replace(/\s+(?:feat\.?|ft\.?|featuring)\s+/ig,',')).split(/[,、&/;]+/).filter(Boolean).sort().join('|')
const titleKey=s=>normalize(String(s??'').replace(/\s*[(（\[]?(?:feat\.|ft\.|featuring)\s+[^)）\]]+[)）\]]?\s*$/i,''))
const origin='https://music.163.com'

// Never trust a host, query string or size chosen by a search response.
function imageUrl(value){
  try{
    const u=new URL(value)
    if(!/^https?:$/.test(u.protocol)||!/^p\d+\.music\.126\.net$/.test(u.host))return ''
    if(!/^\/[\w=-]+\/\d+\.(jpg|jpeg|png|webp)$/i.test(u.pathname))return ''
    return 'https://'+u.hostname+u.pathname+'?param=1000y1000'
  }catch{return ''}
}

export function matchCover(songs,track){
  const title=normalize(track.title),artist=artistKey(track.artist),album=normalize(track.album)
  if(!title||!artist||!Array.isArray(songs))return ''
  const covers=new Map()
  for(const song of songs){
    const artists=song?.ar??song?.artists,record=song?.al??song?.album
    if(normalize(song?.name)!==title||!Array.isArray(artists)||!record)continue
    if(artistKey(artists.map(a=>a?.name).join('/'))!==artist||album&&normalize(record.name)!==album)continue
    const url=imageUrl(record.picUrl)
    if(url)covers.set(record.id||url,url)
  }
  return covers.size===1?covers.values().next().value:''
}

// A player can omit featured artists or supply a different album alias.
// For these candidates require a local comparison against the actual sleeve.
export function similarSleeve(a,b){
  if(a.length!==b.length||a.length<64)return false
  let error=0,lo=255,hi=0
  for(let i=0;i<a.length;i+=4){
    for(let k=0;k<3;k++)error+=(a[i+k]-b[i+k])**2
    const light=(a[i]+a[i+1]+a[i+2])/3
    lo=Math.min(lo,light);hi=Math.max(hi,light)
  }
  return hi-lo>28 && error/(a.length*.75)<22**2
}
function signature(image){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=16
  const ctx=canvas.getContext('2d')
  ctx.imageSmoothingQuality='high'
  const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height
  const side=Math.min(w,h)
  ctx.drawImage(image,(w-side)/2,(h-side)/2,side,side,0,0,16,16)
  return ctx.getImageData(0,0,16,16).data
}
export async function loadCover({title,artist,album},signal,thumb){
  if(!normalize(title)||!artistKey(artist))return null
  const options={signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'}
  async function get(path){
    const r=await fetch(origin+path,options)
    if(!r.ok)throw Error('cover metadata unavailable')
    const data=await r.json()
    if(data.code!==200)throw Error('cover query unavailable')
    return data
  }
  const search=async(type,limit,s)=>(await get('/api/cloudsearch/pc?type='+type+'&limit='+limit+'&s='+encodeURIComponent(s))).result
  const track={title,artist,album}
  const results=await search(1,32,title+' '+artist)
  // Never discard a known album to force a match. Alternate releases must
  // pass the thumbnail comparison below before replacing the local sleeve.
  let url=matchCover(results?.songs,track)
  const check=new Set()
  function collect(songs){
    if(!thumb||!Array.isArray(songs))return
    for(const song of songs){
      const credits=song?.ar??song?.artists
      if(titleKey(song?.name)!==titleKey(title)||!Array.isArray(credits))continue
      const names=credits.map(a=>normalize(a?.name))
      if(!artistKey(artist).split('|').every(k=>names.includes(k)))continue
      const candidate=imageUrl((song.al??song.album)?.picUrl)
      if(candidate)check.add(candidate)
    }
  }
  collect(results?.songs)
  // General search can omit the original recording in favour of covers.
  // Only try a single unambiguous artist and the first page of their works.
  if(!url&&!check.size&&!artistKey(artist).includes('|')){
    const artists=(await search(100,5,artist))?.artists?.filter(a=>normalize(a.name)===normalize(artist))
    if(artists?.length===1&&Number.isSafeInteger(artists[0].id)){
      const data=await get('/api/v1/artist/songs?id='+artists[0].id+'&order=hot&limit=100&offset=0')
      url=matchCover(data.songs,track)
      collect(data.songs)
    }
  }
  // A combined search can miss catalogue entries with multiple credits or
  // a differently formatted artist. Keep the artist and sleeve checks local.
  if(!url&&!check.size&&thumb&&!signal.aborted){
    const byTitle=await search(1,32,title)
    url=matchCover(byTitle?.songs,track)
    collect(byTitle?.songs)
  }
  if(url)return fetchPicture(url,options)
  return findSleeve([...check].slice(0,32),thumb,options)
}

// Compilations of the same recording can fill the entire first page.
// Probe small CDN renditions in bounded batches, never a page of HD covers.
async function findSleeve(candidates,thumb,options){
  async function compare(url,minSize){
    try{
      const blob=await fetchPicture(url,options)
      if(!blob||options.signal.aborted)return null
      const image=await createImageBitmap(blob)
      try{
        if(Math.min(image.width,image.height)>=minSize&&similarSleeve(thumb,signature(image)))return blob
      }finally{image.close()}
    }catch(error){
      if(options.signal.aborted)throw error
    }
    return null
  }
  const probe=candidates.length>3
  for(let i=0;i<candidates.length&&!options.signal.aborted;i+=4){
    const batch=candidates.slice(i,i+4)
    const matches=probe && await Promise.all(batch.map(url=>compare(url.replace('?param=1000y1000','?param=64y64'),32)))
    for(let j=0;j<batch.length&&!options.signal.aborted;j++){
      if(matches&&!matches[j])continue
      const blob=await compare(batch[j],400)
      if(blob)return blob
    }
  }
  return null
}
async function fetchPicture(url,options){
  const r=await fetch(url,options)
  if(!r.ok||!/^image\/(jpe?g|png|webp)\b/i.test(r.headers.get('content-type')||''))return null
  const max=url.endsWith('?param=64y64')?128*1024:6*1024*1024
  if(Number(r.headers.get('content-length'))>max)return null
  const blob=await r.blob()
  return blob.size&&blob.size<=max?blob:null
}

// The caller grants access only while this sheet is on screen. A host can
// repeat properties and thumbnails many times without changing the track.
export function sheetArtwork(art){
  let track='',source='',large='',request=null,pendingUpgrade=false,online=false
  let awaitingThumb=false
  const identity=song=>song?.title?JSON.stringify([song.title,song.artist,song.album]):''
  function cancel(){
    online=pendingUpgrade=awaitingThumb=false
    request?.abort()
    request=null
  }
  function release(){
    cancel()
    if(large)URL.revokeObjectURL(large)
    large=source=track=''
    art.hidden=true
    art.parentElement.classList.remove('thumbnail')
    art.removeAttribute('src')
  }
  async function upgrade(song){
    if(!pendingUpgrade||!track||!song.artist||large||request)return
    pendingUpgrade=false
    const controller=request=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),12000)
    let url=''
    try{
      const thumb=art.naturalWidth&&!art.hidden?signature(art):undefined
      awaitingThumb=!thumb
      const blob=await loadCover(song,controller.signal,thumb)
      if(!blob||controller.signal.aborted)return
      const image=new Image()
      image.src=url=URL.createObjectURL(blob)
      await image.decode()
      // object-fit:cover crops to a square. Judge both images by the
      // pixels left after cropping, not the width of a panoramic thumbnail.
      const current=art.hidden?0:Math.min(art.naturalWidth,art.naturalHeight)
      const incoming=Math.min(image.naturalWidth,image.naturalHeight)
      if(controller.signal.aborted||request!==controller||incoming<400||incoming<=current)return
      large=url
      art.src=large
    }catch{
      // An unavailable catalogue or network must not hide the original.
    }finally{
      if(url&&url!==large)URL.revokeObjectURL(url)
      clearTimeout(timeout)
      if(request===controller){
        request=null
        if(pendingUpgrade&&!large)upgrade(song)
      }
    }
  }
  function resize(){
    const pixels=Math.min(art.naturalWidth,art.naturalHeight)
    if(!pixels||art.hidden)return
    art.parentElement.classList.toggle('thumbnail',pixels<360)
    if(pixels<360){
      // Keep the small sleeve legible on large screens without giving a
      // low-resolution source all of the space reserved for genuine HD.
      const scale=Math.max(1,Math.min(innerHeight,innerWidth/1.76))
      const target=Math.min(42,Math.max(34,34+pixels*.03,220*pixels/scale))
      art.parentElement.style.setProperty('--sleeve',target+'%')
    }
  }
  art.onload=()=>{
    if(!track||art.currentSrc!==(large||source))return
    art.hidden=false
    resize()
    if(!large&&Math.min(art.naturalWidth,art.naturalHeight)<800){
      // SMTC metadata may precede the image. Retry once with the missing
      // fingerprint, after any in-flight exact match has had a chance.
      if(online&&awaitingThumb){
        awaitingThumb=false
        pendingUpgrade=true
      }
      const [title,artist,album]=JSON.parse(track)
      upgrade({title,artist,album})
    }
  }
  art.onerror=()=>{
    art.hidden=true
    if(pendingUpgrade&&track){
      const [title,artist,album]=JSON.parse(track)
      upgrade({title,artist,album})
    }
  }
  function show(song,allowed=false){
    const id=identity(song)
    if(id!==track){
      release()
      track=id
    }
    const url=song?.coverUrl||''
    if(!track)return
    if(!allowed)cancel()
    else if(!online)online=pendingUpgrade=true
    if(source===url){
      if(pendingUpgrade&&!large&&(!source||(!art.hidden&&Math.min(art.naturalWidth,art.naturalHeight)<800)))upgrade(song)
      return
    }
    source=url
    if(large)return
    art.hidden=true
    if(source)art.src=source
    else{
      art.removeAttribute('src')
      if(pendingUpgrade)upgrade(song)
    }
  }
  return {show,release,cancel,resize}
}
