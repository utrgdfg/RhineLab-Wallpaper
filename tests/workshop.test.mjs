import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const web = new URL('../web/', import.meta.url)
const project = JSON.parse(readFileSync(new URL('project.json', web), 'utf8'))

test('首次订阅沿用选定的展示、律动、媒体和交互设置', () => {
  const settings = Object.entries(project.general.properties)
    .filter(([,p]) => Object.hasOwn(p,'value')).map(([k,p]) => [k,p.value])
  assert.deepEqual(Object.fromEntries(settings), {
    mode:'archive', bootsequence:true, autothemebytime:true, daystart:7, nightstart:19,
    dark:false, quality:'high', glass:'classic', rhythm:'wave', rhythmstrength:100,
    rhythmrange:76, media:true, history:true, hud:true, controls:false, marginleft:6,
    marginright:0, mousefollow:true, mousedrag:false, hdcover:true, idlewave:true,
    idleamount:100, infinityrhythm:false, ringidle:true, tourminutes:1, tourrandom:false,
    corefollow:true, detailtilt:true, infinitylabels:true, infinityfollow:false, detailnotes:false
  })
})

test('工坊介绍与属性栏保留仓库地址，预览动图符合大小限制', () => {
  const repo = 'https://github.com/utrgdfg/RhineLab-Wallpaper'
  assert.ok(project.description.includes(repo))
  assert.ok(project.general.properties.repository.text.includes(']('+repo+')'))
  const gif = readFileSync(new URL(project.preview,web))
  assert.equal(gif.toString('ascii',0,6),'GIF89a')
  assert.equal(gif.readUInt16LE(6),gif.readUInt16LE(8))
  assert.ok(gif.readUInt16LE(6)<=256 && gif.length<=1000000)
})
