// login-less navigation flow in one tab; prints function call counts by method
import {open} from './labbrowser.mjs';
const [,,user='2',base='0',seq='index.html,roster.html,dashboard.html,safety_menu.html,risk.html,index.html']=process.argv;const b=await open(+base,[]);
const ctx=await b.newContext({viewport:{width:1440,height:900}});await ctx.addInitScript(t=>{try{sessionStorage.setItem('she_v24_opaque_session_test',t);}catch{}},('T'+user.padStart(3,'0')+'x').padEnd(43,'A'));
const pg=await ctx.newPage();const P='https://ahmqthuympannqsrszvv.supabase.co/lab/';const st=async a=>JSON.parse(await(await fetch('http://127.0.0.1:'+(8543+(+base))+'/lab/'+a)).text());await st('reset');
for(const p of seq.split(',')){await pg.goto('https://zozolhs.github.io/hanyang-she-test/'+p);await pg.waitForTimeout(+(process.env.W||2500));}
const s=await st('stat');let o=0,n=0,kb=0;for(const[k,v]of Object.entries(s)){if(/^OPTIONS/.test(k))o+=v.c;if(/^POST/.test(k))n+=v.c;kb+=v.kb;}console.log(JSON.stringify({OPTIONS:o,POST:n,kb}),JSON.stringify(s));await b.close();
