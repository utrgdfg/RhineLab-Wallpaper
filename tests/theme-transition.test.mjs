import test from 'node:test'
import assert from 'node:assert/strict'
import {ThemeWave} from '../src/scene/theme-motion.ts'
import {themeSweepState} from '../src/theme-transition.ts'

test('ThemeWave 支持斜向波浪扩散、涟漪脉冲、收敛快路径和立即切换', () => {
  const wave = new ThemeWave()
  assert.equal(wave.active(10), false)
  assert.equal(wave.background(10), 0)
  assert.equal(wave.pulse(10), 0)

  const origin = {row: 12, lane: 2}
  const near = {row: 12, lane: 2}
  const far = {row: 24, lane: 4}

  wave.set(true, 1.0, origin, false)
  assert.equal(wave.active(1.0), true)
  assert.equal(wave.startBackground, 0)
  assert.equal(wave.background(1.0), 0)
  assert.equal(wave.progress(1.0), 0)

  // 中途近处卡片先启动且先抬起波峰，远处卡片滞后跟进
  wave.beginFrame()
  const nearMid = wave.sample(near, 1.28)
  const farMid = wave.sample(far, 1.28)
  const nearRipple = wave.ripple(near, 1.28)
  const farRipple = wave.ripple(far, 1.28)
  assert.ok(nearMid > farMid, `near (${nearMid}) should lead far (${farMid})`)
  assert.ok(nearRipple > 0.7 && nearRipple <= 1.01, `unexpected nearRipple ${nearRipple}`)
  assert.ok(farRipple < nearRipple, `farRipple (${farRipple}) should lag nearRipple (${nearRipple})`)
  assert.ok(wave.pulse(1.46) > 0.9, 'background pulse peaks near midpoint')

  // 收敛后进入快路径，状态与涟漪归零
  assert.equal(wave.active(2.2), false)
  assert.equal(wave.background(2.2), 1)
  assert.equal(wave.progress(2.2), 1)
  assert.equal(wave.pulse(2.2), 0)
  assert.equal(wave.sample(far, 2.2), 1)
  assert.equal(wave.ripple(far, 2.2), 0)

  // 立即切换跳过过渡
  wave.set(false, 3.0, origin, true)
  assert.equal(wave.active(3.0), false)
  assert.equal(wave.background(3.0), 0)
  assert.equal(wave.ripple(near, 3.0), 0)
})

test('ThemeWave 半途反向打断时从当前位置无缝折返且不跳变', () => {
  const wave = new ThemeWave()
  const origin = {row: 10, lane: 1}
  wave.set(true, 0, origin, false)
  wave.beginFrame()
  const beforeBg = wave.background(0.45)
  const beforeCard = wave.sample(origin, 0.45)
  assert.ok(beforeBg > 0.2 && beforeBg < 0.8)
  assert.ok(beforeCard > 0.5 && beforeCard <= 1)

  wave.set(false, 0.45, origin, false)
  const rightAfterBg = wave.background(0.45)
  const rightAfterCard = wave.sample(origin, 0.45)
  assert.ok(Math.abs(rightAfterBg - beforeBg) < 1e-6)
  assert.ok(Math.abs(rightAfterCard - beforeCard) < 1e-6)
  assert.ok(wave.background(1.65) === 0)
})

test('themeSweepState 亮暗双向扫光方向相反、首尾淡出归零、回波滞后随行', () => {
  const d0 = themeSweepState(0, true)
  const dMid = themeSweepState(0.5, true)
  const d1 = themeSweepState(1, true)
  assert.equal(d0.beamX, -26)
  assert.equal(d1.beamX, 126)
  assert.equal(d0.beamOpacity, 0)
  assert.equal(d1.beamOpacity, 0)
  assert.equal(d0.flareOpacity, 0)
  assert.ok(d1.flareOpacity < 1e-6)
  assert.ok(dMid.beamOpacity > 0.9 && dMid.beamOpacity <= 0.94)
  assert.ok(dMid.echoOpacity > 0.5 && dMid.echoOpacity <= 0.58)
  assert.ok(dMid.flareOpacity > 0.2 && dMid.flareOpacity <= 0.24)
  assert.ok(dMid.echoX < dMid.beamX, 'echo lags behind beam when sweeping left-to-right')

  const l0 = themeSweepState(0, false)
  const lMid = themeSweepState(0.5, false)
  const l1 = themeSweepState(1, false)
  assert.equal(l0.beamX, 126)
  assert.equal(l1.beamX, -26)
  assert.ok(lMid.echoX > lMid.beamX, 'echo lags behind beam when sweeping right-to-left')
})
