/* EHS performance: optional spreadsheet engines load only when a file operation starts.
   Browser-native script loader; no account, permission or storage behavior changes. */
(()=>{
 'use strict';
 if(window.EHSLibs)return;
 const libs=Object.freeze({
   xlsx:{global:'XLSX',src:'./vendor/xlsx-0.20.3.full.min.js'},
   exceljs:{global:'ExcelJS',src:'./vendor/exceljs-4.4.0.min.js'},
   pdfjs:{global:'pdfjsLib',src:'./vendor/pdf-3.11.174.min.js'},
   pdflib:{global:'PDFLib',src:'./vendor/pdf-lib-cantoo-2.11.1.min.js'}
 });
 const inflight=new Map();
 function ensure(name){
   const config=libs[name];
   if(!config)return Promise.reject(new Error('지원하지 않는 파일 라이브러리입니다.'));
   if(window[config.global])return Promise.resolve(window[config.global]);
   if(inflight.has(name))return inflight.get(name);
   const promise=new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     script.src=config.src;
     script.async=true;
     let settled=false,timer=null;
     const finish=(error)=>{
       if(settled)return;settled=true;clearTimeout(timer);
       script.onload=script.onerror=null;
       if(error){script.remove();reject(error);}else resolve(window[config.global]);
     };
     script.onload=()=>finish(window[config.global]?null:new Error('파일 처리 라이브러리를 초기화하지 못했습니다.'));
     script.onerror=()=>finish(new Error('파일 처리 라이브러리를 다운로드하지 못했습니다. 인터넷 연결을 확인하세요.'));
     timer=setTimeout(()=>finish(new Error('파일 처리 라이브러리 로딩 시간이 초과되었습니다. 다시 시도하세요.')),25000);
     try{document.head.appendChild(script);}catch(error){finish(error);}
   }).finally(()=>{inflight.delete(name);});
   inflight.set(name,promise);
   return promise;
 }
 window.EHSLibs=Object.freeze({ensure});
})();
