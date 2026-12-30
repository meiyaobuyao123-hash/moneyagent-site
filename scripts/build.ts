import {cpSync,readFileSync as read,writeFileSync as save,existsSync,mkdirSync} from 'node:fs'
import {load} from 'cheerio'
import {build} from 'esbuild'
import {gzipSync} from 'node:zlib'
import {productionSite} from '../src/public-config.ts'
import {site as preview,supplementary} from '../site.config.ts'
const prod=process.argv.includes('--production')||process.env.NODE_ENV==='production'
const dir=prod?'dist-production':'dist'
const site=prod?productionSite(process.env):preview
if(prod)supplementary.contact[1]=site.contact
const source=(name:string)=>read('pages/'+name,'utf8')
mkdirSync(dir,{recursive:true})
cpSync('pages/fonts/files',dir+'/fonts',{recursive:true})
cpSync('pages/brand',dir+'/brand',{recursive:true})
const common=source('material.css')+'\n'+source('common.css')+'\n'+source('fonts/字体.css').replaceAll('./files/','/fonts/')
function output(name:string,data:string){
 if(/<script(?![^>]+src=")|\son\w+=|support\.js|x-dc|sc-(?:if|for)|\{\{|data-ph|javascript:|https?:\/\//i.test(data))throw Error('存在未处理的预览、外部地址或脚本 '+name)
 mkdirSync(dir,{recursive:true});save(dir+'/'+name,data)
}
const titles:Record<string,string>={index:'MoneyAgent',purchase:'购买',success:'付款成功',login:'登录',recover:'找回授权码',mail:'授权码邮件',licenses:'我的授权',download:'下载',overview:'概览',list:'授权',detail:'授权详情',release:'发布版本',orders:'订单',audit:'操作记录',settings:'设置',adminlogin:'后台登录'}
const admin=['overview','list','detail','release','orders','audit','settings','adminlogin']
for(const key of [...Object.keys(titles),...Object.keys(supplementary)]){
 const isAdmin=admin.includes(key)
 if(isAdmin&&!existsSync('src/web/admin.ts'))continue
 const aux=supplementary[key],template=aux?'download':existsSync('pages/'+key+'.html')?key:'overview'
 const $=load(source(template+'.html'),null,false)
 if(aux){
  $('main').empty().append('<article class="w document"><h1 class="h2"></h1><p></p><a class="bt" href="/">返回首页</a></article>')
  $('main h1').text(aux[0]);$('main p').text(aux[1])
  if(['privacy','terms','risk','refund'].includes(key)&&!site.reviewed)$('main p').after('<p>草稿，尚未确认。</p>')
  if(key==='activate')$('main a').before('<a class="bt b2" id="open">打开 MoneyAgent</a> ')
 }
 if(isAdmin){
  $('.sb a').each((i,e)=>{$(e).attr('href','/admin/'+['overview','orders','list','release','audit','settings'][i])})
  if(key!=='adminlogin')$('main').attr('hidden','')
  if(key==='detail')$('main>a').attr('href','/admin/list')
  if(key==='list'||key==='release')$('tbody tr').slice(1).remove()
  if(key==='list')$('main>div:last-child p').text('后台不会收到用户的 Key、持仓和聊天内容。')
  if(key==='release'){$('main>p').remove();$('.g2 .pill').text('等待核验')}
  if(key==='overview'){$('main>section>div').empty();$('.vl').remove();$('.kp b,.tt .sub,.pn b,.bars').empty()}
  if(key==='detail')$('.ev').empty()
  if(key==='adminlogin')$('.sb').remove()
  $('a[href^=后台]').attr('href','/admin/list')
 }
 if(isAdmin&&key!==template)$('main').html('<h1>'+titles[key]+'</h1><div id="extras"></div>')
 $('[data-cfg]').each((_,e)=>{$(e).text(String(site[$(e).attr('data-cfg') as keyof typeof site]))})
 if(!site.filing)$('[data-cfg=filing]').remove()
 for(const [label,path] of Object.entries({用户协议:'terms',隐私政策:'privacy',退款规则:'refund',风险说明:'risk',联系客服:'contact'})){
  $('a').filter((_,e)=>$(e).text().includes(label)).attr('href','/'+path)
 }
 if(key==='purchase'&&prod){
  $('[data-option=pays]').closest('section').remove()
  $('[data-view=isLate]').remove()
  $('[data-act=go]').text('提交订单')
  $('[data-view=isScan]').html('<div class="qr"><h2 tabindex="-1" class="h3">订单已提交</h2><p>请将订单号提供给客服，核实收款后此页自动显示授权码。</p><p>订单号 <b data-field="number"></b></p><p>联系客服 <b data-field="contact"></b></p></div>')
  $('[data-option=plans]').slice(0,3).remove()
  $('[data-field=sum]').text(site.price)
 }
 if(key==='download')$('a').filter((_,a)=>$(a).text().includes('1.0.0')).attr('href','/api/download')
 if(key==='success')$('[data-cfg=order]').attr('data-field','order').text('')
 if(key==='mail')$('[data-cfg=order]').attr('data-field','order')
 if(key==='mail'||key==='success')$('a').filter((_,e)=>$(e).text().includes('前往激活')).attr('href','/activate')
 if(key==='login'||key==='success')$('[data-view=b] .lg2').append('<button type="button" data-act="resend" class="lk" disabled>重新发送</button>')
 const html=$.html().replaceAll('1.0.0',site.version).replace(/[\t ]+\n/g,'\n')
 const area=isAdmin?'admin/':''
 const title=aux?aux[0]:titles[key]
 const css=source(template+'.css')+'\n'+common+(isAdmin&&existsSync('pages/admin.css')?'\n'+source('admin.css'):'')
 const js=key==='mail'?'':'<script defer src="/'+area+'site.js"></script>'
 const robots=isAdmin||!prod?'<meta name="robots" content="noindex,nofollow">':''
 mkdirSync(dir+'/'+area,{recursive:true})
 output(area+key+'.html','<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+robots+'<link rel="icon" href="/brand/favicon.ico"><link rel="icon" type="image/svg+xml" href="/brand/favicon.svg"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png"><title>'+title+'</title><link rel="stylesheet" href="/'+area+key+'.css">'+js+'</head><body data-page="'+key+'">'+html+(js?'<div id="status" role="status" aria-live="polite"></div>':'')+'</body></html>')
 output(area+key+'.css',css)
}
for(const [entry,to] of [['app','site'],['admin','admin/site']]){
 if(!existsSync('src/web/'+entry+'.ts'))continue
 const outfile=dir+'/'+to+'.js'
 await build({entryPoints:['src/web/'+entry+'.ts'],outfile,minify:true,bundle:true,platform:'browser',target:'es2022'})
 const size=gzipSync(read(outfile)).length
 if(size>60000)throw Error('脚本体积超标')
 console.log(to,size,'bytes gzip')
}
