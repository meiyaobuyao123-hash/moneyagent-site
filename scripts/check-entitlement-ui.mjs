// Real client components, isolated host messages, no model or account access.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {mkdirSync} from 'node:fs'
const desk=resolve(process.env.D,'frontend'),core=resolve(process.env.C,'packages/ui/src')
const root='https://ui.invalid'
const out=resolve('.build/authorization-ui')
mkdirSync(out,{recursive:true})
const js=async options=>(await build({...options,bundle:true,write:false,format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})).outputFiles[0].text
const gate=await js({entryPoints:[desk+'/entitlement.ts'],globalName:'gate'})
const panels=await js({stdin:{resolveDir:core,loader:'tsx',contents:`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {LicensePanel} from './license.tsx'
const host=async op=>{window.calls.push(op);return window.statusFixture}
createRoot(document.querySelector('main')).render(<>
<header className="tc-heading"><h1>设置</h1><LicensePanel call={host} header/></header>
<div className="tc-preferences"><aside><button>授权</button></aside><div><LicensePanel call={host}/></div></div></>)
`}})
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
try{
 const page=await browser.newPage({viewport:{width:960,height:680},reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'})
 const errors=[]
 page.on('pageerror',err=>errors.push(err.name))
 page.setDefaultTimeout(5000)
 await page.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.origin!==root){errors.push('external');return r.abort()}
  if(['/license.css','/index.html','/typography/hans.woff2','/typography/latin.woff2'].includes(u.pathname))return r.fulfill({path:desk+u.pathname})
  if(u.pathname==='/typography/%E5%AD%97%E4%BD%93.css'||/^\/typography\/files\/[a-z0-9-]+\.woff2$/.test(u.pathname))return r.fulfill({path:desk+decodeURIComponent(u.pathname)})
  if(u.pathname==='/material.css')return r.fulfill({path:core+'/material.css'})
  if(u.pathname==='/style.css')return r.fulfill({path:core+'/style.css'})
  if(u.pathname==='/panel')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><div class="tc-shell"><nav class="tc-rail"></nav><main class="tc-screen"></main></div>'})
  if(u.pathname==='/app.js')return r.fulfill({contentType:'application/javascript',body:gate+`;
  window.calls=[];window.mode="UNACTIVATED";
  window.__TAURI_INTERNALS__={invoke:async(name,p)=>{
    if(name==="trading"){
     const op=p.request.input.op
     calls.push(op)
     if(op==="events")return {items:[{id:"unit",rev:7,fields:{symbol:"BTC"},paper:{qty:1}}]}
     if(op==="flatten"&&p.request.input.rev===7)return {}
     throw Error("unknown")
    }
    if(name!=="authorization")throw Error("unexpected")
    calls.push(p.op)
    if(p.op==="check"&&window.renewed)window.mode="ACTIVE"
    return {state:window.mode,online:true,deadline:null}
  }};gate.showLicenseGate()`})
  return r.fulfill({body:''})
 })
 const snap=async name=>{await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'})}
 await page.goto(root+'/index.html')
 const main=page.locator('#license-gate')
 await main.waitFor()
 await page.waitForFunction(()=>window.calls.includes('status'))
 assert.ok(await page.locator('#trading-shell').evaluate(el=>el.inert))
 assert.ok(await main.locator('[data-act=go]').isDisabled())
 for(const [mode,text] of Object.entries({OTHER_MAC:'其他设备',DAMAGED:'校验失败',ENDED:'已停用',EXPIRED:'授权已到期',WINDDOWN:'只能减仓',EXPIRED_WINDDOWN:'只能减仓'})){
  await page.evaluate(m=>{window.mode=m;window.dispatchEvent(new Event('license-change'))},mode)
  await main.getByText(text).first().waitFor()
  if(mode.includes('WINDDOWN'))await main.getByText('模拟平仓').waitFor()
  await snap(mode)
 }
 page.once('dialog',d=>d.accept())
 await main.getByText('模拟平仓').click()
 await main.getByText('正在平仓').waitFor()
 await page.evaluate(()=>{window.renewed=true;window.dispatchEvent(new Event('focus'))})
 await main.waitFor({state:'hidden'})
 assert.ok(!await page.locator('#trading-shell').evaluate(el=>el.inert))
 const seq=await page.evaluate(()=>window.calls)
 assert.equal(seq.filter(x=>x==='flatten').length,1)
 assert.equal(seq.filter(x=>x==='check').length,1)
 assert.ok(!seq.some(x=>['resume','start'].includes(x)))
 console.log('PASS gate blocked entry, protected close, foreground renewal, no auto restart')
 await page.goto(root+'/panel')
 const status=async days=>page.evaluate(n=>{
  const t=Date.now()
  window.statusFixture={state:'ACTIVE',deadline:t+n*86400000,offlineUntil:t+30*86400000,activatedAt:t-90*86400000,online:true}
  window.dispatchEvent(new Event('license-change'))
 },days)
 await page.evaluate(()=>{window.calls=[]})
 await status(7)
 await page.addScriptTag({content:panels})
 const note=page.locator('.tc-license-note')
 await note.getByText('剩余 7 天').waitFor()
 await snap('seven')
 await status(1)
 await note.getByText('即将到期').waitFor()
 await snap('tomorrow')
 await page.getByRole('button',{name:'检查更新'}).click()
 await page.getByText('体验版暂不支持软件内更新').waitFor()
 assert.ok(await page.locator('#pref-授权').evaluate(el=>el.clientWidth>320&&el.scrollWidth<=el.clientWidth+1))
 await snap('updates')
 assert.ok(!await page.evaluate(()=>window.calls.includes('updates')))
 await status(120);await note.waitFor({state:'detached'})
 assert.deepEqual(errors,[])
 console.log('PASS days 7/1, updates placeholder, renewal clears notice')
}finally{await browser.close()}
