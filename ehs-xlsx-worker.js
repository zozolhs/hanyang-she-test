/* Dedicated, short-lived Excel parser; identical SheetJS version/options to main path. */
self.onmessage=event=>{
 try{
  const {kind,buffer}=event.data||{};
  if(kind!=="roster"&&kind!=="attendee")throw Error("unsupported");
  importScripts("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
  if(kind==="roster"){
   const book=XLSX.read(buffer,{type:"array",cellDates:true,cellNF:true,cellText:true});
   self.postMessage({ok:true,value:book});
  }else{
   const book=XLSX.read(buffer,{type:"array"}),sheet=book.Sheets?.[book.SheetNames?.[0]];
   if(!sheet)throw Error("첫 번째 시트를 읽을 수 없습니다.");
   self.postMessage({ok:true,value:XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:"",blankrows:false})});
  }
 }catch(_){self.postMessage({ok:false});}
};
