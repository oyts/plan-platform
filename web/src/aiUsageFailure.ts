const labels=new Map(Object.entries({
 OUTPUT_INVALID:'输出内容不符合要求',OUTPUT_TRUNCATED:'输出被截断',USAGE_MISSING:'缺少用量信息',
 ENVELOPE_INVALID:'响应格式异常',DRAFT_INVALID:'草稿内容不符合要求',MODE_MISMATCH:'规划模式不一致',
 BUDGET_EXCEEDED:'超出处理预算',UPSTREAM:'模型服务请求失败',TIMEOUT:'请求超时',
 DISABLED:'服务已关闭',NOT_IMPLEMENTED:'当前服务不支持',INVALID_CONFIG:'服务配置有误',
 BUSY:'服务繁忙',UPSTREAM_UNAVAILABLE:'模型服务暂不可用',UPSTREAM_UNKNOWN:'模型返回结果待核实',INVALID_OUTPUT:'输出内容不符合要求',
}));
export function aiUsageFailureLabel(code:string){return labels.get(code)??'未识别的错误';}
