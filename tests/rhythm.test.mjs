import test from 'node:test'
import assert from 'node:assert/strict'
import {ShelfSpectrum,SpectrumEnvelope,MusicCurve,RhythmMotion,rhythmDisplacement,rhythmFalloff} from '../src/scene/archive-play-motion.ts'

function spectrum(low=0,mid=0,high=0){
  const s=new Float32Array(128)
  for(const k of [0,64])s.fill(low,k,k+7).fill(mid,k+7,k+26).fill(high,k+26,k+64)
  return s
}
test('持续电音留出空间，新鼓点在主卡及外围快速起伏，停拍不反弹',()=>{
  for(const fps of [30,60,120]){
    const e=new ShelfSpectrum(),m=new RhythmMotion()
    for(let i=0;i<fps*3;i++)m.update(e.bands,0,1/fps,'wave')
    const samples=[[],[]]
    for(let i=0;i<fps*1.5;i++){
      const t=i/fps
      if(i%(fps/30)===0)e.ingest(spectrum(t<1?.32:t<1.07?.86:0),t)
      const b=e.update(1/fps,t,true),frame=m.update(b,t,1/fps,'wave')
      // Freeze spatial phase to measure only the audio response.
      for(const [k,row] of [0,10].entries())samples[k].push(rhythmDisplacement(row,0,0,b,1,frame,.5))
    }
    for(const y of samples){
      const peak=Math.max(...y.slice(0,fps))
      assert.ok(y[fps/30-1]>.35*peak && y[fps/30-1]<.75*peak)
      assert.ok(y[fps-1]>.18*peak && y[fps-1]<.32*peak)
      assert.ok(Math.max(...y.slice(fps,fps+Math.ceil(fps*.15)))>2.5*y[fps-1])
      assert.ok(y[Math.ceil(fps*1.45)]<.1*peak)
      y.slice(Math.ceil(fps*1.2)).forEach((v,i,a)=>assert.ok(v>=0&&(!i||v<=a[i-1])))
    }
  }
})
test('同帧的短鼓点保留一次，过期或关闭时不重播',()=>{
  const hit=()=>{const e=new ShelfSpectrum();e.ingest(spectrum(.4),0);e.ingest(spectrum(),.033);return e}
  const e=hit()
  const first=e.update(.04,.04,true).low
  assert.ok(first>.5&&e.update(.04,.08,true).low<first)
  assert.equal(hit().update(.06,.06,true).low,0)
  assert.equal(hit().update(.04,.04,false).low,0)
})
test('30 至 240 FPS 短鼓点首帧起动，圆滑到顶，回落不反弹',()=>{
  for(const fps of [30,60,120,144,165,240]){
    const e=new ShelfSpectrum(),motion=new RhythmMotion()
    for(let i=0;i<fps*3;i++)motion.update(e.bands,0,1/fps,'wave')
    e.ingest(spectrum(.002),0)
    assert.equal(e.update(1/fps,0,true).low,0)
    const y=[[],[]]
    for(let i=0;i<fps*.5;i++){
      const t=1+i/fps
      if(!i)e.ingest(spectrum(.4),t)
      if(i===Math.ceil(fps/30))e.ingest(spectrum(),t)
      const b=e.update(1/fps,t,true)
      const f=motion.update(b,0,1/fps,'wave')
      for(const [k,row] of [0,10].entries())y[k].push(rhythmDisplacement(row,0,0,b,1,f,.5))
    }
    for(const values of y){
      const peak=Math.max(...values),top=values.indexOf(peak)
      assert.ok(values[0]>0 && values[0]<.8*peak)
      assert.ok((top+1)/fps>=.06 && (top+1)/fps<=.11)
      assert.ok(values[top-1]>.6*peak && values[top+1]>.85*peak)
      assert.ok(values[Math.floor(.2*fps)]>.24*peak)
      assert.ok(values[Math.floor(.45*fps)]<.06*peak)
      assert.ok(values.every((v,i)=>!i|| (i<=top?v>=values[i-1]:v<=values[i-1])))
    }
  }
})
test('中高频短音同样平滑起势、圆润到顶、无硬跳和反弹',()=>{
  for(const [band,x] of [[spectrum(0,.4,0),.5],[spectrum(0,0,.4),.88]]){
    const e=new ShelfSpectrum(),motion=new RhythmMotion()
    for(let i=0;i<180;i++)motion.update(e.bands,0,1/60,'wave')
    const y=[]
    for(let i=0;i<36;i++){
      const t=1+i/60
      if(!i)e.ingest(band,t)
      if(i===2)e.ingest(spectrum(),t)
      const b=e.update(1/60,t,true)
      const f=motion.update(b,0,1/60,'wave')
      y.push(rhythmDisplacement(0,0,0,b,1,f,x))
    }
    const peak=Math.max(...y),top=y.indexOf(peak)
    assert.ok(y[0]>0 && y[0]<.3*peak)
    assert.ok((top+1)/60>=.08 && (top+1)/60<=.13)
    assert.ok(y[top-1]>.85*peak && y[top+1]>.9*peak)
    assert.ok(y.every((v,i)=>!i||(i<=top?v>=y[i-1]:v<=y[i-1])))
  }
})
test('左右声道等效，持续强低音不压住中高频，同音量换音也能触发',()=>{
  const e=new ShelfSpectrum()
  for(let i=0;i<30;i++){e.ingest(spectrum(1),i/30);e.update(1/30,i/30,true)}
  e.ingest(spectrum(1,.1,.08),1)
  const b=e.update(1/30,1,true)
  assert.ok(b.mid>2*b.low&&b.high>2*b.low)
  const a=new ShelfSpectrum()
  const note=new Float32Array(128)
  note[9]=1
  for(let i=0;i<30;i++){a.ingest(note,i/30);a.update(1/30,i/30,true)}
  const sustained=a.bands.mid
  note[9]=0;note[73]=1
  a.ingest(note,1)
  assert.ok(Math.abs(a.update(1/30,1,true).mid-sustained)<.001)
  note[73]=0;note[79]=1
  a.ingest(note,1+1/30)
  assert.ok(a.update(1/30,1+1/30,true).mid>1.6*sustained)
})
test('两种波纹由左至右突出低、中、高频，原版不受分频影响',()=>{
  const quiet={low:0,mid:0,high:0,activity:1}
  for(const style of ['wave','lift','legacy']){
    for(const [i,key] of ['low','mid','high'].entries()){
      const b={...quiet,[key]:.5}
      const frame={style:{wave:0,lift:0,legacy:0,[style]:1},bassBody:b.low,accents:b}
      const heights=[.12,.5,.88].map(x=>rhythmDisplacement(0,0,0,quiet,1,frame,x))
      if(style==='legacy')assert.deepEqual(heights,[0,0,0])
      else assert.ok(heights[i]>1.65*Math.max(...heights.filter((_,k)=>k!==i)))
    }
  }
})

