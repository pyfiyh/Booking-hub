// Paystack checkout for deposits / full payments (card + Mobile Money: MTN MoMo, Telecel Cash, AirtelTigo).
//   POST {action:"init",   ref, email}       -> {authorization_url, reference}
//   POST {action:"verify", reference}        -> {status}   (called when the customer returns to the site)
// Secrets:  supabase secrets set PAYSTACK_SECRET_KEY=sk_test_xxx
// Deploy:   supabase functions deploy paystack --no-verify-jwt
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
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return json({ error: "Payments are not set up yet (PAYSTACK_SECRET_KEY missing)" }, 503);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let body: Record<string, string>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const paystack = (path: string, init?: RequestInit) =>
    fetch("https://api.paystack.co" + path, {
      ...init, headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    });

  if (body.action === "init") {
    const ref = String(body.ref ?? "").toUpperCase().trim();
    const email = String(body.email ?? "").toLowerCase().trim();
    const { data: b } = await supabase.from("bookings")
      .select("id, ref_code, org_id, customer_email, amount_due, amount_paid, payment_status, status")
      .eq("ref_code", ref).eq("customer_email", email).maybeSingle();
    if (!b) return json({ error: "Booking not found" }, 404);
    const due = Number(b.amount_due) - Number(b.amount_paid);
    if (b.payment_status !== "unpaid" || due <= 0) return json({ error: "Nothing to pay for this booking" }, 400);

    const { data: org } = await supabase.from("organizations")
      .select("slug, currency, paystack_subaccount").eq("id", b.org_id).single();
    const { data: setting } = await supabase.from("app_settings").select("value").eq("key", "site_url").single();
    const site = String(setting?.value ?? "").replace(/\/$/, "");
    const reference = `${b.ref_code}-${Date.now().toString(36)}`;

    const payload: Record<string, unknown> = {
      email: b.customer_email,
      amount: Math.round(due * 100),                        // pesewas
      currency: org?.currency ?? "GHS",
      reference,
      callback_url: `${site}/?org=${org?.slug}&paid=${b.ref_code}&email=${encodeURIComponent(b.customer_email)}`,
      channels: ["mobile_money", "card"],
      metadata: { booking_id: b.id, ref_code: b.ref_code },
    };
    if (org?.paystack_subaccount) payload.subaccount = org.paystack_subaccount;

    const res = await paystack("/transaction/initialize", { method: "POST", body: JSON.stringify(payload) });
    const out = await res.json();
    if (!res.ok || !out.status) return json({ error: out.message ?? "Could not start payment" }, 502);
    return json({ authorization_url: out.data.authorization_url, reference });
  }

  if (body.action === "verify") {
    const reference = String(body.reference ?? "").trim();
    if (!reference) return json({ error: "reference required" }, 400);
    const res = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
    const out = await res.json();
    if (!res.ok || !out.status) return json({ error: out.message ?? "Could not verify" }, 502);
    const d = out.data;
    if (d.status !== "success") return json({ status: d.status });
    const bookingId = d.metadata?.booking_id;
    if (!bookingId) return json({ error: "No booking on this payment" }, 400);
    const { data: result, error } = await supabase.rpc("apply_payment", {
      p_booking: bookingId, p_reference: d.reference, p_amount: Number(d.amount) / 100,
      p_channel: d.channel ?? null, p_raw: d,
    });
    if (error) return json({ error: error.message }, 500);
    return json({ status: "success", result });
  }

  return json({ error: "Unknown action" }, 400);
});
