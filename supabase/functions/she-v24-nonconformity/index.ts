// Retired 2026-12-16: superseded by she-v24-nonconformity-v2 (no calls observed 2026-12-13..16).
// Previous source kept in ./retired-previous/index.ts for rollback.
Deno.serve(()=>new Response(JSON.stringify({error:"Retired endpoint"}),{status:410,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}}));
