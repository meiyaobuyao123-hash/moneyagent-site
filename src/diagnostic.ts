// 不接收业务字段，只输出预先定义的运维事件代号。
const alerts={poll:'订单核对未完成',mail:'待发邮件处理失败',listen:'服务启动失败',shutdown:'停止服务异常'}
export function diagnostic(event:keyof typeof alerts,_reason:unknown){
 return Object.hasOwn(alerts,event)?alerts[event]:'未知错误'
}
