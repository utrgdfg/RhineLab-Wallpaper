import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const THREE = require('three')
const { outputFiles } = require('esbuild').buildSync({
  stdin: {
    resolveDir: fileURLToPath(new URL('../src/scene/',import.meta.url)),
    contents: `export {sceneTargetOptions} from './quality-renderer'
      export {SharedDepthAO} from './shared-depth'
      export {FilmShot} from './film-shot'`
  },
  nodePaths: [resolve(dirname(require.resolve('three')), '../..')],
  bundle: true, platform: 'node', format: 'cjs', write: false
})
const mod = {}
new Function('module','require',outputFiles[0].text)(mod,require)
const { sceneTargetOptions, SharedDepthAO, FilmShot } = mod.exports

function device(depth, hdr, sdr, maxSamples = 16) {
  const gl = {
    RENDERBUFFER: 10, SAMPLES: 11, DEPTH_COMPONENT24: 0, RGBA16F: 1, RGBA8: 2,
    getInternalformatParameter(target,format,property) {
      assert.equal(target,gl.RENDERBUFFER)
      assert.equal(property,gl.SAMPLES)
      const samples = [depth,hdr,sdr][format]
      assert.ok(samples, 'queried unsupported format')
      return Int32Array.from(samples)
    }
  }
  return {
    getContext: () => gl, capabilities: { maxSamples },
    extensions: { has: name => name === 'EXT_color_buffer_float' && !!hdr }
  }
}

test('HDR uses the highest common count up to 4 regardless of driver ordering', () => {
  const gpu = device([2,4,8],[2,8,4],[8,4])
  assert.deepEqual(sceneTargetOptions(gpu,true),{type:THREE.HalfFloatType,samples:4})
  assert.deepEqual(sceneTargetOptions(gpu,false),{type:THREE.UnsignedByteType,samples:8})
  assert.equal(sceneTargetOptions(device([2,8],[4,2],[8]),true).samples,2)
  assert.equal(sceneTargetOptions(device([2,4],[4,2],[8],2),true).samples,2)
})

test('unsupported combinations never request incompatible depth and colour buffers', () => {
  assert.deepEqual(sceneTargetOptions(device([4],[2],[8,4]),true),
    {type:THREE.UnsignedByteType,samples:4})
  assert.deepEqual(sceneTargetOptions(device([2],null,[8,2]),true),
    {type:THREE.UnsignedByteType,samples:2})
  assert.equal(sceneTargetOptions(device([],[],[4]),true).samples,0)
})

test('close-up inherits negotiated samples, retaining depth testing without a depth copy', () => {
  for (const hdr of [null,[4]]) {
    const options = sceneTargetOptions(device([2,4],hdr,[2]),true)
    const target = new THREE.WebGLRenderTarget(1,1,options)
    const shot = new FilmShot(target)
    assert.equal(shot.target.samples,options.samples)
    assert.equal(shot.target.texture.type,options.type)
    assert.equal(shot.target.depthBuffer,true)
    assert.equal(shot.target.resolveDepthBuffer,false)
    shot.dispose()
    target.dispose()
  }
})

test('only the monochrome AO result is compacted, never the normal-aware input', () => {
  for (const compact of [false,true]) {
    const ao = new SharedDepthAO(new THREE.Scene(),new THREE.PerspectiveCamera(),64,64,32,compact)
    assert.equal(ao.ssaoRenderTarget.texture.format,THREE.RGBAFormat)
    assert.equal(ao.blurRenderTarget.texture.type,THREE.HalfFloatType)
    assert.equal(ao.blurRenderTarget.texture.format,compact ? THREE.RGFormat : THREE.RGBAFormat)
    assert.equal(ao.copyMaterial.fragmentShader.includes('texel.rrr'),compact)
    ao.dispose()
  }
})
