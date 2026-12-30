import {chromium} from 'playwright'
import {readdirSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const out=resolve('.build/v71/ref'),root=resolve('docs/specs/MoneyAgent官网和客户端_总开工包_V1.0_20261230/设计稿/MoneyAgent官网和客户端设计稿_V7.1_20261230/页面')
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
mkdirSync(out,{recursive:true})
const rows=[]
try{
 for(const f of readdirSync(root).filter(x=>x.endsWith('.html')).sort()){
  const isApp=f.startsWith('客户端')
  for(const width of (isApp?[1440,1180,900,390]:[1440,390])){
   const height=isApp&&width<1440?760:900
   const page=await browser.newPage({viewport:{width,height},locale:'zh-CN',reducedMotion:'reduce'})
   const errors=[]
   page.on('pageerror',e=>errors.push(e.name))
   await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort())
   await page.goto(pathToFileURL(resolve(root,f)).href)
   await page.waitForTimeout(150)
   const info=await page.evaluate(async()=>{await document.fonts.ready;return [document.body.innerText.length,document.documentElement.scrollWidth]})
   const key=f.split('.')[0].split('_').slice(0,2).join('_')+'-'+width
   await page.screenshot({path:out+'/'+key+'.png',fullPage:!isApp,animations:'disabled',timeout:9000})
   await page.close()
   rows.push({key,width,height,info,errors})
   writeFileSync(out+'/ref.json',JSON.stringify(rows))
  }
  console.log(f,rows.length)
 }
}finally{await browser.close()}
