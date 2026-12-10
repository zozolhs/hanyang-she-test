'use strict';
    function batchPptxModel(base,title,memo,notes){
      const clean=v=>String(v??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').trim();
      const cmp=new Intl.Collator('ko',{numeric:true}).compare;
      const people=new Map(base.people.map(p=>[p.key,p.worker]));
      const byEvent=new Map(base.items.map(x=>[x.e.id,new Set()]));
      for(const [id,n] of Object.entries(notes)){
        const at=id.indexOf('::');if(at<0)continue;
        const key=id.slice(at+2),set=byEvent.get(id.slice(0,at));
        if(set&&people.has(key)&&(clean(n?.memo)||(n?.status&&n.status!=='none')))set.add(key);
      }
      const targetKeys=new Set(),attendedKeys=new Set();
      const events=base.items.slice().sort((a,b)=>cmp(clean(a.e.date),clean(b.e.date))||cmp(clean(a.e.title),clean(b.e.title))).map(({e,attended,registered})=>{
        const targets=new Set([...registered,...attended]),keys=new Set([...targets,...byEvent.get(e.id)]),groups=new Map();
        for(const key of keys){
          const w=people.get(key),n=notes[e.id+'::'+key]||{};
          const company=clean(w?.company)||'업체 미확인',part=partialHours(e,key),normal=attended.has(key),actual=normal||part>0,isTarget=targets.has(key),outcome=e.attendeeOutcomes?.[key];
          const label=part?'부분 이수':normal?'참석':!isTarget?({postponed:'연기',cancelled:'취소',absent:'미수강'}[n.status]||'미등록'):outcome==='postponed'?'연기':outcome==='cancelled'?'취소':outcome==='attended'?'미확정':'미참석';
          const row={key,no:clean(w?.workerNo)||clean(key).replace(/^worker:/,'')||'미확인',company,name:clean(w?.name)||'미확인',label,actual,isTarget,partial:part>0,hours:part|| (normal?Number(e.hours):0),memo:[clean(attendanceReason(e,key)),clean(n.memo)].filter(Boolean).join(' / ')};
          if(isTarget)targetKeys.add(key);if(actual)attendedKeys.add(key);
          if(!groups.has(company))groups.set(company,[]);
          groups.get(company).push(row);
        }
        const companies=[...groups].sort((a,b)=>cmp(a[0],b[0])).map(([company,rows])=>{
          rows.sort((a,b)=>cmp(a.no,b.no)||cmp(a.name,b.name)||cmp(a.key,b.key));
          const target=rows.filter(x=>x.isTarget).length,actual=rows.filter(x=>x.actual).length;
          return {company,rows,target,actual,partial:rows.filter(x=>x.partial).length,other:target-actual,unregistered:rows.length-target};
        });
        const actual=companies.reduce((n,g)=>n+g.actual,0),partial=companies.reduce((n,g)=>n+g.partial,0);
        return {title:clean(e.title)||'교육명 미기재',date:clean(e.date),hours:Number(e.hours)||0,target:targets.size,actual,partial,other:targets.size-actual,companies,legacy:!Array.isArray(e.confirmedKeys)};
      });
      return {title:clean(title)||'교육 결과 보고서',memo:clean(memo),events,unique:targetKeys.size,uniqueAttended:attendedKeys.size,allDone:[...targetKeys].filter(key=>base.items.every(x=>x.attended.has(key))).length,attendedCount:events.reduce((n,e)=>n+e.actual,0),partialCount:events.reduce((n,e)=>n+e.partial,0),legacy:events.some(e=>e.legacy)};
    }