function hit(fps){
  const m=new SpectrumEnvelope(),out=[]
  for(let i=0;i<fps*.6;i++){
    const t=i/fps
    if(i%(fps/30)===0)m.ingestBands(t<.2?.32:0,0,0,t)
    out.push(m.update(1/fps,t,true).low)
  }
  return out
}
test('首帧跟拍，鼓点停止后约 200ms 下降九成，不反弹，30/60/120 帧一致',()=>{
  const values=hit(30),peak=values[5]
  assert.ok(values[0]>.52*peak&&values[0]<.72*peak)
  assert.ok(values[1]>.85*peak)
  assert.ok(values[6]>.8*peak&&values[12]<.12*peak)
  for(const fps of [60,120]){
    const fast=hit(fps)
    values.forEach((y,i)=>assert.ok(Math.abs(y-fast[(i+1)*fps/30-1])<.0001))
  }
  values.slice(6).forEach((y,i)=>assert.ok(y>=0&&y<=values[5+i]))
})
test('左右声道一致，保留安静音乐和大于 1 的输入，防止空闲噪声及断流残留',()=>{
  function level(v,channel=0){
    const env=new SpectrumEnvelope(),signal=new Float32Array(128)
    signal[channel*64+2]=v
    signal[80]=NaN
    env.ingest(signal,0)
    const first=env.update(1/30,0,true).low
    for(let i=1;i<=30;i++)env.update(1/30,i/30,true)
    assert.equal(env.bands.low,0)
    assert.equal(env.bands.mid,0)
    return first
  }
  assert.equal(level(.6),level(.6,1))
  assert.equal(level(.002),0)
  assert.ok(level(.08)>.1&&level(4)>level(1)&&level(20)<1)
})
test('范围只影响外围，幅度可调，鼓点同时传递到左右，三种模式峰值受限',()=>{
  assert.equal(rhythmFalloff(0,0,.1),1)
  assert.ok(rhythmFalloff(10,0,.1)<.01)
  assert.ok(rhythmFalloff(10,1,.76)>.65)
  assert.equal(rhythmFalloff(100,3,1),1)
  for(const style of ['wave','lift','legacy']){
    const bass={low:.55,mid:0,high:0,activity:1}
    const frame={style:{wave:0,lift:0,legacy:0,[style]:1},bassBody:.55,accents:bass}
    for(const x of [0,.5,1]){
      const y=s=>rhythmDisplacement(0,0,1,bass,s,frame,x)
      assert.equal(y(0),0)
      assert.ok(y(.5)>0&&y(.5)<y(1)&&y(1)<y(2)&&y(2)<.55)
    }
  }
})
test('波纹中心直接跟拍，外围同帧起动并保留柔和余振',()=>{
  const bands={low:.5,mid:0,high:0,activity:1}
  const motion=new RhythmMotion()
  for(let i=0;i<90;i++)motion.update({...bands,low:0},0,1/30,'wave')
  const first=motion.update(bands,0,1/30,'wave')
  const height=(r,frame)=>rhythmDisplacement(r,0,0,bands,1,frame,.5)
  const sustained={...first,bassBody:first.accents.low}
  assert.equal(height(0,first),height(0,sustained))
  assert.ok(height(8,first)>0&&height(8,first)<height(8,sustained))
  bands.low=0
  const tail={...first,accents:bands}
  assert.equal(height(0,tail),0)
  assert.ok(height(8,tail)>0)
})
test('连续鼓点和关闭时三频位移连续，帧率不改变曲线',()=>{
  function sample(fps){
    const curve=new MusicCurve(), trace=[]
    for(let i=0;i<fps;i++){
      const t=i/fps
      const level=(t<.1||t>=.2&&t<.3||t>=.4&&t<.5) ? .6 : 0
      const b=curve.update(t>=.5?undefined:{low:level,mid:level*.8,high:level*.6},1/fps)
      if((i+1)%(fps/30)===0)trace.push({...b})
    }
    return trace
  }
  const base=sample(30)
  for(const fps of [60,120,240])sample(fps).forEach((b,i)=>{
    for(const key of ['low','mid','high'])assert.ok(Math.abs(b[key]-base[i][key])<.00001)
  })
  for(const key of ['low','mid','high']){
    for(const i of [2,8,14])assert.ok(base[i][key]>2*base[i+3][key])
    assert.ok(base.at(-1)[key]<.001)
  }
})
