import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('dashboard.html','utf8');
const sql=fs.readFileSync('supabase/regular-education-link.sql','utf8');
const flow=fs.readFileSync('education-workflow.js','utf8');
for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)){if(match[1].trim())new vm.Script(match[1]);}
new vm.Script(flow);
assert.match(html,/<option value="eduRegular">정기교육/);
assert.doesNotMatch(html.match(/const EDU_FIELDS = Object.freeze\(\[[\s\S]*?\]\)/)[0],/eduRegular/);
const part=html.slice(html.indexOf('function isRegularDateLinked('),html.indexOf('function applyCourseEligibility()'));
const category={value:'regular'},course={value:''};
const ctx={$:id=>id==='eventCategory'?category:course};
vm.createContext(ctx);vm.runInContext(part+';globalThis.api={syncRegularCourse,isRegularDateLinked}',ctx);
ctx.api.syncRegularCourse('open');assert.equal(course.value,'eduRegular');
category.value='special';ctx.api.syncRegularCourse('category');assert.equal(course.value,'');
course.value='eduRegular';ctx.api.syncRegularCourse('course');assert.equal(category.value,'regular');
course.value='eduCommon';ctx.api.syncRegularCourse('open');assert.equal(course.value,'eduCommon');
assert.equal(ctx.api.isRegularDateLinked({category:'regular',courseKey:''}),true);
assert.equal(ctx.api.isRegularDateLinked({category:'regular',courseKey:'eduMsds'}),false);
assert.equal((sql.match(/v_state='attended' AND COALESCE\(v_event->>'category',''\)='regular'/g)||[]).length,3);
assert.equal((sql.match(/IF v_course='eduRegular' THEN/g)||[]).length,3);
assert.match(flow,/course==="eduRegular"/);
console.log('Regular date-only link, auto-select, MSDS and hourly course preservation: PASS');

const categorySource=html.slice(html.indexOf('const CATEGORIES = Object.freeze('),html.indexOf('const STATUSES = Object.freeze('));
const categoryCtx=vm.createContext({});vm.runInContext(categorySource+';globalThis.api={CATEGORIES,educationCategoryChoice,educationCategoryForSave}',categoryCtx);
const c=categoryCtx.api;
const choices=[...html.match(/<select id="eventCategory">([\s\S]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(m=>[m[1],m[2]]);
assert.deepEqual(choices,[['special','특별교육'],['regular','정기교육'],['other','기타교육']]);
for(const [legacy,choice] of [['new','special'],['special','special'],['health','other'],['other','other'],['regular','regular']]){
 assert.equal(c.educationCategoryChoice(legacy),choice);
 assert.equal(c.educationCategoryForSave(choice,{category:legacy}),legacy);
 assert.equal(c.educationCategoryForSave(choice,null),choice);
}
assert.equal(c.educationCategoryForSave('regular',{category:'new'}),'regular');
assert.equal(c.educationCategoryForSave('special',{category:'health'}),'special');
assert.equal(c.CATEGORIES.new,c.CATEGORIES.special);assert.equal(c.CATEGORIES.health,c.CATEGORIES.other);
assert.match(html,/educationCategoryChoice\(data\[key\]\)/);
assert.match(html,/educationCategoryChoice\(old.category\)/);
assert.match(html,/category:educationCategoryForSave\(\$\('eventCategory'\).value,current\)/);
assert.match(html,/#app #calendarGrid \.cal-cell\{min-height:208px/);
assert.match(html,/#app #calendarGrid \.cal-cell\{min-height:150px/);
console.log('Three education choices, legacy category preservation and doubled calendar dimensions PASS');

const colorCode=html.slice(html.indexOf('const CALENDAR_BATCH_PALETTE='),html.indexOf('function syncCalendarBatchSettings('));
const batchCode=html.slice(html.indexOf('function normalizeEducationBatch('),html.indexOf('function normalizeEvent('));
const calCtx=vm.createContext({state:{user:{id:'qa'}},localStorage:{getItem:()=>JSON.stringify({'1차':'#123456','2차':'bad','invalid':'#ffffff'})}});
vm.runInContext(categorySource+batchCode+colorCode+';globalThis.api={calendarEventGroups,calendarBatchColor,readCalendarBatchColors,calendarBatchStorageKey}',calCtx);
const cal=calCtx.api,colors=cal.readCalendarBatchColors();
assert.equal(cal.calendarBatchStorageKey(),'ehs_calendar_batch_colors_v1:qa');
assert.equal(JSON.stringify(colors),JSON.stringify({'1차':'#123456'}));
assert.equal(cal.calendarBatchColor('1',colors),'#123456');
assert.equal(cal.calendarBatchColor('2차',colors),'#7c3aed');
assert.equal(cal.calendarBatchColor('',colors),'');
const events=['new','regular','special','health','other','regular','other','special','regular'].map((category,id)=>({category,id,kind:id===6?'iris':'education'}));
const groups=JSON.parse(JSON.stringify(cal.calendarEventGroups(events)));
assert.equal(groups.reduce((sum,g)=>sum+g[1].length,0),7);
assert.deepEqual(groups.map(g=>[g[0],g[1].map(e=>e.id)]),[['special',[0,2]],['regular',[1,5]],['other',[3,4]],['iris',[6]]]);
assert.match(html,/if\(events.length>7\)/);
assert.match(html,/bindCalendarBatchSettings\(\);/);
assert.match(html,/calendarBatchColor\(batch,batchColors\)/);
console.log('Calendar batch palette, per-account persistence validation and grouped seven-event limit PASS');

assert.doesNotMatch(html,/id="calendarBatchSelect"/);
const form=html.match(/<form id="eventForm">([\s\S]*?)<\/form>/)[1];
assert.match(form,/id="eventEducationBatch"[\s\S]*?id="eventBatchColor"/);
assert.match(html,/saveCalendarBatchPreference\(item.educationBatch\)/);
console.log('Batch color control inside registration form and guarded commit PASS');
