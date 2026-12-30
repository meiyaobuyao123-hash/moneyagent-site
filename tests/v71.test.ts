import {test} from 'node:test'
import assert from 'node:assert/strict'
import {remaining} from '../src/web/grid.ts'
import {readFileSync} from 'node:fs'
test('后台操作绑定标题，不能因行顺序变化误退款',()=>{
 const src=readFileSync('src/web/admin.ts','utf8')
 assert.equal(src.includes('actionsByTitle'),true)
 assert.equal(src.includes("['resend','email','rotate','refund'][i]"),false)
})
test('剩余天数识别北京时间到期时分和无效日期',()=>{
 assert.equal(remaining('2027-01-01 08:00',Date.parse('2026-12-31T00:00:00Z'),31)?.days,1)
 assert.equal(remaining('1',0,31),null)
})
import {safeQuestion} from '../src/users.ts'
test('客服表单过滤合成私钥和恢复词',()=>{
 for(const s of ['abcde012'.repeat(8),'word '.repeat(12),'你 '.repeat(12),'secret = DEMO','ＡＰＩ　Ｋｅｙ',''])assert.equal(safeQuestion(s),false)
 assert.equal(safeQuestion('安装后没有找到激活入口。'),true)
})
