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
