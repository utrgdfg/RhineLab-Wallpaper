import test from 'node:test'
import assert from 'node:assert/strict'
import {cleanTrack,loadCover,matchCover,sheetArtwork,similarSleeve} from '../src/cover.mjs'

const track={title:'Night Signal',artist:'Studio',album:'Radio'}
const picUrl='http://p2.music.126.net/example==/123.jpg?param=100y100'
const hd='https://p2.music.126.net/example==/123.jpg?param=1000y1000'
const record={name:'Radio',id:11,picUrl}
const song={name:'Night Signal',al:record,ar:[{name:'Studio'}]}

test('合唱署名等价，缩略图近似匹配排除换图与单色占位',()=>{
  assert.equal(matchCover([{...song,ar:[...song.ar,{name:'Alice'}]}],{...track,artist:'Studio feat. Alice'}),hd)
  const image=Uint8Array.from({length:1024},(_,i)=>i%256)
  assert.ok(similarSleeve(image,image.map(x=>Math.max(0,x-7))))
  assert.ok(!similarSleeve(image,image.map(x=>255-x)))
  assert.ok(!similarSleeve(image.fill(52),image))
})

test('同名翻唱、版本、专辑、域名和多重匹配均检查，兼容两种歌曲结构',()=>{
  assert.equal(matchCover([song],track),hd)
  assert.equal(matchCover([{name:song.name,artists:song.ar,album:record}],track),hd)
  assert.equal(matchCover([song],{...track,artist:'Someone else'}),'')
  assert.equal(matchCover([song],{...track,title:'Night Signal (live)'}),'')
  assert.equal(matchCover([song],{...track,album:'Remake'}),'')
  assert.equal(matchCover([song,{...song,al:{...record,id:21}}],track),'')
  assert.equal(matchCover([{...song,al:{...record,picUrl:'https://p2.music.126.net.example.org/id/123.jpg'}}],track),'')
})

test('普通检索漏掉原唱时只查同名歌手，接受 image/jpg，所有请求省略凭据',async t=>{
  const urls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.equal(options.redirect,'error')
    urls.push(url)
    if(url===hd)return new Response('jpg',{headers:{'Content-Type':'image/jpg'}})
    if(url.includes('type=1&'))return Response.json({code:200,result:{songs:[]}})
    if(url.includes('type=100&'))return Response.json({code:200,result:{artists:[{name:'Studio',id:12}]}})
    return Response.json({code:200,songs:[{name:song.name,artists:song.ar,album:record}]})
  })
  assert.equal((await loadCover(track,new AbortController().signal)).size,3)
  assert.equal(urls.length,4)
  assert.equal(urls.at(-1),hd)
  assert.ok(urls.every(url=>!url.includes('Radio')))
})

test('同歌手同名曲的不同专辑不能在无缩略图时强制匹配',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',async url=>{
    requests.push(url)
    if(url===hd)return new Response('jpg',{headers:{'Content-Type':'image/jpeg'}})
    if(url.includes('type=100&'))return Response.json({code:200,result:{artists:[{id:12,name:'Studio'}]}})
    return Response.json({code:200,result:{songs:[song]},songs:[song]})
  })
  assert.equal(await loadCover({...track,album:'Concert'},new AbortController().signal),null)
  assert.equal(requests.length,3)
  assert.ok(!requests.includes(hd))
})

test('合唱组合搜索无结果时按标题补查，仍核对艺人和专辑',async t=>{
  const pair={...track,artist:'Studio / Alice'}
  const credits=[{name:'Alice'},{name:'Studio'}]
  const urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url)
    if(url===hd)return new Response('jpg',{headers:{'Content-Type':'image/jpeg'}})
    const q=new URL(url).searchParams.get('s')
    return Response.json({code:200,result:{songs:q===track.title?[song,{...song,ar:credits}]:[]}})
  })
  assert.equal((await loadCover(pair,new AbortController().signal,new Uint8Array(1024))).size,3)
  assert.equal(urls.length,3)
  assert.equal(urls[2],hd)
  assert.ok(urls.every(url=>!url.includes('Radio')))
})

