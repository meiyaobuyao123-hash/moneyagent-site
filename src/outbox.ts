import {createTransport} from 'nodemailer'
import type {Message} from './mail.ts'
import {mailPage,noticePage,withIdentity} from './render.ts'
import {beijing} from './public-config.ts'
import {email} from './store.ts'

export type Identity={company?:string,filing?:string,contact?:string}
type MailConfig={host:string,port:number,user:string,password:string,from:string,recipient:string}
export function compose(origin:string,msg:Message,prod=false,account:Identity={}){
 const {type,info}=msg
 const url=new URL('/licenses',origin).href
 const detail=[beijing(info.time),info.model,info.until].filter(Boolean).join(' · ')
 const subject=(prod?'MoneyAgent · ':'MoneyAgent 测试站 · ')+type
 if(type==='发信测试')return {subject,text:'发信服务已连通。'}
 if(type==='客服问题')return {subject,text:info.message}
 if(type==='初始化后台')return {subject,text:'请在 15 分钟内打开链接设置密码和动态验证码，不要转发。'+info.link}
 if(type==='授权码')return {subject,html:withIdentity(mailPage(origin,info),account)}
 if(type==='登录验证码'){
  const text='登录验证码为 '+info.pin+'，10 分钟内有效。请勿转发。不是你操作的，请忽略。'
  return {subject,text,html:noticePage(type,text,account)}
 }
 if(!['已激活','到期提醒','续费成功','已退款'].includes(type))throw Error('邮件类型无效')
 const text=[prod?'MoneyAgent 通知':'测试站通知，未发生真实扣款。',type,detail,info.message||'','查看授权 '+url,'不是我操作的 '+new URL('/contact',origin).href].join('\n')
 return {subject,text,html:noticePage(type,text,account)}
}
export function sender(origin:string,cfg:MailConfig,prod=false,account:Identity={}){
 const to=email(cfg.recipient),from=email(cfg.from)
 if(!cfg.host||!cfg.user||!cfg.password||cfg.port!==465)throw Error('邮件配置无效')
 const transport=createTransport({host:cfg.host,port:465,secure:true,auth:{user:cfg.user,pass:cfg.password},tls:{minVersion:'TLSv1.2'},connectionTimeout:10000,socketTimeout:15000,logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true})
 return async(msg:Message,mid:string)=>{
  const dest=email(msg.to)
  if(!prod&&dest!==to)throw Error('仅限测试收件人')
  await transport.sendMail({from,to:dest,messageId:'<'+mid+'@'+new URL(origin).hostname+'>',...compose(origin,msg,prod,account)})
 }
}
