// Browser that can ONLY reach the local stack: a private CONNECT proxy maps the two site hosts to
// local ports and refuses everything else. open() aborts unless both answers carry the x-lab header.
import net from 'node:net';import http from 'node:http';import fs from 'node:fs';import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
export async function open(B=0,args=[]){
 const map={'zozolhs.github.io:443':8444+B,'ahmqthuympannqsrszvv.supabase.co:443':8443+B};const refused={};
 const px=http.createServer((q,r)=>{r.writeHead(403);r.end();});
 px.on('connect',(q,s,h)=>{const p=map[q.url];s.on('error',()=>{});if(!p){refused[q.url]=(refused[q.url]||0)+1;s.end('HTTP/1.1 403 Forbidden\r\n\r\n');return;}
  const u=net.connect(p,'127.0.0.1',()=>{s.write('HTTP/1.1 200 OK\r\n\r\n');u.write(h);u.pipe(s);s.pipe(u);});u.on('error',()=>s.destroy());});
 await new Promise(r=>px.listen(0,'127.0.0.1',r));
 const spki=fs.readFileSync('/opt/lab/spki.txt','utf8').trim();
 const b=await chromium.launch({proxy:{server:'http://127.0.0.1:'+px.address().port},args:['--ignore-certificate-errors-spki-list='+spki,...args]});
 const c=await b.newContext(),p=await c.newPage();
 for(const u of ['https://zozolhs.github.io/hanyang-she-test/ehs.webmanifest','https://ahmqthuympannqsrszvv.supabase.co/lab/stat']){const r=await p.goto(u).catch(()=>null);if(r?.headers()['x-lab']!=='1'){console.error('NOT THE LAB: '+u);await b.close();process.exit(9);}}
 await c.close();b.refused=refused;b.on('disconnected',()=>px.close());return b;}
