// Sends queued notifications from the `notifications` table.
//   email     -> Resend            (RESEND_API_KEY, MAIL_FROM)
//   SMS       -> Arkesel           (ARKESEL_API_KEY, ARKESEL_SENDER)        optional
//   WhatsApp  -> Meta Cloud API    (WHATSAPP_TOKEN, WHATSAPP_PHONE_ID,
//                                   WHATSAPP_TEMPLATE, WHATSAPP_TEMPLATE_LANG) optional
// SMS / WhatsApp are only used when the customer ticked "text me updates" and gave a phone number.
// Deploy:  supabase functions deploy send-notifications
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";

async function sendEmail(to: string, subject: string, text: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("MAIL_FROM") || "Bookings <onboarding@resend.dev>", to: [to], subject, text }),
  });
  if (!res.ok) throw new Error("email: " + (await res.text()).slice(0, 200));
}

async function sendSms(phone: string, message: string) {
  const res = await fetch("https://sms.arkesel.com/api/v2/sms/send", {
    method: "POST",
    headers: { "api-key": env("ARKESEL_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ sender: env("ARKESEL_SENDER") || "Booking", message, recipients: [phone] }),
  });
  if (!res.ok) throw new Error("sms: " + (await res.text()).slice(0, 200));
}

async function sendWhatsApp(phone: string, message: string) {
  const template = env("WHATSAPP_TEMPLATE");
  const payload = template
    ? {
        messaging_product: "whatsapp", to: phone, type: "template",
        template: {
          name: template, language: { code: env("WHATSAPP_TEMPLATE_LANG") || "en" },
          components: [{ type: "body", parameters: [{ type: "text", text: message.slice(0, 900) }] }],
        },
      }
    : { messaging_product: "whatsapp", to: phone, type: "text", text: { body: message } };
  const res = await fetch(`https://graph.facebook.com/v20.0/${env("WHATSAPP_PHONE_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("whatsapp: " + (await res.text()).slice(0, 200));
}

Deno.serve(async () => {
  const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  if (!env("RESEND_API_KEY")) return new Response("RESEND_API_KEY not set", { status: 500 });

  const { data: queue, error } = await supabase
    .from("notifications").select("*")
    .is("sent_at", null).lt("attempts", 5).lte("send_after", new Date().toISOString())
    .order("created_at").limit(50);
  if (error) return new Response(error.message, { status: 500 });

  let sent = 0, failed = 0;
  for (const n of queue ?? []) {
    const done: string[] = [...(n.channels_sent ?? [])];
    const errors: string[] = [];
    const jobs: [string, () => Promise<void>][] = [];
    if (n.to_email && !done.includes("email")) jobs.push(["email", () => sendEmail(n.to_email, n.subject, n.body)]);
    if (n.to_phone && n.short_body && env("ARKESEL_API_KEY") && !done.includes("sms"))
      jobs.push(["sms", () => sendSms(n.to_phone, n.short_body)]);
    if (n.to_phone && n.short_body && env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID") && !done.includes("whatsapp"))
      jobs.push(["whatsapp", () => sendWhatsApp(n.to_phone, n.short_body)]);

    for (const [name, fn] of jobs) {
      try { await fn(); done.push(name); } catch (e) { errors.push(String((e as Error).message ?? e)); }
    }
    if (errors.length === 0) {
      sent++;
      await supabase.from("notifications")
        .update({ sent_at: new Date().toISOString(), channels_sent: done, error: null }).eq("id", n.id);
    } else {
      failed++;
      await supabase.from("notifications")
        .update({ attempts: n.attempts + 1, channels_sent: done, error: errors.join(" | ").slice(0, 500) }).eq("id", n.id);
    }
  }
  return new Response(JSON.stringify({ sent, failed }), { headers: { "Content-Type": "application/json" } });
});