test('合唱合辑在第 24 位也能按图命中，坏候选不会中断，归档后不再发下一批',async t=>{
  const songs=Array.from({length:32},(_,i)=>({...song,
    ar:[...song.ar,{name:'Alice'}],al:{name:'Mix '+i,id:i+1,picUrl:picUrl.replace('123.jpg',i+'.jpg')}}))
  const thumb=Uint8ClampedArray.from({length:1024},(_,i)=>i%256)
  const other=thumb.map(x=>255-x)
  const original=[globalThis.document,globalThis.createImageBitmap]
  t.after(()=>{
    for(const [i,key] of ['document','createImageBitmap'].entries()){
      if(original[i]===undefined)delete globalThis[key]
      else globalThis[key]=original[i]
    }
  })
  globalThis.document={createElement(){let data;return {getContext:()=>({
    drawImage:image=>{data=image.signature},getImageData:()=>({data})
  })}}}
  let live=0,closed=0,max=0,probes=0
  const full=[],stop=new AbortController()
  globalThis.createImageBitmap=async blob=>{
    const [size,id]=(await blob.text()).split(',').map(Number)
    return {width:size,height:size,signature:id===23?thumb:other,close(){closed++}}
  }
  t.mock.method(globalThis,'fetch',async(url,{signal})=>{
    if(url.startsWith('https://music.163.com/'))return Response.json({code:200,result:{songs}})
    const id=Number(url.match(/\/(\d+)\.jpg/)[1])
    const size=Number(new URL(url).searchParams.get('param').split('y')[0])
    if(size===64)probes++
    else full.push(id)
    max=Math.max(max,++live)
    await Promise.resolve()
    live--
    if(signal===stop.signal){stop.abort();signal.throwIfAborted()}
    if(id===2)throw Error('broken cover')
    return new Response([size,id].join(','),{headers:{'content-type':'image/jpeg'}})
  })
  const blob=await loadCover(track,new AbortController().signal,thumb)
  assert.equal(await blob.text(),'1000,23')
  assert.equal(max,4)
  assert.equal(probes,24)
  assert.equal(closed,24)
  assert.deepEqual(full,[23])
  await assert.rejects(loadCover(track,stop.signal,thumb),{name:'AbortError'})
  assert.equal(probes,28)
  assert.deepEqual(full,[23])
})

test('档案袋授权随切歌重新查图，同一首不重查，撤销、隐藏和归档均取消',async t=>{
  const requests=[]
  t.mock.method(globalThis,'fetch',(url,{signal})=>new Promise((_,reject)=>{
    requests.push(signal)
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
  }))
  const el={parentElement:{classList:{remove(){}}},removeAttribute(){}}
  const a=sheetArtwork(el)
  a.show(track,false)
  a.show({...track,title:'Another'})
  assert.equal(requests.length,0)
  a.show(track,true)
  a.show(track,true)
  assert.equal(requests.length,1)
  a.cancel()
  assert.ok(requests[0].aborted)
  a.show(track,true)
  assert.equal(requests.length,2)
  a.show({...track,title:'Another'},true)
  assert.ok(requests[1].aborted)
  assert.equal(requests.length,3)
  a.show(track)
  assert.ok(requests[2].aborted)
  assert.equal(requests.length,3)
  a.show(track,true)
  a.release()
  assert.ok(requests[3].aborted)
})

test('歌手简繁/英文差异与歌名括号副标题可在缩略图一致时命中，不一致或无缩略图仍拦截',async t=>{
  const jpSong={name:'Plazma',ar:[{name:'米津玄師',alias:['ハチ']}],al:{id:99,name:'Plazma',picUrl:'http://p2.music.126.net/plazma==/777.jpg?param=100y100'}}
  const jpHd='https://p2.music.126.net/plazma==/777.jpg?param=1000y1000'
  const thumb=Uint8ClampedArray.from({length:1024},(_,i)=>(i*7)%256)
  const wrong=thumb.map(x=>255-x)
  const original=[globalThis.document,globalThis.createImageBitmap]
  t.after(()=>{
    for(const [i,key] of ['document','createImageBitmap'].entries()){
      if(original[i]===undefined)delete globalThis[key]
      else globalThis[key]=original[i]
    }
  })
  globalThis.document={createElement(){let data;return {getContext:()=>({
    drawImage:image=>{data=image.signature},getImageData:()=>({data})
  })}}}
  let activeSig=thumb
  globalThis.createImageBitmap=async()=>({width:1000,height:1000,signature:activeSig,close(){}})
  t.mock.method(globalThis,'fetch',async url=>{
    if(url===jpHd)return new Response('hd-jpg',{headers:{'content-type':'image/jpeg'}})
    return Response.json({code:200,result:{songs:[jpSong]},songs:[jpSong]})
  })
  // Simplified Chinese artist name vs Traditional Japanese artist name -> matched by sleeve
  const b1=await loadCover({title:'Plazma',artist:'米津玄师',album:'Plazma'},new AbortController().signal,thumb)
  assert.equal(await b1.text(),'hd-jpg')
  // English / romaji artist name + parenthetical title suffix -> matched by sleeve
  const b2=await loadCover({title:'Plazma (TV Size)',artist:'Kenshi Yonezu',album:''},new AbortController().signal,thumb)
  assert.equal(await b2.text(),'hd-jpg')
  // Mismatched sleeve -> strictly rejected
  activeSig=wrong
  assert.equal(await loadCover({title:'Plazma',artist:'Kenshi Yonezu',album:''},new AbortController().signal,thumb),null)
  // Missing thumbnail -> strictly rejected (never guess across scripts)
  activeSig=thumb
  assert.equal(await loadCover({title:'Plazma',artist:'米津玄师',album:'Plazma'},new AbortController().signal,undefined),null)
})

