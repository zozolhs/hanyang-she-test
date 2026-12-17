// Independent read-only KOSHA gateway. V24 opaque session is verified on every request.
import { createHandler } from "./resource-core.mjs";

const url = Deno.env.get("SUPABASE_URL");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !service) throw new Error("Missing server credentials");

async function authenticate(token: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  const hash = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const response = await fetch(new URL("/rest/v1/rpc/she_v24_gateway_auth", url), {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json" },
    body: JSON.stringify({ p_hash: hash }),
  });
  if (!response.ok) throw new Error("Session verification failed");
  return await response.json();
}

Deno.serve(createHandler({
  authenticate, origin: Deno.env.get("SHE_V24_ALLOWED_ORIGIN") || "https://zozolhs.github.io",
  getKey: () => Deno.env.get("KOSHA_API_KEY"),
  getLawKey: () => Deno.env.get("LAW_API_OC"),
}));
