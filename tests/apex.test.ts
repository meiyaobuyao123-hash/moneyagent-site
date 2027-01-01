import test from 'node:test'
import assert from 'node:assert/strict'
import {setup} from './db.ts'
import {manual,store} from '../src/store.ts'
import {siteApp} from '../src/site.ts'
import {smoke} from '../src/site-check.ts'
test('正式站默认不售卖，体验购买、找回、续费和退款隔离',async()=>{
 const t=await setup()
 const s=store({...t.s.cfg,dynamic:true,prod:true,channel:manual})
 const app=siteApp(s)
 try{
  await smoke(s,app)
  assert.equal(await t.count('mail'),0)
  assert.equal(await t.count('support_inbox'),1)
  assert.equal(await t.count('licenses'),1)
  assert.equal((await t.pool.query('select tester from licenses')).rows[0].tester,true)
 }finally{await app.close();await t.done()}
})
