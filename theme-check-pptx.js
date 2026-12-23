/* 일일테마점검: reads the registered PPTX form and fills it, so the monthly file keeps the exact
   layout of the original. No form text lives in this file: the form is company-confidential and is
   served by she-v24-theme after login. Uses the JSZip inside vendor/pptxgen (window.JSZip). */
(()=>{"use strict";
const A="http://schemas.openxmlformats.org/drawingml/2006/main",P="http://schemas.openxmlformats.org/presentationml/2006/main",R="http://schemas.openxmlformats.org/officeDocument/2006/relationships",REL="http://schemas.openxmlformats.org/package/2006/relationships";
const DAYS=[["mon","월"],["tue","화"],["wed","수"],["thu","목"],["fri","금"]];
const clean=v=>String(v??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,"");
const squash=v=>clean(v).replace(/\s+/g,"");
const parse=text=>{const d=new DOMParser().parseFromString(text,"application/xml");if(d.getElementsByTagName("parsererror").length)throw Error("PPTX 내용을 읽을 수 없습니다.");return d;};
const write=d=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'+new XMLSerializer().serializeToString(d.documentElement);
const kids=(n,name)=>[...n.children].filter(x=>x.namespaceURI===A&&x.localName===name);
const text=n=>[...n.getElementsByTagNameNS(A,"p")].map(p=>[...p.getElementsByTagNameNS(A,"t")].map(t=>t.textContent).join("")).join("\n").trim();
const span=c=>Number(c.getAttribute("gridSpan"))||1;
async function read(zip,name){const f=zip.file(name);if(!f)throw Error("PPTX 구성 파일이 없습니다: "+name);return f.async("string");}
const relsOf=name=>name.replace(/([^/]+)$/,"_rels/$1.rels");
const resolve=(from,target)=>{if(target.startsWith("/"))return target.slice(1);const out=from.split("/").slice(0,-1);for(const x of target.split("/")){if(x==="..")out.pop();else if(x!==".")out.push(x);}return out.join("/");};
async function slidePaths(zip){
 const doc=parse(await read(zip,"ppt/presentation.xml")),rels=parse(await read(zip,"ppt/_rels/presentation.xml.rels"));
 const map=new Map([...rels.getElementsByTagNameNS(REL,"Relationship")].map(r=>[r.getAttribute("Id"),r.getAttribute("Target")]));
 return [...doc.getElementsByTagNameNS(P,"sldId")].map(s=>resolve("ppt/presentation.xml",map.get(s.getAttributeNS(R,"id"))));
}
// Finds the cells of one check sheet by their labels, never by fixed positions.
function locate(doc){
 const tbl=doc.getElementsByTagNameNS(A,"tbl")[0];if(!tbl)throw Error("점검표 표를 찾을 수 없습니다.");
 const rows=kids(tbl,"tr"),cells=rows.map(r=>kids(r,"tc")),names=cells.map(r=>r.map(c=>squash(text(c))));
 const head=names.findIndex(r=>r.includes("점검수")&&r.includes("양호")&&r.includes("불량"));
 const photo=names.findIndex((r,i)=>i>head&&r.some(x=>x==="점검사진")&&r.some(x=>x==="조치사진"));
 if(head<1||photo<head+2||!rows[photo+1])throw Error("점검수 · 양호 · 불량 · 점검사진 · 조치사진 칸을 확인하세요.");
 const col=(f,label)=>{const i=names[head].findIndex(f);if(i<0)throw Error(label+" 칸을 찾을 수 없습니다.");return i;};
 const cols={no:0,text:col(x=>x==="점검내용","점검내용"),t:col(x=>x==="점검수","점검수"),g:col(x=>x==="양호","양호"),b:col(x=>x==="불량","불량"),n:col(x=>x.startsWith("불합리"),"불합리 내용")};
 const field=label=>{for(let r=0;r<head;r++){const i=names[r].indexOf(label);if(i>=0){let j=i+1;while(cells[r][j]?.getAttribute("hMerge")==="1")j++;return cells[r][j]||null;}}return null;};
 return {tbl,rows,cells,names,head,photo,cols,field};
}
function describe(doc){
 const loc=locate(doc),{cells,head,photo,cols,field}=loc;
 const outside=[...doc.getElementsByTagNameNS(P,"sp")].map(text),day=DAYS.find(([,k])=>outside.some(t=>t.includes(k+"요일")));
 if(!day)return null;
 if(!field("점검기간")||!field("점검자"))throw Error(day[1]+"요일 양식의 점검기간 · 점검자 칸을 확인하세요.");
 const items=[];for(let r=head+1;r<photo;r++){const raw=cells[r][cols.text].textContent;items.push({no:clean(text(cells[r][cols.no])),text:clean(text(cells[r][cols.text])).replace(/^\s*-\s*/,""),sub:/^\s*-\s/.test(raw)});}
 const value=l=>{const c=field(l);return c?clean(text(c)):"";};
 return {day:day[0],form:{title:clean(text(cells[0][0])),basis:clean(outside.find(t=>/근거/.test(t))||""),site:value("현장명"),manager:value("현장소장"),items}};
}
async function open(data){const Z=window.JSZip;if(!Z)throw Error("PPTX 처리 라이브러리를 불러오지 못했습니다.");try{return await Z.loadAsync(data);}catch{throw Error("PPTX 파일을 열 수 없습니다.");}}
/** Reads the five day sheets of a form file: {mon:{title,basis,site,manager,items:[{no,text,sub}]},…} */
async function readForm(data){
 const zip=await open(data),forms={};
 for(const path of await slidePaths(zip)){const d=describe(parse(await read(zip,path)));if(!d)continue;if(forms[d.day])throw Error("같은 요일의 양식이 두 장 있습니다.");forms[d.day]=d.form;}
 const missing=DAYS.filter(([k])=>!forms[k]).map(([,k])=>k);
 if(missing.length)throw Error(missing.join(" · ")+"요일 양식이 없습니다. 제목에 '(월요일)'처럼 요일이 있어야 합니다.");
 return forms;
}
const el=(d,name,attrs={},...children)=>{const n=d.createElementNS(A,"a:"+name);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));n.append(...children);return n;};
function put(cell,value,size,align){
 const d=cell.ownerDocument,body=kids(cell,"txBody")[0],ps=kids(body,"p"),p=ps[0];
 for(const x of ps.slice(1))x.remove();
 for(const x of [...p.children])if(["r","br","fld"].includes(x.localName))x.remove();
 if(align){let pr=kids(p,"pPr")[0];if(!pr){pr=el(d,"pPr");p.prepend(pr);}pr.setAttribute("algn",align);}
 const end=kids(p,"endParaRPr")[0];if(end)end.setAttribute("sz",String(size));
 if(value===""||value===null||value===undefined)return;
 const font="맑은 고딕",t=el(d,"t");t.textContent=clean(value);
 const run=el(d,"r",{},el(d,"rPr",{lang:"ko-KR",sz:size},el(d,"latin",{typeface:font}),el(d,"ea",{typeface:font}),el(d,"cs",{typeface:font})),t);
 if(end)end.before(run);else p.append(run);
}
const units=s=>[...s].reduce((n,c)=>n+(/[\u0000-\u00ff]/.test(c)?.56:1),0);
// Long notes make their row taller; the photo row gives up the same height so the sheet stays on one page.
function noteLayout(notes,width,heights,spare){
 let plan;
 for(const size of [900,800,700,600]){
  const per=Math.max(1,Math.floor((width/12700-6)/(size/100)));let extra=0;
  const tall=notes.map((n,i)=>{const lines=n?Math.ceil(units(n)*1.06/per):1,need=Math.ceil((lines*size/100*1.36+1)*12700),h=Math.max(heights[i],need);extra+=h-heights[i];return h;});
  plan={size,tall,extra};if(extra<=spare)break;
 }
 return plan;
}
const dot=d=>String(d).replace(/-/g,".");
const period=(a,b)=>a===b?dot(a):dot(a)+" ~ "+dot(a.slice(0,4)===b.slice(0,4)?b.slice(5):b);
function fill(doc,sheet,pictures){
 const {tbl,rows,cells,head,photo,cols,field}=locate(doc);
 put(field("점검기간"),period(sheet.check_from,sheet.check_to),900,"ctr");const who=[sheet.trade,sheet.team,sheet.inspector].filter(Boolean).join(" / "),whoCell=field("점검자");
 const grid=[...tbl.getElementsByTagNameNS(A,"gridCol")].map(g=>Number(g.getAttribute("w")));
 const xOf=(row,i)=>grid.slice(0,i).reduce((a,b)=>a+b,0),wOf=(row,i)=>grid.slice(i,i+span(cells[row][i])).reduce((a,b)=>a+b,0);
 // 공종 / 점검팀 / 점검자 share the form's one 점검자 cell: one line if it fits, else two smaller ones.
 const whoRow=cells.findIndex(r=>r.includes(whoCell)),room=wOf(whoRow,cells[whoRow].indexOf(whoCell))/12700-6,need=units(who)*1.06;
 put(whoCell,who,[900,800].find(z=>need*z/100<=room)||[700,600,500].find(z=>need*z/100<=room*1.8)||400,"ctr");
 const count=photo-head-1,heights=rows.map(r=>Number(r.getAttribute("h"))),notes=[];
 if(sheet.items.length!==count)throw Error("점검표와 양식의 항목 수가 다릅니다.");
 for(let i=0;i<count;i++){const v=sheet.items[i],r=cells[head+1+i];for(const k of ["t","g","b"])put(r[cols[k]],v[k],900,"ctr");notes.push(clean(v.n));}
 const body=photo+1,plan=noteLayout(notes,wOf(head,cols.n),heights.slice(head+1,photo),Math.max(0,heights[body]-620000));
 notes.forEach((n,i)=>{const r=head+1+i;put(cells[r][cols.n],n,plan.size,"l");heights[r]=plan.tall[i];rows[r].setAttribute("h",String(plan.tall[i]));});
 heights[body]=Math.max(620000,heights[body]-plan.extra);rows[body].setAttribute("h",String(heights[body]));
 if(!pictures.length)return;
 const frame=[...doc.getElementsByTagNameNS(P,"graphicFrame")].find(f=>f.contains(tbl)),off=frame.getElementsByTagNameNS(A,"off")[0];
 const x0=Number(off.getAttribute("x")),y0=Number(off.getAttribute("y"))+heights.slice(0,body).reduce((a,b)=>a+b,0),pad=36000;
 const tree=doc.getElementsByTagNameNS(P,"spTree")[0];let id=Math.max(...[...doc.getElementsByTagNameNS(P,"cNvPr")].map(n=>Number(n.getAttribute("id"))||0));
 for(const [kind,label] of [["before","점검사진"],["after","조치사진"]]){
  const list=pictures.filter(p=>p.kind===kind);if(!list.length)continue;
  const i=cells[photo].findIndex(c=>squash(text(c))===label),slot=wOf(photo,i)/list.length;
  list.forEach((pic,n)=>{
   const scale=Math.min((slot-pad*2)/pic.width,(heights[body]-pad*2)/pic.height),w=Math.round(pic.width*scale),h=Math.round(pic.height*scale);
   const x=Math.round(x0+xOf(photo,i)+slot*n+(slot-w)/2),y=Math.round(y0+(heights[body]-h)/2);
   const xml='<p:pic xmlns:p="'+P+'" xmlns:a="'+A+'" xmlns:r="'+R+'"><p:nvPicPr><p:cNvPr id="'+(++id)+'" name="'+label+' '+(n+1)+'" descr="'+label+' '+(n+1)+'"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="'+pic.rel+'"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
   const node=doc.importNode(parse(xml).documentElement,true),ext=[...tree.children].find(c=>c.localName==="extLst");if(ext)ext.before(node);else tree.append(node);
  });
 }
}
/** sheets: [{form_id,theme,check_from,check_to,trade,team,inspector,items,pictures:[{kind,width,height,data}]}] in slide order.
 *  templates: Map(form_id → PPTX bytes). Returns a Blob. */
