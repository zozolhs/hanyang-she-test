'use strict';
(()=>{
function rosterExcelConditionalRules(dateCell,hourCell,allowExpiredRed=true){
  const date='DATE(VALUE(LEFT('+dateCell+',4)),VALUE(MID('+dateCell+',6,2)),VALUE(RIGHT('+dateCell+',2)))';
  const valid='AND('+dateCell+'<>"",IFERROR(ISNUMBER('+hourCell+'),FALSE),IFERROR('+dateCell+'=TEXT('+date+',"yyyy-mm-dd"),FALSE))';
  const fill=(background,foreground)=>({fill:{type:'pattern',pattern:'solid',fgColor:{argb:background}},font:{color:{argb:foreground},bold:true}});
  return [
    {type:'expression',formulae:['AND('+valid+','+hourCell+'>=8)'],priority:1,stopIfTrue:true,style:fill('FFDCFCE7','FF166534')},
    ...(allowExpiredRed?[{type:'expression',formulae:['AND('+valid+','+hourCell+'>0,'+hourCell+'<8,IFERROR(TODAY()>=EDATE('+date+',2),FALSE))'],priority:2,stopIfTrue:true,style:fill('FFFEE2E2','FF991B1B')}]:[]),
    {type:'expression',formulae:['AND('+valid+','+hourCell+'>0,'+hourCell+'<8)'],priority:3,stopIfTrue:true,style:fill('FFFFEDD5','FF9A3412')}
  ];
}
// Export-only cell fill: match the roster's education colors without modifying values.
const ROSTER_EXPORT_EDUCATION_COLORS = Object.freeze({
  '입문':'FFFFAEC9', '수료':'FFB5E61D', '보수':'FFFF7F27'
});
function applyRosterExportEducationColor(cell, value) {
  const type=String(value??'').normalize('NFKC').trim();
  const argb=Object.hasOwn(ROSTER_EXPORT_EDUCATION_COLORS,type)
    ? ROSTER_EXPORT_EDUCATION_COLORS[type] : null;
  if(!argb) return;
  cell.fill={type:'pattern',pattern:'solid',fgColor:{argb}};
}
const ROSTER_EXPORT_HEADER_ROW=2;
const ROSTER_EXPORT_DATA_ROW=3;
const ROSTER_EXPORT_BORDER={top:{style:'thin',color:{argb:'FF000000'}},bottom:{style:'thin',color:{argb:'FF000000'}},left:{style:'thin',color:{argb:'FF000000'}},right:{style:'thin',color:{argb:'FF000000'}}};
function styleRosterExportCell(cell,fill=null,fontColor='FF000000',bold=false){
  cell.border=ROSTER_EXPORT_BORDER;
  cell.font={name:'맑은 고딕',size:10,color:{argb:fontColor},bold};
  cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
  if(fill)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:fill}};
}
function initializeRosterDownloadSheet(sheet){
  const last=ROSTER_EXPORT_KEYS.length;
  sheet.mergeCells(1,1,1,last);
  styleRosterExportCell(sheet.getCell(1,1),'FFD0CECE');
  sheet.getRow(1).height=32;
  const header=sheet.getRow(ROSTER_EXPORT_HEADER_ROW);
  ROSTER_EXPORT_HEADERS.forEach((label,i)=>{
    const cell=header.getCell(i+1);cell.value=label;
    styleRosterExportCell(cell,'FFD0CECE',ROSTER_EXPORT_KEYS[i].includes(':')?'FF0000CC':'FF000000',true);
  });
  header.height=30;
}
function formatRosterDownloadSheet(sheet,numberOfWorkers,records=[]){
  const end=ROSTER_EXPORT_DATA_ROW+Math.max(3,numberOfWorkers)-1;
  const typeCol=ROSTER_EXPORT_KEYS.indexOf('educationType')+1,typeLetter=excelColLabel(typeCol-1);
  const idLetter=excelColLabel(ROSTER_EXPORT_KEYS.indexOf('workerNo')),nameLetter=excelColLabel(ROSTER_EXPORT_KEYS.indexOf('name'));
  ROSTER_EXCEL_WIDTHS.forEach((width,i)=>{sheet.getColumn(i+1).width=width;});
  // Preserve the screenshot's narrow hour columns and compact header layout.
  sheet.views=[{state:'frozen',ySplit:2,activeCell:'C3',showGridLines:true}];
  sheet.autoFilter={from:{row:ROSTER_EXPORT_HEADER_ROW,column:1},to:{row:end,column:ROSTER_EXPORT_KEYS.length}};
  for(let r=ROSTER_EXPORT_DATA_ROW+numberOfWorkers;r<=end;r++){
    sheet.getRow(r).height=20;
    ROSTER_EXPORT_KEYS.forEach((key,i)=>{
      const cell=sheet.getCell(r,i+1);
      cell.value=key==='__no'?r-ROSTER_EXPORT_DATA_ROW+1:key.endsWith(':hours')?0:null;
      styleRosterExportCell(cell,key.endsWith(':hours')&&key!=='eduMsds:hours'?'FFFFC7CE':null);
      if(key!=='__no'&&!key.endsWith(':hours'))cell.numFmt='@';
    });
  }
  ROSTER_EXPORT_KEYS.forEach((key,i)=>{
    if(!key.endsWith(':date'))return;
    const d=excelColLabel(i),h=excelColLabel(i+1);
    sheet.addConditionalFormatting({ref:d+'3:'+h+end,rules:rosterExcelConditionalRules('$'+d+'3','$'+h+'3',key!=='eduMsds:date')});
    if(key!=='eduMsds:date')sheet.addConditionalFormatting({ref:h+'3:'+h+end,rules:[{type:'expression',formulae:['AND(ISNUMBER('+h+'3),'+h+'3=0)'],priority:4,style:{fill:{type:'pattern',pattern:'solid',fgColor:{argb:'FFFFC7CE'}}}}]});
  });
  // B:D summary below the roster. Cached results display correctly even before Excel recalculates.
  const top=end+5;
  const types=['입문','보수','수료'],colors=['FFFFAEC9','FFFFFF00','FFB5E61D'];
  const counts=types.map(type=>records.filter(r=>String(r.educationType||'').normalize('NFKC').trim()===type).length);
  for(let i=0;i<3;i++){
    const col=i+2,head=sheet.getCell(top,col),count=sheet.getCell(top+1,col);
    head.value=types[i];styleRosterExportCell(head,colors[i],'FF000000',true);
    count.value={formula:'COUNTIF($'+typeLetter+'$3:$'+typeLetter+'$'+end+',"'+types[i]+'")',result:counts[i]||'0'};
    styleRosterExportCell(count,null,'FF000000',true);
  }
  sheet.mergeCells(top+2,2,top+2,4);sheet.mergeCells(top+3,2,top+3,4);
  const totalLabel=sheet.getCell(top+2,2),total=sheet.getCell(top+3,2);
  totalLabel.value='총 인원';styleRosterExportCell(totalLabel,'FFD0CECE','FF000000',true);
  const formula='SUMPRODUCT(--((($'+idLetter+'$3:$'+idLetter+'$'+end+'<>"")+($'+nameLetter+'$3:$'+nameLetter+'$'+end+'<>""))>0))';
  total.value={formula,result:records.filter(r=>String(r.workerNo||'').trim()||String(r.name||'').trim()).length||'0'};
  styleRosterExportCell(total,null,'FF000000',true);
}
async function writeRosterDownloadWorkbook(workbook,records,onProgress=()=>{}){
  const matrix=makeRosterExportMatrix(records);
  const sheet=workbook.addWorksheet('연명부');
  const educationTypeIndex=ROSTER_EXPORT_KEYS.indexOf('educationType');
  initializeRosterDownloadSheet(sheet);
  for(let r=1;r<matrix.length;r++){
    if(r>1&&r%160===0){onProgress(r-1,matrix.length-1);await new Promise(resolve=>setTimeout(resolve,0));}
    const dest=sheet.getRow(ROSTER_EXPORT_HEADER_ROW+r);
    for(let c=0;c<ROSTER_EXPORT_KEYS.length;c++){
      const cell=dest.getCell(c+1),key=ROSTER_EXPORT_KEYS[c],value=matrix[r][c];
      cell.value=value;styleRosterExportCell(cell,key.endsWith(':hours')&&key!=='eduMsds:hours'&&value===0?'FFFFC7CE':null);
      if(c!==0&&!key.endsWith(':hours'))cell.numFmt='@';
      if(c===educationTypeIndex)applyRosterExportEducationColor(cell,value);
    }
    dest.height=20;
  }
  formatRosterDownloadSheet(sheet,records.length,records);
  workbook.calcProperties.fullCalcOnLoad=true;
  return sheet;
}

window.EHSRosterExcelRenderer=Object.freeze({version:'20261210-roster-split4',write:writeRosterDownloadWorkbook});
})();
