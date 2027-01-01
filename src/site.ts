import {readdirSync,readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {api} from './api.ts'
import type {Store} from './store.ts'
import {check} from './store.ts'
export function siteApp(s:Store,dir='dist'){
 const app=api(s)
 const assets=new Map<string,Buffer>()
 for(const area of ['','admin/']){
  for(const file of area?['overview','list','detail','release','orders','audit','settings','adminlogin']:['index','login','recover','success','purchase','licenses','download','activate','terms','privacy','risk','contact','refund','maintenance','404','500']){
   for(const ext of ['html','css','js']){
    const key=area+(ext==='js'?'site':file)+'.'+ext
    assets.set('/'+key,readFileSync(resolve(dir,key)))
   }
  }
 }
 for(const f of readdirSync(resolve(dir,'fonts')))if(/^[a-z0-9-]+\.woff2$/i.test(f))assets.set('/fonts/'+f,readFileSync(resolve(dir,'fonts',f)))
 for(const file of ['app.svg','inverse.svg','night.svg','day.svg','mail.png','favicon.ico','favicon.svg','apple-touch-icon.png'])
  assets.set('/brand/'+file,readFileSync(resolve(dir,'brand',file)))
 app.after(err=>{
 if(err)throw err
 app.get('/*',async (req,rep)=>{
  if(s.cfg.dynamic){
   const admin=req.host===new URL(s.cfg.adminOrigin).host
   const path=req.url.split('?')[0]
   if(!path.startsWith('/fonts/')&&!path.startsWith('/brand/')&&admin!==path.startsWith('/admin/'))return rep.code(404).send()
  }
  let path=req.url.split('?')[0]
  if(path==='/')path='/index'
  if(path==='/admin/'||path==='/admin')path='/admin/overview'
  if(!path.includes('.'))path+='.html'
  const asset=assets.get(path)
  if(!asset)return rep.code(404).type('text/html; charset=utf-8').send(assets.get('/404.html'))
  rep.header('Cache-Control','no-store')
  if(path.startsWith('/admin/')&&path.endsWith('.html')&&path!=='/admin/adminlogin.html'){
   const cookie=req.cookies['__Host-session']
   if(!cookie||!(await s.cfg.pool.query('select 1 from sessions where id=$1 and admin=true and expires>now()',[s.v.mac('session',cookie)])).rowCount)
    return rep.redirect('/admin/adminlogin')
  }
  if(path.startsWith('/brand/'))return rep.type(path.endsWith('.svg')?'image/svg+xml':path.endsWith('.ico')?'image/x-icon':'image/png').send(asset)
  if(path.endsWith('.woff2'))return rep.type('font/woff2').send(asset)
  return rep.type((path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript')+'; charset=utf-8').send(asset)
 })
 })
 return app
}
