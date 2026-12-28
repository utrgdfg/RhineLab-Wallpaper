import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {scheduledDark, createThemeSchedule} from '../src/theme-schedule.mjs'

const at = (hour, minute = 0) => new Date(2026, 11, 29, hour, minute, 0)

test('scheduledDark 覆盖常规昼夜、跨午夜反转、相等回退与越界截断', () => {
  // 默认 7:00 亮、19:00 暗
  assert.equal(scheduledDark(at(0, 0), 7, 19), true)
  assert.equal(scheduledDark(at(6, 59), 7, 19), true)
  assert.equal(scheduledDark(at(7, 0), 7, 19), false)
  assert.equal(scheduledDark(at(12, 30), 7, 19), false)
  assert.equal(scheduledDark(at(18, 59), 7, 19), false)
  assert.equal(scheduledDark(at(19, 0), 7, 19), true)
  assert.equal(scheduledDark(at(23, 59), 7, 19), true)

  // 跨午夜反转：22:00 亮、6:00 暗
  assert.equal(scheduledDark(at(5, 59), 22, 6), false)
  assert.equal(scheduledDark(at(6, 0), 22, 6), true)
  assert.equal(scheduledDark(at(21, 59), 22, 6), true)
  assert.equal(scheduledDark(at(22, 0), 22, 6), false)

  // 起止相同返回 null（不强制覆盖）
  assert.equal(scheduledDark(at(10, 0), 8, 8), null)

  // 越界小时安全截断
  assert.equal(scheduledDark(at(0, 0), -5, 30), false)
  assert.equal(scheduledDark(at(23, 0), -5, 30), true)
})

test('createThemeSchedule 支持默认开启、关闭回退、临时手切与跨时段接管', () => {
  const s = createThemeSchedule()
  const prefs = {autothemebytime: true, daystart: 7, nightstart: 19, dark: false}

  // 早上 8 点自动亮，晚上 21 点自动暗
  assert.equal(s.resolve(prefs, at(8)), false)
  assert.equal(s.resolve(prefs, at(21)), true)

  // 晚上 21 点手动切亮，同一夜间时段内保持亮色
  assert.equal(s.setManualOverride(false, prefs, at(21)), false)
  assert.equal(s.resolve(prefs, at(23)), false)
  assert.equal(s.resolve(prefs, at(3)), false)

  // 跨入早上 7 点白天时段，清除临时覆盖并自动接管
  assert.equal(s.resolve(prefs, at(7)), false)
  // 再到下一个晚上 19 点，已无覆盖，自动变暗
  assert.equal(s.resolve(prefs, at(19)), true)

  // clearOverride 立即按时间表生效
  s.setManualOverride(false, prefs, at(20))
  assert.equal(s.resolve(prefs, at(20)), false)
  s.clearOverride()
  assert.equal(s.resolve(prefs, at(20)), true)

  // 关闭自动切换后回退手动 dark
  const manual = {...prefs, autothemebytime: false, dark: true}
  assert.equal(s.resolve(manual, at(12)), true)
  assert.equal(s.resolve({...manual, dark: false}, at(23)), false)
})

test('web/project.json 默认开启自动切换且 order 连续无重复', () => {
  const props = JSON.parse(readFileSync(new URL('../web/project.json', import.meta.url))).general.properties
  assert.equal(props.autothemebytime.value, true)
  assert.equal(props.daystart.value, 7)
  assert.equal(props.daystart.condition, 'autothemebytime.value == true')
  assert.equal(props.nightstart.value, 19)
  assert.equal(props.nightstart.condition, 'autothemebytime.value == true')
  assert.equal(props.dark.value, false)
  assert.equal(props.dark.condition, 'autothemebytime.value == false')

  const orders = Object.values(props).map(p => p.order).sort((a, b) => a - b)
  assert.deepEqual(orders, Array.from({length: orders.length}, (_, i) => i))
})
