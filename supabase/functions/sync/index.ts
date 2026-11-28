// Edge Function "sync": po kliknutí na Synchronizovat spustí workflow Synchronizace na GitHubu.
// Smí ji volat jen přihlášený účet zapsaný v tabulce owners.
//
// Tajné hodnoty funkce (Edge Functions > Secrets):
//   GITHUB_TOKEN  fine-grained token jen pro tento repozitář, oprávnění Actions: Read and write
//   GITHUB_REPO   vlastník/název repozitáře, např. novak/Sportify
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "Jen POST" });

  const auth = req.headers.get("Authorization") ?? "";
  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, key, { global: { headers: { Authorization: auth } } });
  // Dotaz běží s tokenem volajícího, takže Row Level Security vrátí řádek jen vlastníkovi.
  const { data, error } = await sb.from("owners").select("user_id").limit(1);
  if (error || !data?.length) return reply(403, { error: "Účet nemá přístup" });

  const token = Deno.env.get("GITHUB_TOKEN"), repo = Deno.env.get("GITHUB_REPO");
  if (!token || !repo) return reply(500, { error: "Ve funkci chybí GITHUB_TOKEN nebo GITHUB_REPO" });

  let days = 7;
  try {
    const body = await req.json();
    days = Math.min(30, Math.max(1, Math.round(Number(body?.days) || 7)));
  } catch { /* bez těla platí 7 dní */ }

  const gh = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/sync.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "sportify-sync",
    },
    body: JSON.stringify({ ref: "main", inputs: { days: String(days) } }),
  });
  if (gh.status !== 204) return reply(502, { error: `GitHub odmítl spuštění (HTTP ${gh.status})` });
  return reply(202, { status: "started", days });
});
