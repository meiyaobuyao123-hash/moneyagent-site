import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,cpSync,mkdtempSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const cases=[
 ['验签','core','!verify(null,bytes(b),key,s)','false','core','Ed25519'],
 ['请求随机数','core','x.nonce!==expect.nonce','false','core','Ed25519'],
 ['序号','core','x.seq<expect.seq','false','core','Ed25519'],
 ['设备绑定','core','x.dev!==expect.dev','false','core','Ed25519'],
 ['金额','store','p.amount!==o.amount','false','guard','付款 1'],
 ['幂等','store',"if(o.txn===p.transaction)return 'duplicate'","if(o.txn===p.transaction)return 'issued'",'store','200 次通知'],
 ['解绑次数','store','Number(row.n)<3','Number(row.n)<4','guard','事务中间'],
 ['时间判断','core','p.offlineDays>=30','p.offlineDays>30','core','状态穷举'],
 ['日志脱敏','diagnostic','?alerts[event]', '?String(_reason)','guard','日志只保留'],
 ['错误响应','api',"rep.status(code).send({error:","rep.status(code).send({unsafe:_.body,error:",'guard','跨站请求']
]
function run(root,test,name){
 const result=spawnSync(process.execPath,['--test','--test-name-pattern='+name,root+'/tests/'+test+'.test.ts'],{encoding:'utf8',timeout:20000})
 assert.ok(result.status===0||result.status===1)
 return {red:result.status===1&&result.stdout.includes('AssertionError'),green:result.status===0&&result.stdout.includes('pass 1')}
}
mkdirSync('.build',{recursive:true})
const temp=mkdtempSync(resolve('.build','mut-')),records=[]
try{
 for(const d of ['src','migrations','tests'])cpSync(d,temp+'/'+d,{recursive:true})
 for(const [category,file,before,after,test,name] of cases){
  const path=temp+'/src/'+file+'.ts',original=readFileSync(path,'utf8')
  assert.ok(original.includes(before));assert.ok(run(temp,test,name).green,category+' baseline')
  writeFileSync(path,original.replace(before,after))
  const ok=run(temp,test,name).red
  writeFileSync(path,original)
  records.push({category,test,name,caught:ok})
  console.log(category,ok)
  if(!ok)process.exitCode=1
 }
}finally{
 rmSync(temp,{recursive:true,force:true})
 writeFileSync('docs/reports/mutations.json',JSON.stringify(records,null,2)+'\n')
}