test('QQ音乐/酷狗歌手-专辑拼接与空歌手栏标题解析兼容，跨源兜底QQ音乐800px与iTunes 1000px',async t=>{
  assert.deepEqual(cleanTrack({title:'晴天',artist:'周杰伦 - 叶惠美',album:''}),{title:'晴天',artist:'周杰伦',album:'叶惠美'})
  assert.deepEqual(cleanTrack({title:'晴天',artist:'周杰伦 - 叶惠美',album:'叶惠美'}),{title:'晴天',artist:'周杰伦',album:'叶惠美'})
  assert.deepEqual(cleanTrack({title:'Plazma - Kenshi Yonezu',artist:'',album:''}),{title:'Plazma',artist:'Kenshi Yonezu',album:''})

  const thumb=Uint8ClampedArray.from({length:1024},(_,i)=>(i*13)%256)
  const wrong=thumb.map(x=>255-x)
  const original=[globalThis.document,globalThis.createImageBitmap]
  t.after(()=>{
    for(const [i,key] of ['document','createImageBitmap'].entries()){
      if(original[i]===undefined)delete globalThis[key]
      else globalThis[key]=original[i]
    }
  })
  globalThis.document={createElement(){let data;return {getContext:()=>({
    drawImage:image=>{data=image.signature},getImageData:()=>({data})
  })}}}
  let activeSig=thumb
  globalThis.createImageBitmap=async()=>({width:800,height:800,signature:activeSig,close(){}})

  // Case 1: NetEase empty -> QQ Music 800x800 hit with matching thumbnail
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.startsWith('https://music.163.com/'))return Response.json({code:200,result:{songs:[]},songs:[]})
    if(url.startsWith('https://c.y.qq.com/'))return Response.json({data:{song:{list:[{albummid:'000MkMni19ClKG'}]}}})
    if(url==='https://y.gtimg.cn/music/photo_new/T002R800x800M000000MkMni19ClKG.jpg')
      return new Response('qq-hd',{headers:{'content-type':'image/jpeg'}})
    return new Response('',{status:404})
  })
  const qqBlob=await loadCover({title:'晴天',artist:'周杰伦 - 叶惠美',album:''},new AbortController().signal,thumb)
  assert.equal(await qqBlob.text(),'qq-hd')

  // Case 2: NetEase fails & QQ empty -> iTunes 1000x1000 hit with matching thumbnail
  globalThis.createImageBitmap=async()=>({width:1000,height:1000,signature:activeSig,close(){}})
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.startsWith('https://music.163.com/'))throw Error('network down')
    if(url.startsWith('https://c.y.qq.com/'))return Response.json({data:{song:{list:[]}}})
    if(url.startsWith('https://itunes.apple.com/'))return Response.json({results:[
      {artworkUrl100:'https://evil.example.org/image/thumb/x/100x100bb.jpg'},
      {artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/aa/bb/cc/cover.jpg/100x100bb.jpg'},
    ]})
    if(url==='https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/aa/bb/cc/cover.jpg/1000x1000bb.jpg')
      return new Response('it-hd',{headers:{'content-type':'image/jpeg'}})
    return new Response('',{status:404})
  })
  const itBlob=await loadCover({title:'Plazma - Kenshi Yonezu',artist:'',album:''},new AbortController().signal,thumb)
  assert.equal(await itBlob.text(),'it-hd')

  // Case 3: Cross-source mismatched sleeve -> strictly rejected
  activeSig=wrong
  assert.equal(await loadCover({title:'Plazma',artist:'Kenshi Yonezu',album:''},new AbortController().signal,thumb),null)
})
