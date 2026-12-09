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
