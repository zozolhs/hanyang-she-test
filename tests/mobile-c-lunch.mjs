import {readEducationSource} from './education-source.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=readEducationSource();
const start=html.indexOf('    function timeMinutes(time)');
const end=html.indexOf('    function validateEvent(data)',start);
const a=html.indexOf('    function educationLunchEndpointAllowed('),b=html.indexOf('    function bindEducationTimeInputs()',a);
const f=new Function(html.slice(start,end)+html.slice(a,b)+';return {educationLunchEndpointAllowed,educationEndFromDuration,validateEducationLunch};')();
const {educationEndFromDuration:calc,validateEducationLunch:validate,educationLunchEndpointAllowed:allowed}=f;
for(const [s,h,e] of [['09:00',4,'15:00'],['08:00',3,'11:00'],['08:00',8,'18:00'],['10:30',1,'13:30'],['13:00',4,'17:00'],['11:00',1,null],['12:59',1,null],['23:30',1,null],['09:00',0,null]])assert.equal(calc(s,h),e,s+' '+h);
assert.equal(allowed('11:00','start'),false);assert.equal(allowed('11:00','end'),true);assert.equal(allowed('13:00','start'),true);assert.equal(allowed('13:00','end'),false);
const good={kind:'education',date:'2026-12-07',startTime:'09:00',endTime:'15:00',hours:4};validate(good);assert.throws(()=>validate({...good,hours:6}));assert.throws(()=>validate({...good,startTime:'12:00'}));assert.throws(()=>validate({...good,endTime:'12:00'}));const old={...good,endTime:'13:00'};validate({...old,title:'edited'},old);assert.throws(()=>validate({...old,date:'2026-12-08'},old));validate({kind:'iris'});assert.match(html,/validateEducationLunch\(item,current\)/);assert.match(html,/startTime:'09:00',endTime:'15:00'/);
for(const id of ['eventStart','eventEnd']){const options=html.match(new RegExp('<select data-edu-time-for="'+id+'"[^>]*>([\\s\\S]*?)</select>'))[1];for(const time of ['11:30','12:00','12:30'])assert.ok(options.includes('<option value="'+time+'" disabled>'));}
const css=fs.readFileSync('ehs-mobile-c.css','utf8');assert.match(css,/@media screen and \(max-width:767px\)/);assert.match(css,/repeat\(3,minmax\(0,1fr\)\)/);assert.ok(!/pointer-events\s*:|\[hidden\]\s*\{/.test(css));
console.log('PASS lunch calculation, schedule validation, unchanged history, iris separation, picker and mobile CSS contract');
