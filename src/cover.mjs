const normalize=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'')
const artistKey=s=>normalize(String(s??'').replace(/\s+(?:feat\.?|ft\.?|featuring)\s+/ig,',')).split(/[,，、&/;／]+/).filter(Boolean).sort().join('|')
const titleKey=s=>normalize(String(s??'').replace(/\s*[(（\[]?(?:feat\.|ft\.|featuring)\s+[^)）\]]+[)）\]]?\s*$/i,''))
// Strip trailing parenthetical subtitles or version tags for visual-fingerprint fallback.
const coreTitle=s=>titleKey(String(s??'').replace(/\s*(?:[(（\[][^()（）\[\]]*[)）\]]\s*)+$/,'').replace(/\s+[-–—]\s+.*$/,''))
const origin='https://music.163.com'
const qqSearch='https://c.y.qq.com/soso/fcgi-bin/client_search_cp'
const itunesSearch='https://itunes.apple.com/search'

// Normalize quirks across desktop/web players (e.g. QQ/Kugou "Artist - Album",
// or browser SMTC packing "Title - Artist" into title with an empty artist).
export function cleanTrack({title='',artist='',album=''}={}){
  let t=String(title??'').trim(), a=String(artist??'').trim(), al=String(album??'').trim()
  const aParts=a.split(/\s+[-–—]\s+/)
  if(aParts.length===2){
    const [head,tail]=aParts.map(x=>x.trim())
    if(head&&(!al||normalize(tail)===normalize(al))){a=head;if(!al)al=tail}
  }
  if(!a){
    const tParts=t.split(/\s+[-–—]\s+/)
    if(tParts.length===2&&tParts[0].trim()&&tParts[1].trim()){t=tParts[0].trim();a=tParts[1].trim()}
  }
  return {title:t,artist:a,album:al}
}

// Never trust a host, query string or size chosen by a search response.
function imageUrl(value){
  try{
    const u=new URL(value)
    if(!/^https?:$/.test(u.protocol))return ''
    if(/^p\d+\.music\.126\.net$/.test(u.host)&&/^\/[\w=-]+\/\d+\.(jpg|jpeg|png|webp)$/i.test(u.pathname))
      return 'https://'+u.hostname+u.pathname+'?param=1000y1000'
    if(u.host==='y.gtimg.cn'&&/^\/music\/photo_new\/T002R\d+x\d+M000[A-Za-z0-9]+\.(jpg|jpeg|png|webp)$/i.test(u.pathname)){
      const path=u.pathname.replace(/T002R\d+x\d+M000/,'T002R800x800M000')
      return 'https://y.gtimg.cn'+path
    }
    if(/^is\d+-ssl\.mzstatic\.com$/.test(u.host)&&/^\/image\/thumb\/.+\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i.test(u.pathname)){
      const path=u.pathname.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i,'/1000x1000bb.$1')
      return 'https://'+u.hostname+path
    }
    return ''
  }catch{return ''}
}

function probeUrl(url){
  if(url.includes('music.126.net'))return url.replace('?param=1000y1000','?param=64y64')
  if(url.includes('y.gtimg.cn'))return url.replace('T002R800x800M000','T002R150x150M000')
  if(url.includes('mzstatic.com'))return url.replace(/\/1000x1000bb\.(jpg|jpeg|png|webp)$/i,'/100x100bb.$1')
  return url
}

