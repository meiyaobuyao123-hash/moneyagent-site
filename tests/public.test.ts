import test from 'node:test'
import a from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {productionSite,beijing,beijingMinute} from '../src/public-config.ts'
const env={COPY_APPROVED:'yes',PRICE_FEN:'13200',RENEWAL_FEN:'4500',COMPANY:'演练公司',CONTACT:'合成客服',RELEASE_VERSION:'1.0.0',RELEASE_DATE:'2026-12-29',RELEASE_SIZE:'100 MB',RELEASE_OS:'macOS 14',RELEASE_SHA256:'a'.repeat(64)}
test('正式环境无备案可构建，缺必填、未审核、未接支付拒绝，显示北京时间',()=>{
 for(const key of Object.keys(env))a.throws(()=>productionSite({...env,[key]:''}))
 a.throws(()=>productionSite({...env,MERCHANT_ID:'simulated'}))
 a.equal(productionSite({...env,FILING:'示例编号'}).filing,'示例编号')
 a.equal(beijing('2026-12-31T16:00:00Z'),'2027-01-01 00:00:00')
 execFileSync(process.execPath,['scripts/build.ts','--production'],{env:{...env,PATH:process.env.PATH}})
 const page=readFileSync('dist-production/purchase.html','utf8')
 a.doesNotMatch(page,/支付宝|微信|扫码|二维码|data-cfg="filing"|待定/)
 a.match(page,/提交订单/);a.match(page,/订单号/);a.match(page,/132.00/)
 a.match(readFileSync('dist-production/contact.html','utf8'),/合成客服/)
})
test('授权核对时间以北京时间显示到分钟，已经转换的记录不重复加时差',()=>{
 for(const t of ['2026-12-31T11:15:16.436Z','2026-12-31T06:15:16-05:00','2026-12-31 19:15','2026-12-31 19:15:16']){
  a.equal(beijingMinute(t),'2026-12-31 19:15')
 }
 a.equal(beijingMinute('2026-12-31T16:00:00Z'),'2027-01-01 00:00')
 for(const t of ['—',null,undefined,'invalid','invalidZ'])a.equal(beijingMinute(t),'—')
})
