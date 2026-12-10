// AI booking assistant. Understands "I want to see a doctor tomorrow afternoon" and answers the
// organisation's FAQs. It only SUGGESTS a service / person / date; the customer still picks a slot
// and confirms. It never diagnoses or gives medical, legal or other professional advice.
// Secrets:  supabase secrets set ANTHROPIC_API_KEY=sk-ant-xxx
//           (optional) ASSISTANT_MODEL=claude-haiku-5-5   ASSISTANT_DAILY_CAP=200
// Deploy:   supabase functions deploy assistant --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "The assistant is not set up yet" }, 503);

  let body: { org_slug?: string; message?: string; history?: { role: string; text: string }[] };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const message = String(body.message ?? "").trim().slice(0, 500);
  if (!message) return json({ error: "Say something first" }, 400);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: org } = await supabase.from("organizations")
    .select("id, name, type, timezone, about, faq, address, phone, currency")
    .eq("slug", String(body.org_slug ?? "")).eq("status", "approved").maybeSingle();
  if (!org) return json({ error: "Organisation not found" }, 404);

  // daily cap so a public endpoint can't run up your bill
  const cap = Number(Deno.env.get("ASSISTANT_DAILY_CAP") ?? 200);
  const day = new Date().toISOString().slice(0, 10);
  const { data: usage } = await supabase.from("assistant_usage").select("count").eq("org_id", org.id).eq("day", day).maybeSingle();
  if ((usage?.count ?? 0) >= cap) return json({ error: "The assistant is resting for today. Please book using the normal steps." }, 429);
  await supabase.from("assistant_usage").upsert({ org_id: org.id, day, count: (usage?.count ?? 0) + 1 });

  const [{ data: services }, { data: providers }, { data: branches }] = await Promise.all([
    supabase.from("services").select("id, name, description, duration_min, price").eq("org_id", org.id).eq("active", true),
    supabase.from("providers").select("id, name, title, service_ids").eq("org_id", org.id).eq("active", true),
    supabase.from("branches").select("name, address").eq("org_id", org.id).eq("active", true),
  ]);

  const tz = org.timezone || "UTC";
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long" }).format(now);

  const system = `You are the booking assistant for "${org.name}" (${org.type}). Today is ${weekday} ${today} (time zone ${tz}).
Your job: help the customer pick a service, a provider and a day, and answer questions about this organisation.
STRICT RULES
- You only help with booking and with the organisation information below. Never diagnose, never give medical, legal or financial advice. If someone describes an emergency, tell them to call the local emergency number (112 in Ghana) or go to the nearest emergency unit now.
- You cannot book for the customer. You suggest; they choose a time and confirm on the page.
- Use ONLY the ids listed below. If nothing fits, set the ids to null and say so. Ask one short clarifying question when needed.
- Resolve relative dates ("tomorrow", "next Monday") using today's date. Date format YYYY-MM-DD.
- Keep replies friendly and under 60 words.
Reply with ONE JSON object and nothing else:
{"reply": string, "intent": {"service_id": string|null, "provider_id": string|null, "date": string|null, "part_of_day": "morning"|"afternoon"|"evening"|null}}

ORGANISATION INFO
About: ${org.about ?? "-"}
Address: ${org.address ?? "-"}   Phone: ${org.phone ?? "-"}
Branches: ${JSON.stringify(branches ?? [])}
FAQ: ${org.faq ?? "-"}
SERVICES: ${JSON.stringify(services ?? [])}
PROVIDERS (service_ids empty = offers all services): ${JSON.stringify(providers ?? [])}`;

  const history = (body.history ?? []).slice(-6).map((h) => ({
    role: h.role === "assistant" ? "assistant" : "user", content: String(h.text ?? "").slice(0, 500),
  }));

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("ASSISTANT_MODEL") ?? "claude-haiku-5-5",
      max_tokens: 400, system,
      messages: [...history, { role: "user", content: message }],
    }),
  });
  if (!res.ok) return json({ error: "The assistant is unavailable right now" }, 502);
  const out = await res.json();
  const text: string = out?.content?.[0]?.text ?? "";

  let reply = "Sorry, I didn't catch that. Could you rephrase?";
  const intent: Record<string, string | null> = { service_id: null, provider_id: null, date: null, part_of_day: null };
  try {
    const parsed = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (typeof parsed.reply === "string") reply = parsed.reply.slice(0, 600);
    const i = parsed.intent ?? {};
    if ((services ?? []).some((s) => s.id === i.service_id)) intent.service_id = i.service_id;
    if ((providers ?? []).some((p) => p.id === i.provider_id)) intent.provider_id = i.provider_id;
    if (/^\d{4}-\d{2}-\d{2}$/.test(i.date ?? "") && i.date >= today) intent.date = i.date;
    if (["morning", "afternoon", "evening"].includes(i.part_of_day)) intent.part_of_day = i.part_of_day;
  } catch { /* keep the fallback reply */ }

  return json({ reply, intent });
});
