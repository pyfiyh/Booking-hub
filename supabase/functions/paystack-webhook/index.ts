// Paystack calls this when a payment succeeds, so bookings are confirmed even if the
// customer closes the browser. In the Paystack dashboard set the webhook URL to:
//   https://YOUR_PROJECT_REF.supabase.co/functions/v1/paystack-webhook
// Deploy:  supabase functions deploy paystack-webhook --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

async function hmacSha512Hex(secret: string, body: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) return new Response("not configured", { status: 503 });
  const raw = await req.text();
  const signature = req.headers.get("x-paystack-signature") ?? "";
  if (signature !== (await hmacSha512Hex(secret, raw))) return new Response("bad signature", { status: 401 });

  const event = JSON.parse(raw);
  if (event.event !== "charge.success") return new Response("ignored", { status: 200 });
  const d = event.data;
  const bookingId = d?.metadata?.booking_id;
  if (!bookingId) return new Response("no booking", { status: 200 });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await supabase.rpc("apply_payment", {
    p_booking: bookingId, p_reference: d.reference, p_amount: Number(d.amount) / 100,
    p_channel: d.channel ?? null, p_raw: d,
  });
  if (error) return new Response(error.message, { status: 500 });   // Paystack will retry
  return new Response(String(data), { status: 200 });
});
