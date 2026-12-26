// Local stack: Pages(8444) + Supabase gateway(8443) -> PostgREST(3000) + deno functions(910x) + mini realtime
import https from 'node:https';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import crypto from 'node:crypto';
import {spawn} from 'node:child_process';import {WebSocketServer} from 'ws';
const ROOT=process.env.ROOT||'/home/user/hanyang-she-test',WEB=process.env.WEBROOT||ROOT,DB=process.env.DB||'lab',PG=+(process.env.BASE||0);
const RTT=+(process.env.RTT||0);const FN=ROOT+'/supabase/functions',W='/opt/lab';
const P={rest:3000+PG,sup:8443+PG,web:8444+PG,fn:9100+PG*20,plain:8543+PG};
const tls={key:fs.readFileSync(W+'/k.pem'),cert:fs.readFileSync(W+'/c.pem')};
const kids=[];const run=(c,a,o)=>{const k=spawn(c,a,{stdio:['ignore',fs.openSync('/tmp/stack-'+path.basename(a[0]||c)+(o.tag||'')+'.log','w'),fs.openSync('/tmp/stack-err'+(o.tag||'')+'.log','a')],...o});kids.push(k);return k;};
process.on('SIGTERM',()=>{kids.forEach(k=>k.kill());process.exit(0);});
fs.writeFileSync(W+'/pgrst'+PG+'.conf',`db-uri="postgres://authenticator@127.0.0.1:55432/${DB}"\ndb-schemas="public"\ndb-anon-role="service_role"\nserver-port=${P.rest}\nserver-host="127.0.0.1"\ndb-pool=${process.env.POOL||10}\n`);
run(W+'/postgrest',[W+'/pgrst'+PG+'.conf'],{tag:'rest'+PG});
const names=fs.readdirSync(FN).filter(d=>d.startsWith('she-v24-'));const port={};
names.forEach((n,i)=>{port[n]=P.fn+i;run(W+'/node_modules/.bin/deno',['run','-A','--no-check','--no-config','--node-modules-dir=none','--no-lock',FN+'/'+n+'/index.ts'],{tag:n+PG,env:{...process.env,DENO_DIR:W+'/deno',DENO_SERVE_ADDRESS:'tcp:127.0.0.1:'+port[n],SUPABASE_URL:'http://127.0.0.1:'+P.plain,SUPABASE_SERVICE_ROLE_KEY:'lab-secret',SHE_V24_ALLOWED_ORIGIN:'https://zozolhs.github.io',NO_PROXY:'127.0.0.1,localhost'}});});
const agent=new http.Agent({keepAlive:true,maxSockets:200});
const stat={};let topics=new Map();
function fwd(req,res,p,url,t0,name){const o=http.request({host:'127.0.0.1',port:p,path:url,method:req.method,headers:{...req.headers,host:'127.0.0.1'},agent},r=>{let n=0;const gz=name&&/gzip/.test(req.headers['accept-encoding']||'')&&!r.headers['content-encoding'];const h={...r.headers,'x-lab':'1'};if(gz){delete h['content-length'];delete h['transfer-encoding'];h['content-encoding']='gzip';}
 res.writeHead(r.statusCode,h);const out=gz?r.pipe(zlib.createGzip({level:4})):r;out.on('data',d=>n+=d.length);out.pipe(res);out.on('end',()=>{if(name){const s=stat[name]??={c:0,bytes:0,ms:[]};s.c++;s.bytes+=n;s.ms.push(performance.now()-t0);}});});
 o.on('error',e=>{if(!res.headersSent)res.writeHead(502);res.end('{"error":"gw"}');});req.pipe(o);}
function broadcast(body){for(const m of body.messages||[])for(const [ws,js] of topics.get('realtime:'+m.topic)||[])ws.send(JSON.stringify({topic:'realtime:'+m.topic,event:'broadcast',payload:{type:'broadcast',event:m.event,payload:m.payload},ref:null}));}
const sup=(req,res)=>{res.setHeader('x-lab','1');const t0=performance.now();const u=req.url;
 if(u==='/lab/stat'){res.end(JSON.stringify(Object.fromEntries(Object.entries(stat).map(([k,s])=>[k,{c:s.c,kb:Math.round(s.bytes/1024),p50:q(s.ms,.5),p95:q(s.ms,.95)}]))));return;}
 if(u==='/lab/reset'){for(const k in stat)delete stat[k];res.end('{}');return;}
 if(u.startsWith('/rest/v1/')){delete req.headers.authorization;delete req.headers.apikey;}if(u.startsWith('/rest/v1/'))return fwd(req,res,P.rest,u.slice(8),t0);
 if(u.startsWith('/functions/v1/')){const n=u.slice(14).split(/[/?]/)[0];if(!port[n]){res.writeHead(404);return res.end('{}');}return setTimeout(()=>fwd(req,res,port[n],u.slice(13),t0,req.method+' '+n),RTT);}
 if(u.startsWith('/realtime/v1/api/broadcast')){let b='';req.on('data',d=>b+=d).on('end',()=>{stat.broadcast??={c:0,bytes:0,ms:[]};stat.broadcast.c+=JSON.parse(b).messages.length;broadcast(JSON.parse(b));res.writeHead(202);res.end('{}');});return;}
 res.writeHead(404);res.end('{}');};
const q=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s.length?+s[Math.min(s.length-1,Math.floor(p*s.length))].toFixed(1):null;};
const ss=https.createServer(tls,sup).listen(P.sup);http.createServer(sup).listen(P.plain,'127.0.0.1');
const wss=new WebSocketServer({server:ss});wss.on('connection',ws=>{const mine=new Set();ws.on('message',d=>{const m=JSON.parse(d);const ok=()=>ws.send(JSON.stringify({topic:m.topic,event:'phx_reply',payload:{status:'ok',response:{}},ref:m.ref}));if(m.event==='phx_join'){if(!topics.has(m.topic))topics.set(m.topic,new Map());topics.get(m.topic).set(ws,1);mine.add(m.topic);ok();}else if(m.event==='heartbeat')ok();else if(m.event==='phx_leave'){topics.get(m.topic)?.delete(ws);ok();}});ws.on('close',()=>{for(const t of mine)topics.get(t)?.delete(ws);});});
const T={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.webp':'image/webp','.wasm':'application/wasm'};
const cache=new Map();
https.createServer(tls,(req,res)=>{const u=new URL(req.url,'https://x');let f=decodeURIComponent(u.pathname).replace(/^\/hanyang-she-test/,'');if(f==='/'||f==='')f='/index.html';const p=path.join(WEB,f);
 fs.stat(p,(e,s)=>{if(e||!s.isFile()){res.writeHead(404);return res.end();}const k=p+s.mtimeMs;let c=cache.get(k);if(!c){const b=fs.readFileSync(p);c={b,g:zlib.gzipSync(b,{level:6}),e:'"'+crypto.createHash('md5').update(b).digest('hex')+'"'};cache.set(k,c);}
 const h={'x-lab':'1','content-type':T[path.extname(p)]||'application/octet-stream','cache-control':'max-age=600',etag:c.e,date:new Date().toUTCString()};
 setTimeout(()=>{if(req.headers['if-none-match']===c.e){res.writeHead(304,h);return res.end();}
 if(/\.(html|js|mjs|css|svg|json|webmanifest)$/.test(p)){res.writeHead(200,{...h,'content-encoding':'gzip','content-length':c.g.length});res.end(c.g);}else{res.writeHead(200,{...h,'content-length':c.b.length});res.end(c.b);}},RTT/2);});}).listen(P.web);
console.log('up',P);
