import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {readFileSync,openSync,readSync,fstatSync,closeSync,writeSync,createWriteStream,createReadStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
const key=readFileSync('/etc/moneyagent-production/backup')
const [, ,mode,path]=process.argv
if(mode==='seal'){
 const fd=openSync(path,'wx',0o600),nonce=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',key,nonce)
 writeSync(fd,nonce)
 await pipeline(process.stdin,cipher,createWriteStream(path,{fd,autoClose:false}))
 writeSync(fd,cipher.getAuthTag());closeSync(fd)
}else if(mode==='open'){
 const fd=openSync(path,'r'),size=fstatSync(fd).size,nonce=Buffer.alloc(12),tag=Buffer.alloc(16)
 if(size<29||readSync(fd,nonce,0,12,0)!==12||readSync(fd,tag,0,16,size-16)!==16)throw Error('Invalid archive')
 const decrypt=()=>createDecipheriv('aes-256-gcm',key,nonce).setAuthTag(tag)
 const stream=()=>createReadStream(path,{fd,start:12,end:size-17,autoClose:false})
 const auth=decrypt()
 for await(const part of stream())auth.update(part)
 auth.final()
 await pipeline(stream(),decrypt(),process.stdout)
 closeSync(fd)
}else process.exit(2)
