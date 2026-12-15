const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=(process.env.RUNNER_TEMP?require('node:module').createRequire(process.env.RUNNER_TEMP+'/ehsqa/package.json'):require)('playwright-core');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome',args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:Intl.DateTimeFormat().resolvedOptions().timeZone,locale:'ko-KR'});
 page.setDefaultTimeout(4500);
 const errors=[],writes=[];
 page.on('pageerror',e=>errors.push(e.message));
 const now=new Date(), date=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-15';
 const events=Array.from({length:10},(_,i)=>({id:'qa'+i,title:'교육 일정 '+i,date,startTime:'09:00',endTime:'15:00',category:'regular',kind:i===0?'iris':'education',educationBatch:'3차'}));
 const site='https://zozolhs.github.io/hanyang-she-test/';
 await page.route('**/*',route=>{
   const r=route.request(),url=new URL(r.url());
   if(url.hostname==='ahmqthuympannqsrszvv.supabase.co'){
     const a=r.postDataJSON().action;
     if(/save|write|delete|upsert/.test(a))writes.push(a);
     return route.fulfill({json:{account:{id:'qa',name:'QA',status:'approved',role:'viewer_admin',permissions:{education_schedule:true}},workers:[],data:{events,reports:[]},updated_at:'2026-12-01T01:00:00Z'}});
   }
   const path=url.pathname.slice('/hanyang-she-test/'.length);
   if(r.url().startsWith(site)&&/^[\w.-]+\.(html|css|js)$/.test(path)&&fs.existsSync(path))return route.fulfill({path});
   return route.abort();
 });
 await page.addInitScript(()=>sessionStorage.setItem('she_v24_opaque_session_test','fixture'));
 await page.goto(site+'dashboard.html?scope=education_schedule');
 const sel=s=>page.locator(s);
 await sel('#monthCompact .has-event').waitFor();
 await sel('#monthShortcut').waitFor();
 console.log('layout',await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,...['.calendar-card','#monthCompact','#monthExpand'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON())]));
 assert.ok(!await sel('.workspace-disclosure').evaluate(e=>e.open));
 await sel('.workspace-toggle').tap();
 assert.ok(await sel('.ehs-workspace-nav').isVisible());
 await sel('.workspace-toggle').tap();
 await sel('#monthShortcut').tap();
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],id)=>({x,y,id}))});
 await touch('touchStart',[[145,340],[235,340]]);
 await touch('touchMove',[[60,360],[320,360]]);
 await touch('touchEnd',[]);
 console.log('pinch',await sel('#mvScale').innerText(),errors);
 assert.ok(parseInt(await sel('#mvScale').innerText())>180);
 await touch('touchStart',[[190,350]]);
 await touch('touchMove',[[90,230]]);
 await touch('touchEnd',[]);
 assert.ok(await sel('#mvWindow').evaluate(e=>e.scrollLeft>0&&e.scrollTop>0));
 await touch('touchStart',[[65,330],[325,330]]);
 await touch('touchMove',[[125,330],[265,330]]);
 await touch('touchEnd',[]);
 assert.ok(parseInt(await sel('#mvScale').innerText())<185);
 await sel('#mvFit').tap();
 assert.equal(await sel('#mvScale').innerText(),'100%');
 await sel('#mvPlus').tap();await sel('#mvMinus').tap();
 assert.equal(await sel('#mvScale').innerText(),'100%');
 for(let i=0;i<12&&await sel('#mvSheet .mv-day').count()!==42;i++)await sel('[data-move=next]').tap();
 assert.equal(await sel('#mvSheet .mv-day').count(),42);
 for(const [width,height] of [[320,568],[360,740],[390,844],[844,390],[568,320],[768,1024]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(130);
   const result=await page.evaluate(()=>{
    const win=document.querySelector('#mvWindow'),d=document.querySelector('#monthViewer');
    return [d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight,win.scrollWidth-win.clientWidth,win.scrollHeight-win.clientHeight,innerWidth,document.documentElement.scrollWidth];
   });
   console.log(width,result);
   assert.equal(result[4],result[5]);
   assert.ok(result.slice(0,4).every(n=>n<=1));
 }
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(150);
 await sel('[data-move=today]').tap();await sel('[data-move=next]').tap();await sel('[data-move=prev]').tap();
 assert.equal(await sel('#mvSheet .mv-count').textContent(),'10건');
 await sel('#mvSheet .has-event').tap();
 await sel('#dayAgendaModal').waitFor();
 assert.equal(await sel('.day-agenda-event').count(),10);
 assert.ok(await sel('#dayAgendaAddBtn').isHidden());
 await sel('#dayAgendaCloseBtn').tap();await sel('#monthMode').tap();
 assert.ok(await sel('#calendarGrid').isVisible());
 await sel('#monthExpand').tap();await page.evaluate(()=>document.dispatchEvent(new Event('she:session-reset')));
 assert.ok(await sel('#monthViewer').isHidden());
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 const pc=await browser.newPage({viewport:{width:1440,height:900}});
 await pc.route('**/*',route=>{
  const path=new URL(route.request().url()).pathname.slice('/hanyang-she-test/'.length);
  if(route.request().url().startsWith(site)&&/^[\w.-]+\.(html|js|css)$/.test(path)&&fs.existsSync(path))return route.fulfill({path});
  return route.abort();
 });
 await pc.goto(site+'dashboard.html');
 assert.equal(await pc.locator('#monthViewer').isVisible(),false);
 assert.ok(await pc.locator('.workspace-disclosure').evaluate(d=>d.open));
 console.log('PASS');
 }finally{await browser.close()}
})()
