// 此处只处理能公开展示的值。任何商户凭据或邮件配置均不得传给构建器。
export function price(raw:string|undefined){
 if(!raw||!/^[1-9]\d{0,8}$/.test(raw))throw Error('禁止正式构建，请按分填写正整数价格')
 return Number(raw)
}
export function productionSite(env:NodeJS.ProcessEnv){
 if(env.EDGE==='nginx'){
  if(env.MODE!=='production')throw Error('请使用销售设置')
  const fen=String(price(env.PRICE_FEN||'20000')),money='¥'+(Number(fen)/100).toFixed(2)
  return {priceFen:fen,renewalFen:fen,price:money,renewal:money,company:'MoneyAgent',contact:'',filing:'',order:'—',date:'—',hash:'—',size:'—',os:'Apple 芯片',version:'安装包准备中',qr:'',reviewed:true,merchantReady:false}
 }
 // Valid merchant numbers no longer block a build. The running server
 // accepts payment configuration only after the authenticated read probe.
 if(env.MERCHANT_ID?.trim()&&!/^\d{6,24}$/.test(env.MERCHANT_ID.trim()))throw Error('商户号格式无效')
 const required=(name:string)=>{
  const value=env[name]?.trim()
  if(!value||value.length>160||/[<>\r\n]|待定|占位|主体名称|发布后填|下单后生成|未配置|付款二维码|备案号|TODO|example\.com/i.test(value))throw Error('禁止正式构建，请核对 '+name)
  return value
 }
 if(env.COPY_APPROVED!=='yes')throw Error('禁止正式构建，需审定文案。')
 const version=required('RELEASE_VERSION'),hash=required('RELEASE_SHA256'),date=required('RELEASE_DATE')
 if(!/^\d+\.\d+\.\d+$/.test(version)||!/^[a-f0-9]{64}$/.test(hash)||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('禁止正式构建，请核对版本、日期和摘要')
 const money=(name:string)=>'¥'+(price(env[name])/100).toFixed(2)
 return {priceFen:env.PRICE_FEN,renewalFen:env.RENEWAL_FEN,price:money('PRICE_FEN'),renewal:money('RENEWAL_FEN'),company:required('COMPANY'),contact:required('CONTACT'),
  filing:env.FILING?.trim()?required('FILING'):'',order:'—',date,hash,size:required('RELEASE_SIZE'),os:required('RELEASE_OS'),
  version,qr:'',reviewed:true,merchantReady:false}
}
export function beijing(iso:string){
 if(!iso||!/(Z|[+-]\d\d:\d\d)$/.test(iso)||!Number.isFinite(Date.parse(iso)))return iso
 return new Date(Date.parse(iso)+28800000).toISOString().slice(0,19).replace('T',' ')
}
// 只在页面展示时取到分钟。接口已返回的北京时间不能再加八小时。
export function beijingMinute(value:string | null | undefined){
 if(!value)return '—'
 if(/^\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value))return value.slice(0,16)
 if(!/(Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))return '—'
 return beijing(value).slice(0,16)
}

export function publicRelease(row:any){
 if(!row||!/^\d+\.\d+\.\d+$/.test(row.version)||!/^[0-9a-f]{64}$/.test(row.sha)||!Number.isSafeInteger(+row.bytes)||+row.bytes<=0)return null
 const date=beijingMinute(row.issued)
 return {version:row.version,hash:row.sha,size:(+row.bytes/1048576).toFixed(1)+' MiB',date,notes:String(row.notes||'').slice(0,4096),os:row.min_os}
}
