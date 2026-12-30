import {load} from 'cheerio'
import fs from 'node:fs'
const dir='docs/specs/MoneyAgent官网和客户端_总开工包_V1.0_20261230/设计稿/MoneyAgent官网和客户端设计稿_V7.1_20261230/页面'
const names=['','index','purchase','success','login','recover','licenses','download','terms','privacy','refund','risk','contact','404']
for(let n=8;n<=13;n++){
 const name=names[n],file=fs.readdirSync(dir).find(x=>x.startsWith('官网_'+String(n).padStart(2,'0')))
 const $=load(fs.readFileSync(dir+'/'+file))
 $('main a').each((_,x)=>{const m=/^官网_(\d+)/.exec($(x).attr('href')||'');if(m)$(x).attr('href',m[1]==='01'?'/':'/'+names[Number(m[1])])})
 $('main [data-ph]').removeAttr('data-ph')
 if(n===10){
  $('main sc-for').replaceWith([30,90,180,365].map(x=>'<button type="button" data-refund-days="'+x+'">'+(x===365?'一年':x+' 天')+'</button>').join(''))
  $('#ud').removeAttr('oninput').removeAttr('style').attr('value','10')
  $('main').html($('main').html().replace('{{ used }}','<span id="usedDays">10</span>').replace('{{ back }}','<span id="estimate"></span>').replace('{{ why }}','<span id="estimateWhy" role="status"></span>'))
 }
 if(n===12){
  const sections=$('main section')
  sections.eq(0).addClass('contact-form')
  sections.eq(1).addClass('contact-info').find('p .ph').attr('data-cfg','contact')
  $('.fm7 .s7 button').removeAttr('onclick').removeAttr('class')
  $('#q4').attr({maxlength:1000,placeholder:'请描述遇到的问题，不要填写任何密钥或助记词。'})
  $('#q2').attr('required','')
  $('.fm7 .b7').removeAttr('onclick').attr('data-act','contact').text('提交问题')
  $('.fm7 label[for=q1]').replaceWith('<span>问题类型</span>')
 }
 fs.writeFileSync('pages/'+name+'.part.html',$('main').html())
 fs.writeFileSync('pages/'+name+'.css',$('style').text().replaceAll('../素材/','/brand/'))
}
