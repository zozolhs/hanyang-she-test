// perf-lab control function. Deployed ONLY to the throwaway preview branch.
// Callers must present a GitHub Actions OIDC token for this repository and lab branch.
import postgres from "npm:postgres@3.4.5";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const REPO = "zozolhs/hanyang-she-test";
const REF = "refs/heads/claude/project-thread-o34c28";
const AUD = "ehs-perf-lab";
const jwks = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 2, prepare: false, idle_timeout: 20 });
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const token43 = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const PERMS = { safety: true, roster: true, education: true, health: true, health_followup: true, nonconformity: true, recurrence: true,
  performance: true, statistics: true, safety_write: true, roster_write: true, education_write: true, health_write: true,
  health_followup_write: true, nonconformity_write: true, recurrence_write: true, performance_write: true };

async function pbkdf2(password: string, saltHex: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, key, 256));
}
async function metrics() {
  const url = Deno.env.get("SUPABASE_URL") + "/customer/v1/privileged/metrics";
  const r = await fetch(url, { headers: { Authorization: "Basic " + btoa("service_role:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) } });
  if (!r.ok) return { status: r.status };
  const text = await r.text();
  const keep = /^(node_cpu_seconds_total|node_memory_MemAvailable_bytes|node_memory_MemTotal_bytes|node_memory_Cached_bytes|node_memory_SwapFree_bytes|node_memory_SwapTotal_bytes|node_disk_read_bytes_total|node_disk_written_bytes_total|node_disk_io_time_seconds_total|node_network_receive_bytes_total|node_network_transmit_bytes_total|node_load1|pg_stat_database_num_backends|pg_stat_database_xact_commit|pg_stat_activity_count|supavisor_|pgbouncer_)/;
  return { status: 200, lines: text.split("\n").filter((l) => keep.test(l) && !l.startsWith("#")).slice(0, 400) };
}

Deno.serve(async (req) => {
  const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
  try {
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
    const { payload } = await jwtVerify(bearer, jwks, { issuer: "https://token.actions.githubusercontent.com", audience: AUD });
    if (payload.repository !== REPO || payload.ref !== REF) return json(403, { error: "claims" });
    const x = await req.json();
    if (x.action === "accounts") {
      const password = token43();
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
      const hash = await pbkdf2(password, salt);
      const rows: { login_id: string; role: string; perms: unknown }[] = [{ login_id: "lab-super", role: "super_admin", perms: PERMS }];
      for (let i = 1; i <= Math.min(Number(x.admins) || 0, 60); i++) rows.push({ login_id: "lab-admin-" + String(i).padStart(2, "0"), role: "admin", perms: PERMS });
      for (let i = 1; i <= Math.min(Number(x.viewers) || 0, 60); i++) rows.push({ login_id: "lab-viewer-" + String(i).padStart(2, "0"), role: "viewer_admin", perms: PERMS });
      for (const r of rows) {
        await sql`insert into public.she_v24_accounts(login_id,display_name,department,pwd_salt,pwd_hash,role,status,permissions)
          values(${r.login_id},${"시험 " + r.login_id},'perf-lab',${salt},${hash},${r.role},'approved',${sql.json(r.perms as never)})
          on conflict(login_id) do update set pwd_salt=excluded.pwd_salt,pwd_hash=excluded.pwd_hash,role=excluded.role,status='approved',permissions=excluded.permissions,failed_attempts=0,locked_until=null`;
      }
      return json(200, { password, accounts: rows.map((r) => ({ login_id: r.login_id, role: r.role })) });
    }
    if (x.action === "sessions") {
      const ids = await sql`select id,login_id,role from public.she_v24_accounts where login_id like 'lab-%' order by login_id`;
      const out = [];
      for (const a of ids) {
        const t = token43();
        const h = hex(await crypto.subtle.digest("SHA-256", enc.encode(t)));
        await sql`insert into public.she_v24_sessions(account_id,refresh_hash,expires_at,last_activity_at,last_presence_at) values(${a.id},${h},now()+interval '12 hours',now(),now())`;
        out.push({ login_id: a.login_id, role: a.role, token: t });
      }
      return json(200, { sessions: out });
    }
    if (x.action === "seed") {
      const n = (v: unknown, max: number) => Math.max(0, Math.min(Number(v) || 0, max));
      const [r] = await sql`select lab.seed(${n(x.workers, 20000)}::int,${n(x.risk, 40000)}::int,${n(x.events, 4000)}::int,${n(x.nc, 10000)}::int,${n(x.health, 2000)}::int) as r`;
      return json(200, r.r);
    }
    if (x.action === "stats_reset") {
      await sql`select extensions.pg_stat_statements_reset()`;
      const [db] = await sql`select xact_commit, blks_read, blks_hit, tup_returned, tup_inserted, tup_updated, (select wal_bytes::bigint from pg_stat_wal) wal_bytes from pg_stat_database where datname=current_database()`;
      return json(200, { ok: true, db, metrics: await metrics() });
    }
    if (x.action === "stats") {
      const top = await sql`select left(regexp_replace(query,'\s+',' ','g'),120) q, calls, round(total_exec_time::numeric,1) total_ms, round(mean_exec_time::numeric,2) mean_ms,
        round(max_exec_time::numeric,1) max_ms, shared_blks_hit+shared_blks_read blks, wal_bytes::bigint wal from extensions.pg_stat_statements
        where dbid=(select oid from pg_database where datname=current_database()) order by total_exec_time desc limit 15`;
      const [db] = await sql`select xact_commit, xact_rollback, blks_read, blks_hit, tup_returned, tup_fetched, tup_inserted, tup_updated, deadlocks, temp_bytes,
        (select count(*) from pg_stat_activity) conns, (select count(*) from pg_stat_activity where wait_event_type='Lock') lock_waits,
        (select wal_bytes::bigint from pg_stat_wal) wal_bytes, pg_database_size(current_database()) db_bytes from pg_stat_database where datname=current_database()`;
      return json(200, { db, top, metrics: await metrics() });
    }
    if (x.action === "cleanup_sessions") {
      const [r] = await sql`with d as (delete from public.she_v24_sessions s using public.she_v24_accounts a where a.id=s.account_id and a.login_id like 'lab-%' returning 1) select count(*) n from d`;
      return json(200, r);
    }
    return json(400, { error: "action" });
  } catch (e) {
    return json(500, { error: String((e as Error)?.message || e).slice(0, 300) });
  }
});
