import fs from 'node:fs'
import {load} from 'cheerio'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import path from 'node:path'
const apex=process.argv.includes('--apex')
const buildDir=apex?'.build/apex':'.build/v71',base=apex?'/':'/moneyagent/',read=f=>fs.readFileSync(f,'utf8')
fs.mkdirSync(buildDir,{recursive:true})
const out=fs.mkdtempSync(buildDir+'/preview-')
const pages=fs.readdirSync('dist').filter(x=>/^[a-z0-9]+\.html$/.test(x)).sort()
assert.equal(pages.length,17)
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
for(const dir of ['fonts','brand'])fs.cpSync('dist/'+dir,out+'/'+dir,{recursive:true})
const client=read('src/web/client.ts')
const stub=read('scripts/preview-data.ts').replace("'../src/terms.ts'","'../terms.ts'").replace('declare function notice(text:string):void','')
const safe=client.slice(0,client.indexOf('export async function api'))+stub+'\n'+client.slice(client.indexOf('export function docState'))
let s=read('src/web/app.ts')
s=s.slice(0,s.indexOf("if(page==='activate')"))+s.slice(s.indexOf("if(page==='licenses')"))
s=s.replace(/addEventListener\('beforeunload'.*$/m,'').replace("const txn=prompt('请输入付款时的交易单号')","const txn='DEMO'")
 .replace("await navigator.clipboard.writeText(code);saved=true;field('copyText','已复制');notice('已复制')","notice('示例授权码无法激活设备。')")
 .replace("location.replace('/success')","location.replace('/success?days='+days())")
 .replace("location.reload()","notice('预览模式不会保存授权码。')")
 .replace('仅限本机体验，不会真实扣款。','仅供体验，不会真实扣款。')
 .replace("field('payText',conf.manual?'提交订单':'支付 '+amount+' 元')","field('payText','模拟支付 '+amount+' 元')")
 .replace("notice('申请已提交，请等待审核。')","notice('演示模式不会发起退款。')")
 .replace("const r=await api('pin',{email:email.value})","notice('功能预览不发送验证码。');const r={ok:true}")
 .replace(/'\/(purchase|licenses|login|activate|success|download)/g,"'"+base+"$1")
const init=[
 'document.querySelectorAll("details.menu a").forEach(a=>a.addEventListener("click",()=>a.closest("details")?.removeAttribute("open")));',
 'const statusBox=document.getElementById("status");if(statusBox){let timer;new MutationObserver(()=>{clearTimeout(timer);if(statusBox.textContent)timer=setTimeout(()=>statusBox.replaceChildren(),3500)}).observe(statusBox,{childList:true})}'
].join('\n')
const js=await build({stdin:{contents:init+'\n'+s,loader:'ts',resolveDir:path.resolve('src/web')},write:false,bundle:true,platform:'browser',minify:true,target:'es2022',plugins:[{name:'preview',setup(b){b.onLoad({filter:/\/web\/client\.ts$/},()=>({contents:safe,loader:'ts',resolveDir:path.resolve('src/web')}))}}]})
const result=js.outputFiles[0].text
assert(!/fetch\(|\.cookie\b|localStorage|sessionStorage|XMLHttpRequest|sendBeacon|moneyagent:|\/api\/|https?:\/\/|\.clipboard\b|\bprompt\(|\/admin\b/i.test(result))
if(apex)assert(!/\/moneyagent\/|ai100trading\.cn/i.test(result))
fs.writeFileSync(out+'/site.js',result)
const styleExtra=read('scripts/preview.css')
for(const file of pages){
 const $=load(read('dist/'+file))
 const key=$('body').attr('data-page'),route=file.slice(0,-5)
 $('script').remove()
 if(key!=='mail')$('head').append('<script defer src="'+base+'site.js?v='+digest(result).slice(0,12)+'"></script>')
 const css=read('dist/'+route+'.css').replaceAll('url(/fonts/','url('+base+'fonts/').replaceAll('url(/brand/','url('+base+'brand/')+'\n'+styleExtra
 fs.writeFileSync(out+'/'+route+'.css',css)
 $('link[rel=stylesheet]').attr('href','/'+route+'.css?v='+digest(css).slice(0,12))
 $('[href],[src]').each((_,e)=>{
  const el=$(e),k=el.is('[href]')?'href':'src',v=el.attr(k)
  if(v.startsWith('#')||(!apex&&v.startsWith(base)))return
  assert(v.startsWith('/')&&!v.startsWith('//')&&!/^\/(admin|api)\b/.test(v),v)
  el.attr(k,base+v.slice(1))
 })
 for(const id of ['em','otp','rc','saveCode','no','amt'])$('#'+id).attr({readonly:'',autocomplete:'off'}).removeAttr('value')
 $('form').removeAttr('action')
 if(key==='activate')$('#open').attr('aria-disabled','true').text('预览不开放激活')
 if(key==='purchase'){
  $('[data-view=isScan] .qr h2').text('模拟付款 · 不会真实扣款')
  $('[data-cfg=qr]').text('演示')
 }
 if(key==='login')$('[data-view=b] a.bt').text('查看示例授权')
 if(key==='mail'){$('[data-cfg=order]').text('DEMO-01');$('[data-field=code]').text('MA-••••-••••-••••-示例')}
 $('body').prepend('<div class="ma-state" id="preview">功能预览 · 不会付款、发信或激活，暂未开放下载 · 真实资金交易将在后续版本提供</div>')
 fs.writeFileSync(out+'/'+file,$.html())
}
const all=fs.readdirSync(out,{recursive:true}).filter(x=>fs.statSync(out+'/'+x).isFile()).sort()
assert(all.every(x=>/^(?:[a-z0-9]+\.(?:html|js|css)|fonts\/[a-z0-9-]+\.woff2|brand\/[a-z0-9-]+\.(?:svg|png|ico))$/.test(x)))
for(const page of pages){
 const $=load(read(out+'/'+page))
 if(apex)assert(!/\/moneyagent\/|ai100trading\.cn/i.test($.html()))
 for(const a of $('[href],[src]').toArray()){
  const val=$(a).attr('href')??$(a).attr('src')
  if(val.startsWith('#'))continue
  assert(val.startsWith(base),val)
  const name=val.slice(base.length).split(/[?#]/)[0]||'index'
  assert(all.includes(name)||all.includes(name+'.html'),val)
 }
 assert.equal($('input[type=password],input[type=email]:not([readonly])').length,0)
}
fs.writeFileSync(buildDir+'/checksums',all.map(f=>digest(fs.readFileSync(out+'/'+f))+'  '+f).join('\n')+'\n')
fs.writeFileSync(buildDir+'/current',out)
console.log('HTML',pages.length,'files',all.length,'js bytes',result.length)
