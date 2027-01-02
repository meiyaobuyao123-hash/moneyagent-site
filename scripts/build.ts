import {cpSync,readFileSync as read,writeFileSync as save,existsSync,mkdirSync} from 'node:fs'
import {load} from 'cheerio'
import {build} from 'esbuild'
import {gzipSync} from 'node:zlib'
import {productionSite} from '../src/public-config.ts'
import {site as preview,supplementary} from '../site.config.ts'
const prod=process.argv.includes('--production')||process.env.NODE_ENV==='production'
const dir=prod?'dist-production':'dist'
const site=prod?productionSite(process.env):preview
const live=prod&&process.env.EDGE==='nginx'
if(prod)supplementary.contact[1]=site.contact
const source=(name:string)=>read('pages/'+name,'utf8')
mkdirSync(dir,{recursive:true})
cpSync('pages/fonts/files',dir+'/fonts',{recursive:true})
cpSync('pages/brand',dir+'/brand',{recursive:true})
const common=source('material.css').replace(/\.sb\{/g,'.fx.sb{').replace(/\.tb\{/g,'.ap .tb{').replace(/\.mn\{/g,'.ap .mn{')+'\n'+source('common.css')+'\n'+source('fonts/字体.css').replaceAll('./files/','/fonts/')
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
 const designed=existsSync('pages/'+key+'.part.html')
 if(designed){
  $('main').html(source(key+'.part.html'))
  if(!live&&key==='contact'&&!/^[^ @]+@[^ @]+\.[^ @]+$/.test(site.contact)){
   $('.contact-form,.contact-info').remove()
   if(prod&&site.contact)$('.dc7 section').last().append($('<p class="support-alternative">').text(site.contact))
   $('.dc7 .g7').css('display','block')
  }
 }else if(aux){
  $('main').empty().append('<article class="w document"><h1 class="h2"></h1><p></p><a class="bt" href="/">返回首页</a></article>')
  $('main h1').text(aux[0]);$('main p').text(aux[1])
  if(['privacy','terms','risk','refund'].includes(key)&&!site.reviewed)$('main p').after('<p>草稿，尚未确认。</p>')
  if(key==='activate')$('main a').before('<a class="bt b2" id="open">打开 MoneyAgent</a> ')
 }
 if(isAdmin){
  $('.sb a').each((i,e)=>{$(e).attr('href','/admin/'+['overview','orders','list','release','audit','settings'][i])})
  $('.sb a').each((_,e)=>{
   const current=$(e).attr('href')==='/admin/'+(key==='detail'?'list':key)
   $(e).toggleClass('on',current)
   if(current)$(e).attr('aria-current','page');else $(e).removeAttr('aria-current')
  })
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
 $('header a,nav a,details.menu a').filter((_,a)=>$(a).text().trim()==='下载').attr('href','/download')
 if(!site.company||site.company==='主体名称'){
  const node=$('[data-cfg=company]')
  node.each((_,n)=>{const prev=$(n).get(0)?.prev;if(prev&&prev.type==='text')prev.data=prev.data.replace(/©\s*\d{4}/,'©')})
  node.text('MoneyAgent').removeClass('ph')
 }
 if(!live&&(!site.filing||site.filing==='备案号'))$('[data-cfg=filing]').remove()
 for(const [label,path] of Object.entries({用户协议:'terms',隐私政策:'privacy',退款规则:'refund',风险说明:'risk',联系客服:'contact'})){
  $('a').filter((_,e)=>$(e).text().includes(label)).attr('href','/'+path)
 }
 if(key==='purchase'){
  $('.pk').html([3,7,30,90,180,365].map((n,i)=>'<button type="button" data-option="plans" data-index="'+[0,1,2,2,2,3][i]+'" data-days="'+n+'"><b>'+(n===365?'一年':n+' 天')+'</b><span data-field="p.price"></span></button>').join(''))
  $('.cu').parent().removeAttr('data-view').attr('data-custom','')
  $('.cu').prepend('<div class="day-ruler"><div aria-hidden="true">'+Array.from({length:81},()=>'<i></i>').join('')+'</div></div>')
  $('.cu input[type=range]').attr({min:'0',max:'354'}).appendTo('.day-ruler')
  $('.cu1 .sub').text('3 天、7 天或 8 至 365 天')
  $('#dn').before('<button type="button" data-step="-1" aria-label="减少一天">−</button>').after('<button type="button" data-step="1" aria-label="增加一天">+</button>')
  $('[data-field=cardCode]').text('MA-****-****-****-****')
  const term=$('.pk').closest('section').addClass('plan-card')
  term.find('h2').after('<div class="quote-head"><strong data-field="len"></strong><div>日均<br><b data-field="per"></b> 元</div></div>')
  $('.day-ruler').insertBefore('.pk')
  $('.day-ruler').after('<div class="ruler-labels"><span>3 天</span><span>左右拖动选择时长，时间越长日均价格越低</span><span>一年</span></div>')
  $('.cu1 label').text('自定义天数')
  $('.cu1 .sub').text('360 天起按一年计价。')
  $('.od > div').has('[data-field=per]').remove()
  const groups=$('.fm > section').has('.op')
  groups.wrapAll('<div class="option-card"></div>')
  $('.fm .to .bt').removeAttr('style')
  $('.by .sg2').insertBefore('.by .lead')
 }
 if(live){
  if(['terms','risk','privacy','refund'].includes(key)){
   $('main span.ph').each((_,n)=>{
    const value=$(n).text()
    const replacements:Record<string,string>={'待定':'2027 年 1 月 1 日','草稿，待律师审核':'','以支付渠道为准，待定':'以支付渠道为准','期限待定':'仅限提供服务和依法留存所需的期限','限制地区清单待律师确认':'请先核对所在地与平台的使用限制。','待律师确认：责任上限、适用法律与争议处理方式':'如有争议，请通过客服协商；适用法律另有规定的，依其规定。','主体名称':'MoneyAgent','客服邮箱':'官网的联系客服页面'}
    if(value==='主体名称')$(n).attr('data-cfg','company')
    if(Object.hasOwn(replacements,value))$(n).text(replacements[value]).removeClass('ph')
   })
  }
  if(key==='contact')$('.contact-info dl').remove()
  if(key==='index'||key==='risk'){
   const place=key==='index'?$('details').filter((_,n)=>$(n).find('summary').text().includes('关机后策略')):$('main article')
   place.first().append('<p>实盘的网格和补仓由本机按价格触发，关机期间不开新仓，已成功挂在平台的止损继续有效。触发不保证成交。</p>')
   if(key==='index')$('main').prepend('<div class="w" data-release-note><p>真实资金交易和资产规划将在后续版本提供。</p></div>')
  }
  if(key==='purchase'){
   $('[data-option=pays]').closest('section').attr('hidden','')
   $('[data-view=isScan]').html('<div class="qr"><h2 class="h3">订单已提交</h2><p>订单号 <b data-field="number"></b></p><p data-field="contact"></p><button hidden type="button" class="bt" data-act="paid">模拟付款</button></div>')
   $('[data-act=go]').attr('disabled','')
   $('[data-field=payText]').text('暂未开售')
  }
 }
 if(key==='purchase'&&prod&&!live){
  $('[data-option=pays]').closest('section').remove()
  $('[data-view=isLate]').remove()
  $('[data-act=go]').text('提交订单')
  $('[data-view=isScan]').html('<div class="qr"><h2 tabindex="-1" class="h3">订单已提交</h2><p>请将订单号提供给客服，核实收款后此页自动显示授权码。</p><p>订单号 <b data-field="number"></b></p><p>联系客服 <b data-field="contact"></b></p></div>')
  $('[data-option=plans]').slice(0,5).attr('disabled','').find('[data-field]').text('暂未开放');$('[data-custom]').attr('hidden','')
  $('.day-ruler,.ruler-labels,[data-custom]').attr('hidden','').css('display','none')
  $('input[type=range]').attr('disabled','')
  $('[data-field=sum]').text(site.price)
 }
 if(key==='download'){
  $('a[href="/api/download"]').attr('data-installer','')
  if(live)$('a[data-installer]').first().parent().after('<p class="p" data-signing>当前安装包尚未经过苹果公证，首次打开时会被 macOS 拦截，公证版本发布后会更新在这里。</p>')
 }
 if(live)$('a[href="/api/download"]').removeAttr('href').attr('aria-disabled','true').text('安装包准备中')
 if(!prod)$('a[href="/api/download"]').removeAttr('href').attr('aria-disabled','true').text('暂未开放下载')
 if(key==='login'||key==='recover')$('input').removeAttr('value')
 if(key==='recover')$('#no').attr('placeholder','请粘贴账单中的单号')
 if(key==='refund')$('#ud').attr('data-price',prod?String(Number(site.price.slice(1))*100):'20000')
 if(key==='success')$('[data-cfg=order]').attr('data-field','order').text('')
 if(key==='mail')$('[data-cfg=order]').attr('data-field','order')
 if(key==='mail'||key==='success')$('a').filter((_,e)=>$(e).text().includes('前往激活')).attr('href','/activate')
 if(key==='login'||key==='success')$('[data-view=b] .lg2').append('<button type="button" data-act="resend" class="lk" disabled>重新发送</button>')
 if(live) $('.ph').removeClass('ph')
 const html=$.html().replace('现货止损依赖本机运行，本机离线期间不生效','Hyperliquid 现货的止损依赖本机运行，本机离线期间不生效').replace('>现货止损依赖本机运行<','>部分现货止损依赖本机运行<').replaceAll('1.0.0',site.version).replace(/[\t ]+\n/g,'\n')
 const area=isAdmin?'admin/':''
 const title=aux?aux[0]:titles[key]
 const css=source((designed?key:template)+'.css')+'\n'+common+(isAdmin&&existsSync('pages/admin.css')?'\n'+source('admin.css'):'')
 const js=key==='mail'?'':'<script defer src="/'+area+'site.js"></script>'
 const robots=isAdmin||!prod||['success','licenses','login','recover','activate'].includes(key)?'<meta name="robots" content="noindex,nofollow">':''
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
