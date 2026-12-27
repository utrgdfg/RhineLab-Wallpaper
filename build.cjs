const fs = require('node:fs'), path = require('node:path')
const {zipSync} = require('fflate')
const {buildSync} = require('esbuild')
const version = require('./package.json').version
// User-local mark is deliberately excluded from portable archives.
const personal = process.argv.includes('--local')
const out = path.resolve(personal ? 'dist/RhineLab-Wallpaper-local' : 'dist/RhineLab-Wallpaper')
const files = {}
const result = buildSync({
  entryPoints:['src/main.mjs'],bundle:true,format:'iife',platform:'browser',
  target:'chrome110',minify:true,legalComments:'inline',write:false,
  alias:personal ? {'@local-mark':path.resolve('.local/brand-official-fan.ts')} : {'@local-mark':path.resolve('src/scene/brand-official-fan.ts')},
  nodePaths:[path.resolve(path.dirname(require.resolve('three')),'../..')],
  outfile:'wallpaper.js',loader:{'.glb':'dataurl'}
})
for(const f of result.outputFiles) files[path.basename(f.path)] = f.contents
for(const file of ['index.html','project.json','preview.jpg']) files[file]=fs.readFileSync('web/'+file)
for(const file of ['LICENSE','THIRD_PARTY_NOTICES.md',...fs.readdirSync('licenses').map(x=>'licenses/'+x)])
  files[file]=fs.readFileSync(file)
if(personal) files['THIRD_PARTY_NOTICES.md']=Buffer.concat([files['THIRD_PARTY_NOTICES.md'],Buffer.from('\n本机自用版使用播放器旧版的莱茵生命标志复刻轮廓，版权归鹰角网络等权利方，未经许可请勿分发。\n')])
for(const [file,bytes] of Object.entries(files)){
  const full=path.join(out,file)
  fs.mkdirSync(path.dirname(full),{recursive:true})
  fs.writeFileSync(full,bytes)
}
if(!personal){
  const zip=zipSync(files,{level:6,mtime:new Date(2026,11,19)})
  fs.writeFileSync('dist/RhineLab-Wallpaper-'+version+'.zip',zip)
}
console.log(out,Object.keys(files).length)
