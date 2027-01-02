import test from 'node:test'
import assert from 'node:assert/strict'
import {id} from '../src/core.ts'
import {diagnostic} from '../src/diagnostic.ts'
import {compose,sender} from '../src/outbox.ts'

const site='https://local.invalid'
const to=['test','example.invalid'].join('@')

test('无效邮件配置、抄送注入和非法类型在选择发送者前被拒绝',()=>{
  const base={recipient:to,from:to,user:'fixture',password:id(),port:465,host:'smtp.invalid'}
  for(const changes of [{host:''},{port:25},{user:''},{password:''}]) {
    assert.throws(()=>sender(site,{...base,...changes}),/邮件配置无效/)
  }
  for(const field of ['recipient','from']) {
    assert.throws(()=>sender(site,{...base,[field]:to+'\nBcc: '+to}),/邮箱格式/)
  }
  assert.throws(()=>compose(site,{type:'未知消息',to,info:{}}),/类型无效/)
})

test('续费、退款、初始化和反馈只渲染该类通知必需的内容，不外发',()=>{
  const info={message:'回执',link:site+'/setup',extra:'独立字段应排除'}
  const help=compose(site,{type:'客服问题',to,info})
  assert.equal(help.text,info.message)
  const setup=compose(site,{type:'初始化后台',to,info})
  assert.ok(setup.text?.includes(info.link))
  assert.ok(!JSON.stringify(setup).includes(info.message))
  for(const type of ['续费成功','已退款']) {
    for(const prod of [false,true]){
      const note=compose(site,{type,to,info},prod)
      assert.equal(note.subject.includes('测试站'),!prod)
      assert.equal(note.text!.includes('未发生真实扣款'),!prod)
      assert.ok(note.text!.includes('回执'))
      assert.ok(!note.text!.includes('/setup'))
      assert.ok(!note.text!.includes(info.extra))
    }
  }
})

test('诊断信息拒绝未登记事件，不能把额外资料或异常带到页面',()=>{
  const bad={message:'请不要转发合成数据',to}
  for(const unknown of ['__proto__','constructor',bad.message]) {
    assert.equal(diagnostic(unknown as Parameters<typeof diagnostic>[0],bad),'未知错误')
  }
  for(const k of ['mail','shutdown','poll','listen'] as const){
    const msg=diagnostic(k,bad)
    assert.ok(msg && !msg.includes(bad.message) && !msg.includes(to))
  }
})

test('销售身份和备案号进入全部六种通知，不能注入标签或无关字段',()=>{
 const company='本地演练 <企业>',filing='示例备案号 000',contact='hello@example.invalid'
 for(const type of ['授权码','登录验证码','到期提醒','续费成功','已退款','已激活']){
  const msg=compose(site,{type,to,info:{model:'<script>bad</script>',code:'example',pin:'模拟',extra:'机密标记'}},true,{company,filing,contact})
  assert.match(msg.html!,/本地演练 &lt;企业&gt;/)
  assert.ok(msg.html!.includes(filing)&&msg.html!.includes(contact))
  assert.doesNotMatch(msg.html!,/<script>bad|机密标记/)
 }
})
