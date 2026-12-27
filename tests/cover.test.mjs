import test from 'node:test'
import assert from 'node:assert/strict'
import {loadCover,matchCover,sheetArtwork,similarSleeve} from '../src/cover.mjs'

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
