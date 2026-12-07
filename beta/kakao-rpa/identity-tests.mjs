import * as api from './identity.mjs';
function runIdentityTests(api){
 const {promoteTemporaryWorker:promote,confirmationRows:rows}=api;
 const temp={uid:"temp-1",workerNo:"",name:"가상신규",birth:"1991-01-01",company:"가상업체",registrationStatus:"pending"};
 const event={id:"a",kind:"education",category:"special",courseKey:"edu38ho",date:"2026-12-14",startTime:"08:00",endTime:"12:00",status:"scheduled",attendeeKeys:["uid:temp-1"],confirmedKeys:["uid:temp-1"]};
 const state={roster:[temp],events:[event],receipts:["r1"]};
 let n=0;const check=(label,ok)=>{if(!ok)throw Error(label);n++;};
 const result=promote(state,"temp-1","DEMO-002");
 check("promotion",result.ok&&result.worker.workerNo==="DEMO-002");
 check("keep enrollment",result.state.events[0].attendeeKeys[0]==="worker:DEMO-002");
 check("keep attendance",result.state.events[0].confirmedKeys[0]==="worker:DEMO-002");
 check("no mutation",state.roster[0].workerNo===""&&event.attendeeKeys[0]==="uid:temp-1");
 check("receipt retained",result.state.receipts[0]==="r1");
 check("invalid id",!promote(state,"temp-1","").ok);
 check("missing uid",!promote(state,"missing","DEMO-002").ok);
 const target={...temp,uid:"other",workerNo:"DEMO-002",registrationStatus:"registered"};
 check("merge identical registered identity",promote({...state,roster:[temp,target]},"temp-1","DEMO-002").state.roster.length===1);
 check("block different person",!promote({...state,roster:[temp,{...target,name:"다른사람"}]},"temp-1","DEMO-002").ok);
 check("block duplicate event",!promote({...state,roster:[temp,target],events:[{...event,attendeeKeys:["uid:temp-1","worker:DEMO-002"]}]},"temp-1","DEMO-002").ok);
 check("block time conflict",!promote({...state,roster:[temp,target],events:[event,{...event,id:"b",attendeeKeys:["worker:DEMO-002"]}]},"temp-1","DEMO-002").ok);
 check("special fields only",JSON.stringify(rows(state,"a").rows)==='[{"name":"가상신규","birth":"1991-01-01"}]');
 check("special rows survive promotion",JSON.stringify(rows(result.state,"a").rows)===JSON.stringify(rows(state,"a").rows));
 check("regular blank",rows({...state,events:[{...event,category:"regular"}]},"a").rows.length===0);
 check("missing identity blocked",!rows({...state,roster:[]},"a").ok);
 check("duplicate key blocked",!rows({...state,events:[{...event,attendeeKeys:["uid:temp-1","uid:temp-1"]}]},"a").ok);
 check("invalid birth blocked",!rows({...state,roster:[{...temp,birth:"1991-02-31"}]},"a").ok);
 return n;
}
console.log('Identity beta tests passed: '+runIdentityTests(api));
