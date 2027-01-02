import {readFileSync as read} from 'node:fs'
const escape=(t:string)=>t.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export function mailPage(origin:string,info:Record<string,string>){
 const html=read('dist/mail.html','utf8')
 const fields={...info,price:info.price||'—',order:info.order||'—',start:info.start||'—',until:info.until||'永久'}
 return html.replace(/<link rel="stylesheet" href="\/mail.css">/,()=>'<style>'+read('dist/mail.css','utf8')+'</style>')
 .replace(/<span[^>]+data-(?:field|cfg)="(\w+)"[^>]*>[^<]*<\/span>/g,(_,k:string)=>'<span>'+escape((fields as Record<string,string>)[k]||'—')+'</span>')
 .replaceAll('href="/activate"','href="'+origin+'/activate#'+encodeURIComponent(info.code)+'"')
 .replaceAll('href="/','href="'+origin+'/')
}

type Identity=import('./outbox.ts').Identity
export function withIdentity(html:string,account:Identity){
 const label=[account.company,account.contact,account.filing].filter(Boolean).join('　')
 if(!label)return html
 const footer='<p style="color:#475569;text-align:center;font:13px/1.6 sans-serif;margin:18px 24px">'+escape(label)+'</p>'
 return html.replace('</body>',()=>footer+'</body>')
}
export function noticePage(type:string,text:string,account:Identity){
 const rows=text.split('\n').filter(Boolean).map(s=>'<p style="margin:0 0 12px">'+escape(s)+'</p>').join('')
 return withIdentity('<!doctype html><html lang="zh-CN"><body style="margin:0;padding:32px 16px;background:#f5f6f8;color:#182035;font:16px/1.6 -apple-system,sans-serif"><main style="max-width:576px;margin:auto;background:white;border-radius:16px;padding:32px"><b style="color:#285be3">MoneyAgent</b><h1 style="font-size:22px;margin:24px 0 16px">'+escape(type)+'</h1>'+rows+'</main></body></html>',account)
}
