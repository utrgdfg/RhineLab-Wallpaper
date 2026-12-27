import test from 'node:test'
import assert from 'node:assert/strict'
import {createTour} from '../src/tour.mjs'
import {readFileSync} from 'node:fs'

const specs=JSON.parse(readFileSync(new URL('../web/project.json',import.meta.url))).general.properties
const defaults=Object.fromEntries(Object.entries(specs).map(([key,s])=>[key,s.value]))
test('档案袋可直接选择，默认巡展一分钟一幕，手动操作推迟切换',()=>{
  assert.ok(specs.mode.options.some(o=>o.value==='detail'))
  assert.equal(defaults.infinityrhythm,false)
  assert.equal(specs.tourminutes.min,1)
  assert.equal(specs.tourminutes.max,60)
  assert.equal(defaults.tourminutes,1)
  assert.equal(specs.tourtime,undefined)
  const tour=createTour()
  tour.schedule(0,defaults)
  assert.equal(tour.next(59,'archive',defaults),undefined)
  assert.equal(tour.next(60,'archive',defaults),'detail')
  tour.schedule(75,defaults)
  assert.equal(tour.next(120,'detail',defaults),undefined)
  assert.equal(tour.next(135,'detail',defaults),'optics')
  assert.equal(tour.next(195,'optics',defaults),'infinity')
  assert.equal(tour.next(255,'infinity',defaults),'archive')
})
test('随机巡展无相邻重复，时长上下限和最小间隔生效',()=>{
  for(const n of [0,.33,.99999]){
    const tour=createTour(()=>n),prefs={tourminutes:1,tourrandom:true}
    let mode='archive',t=0
    const seen=new Set([mode])
    tour.schedule(t,prefs,true)
    for(let i=0;i<12;i++){
      assert.equal(tour.next(t+59.9,mode,prefs),undefined)
      t+=75
      const next=tour.next(t,mode,prefs)
      assert.ok(next&&next!==mode)
      seen.add(mode=next)
      if(i===2)assert.equal(seen.size,4)
    }
  }
  const fast=createTour(()=>0),slow=createTour(()=>.99999)
  const four={tourminutes:4,tourrandom:true}
  fast.schedule(0,four,true)
  assert.equal(fast.next(179.9,'archive',four),undefined)
  assert.ok(fast.next(180,'archive',four))
  slow.schedule(0,four,true)
  assert.equal(slow.next(299.9,'archive',four),undefined)
  assert.ok(slow.next(300,'archive',four))
})
