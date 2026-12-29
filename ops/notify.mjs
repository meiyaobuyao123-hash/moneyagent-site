// 独立于网站进程发送。只准固定事件编号，不读取业务明细。
import {readFileSync,lstatSync} from 'node:fs'
import {createTransport} from 'nodemailer'
const names={pay:'付款通知失败',queue:'存在待处理事项',mail:'发件失败',backup:'备份超时或失败',space:'磁盘使用率超过 80%',tls:'证书异常或有效期不足 14 天',site:'应用未就绪',database:'数据库未就绪'}
const code=process.argv[2]
if(!Object.hasOwn(names,code))process.exit(2)
try{
 const path='/run/site/smtp',st=lstatSync(path)
 if(!st.isFile()||st.uid!==process.getuid()||(st.mode&511)!==384)throw Error()
 const s=JSON.parse(readFileSync(path,'utf8'))
 const mail=createTransport({host:s.host,port:465,secure:true,tls:{minVersion:'TLSv1.2'},auth:{user:s.user,pass:s.password},connectionTimeout:7000,socketTimeout:12000,disableFileAccess:true,disableUrlAccess:true})
 await mail.sendMail({from:s.from,to:s.recipient,subject:'MoneyAgent 运维提醒',text:names[code]})
}catch{console.error('提醒未发出');process.exitCode=1}