function isProbeUrl(url){
  return url.endsWith('?param=64y64')||url.includes('T002R150x150M000')||/\/100x100bb\.(jpg|jpeg|png|webp)$/i.test(url)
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
  return hi-lo>28 && error/(a.length*.75)<25**2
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

async function loadFromNetease(track,options,thumb){
  const {title,artist}=track
  async function get(path){
    const r=await fetch(origin+path,options)
    if(!r.ok)throw Error('cover metadata unavailable')
    const data=await r.json()
    if(data.code!==200)throw Error('cover query unavailable')
    return data
  }
  const search=async(type,limit,s)=>(await get('/api/cloudsearch/pc?type='+type+'&limit='+limit+'&s='+encodeURIComponent(s))).result
  const query=artist?title+' '+artist:title
  const results=await search(1,32,query)
  // Never discard a known album to force a match. Alternate releases must
  // pass the thumbnail comparison below before replacing the local sleeve.
  let url=matchCover(results?.songs,track)
  const check=new Set()
  const visual=new Set()
  const targetTitle=coreTitle(title)
  const artistTokens=artistKey(artist).split('|').filter(Boolean)
  function collect(songs,allowTopVisual=false){
    if(!thumb||!Array.isArray(songs))return
    songs.forEach((song,index)=>{
      const credits=song?.ar??song?.artists
      const candidate=imageUrl((song?.al??song?.album)?.picUrl)
      if(!candidate)return
      const names=Array.isArray(credits)?credits.flatMap(a=>[
        a?.name,
        ...(Array.isArray(a?.alias)?a.alias:[]),
        ...(Array.isArray(a?.tns)?a.tns:[]),
      ]).filter(Boolean).map(normalize):[]
      const artistMatched=artistTokens.length>0&&names.length>0&&artistTokens.every(k=>names.includes(k))
      if(artistMatched&&titleKey(song?.name)===titleKey(title)){
        check.add(candidate)
        return
      }
      // Cross-script / Simplified-vs-Traditional artist names or subtitle suffixes
      // fall through here and are accepted ONLY when the actual sleeve matches thumb.
      if(targetTitle&&coreTitle(song?.name)===targetTitle)visual.add(candidate)
      else if(allowTopVisual&&index<8)visual.add(candidate)
    })
  }
  collect(results?.songs,true)
  // General search can omit the original recording in favour of covers.
  // Only try a single unambiguous artist and the first page of their works.
  if(!url&&!check.size&&artistTokens.length===1){
    const artists=(await search(100,5,artist))?.artists?.filter(a=>normalize(a.name)===normalize(artist))
    if(artists?.length===1&&Number.isSafeInteger(artists[0].id)){
      const data=await get('/api/v1/artist/songs?id='+artists[0].id+'&order=hot&limit=100&offset=0')
      url=matchCover(data.songs,track)
      collect(data.songs)
    }
  }
  // A combined search can miss catalogue entries with multiple credits or
  // a differently formatted artist. Keep the artist and sleeve checks local.
  if(!url&&!check.size&&thumb&&!options.signal.aborted){
    const byTitle=await search(1,32,title)
    url=matchCover(byTitle?.songs,track)
    collect(byTitle?.songs)
  }
  if(url)return fetchPicture(url,options)
  if(check.size){
    const exactVisual=await findSleeve([...check].slice(0,32),thumb,options)
    if(exactVisual)return exactVisual
  }
  const fallback=[...visual].filter(u=>!check.has(u)).slice(0,12)
  if(fallback.length&&!options.signal.aborted)return findSleeve(fallback,thumb,options)
  return null
}

// Secondary catalogue covering QQ Music exclusives (e.g. Jay Chou) and QQ/Kugou players.
// Always guarded by local sleeve fingerprint comparison against the host thumbnail.
async function loadFromQQ(track,options,thumb){
  if(!thumb||options.signal.aborted)return null
  const q=track.artist?track.title+' '+track.artist:track.title
  const r=await fetch(qqSearch+'?p=1&n=10&w='+encodeURIComponent(q)+'&format=json',options)
  if(!r.ok)return null
  const data=await r.json()
  const list=data?.data?.song?.list
  if(!Array.isArray(list)||!list.length)return null
  const candidates=new Set()
  for(const song of list){
    const mid=typeof song?.albummid==='string'?song.albummid.trim():''
    if(!/^[A-Za-z0-9]{6,32}$/.test(mid))continue
    const url=imageUrl('https://y.gtimg.cn/music/photo_new/T002R800x800M000'+mid+'.jpg')
    if(url)candidates.add(url)
    if(candidates.size>=8)break
  }
  if(!candidates.size)return null
  return findSleeve([...candidates],thumb,options)
}

// Tertiary global catalogue covering Spotify, Apple Music, YouTube Music and OSTs.
// Always guarded by local sleeve fingerprint comparison against the host thumbnail.
async function loadFromItunes(track,options,thumb){
  if(!thumb||options.signal.aborted)return null
  const q=track.artist?track.title+' '+track.artist:track.title
  const r=await fetch(itunesSearch+'?media=music&entity=song&limit=10&term='+encodeURIComponent(q),options)
  if(!r.ok)return null
  const data=await r.json()
  const list=data?.results
  if(!Array.isArray(list)||!list.length)return null
  const candidates=new Set()
  for(const song of list){
    const url=imageUrl(song?.artworkUrl100)
    if(url)candidates.add(url)
    if(candidates.size>=8)break
  }
  if(!candidates.size)return null
  return findSleeve([...candidates],thumb,options)
}

export async function loadCover(rawTrack,signal,thumb){
  const track=cleanTrack(rawTrack)
  if(!normalize(track.title)||(!artistKey(track.artist)&&!thumb))return null
  const options={signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'}
  try{
    const fromNetease=await loadFromNetease(track,options,thumb)
    if(fromNetease)return fromNetease
  }catch(error){
    if(signal.aborted||!thumb)throw error
  }
  // Cross-catalogue fallbacks require a local thumbnail fingerprint so unrelated
  // covers can never replace the actual track sleeve.
  if(!thumb||signal.aborted)return null
  try{
    const fromQQ=await loadFromQQ(track,options,thumb)
    if(fromQQ)return fromQQ
  }catch(error){
    if(signal.aborted)throw error
  }
  if(signal.aborted)return null
  try{
    const fromItunes=await loadFromItunes(track,options,thumb)
    if(fromItunes)return fromItunes
  }catch(error){
    if(signal.aborted)throw error
  }
  return null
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
    const matches=probe && await Promise.all(batch.map(url=>compare(probeUrl(url),32)))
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
  const max=isProbeUrl(url)?128*1024:6*1024*1024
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
    if(!pendingUpgrade||!track||(!song.artist&&!art.naturalWidth)||large||request)return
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
