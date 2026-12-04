/* File parsing only. No account, storage, network API or save operations. */
(()=>{"use strict";
 if(window.EHSAdaptiveWorker)return;
 let active=null;
 const cancelError=()=>Object.assign(new Error("접속 또는 페이지 상태가 변경되어 파일 분석을 중단했습니다."),{name:"AbortError"});
 function threshold(){
  const cores=Number(navigator.hardwareConcurrency)||0,ram=Number(navigator.deviceMemory)||0;
  const mobile=window.matchMedia?.("(pointer:coarse), (max-width:900px)")?.matches===true;
  return mobile||cores>0&&cores<=2||ram>0&&ram<=2?600000:cores>=8&&ram>=8?200000:300000;
 }
 function cancel(){active?.finish(false,cancelError());}
 document.addEventListener("she:session-reset",cancel);
 window.addEventListener("pagehide",cancel);
 async function parse(kind,buffer,fallback){
  if(kind!=="roster"&&kind!=="attendee")throw Error("지원하지 않는 파일 분석입니다.");
  if(active)throw Error("이전 파일 분석을 완료한 후 다시 시도하세요.");
  if(typeof Worker!=="function"||buffer.byteLength<threshold())return fallback();
  try{
   return await new Promise((resolve,reject)=>{
    let worker,timer,settled=false;
    const finish=(ok,value)=>{
     if(settled)return;settled=true;clearTimeout(timer);
     if(worker){worker.onmessage=worker.onerror=worker.onmessageerror=null;worker.terminate();}
     if(active?.finish===finish)active=null;
     if(ok)resolve(value);else reject(value);
    };
    active={finish};
    try{
     worker=new Worker(new URL("./ehs-xlsx-worker.js?v=20261204-adaptive1",document.baseURI));
     timer=setTimeout(()=>finish(false,Error("파일 분석 워커 응답 시간 초과")),25000);
     worker.onmessage=e=>{
      const v=e.data;
      if(v?.ok===true&&(kind==="roster"?Array.isArray(v.value?.SheetNames)&&!!v.value?.Sheets:Array.isArray(v.value)))finish(true,v.value);
      else finish(false,Error("파일 분석 워커 결과 오류"));
     };
     worker.onerror=()=>finish(false,Error("파일 분석 워커 실행 오류"));
     worker.onmessageerror=()=>finish(false,Error("파일 분석 워커 결과 수신 오류"));
     // Preserve original ArrayBuffer for exactly one local fallback. Never transfer/detach it.
     worker.postMessage({kind,buffer});
    }catch(error){finish(false,error);}
   });
  }catch(error){
   if(error?.name==="AbortError")throw error;
   // Worker is already terminated. Only pure parsing is retried, never any save.
   return fallback();
  }
 }
 window.EHSAdaptiveWorker=Object.freeze({parse});
})();
