import type {AiUsage} from './aiQuota';
import type {AiDiagnostic} from './aiPlanning';
const outcomes: Record<string,[reason:string,next:string]> = {
  OUTPUT_TRUNCATED:['模型的草稿回复因长度上限被截断','可缩小本次生成范围，或先生成大纲。'],
  JSON_INVALID:['模型返回的草稿格式无法读取','可重新生成，或先生成一份较短的大纲。'],
  ENVELOPE_INVALID:['模型回复缺少必要的草稿信息','可重新生成草稿。'],
  DIALOGUE_BODY_MISSING:['模型没有返回可读的对话正文','可重发这条消息。'],
  DRAFT_INVALID:['草稿有事项未通过日期、用时或依赖检查','可重新生成，或打开已有草稿手动调整。'],
  COVERAGE_MISMATCH:['草稿与确认的周期安排不一致','可在覆盖检查里补齐或调整频率。'],
  MODE_MISMATCH:['模型返回的草稿与已选规划模式不同','请核对当前模式后重新生成。'],
  OUTPUT_INVALID:['模型回复的格式未通过检查','可重新发送，或展开诊断查看本次尝试。'],
  USAGE_MISSING:['模型服务未返回可核实的用量','请刷新核对额度后再试。'],
  BUDGET_EXCEEDED:['模型服务报告的用量超出本次限制','可联系管理员核对用量。'],
  UPSTREAM_FINISH:['模型服务未正常完成回复','请稍后重试。'],
  UPSTREAM_RESPONSE:['模型服务返回的响应无法读取','请稍后重试。'],
  INVALID_CONFIG:['当前 AI 服务设置不满足调用条件','请联系管理员。'],
  UPSTREAM_UNAVAILABLE:['模型服务暂时不可用','请稍后重试。'],
  TIMEOUT:['等待模型回复超时','可刷新检查结果。'],
  DISABLED:['AI 暂不可用','可继续手动规划。'],
  BUSY:['模型服务正忙','请稍后重试。'],
};

export function aiTurnStatus(state:string,code:string|null,diagnostic?:AiDiagnostic):string {
  if(state==='QUEUED')return '请求已排队，可在最近对话查看进度。';
  if(state==='RUNNING')return diagnostic?.repairing?'正在自动修复本次回复，额度仍按一次请求计算。':'正在等待模型回复。';
  if(state==='UNKNOWN')return '上游结果待核实，额度暂时占用。请先刷新核对。';
  if(state==='SUCCEEDED')return (diagnostic?.attempts??0)>1?'本次回复已自动修复。':'';
  if(state!=='FAILED')return '';
  const outcome=outcomes[diagnostic?.reason??'']??outcomes[code??'']??['本次没有获得可用回复','可稍后重试。'];
  const reason=diagnostic?.details?.at(-1)?.validationHint?.trim().replace(/[。！？；]$/,'')||outcome[0];
  return `${reason}。本次额度已退回。${outcome[1]}`;
}
export function aiFailureGuidance(state:string,code:string|null):string{
  if(state==='QUEUED')return '请求已排队，无需重复发送。离开后可从“最近对话”继续查看。';
  if(state==='RUNNING')return '正在生成回复，不代表已经创建计划；收到草稿后还需你确认。';
  if(state==='UNKNOWN')return '上游结果无法确认，额度暂时占用。请先刷新核对或联系管理员，不要连续重发；不会自动重复调用或自动退回。';
  if(state!=='FAILED')return '';
  const reason=({INVALID_CONFIG:'服务端调用配置或容量限制尚未满足，请联系管理员。',INVALID_OUTPUT:'回复格式或规划内容未通过校验，不代表你的表达有问题。',BUSY:'服务繁忙，请稍后再试。',DISABLED:'AI 当前未启用，可继续手动规划。',TIMEOUT:'请求超时。',UPSTREAM_UNAVAILABLE:'上游暂时不可用。'} as Record<string,string>)[code??'']??'本次没有获得有效回复。';
  return reason+' 本次额度已退回，已有草稿保留；不会自动重新调用。';
}
export function aiQuotaHint(quota:AiUsage|null):string{
  if(!quota)return '正在读取每日额度。';
  if(quota.paused)return '管理员已暂停你的 AI 新请求。手动规划、已保存草稿与既有计划仍可使用。';
  if(quota.remaining>0)return '发送获得成功回复计 1 次；草稿预览、手动修改与教学不扣次数。';
  const reset=new Date(quota.resetsAt);const when=Number.isNaN(reset.getTime())?'次日零点':reset.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  return `当前没有可用次数，按北京时间 ${when} 更新每日额度；也可联系管理员。手动规划与已有草稿不受影响。`;
}
export function aiSubmitUncertain(reason:unknown):boolean{
  const r=reason as {response?:{status?:number;data?:{code?:string}}};const status=r?.response?.status;
  if(status&&[400,401,403,404,409,413,422,429].includes(status))return false;
  if(status===503&&['DISABLED','BUSY','INVALID_CONFIG','NOT_IMPLEMENTED'].includes(r.response?.data?.code??''))return false;
  return true;
}
