'use strict';
(()=>{
const FONT='"Pretendard","Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
function wrapText(ctx,text,maxW,maxLines){ const out=[]; for(const para of String(text||'').split('\n')){ let line=''; for(const ch of para){ if(ctx.measureText(line+ch).width>maxW){ out.push(line); line=ch; } else line+=ch; } out.push(line); } if(out.length>maxLines){ out.length=maxLines; out[maxLines-1]=out[maxLines-1].replace(/.$/,'…'); } return out; }
async function render(items,ym,onProg,{requireOnepagePhotoPdfCurrent,getPhoto,ymLabel,dShort}){
  const pages=[]; const W=1240,H=1754,M=70;
  const total=items.reduce((a,x)=>a+Math.ceil(x.ph.length/4),0); let pg=0;
  for(const {r,ph} of items){ for(let off=0;off<ph.length;off+=4){ pg++; onProg&&onProg(pg,total);
    const c=document.createElement('canvas'); c.width=W; c.height=H; const x=c.getContext('2d'); x.fillStyle='#fff'; x.fillRect(0,0,W,H);
    x.fillStyle='#0f172a'; x.fillRect(0,0,W,86); x.fillStyle='#fff'; x.font=`700 34px ${FONT}`; x.textBaseline='middle'; x.fillText(`ONE-PAGE 위험성평가 현장이행 사진 · ${ymLabel(ym)}`,M,43); x.textAlign='right'; x.font=`500 26px ${FONT}`; x.fillText(`${pg} / ${total}`,W-M,43); x.textAlign='left';
    x.fillStyle='#0f172a'; x.textBaseline='top'; x.font=`800 38px ${FONT}`; x.fillText(`${r.cls||''}  ·  ${r.trade||''}  ·  실시 ${dShort(r.date)}`,M,118);
    x.font=`500 29px ${FONT}`; x.fillStyle='#334155'; const lines=wrapText(x,r.content,W-2*M,4); lines.forEach((l,i)=>x.fillText(l,M,176+i*42));
    const ty=176+lines.length*42+8; x.font=`700 26px ${FONT}`; const st=[`위평제안 ${r.propOK?'등록':'미등록'}`,`원본 ${r.orig?'제출':'미제출'}`,`사진 ${r.photoOK?'제출':(r.photoNA?'해당없음':'미제출')}`,`메일 ${r.mail?'송부':'미송부'}`,`제출 ${r.subOK?'완료':'미완료'}`]; let sx=M; st.forEach(s=>{ const bad=/미/.test(s); const w=x.measureText(s).width+28; x.fillStyle=bad?'#ead9f7':'#dcfce7'; x.fillRect(sx,ty,w,40); x.fillStyle=bad?'#581c87':'#166534'; x.fillText(s,sx+14,ty+6); sx+=w+12; });
    const gy=ty+70, gh=H-gy-70, cw=(W-2*M-24)/2, chh=(gh-24)/2;
    for(let i=0;i<4&&off+i<ph.length;i++){ const meta=ph[off+i]; requireOnepagePhotoPdfCurrent(); const p=(await getPhoto(meta.id)).photo; requireOnepagePhotoPdfCurrent();
      if(p?.id!==meta.id||p.row_id!==r.id||!/^data:image\/(jpeg|png|webp);base64,/i.test(p.photo_data_url||''))throw Error('사진 원본 확인 실패');
      const response=await fetch(p.photo_data_url); if(!response.ok)throw Error('사진 원본 읽기 실패');
      const bmp=await createImageBitmap(await response.blob()); try{requireOnepagePhotoPdfCurrent(); const cx=M+(i%2)*(cw+24), cy=gy+Math.floor(i/2)*(chh+24); const capH=p.caption?40:0; const aw=cw, ah=chh-capH; const k=Math.min(aw/bmp.width,ah/bmp.height); const iw=bmp.width*k, ih=bmp.height*k;
      x.fillStyle='#f1f5f9'; x.fillRect(cx,cy,cw,chh-capH); x.drawImage(bmp,cx+(aw-iw)/2,cy+(ah-ih)/2,iw,ih); x.strokeStyle='#cbd5e1'; x.lineWidth=2; x.strokeRect(cx,cy,cw,chh-capH); if(p.caption){ x.fillStyle='#0f172a'; x.font=`500 24px ${FONT}`; x.fillText(wrapText(x,p.caption,cw-10,1)[0],cx+4,cy+chh-capH+8); } }finally{bmp.close?.();} }
    const blob=await new Promise(res=>c.toBlob(res,'image/jpeg',.86)); if(!blob)throw Error('PDF 페이지 이미지 생성 실패'); pages.push({bytes:new Uint8Array(await blob.arrayBuffer()),w:W,h:H}); c.width=c.height=0; requireOnepagePhotoPdfCurrent(); } }
  return makePdf(pages);
}
function makePdf(pages){
  const enc=new TextEncoder(), parts=[], offs=[]; let len=0; const push=u=>{ parts.push(u); len+=u.length; }, str=s=>push(enc.encode(s)); const n=pages.length;
  str('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'); const obj=(i,fn)=>{ offs[i]=len; str(`${i} 0 obj\n`); fn(); str('\nendobj\n'); };
  obj(1,()=>str('<< /Type /Catalog /Pages 2 0 R >>')); obj(2,()=>str(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`));
  pages.forEach((p,i)=>{ const po=3+i*3; obj(po,()=>str(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${po+2} 0 R >> >> /Contents ${po+1} 0 R >>`));
    const cs='q 595.28 0 0 841.89 0 0 cm /Im0 Do Q'; obj(po+1,()=>str(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(po+2,()=>{ str(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); push(p.bytes); str('\nendstream'); }); });
  const xr=len, total=3+n*3; str(`xref\n0 ${total}\n0000000000 65535 f \n`); for(let i=1;i<total;i++) str(String(offs[i]).padStart(10,'0')+' 00000 n \n'); str(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`);
  const out=new Uint8Array(len); let o=0; parts.forEach(u=>{ out.set(u,o); o+=u.length; }); return out;
}
window.EHSOnepagePdfRenderer=Object.freeze({version:'20261211-onepage-split4',render});
})();
