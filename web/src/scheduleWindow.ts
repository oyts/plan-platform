import type {PageResponse} from './types';
import { mondayOf } from './dailyExperience';
import { shiftDate } from './todos';
export const SCHEDULE_PAGE_SIZE=100,MAX_SCHEDULE_PAGES=5;
export function validScheduleDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = new Date(value+'T12:00:00Z');
  return Number.isFinite(+time) && time.toISOString().slice(0,10)===value && +value.slice(0,4)>=1;
}
export function scheduleWeek(date: string) {
  const from=mondayOf(date), to=shiftDate(from,6), year=Number(shiftDate(from,3).slice(0,4));
  const yearStart=mondayOf(`${String(year).padStart(4,'0')}-01-04`);
  const week=1+Math.round((Date.parse(from)-Date.parse(yearStart))/(7*86_400_000));
  return {from,to,year,week};
}
export function scheduleCarryoverParams(from:string,to:string,includePlaced:boolean){
  return includePlaced ? {from,to,includePlaced:true} : {from,to};
}
export function formatLedgerSeconds(seconds: number) {
  const amount=Math.floor(Math.abs(seconds));
  return (seconds<0?'−':'') + [Math.floor(amount/3600),Math.floor(amount%3600/60),amount%60].map(n=>String(n).padStart(2,'0')).join(':');
}
export async function schedulePages<T>(read:(page:number)=>Promise<PageResponse<T>>):Promise<T[]>{
  const first=await read(0);
  if(first.totalElements>MAX_SCHEDULE_PAGES*SCHEDULE_PAGE_SIZE||first.totalPages>MAX_SCHEDULE_PAGES)throw new Error('此 7 天范围超过 500 项任务，未标记为完整缓存。请在计划任务页分段查看，不会静默只显示前 100 项。');
  const result=[...first.content];
  for(let page=1;page<first.totalPages;page++){const next=await read(page);if(next.totalElements!==first.totalElements||next.totalPages!==first.totalPages)throw new Error('加载期间任务数量已变化，请重新读取此日期范围。');result.push(...next.content);}
  if(new Set(result.map(row=>(row as {id?:string}).id)).size!==result.length||result.length!==first.totalElements)throw new Error('分页读取未完整，请联网重新加载；不会把部分内容标记为完整。');
  return result;
}