async function build(sheets,templates){
 if(!sheets.length)throw Error("내려받을 점검표가 없습니다.");
 const forms=new Map();
 for(const id of new Set(sheets.map(s=>s.form_id))){const zip=await open(templates.get(id)),days={};for(const path of await slidePaths(zip)){const xml=await read(zip,path),d=describe(parse(xml));if(d)days[d.day]={xml,path,rels:parse(await read(zip,relsOf(path)))};}forms.set(id,{zip,days});}
 // The package of the last sheet's form carries theme, logo and layout for the whole file.
 const baseId=sheets[sheets.length-1].form_id,out=await open(templates.get(baseId));
 const types=parse(await read(out,"[Content_Types].xml")),pres=parse(await read(out,"ppt/presentation.xml")),prels=parse(await read(out,"ppt/_rels/presentation.xml.rels"));
 const CT=types.documentElement.namespaceURI,addType=(tag,attrs)=>{const n=types.createElementNS(CT,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(tag==="Default")types.documentElement.prepend(n);else types.documentElement.append(n);};
 const hasDefault=ext=>[...types.getElementsByTagName("Default")].some(n=>n.getAttribute("Extension").toLowerCase()===ext);
 const mime={jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",emf:"image/x-emf",wmf:"image/x-wmf",svg:"image/svg+xml"};
 const needType=ext=>{if(!hasDefault(ext))addType("Default",{Extension:ext,ContentType:mime[ext]});};
 for(const name of Object.keys(out.files))if(/^ppt\/(slides|notesSlides|comments)\//.test(name))out.remove(name);
 for(const n of [...types.getElementsByTagName("Override")])if(/^\/ppt\/(slides|notesSlides|comments)\//.test(n.getAttribute("PartName")))n.remove();
 for(const n of [...prels.getElementsByTagNameNS(REL,"Relationship")])if(/\/slide$/.test(n.getAttribute("Type")))n.remove();
 const list=pres.getElementsByTagNameNS(P,"sldIdLst")[0];list.replaceChildren();
 for(const n of [...pres.getElementsByTagName("*")])if(n.localName==="sectionLst")n.parentNode.remove();
 let media=0,slideNo=0;const copied=new Map();
 for(const s of sheets){
  const f=forms.get(s.form_id),tpl=f.days[s.theme];if(!tpl)throw Error("양식에 해당 요일이 없습니다.");
  slideNo++;const path="ppt/slides/slide"+slideNo+".xml",doc=parse(tpl.xml),rels=tpl.rels.cloneNode(true);
  for(const r of [...rels.getElementsByTagNameNS(REL,"Relationship")]){
   const type=r.getAttribute("Type");if(/\/(notesSlide|comments)$/.test(type)){r.remove();continue;}
   if(r.getAttribute("TargetMode")==="External"||s.form_id===baseId)continue;
   const from=resolve(tpl.path,r.getAttribute("Target"));
   if(/\/slideLayout$/.test(type)){if(!out.file(from))r.setAttribute("Target","../slideLayouts/slideLayout1.xml");continue;}
   const key=s.form_id+":"+from,ext=from.split(".").pop().toLowerCase();
   if(!/\/image$/.test(type)||!mime[ext])throw Error("이전 양식의 구성 요소를 합칠 수 없습니다.");
   if(!copied.has(key)){const name="form"+(++media)+"."+ext;out.file("ppt/media/"+name,await f.zip.file(from).async("uint8array"));needType(ext);copied.set(key,name);}
   r.setAttribute("Target","../media/"+copied.get(key));
  }
  const pictures=(s.pictures||[]).map((p,i)=>{const name="check"+(++media)+".jpg",rel="rIdPhoto"+(i+1);out.file("ppt/media/"+name,p.data,{compression:"STORE"});needType("jpg");const n=rels.createElementNS(REL,"Relationship");n.setAttribute("Id",rel);n.setAttribute("Type",R+"/image");n.setAttribute("Target","../media/"+name);rels.documentElement.append(n);return {...p,rel};});
  fill(doc,s,pictures);
  out.file(path,write(doc));out.file(relsOf(path),write(rels));
  addType("Override",{PartName:"/"+path,ContentType:"application/vnd.openxmlformats-officedocument.presentationml.slide+xml"});
  const link=prels.createElementNS(REL,"Relationship");link.setAttribute("Id","rIdCheck"+slideNo);link.setAttribute("Type",R+"/slide");link.setAttribute("Target","slides/slide"+slideNo+".xml");prels.documentElement.append(link);
  const sld=pres.createElementNS(P,"p:sldId");sld.setAttribute("id",String(1000+slideNo));sld.setAttributeNS(R,"r:id","rIdCheck"+slideNo);list.append(sld);
 }
 out.file("[Content_Types].xml",write(types));out.file("ppt/presentation.xml",write(pres));out.file("ppt/_rels/presentation.xml.rels",write(prels));
 // Folder entries are not part of an Office package; some cloud viewers refuse files that have them.
 for(const name of Object.keys(out.files))if(out.files[name].dir)delete out.files[name];
 return out.generateAsync({type:"blob",compression:"DEFLATE",compressionOptions:{level:6},mimeType:"application/vnd.openxmlformats-officedocument.presentationml.presentation"});
}
window.EHSThemePptx=Object.freeze({DAYS,readForm,build,period});
})();
