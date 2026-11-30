import {computed,ref} from 'vue';
import {api,apiMessage} from '@/api/client';
import type {WeeklyReview} from '@/dailyExperience';
import type {PageResponse} from '@/types';

export function useWeeklyHistory(inContext:()=>boolean){
  const month=ref<{first:number;rows:WeeklyReview[];older:boolean}|null>(null);
  const loading=ref(false),error=ref('');
  const pages=new Map<number,PageResponse<WeeklyReview>>();
  const label=computed(()=>{const date=month.value?.rows[0]?.weekStart;return date?`${date.slice(0,4)} 年 ${Number(date.slice(5,7))} 月`:'';});
  let requestNumber=0,retryFrom={index:0,direction:1};
  function reset(){requestNumber++;loading.value=false;error.value='';month.value=null;pages.clear();}
  // Keep the existing newest-first page-10 API and offline cache keys. Read just the month and its boundary row.
  async function load(index:number,direction:number){
    if(loading.value||!inContext())return;
    const request=++requestNumber;loading.value=true;error.value='';retryFrom={index,direction};
    let total:number|undefined,inconsistent=false;
    const current=()=>request===requestNumber&&inContext();
    function changed():never{inconsistent=true;throw new Error('历史记录有变化，请重新读取。');}
    async function at(position:number){
      if(position<0||total!==undefined&&position>=total)return;
      const batch=Math.floor(position/10);
      const data=pages.get(batch)??(await api.get<PageResponse<WeeklyReview>>('/weekly/reviews',{params:{page:batch,size:10}})).data;
      if(!current())return;
      if(total!==undefined&&data.totalElements!==total||data.page!==batch)changed();
      total=data.totalElements;
      pages.delete(batch);pages.set(batch,data);
      if(pages.size>4)pages.delete(pages.keys().next().value!);
      const row=data.content[position%10];if(position<total&&!row)changed();return row;
    }
    try{
      let next=await at(index),first=index,position=index,previous:WeeklyReview|undefined;
      const key=next?.weekStart.slice(0,7),rows:WeeklyReview[]=[];
      while(next&&next.weekStart.slice(0,7)===key){
        if(rows.length>=5||previous&&(direction===1?next.weekStart>=previous.weekStart:next.weekStart<=previous.weekStart))changed();
        rows.push(next);first=Math.min(first,position);previous=next;position+=direction;next=await at(position);
      }
      if(current())month.value={first,rows:direction===1?rows:rows.reverse(),older:first+rows.length<(total??0)};
    }catch(e){if(current()){
      error.value=apiMessage(e);if(inconsistent){pages.clear();retryFrom={index:0,direction:1};}
    }}finally{if(request===requestNumber)loading.value=false;}
  }
  function refresh(){reset();return load(0,1);}
  function retry(){return load(retryFrom.index,retryFrom.direction);}
  function move(direction:number){const m=month.value;if(!m)return;
    if(direction===1&&m.older)return load(m.first+m.rows.length,1);
    if(direction===-1&&m.first>0)return load(m.first-1,-1);
  }
  return {month,label,loading,error,refresh,reset,retry,move};
}
