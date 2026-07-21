// =============================================================================
//  Supabase Edge Function: send-onboarding-emails
//  Triggered by a Database Webhook when a row is inserted into
//  `client_submissions`. Sends:
//    1) A branded Welcome Letter to the client
//    2) A notification to the admin
//  via Resend (https://resend.com).
//
//  Required environment variables (Supabase -> Edge Functions -> Secrets):
//    RESEND_API_KEY   Your Resend API key (re_...)
//    FROM_EMAIL       Verified sender, e.g. "Heaven To Earth <hello@yourdomain.com>"
//    ADMIN_EMAIL      Where admin notifications are sent
//    WEBHOOK_SECRET   A random string; also set as an HTTP header on the webhook
//
//  Deploy:  supabase functions deploy send-onboarding-emails --no-verify-jwt
// =============================================================================

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") ?? "Heaven To Earth <onboarding@resend.dev>";
const ADMIN_EMAIL = Deno.env.get("ADMIN_EMAIL");
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET");
// Auto-injected in Supabase Edge Functions; used to sign the private PDF packet.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const PACKET_BUCKET = "submissions";

const NAVY = "#0D1F30";
const GOLD = "#D4AF37";
const IVORY = "#F9F7F2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type Attachment = { filename: string; path?: string; content?: string };

async function sendEmail(to: string, subject: string, html: string, attachments?: Attachment[]) {
  const payload: Record<string, unknown> = { from: FROM_EMAIL, to: [to], subject, html };
  if (attachments && attachments.length) payload.attachments = attachments;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${RESEND_API_KEY}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Resend error (${res.status}): ${JSON.stringify(data)}`);
  return data;
}

// Create a short-lived signed URL for the uploaded PDF packet so Resend can
// fetch and attach it. Returns null if not configured or on failure.
async function signPacketUrl(path: string): Promise<string | null> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !path) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/sign/${PACKET_BUCKET}/${path}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${SERVICE_ROLE_KEY}`,
          "apikey": SERVICE_ROLE_KEY,
        },
        body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 7 }), // 7 days
      },
    );
    const data = await res.json();
    if (!res.ok || !data?.signedURL) return null;
    return `${SUPABASE_URL}/storage/v1${data.signedURL}`;
  } catch {
    return null;
  }
}

function welcomeEmailHtml(name: string): string {
  const greetingName = name ? esc(name) : "Valued Client";
  const paras = [
    "Thank you for choosing to begin this journey of healing, hope, and transformation with me. It is an honor to walk alongside you as you pursue emotional wellness, spiritual growth, personal healing, and renewed purpose.",
    "At Heaven to Earth Christian Counseling, I believe healing involves the whole person&mdash;mind, heart, spirit, and life experiences. My goal is to provide a safe, confidential, faith-centered environment where you can openly share your story without fear of judgment.",
    "As your Faith-Centered Counseling and Recovery Support Specialist, I will provide biblical encouragement, practical guidance, accountability, and evidence-informed coaching principles designed to help you move forward with confidence and purpose. While faith is the foundation of this practice, every session honors your individual journey and progresses at a pace that is comfortable for you.",
    "Please note that Heaven to Earth Christian Counseling provides faith-based counseling, coaching, recovery support, and life guidance. These services are not a substitute for licensed mental health therapy, psychiatric care, or emergency medical services.",
    "All sessions are conducted virtually through a secure platform, allowing you to receive support from the privacy and comfort of your own space.",
    "Thank you again for placing your trust in Heaven to Earth Christian Counseling. I pray this becomes a place where healing begins, hope is restored, and purpose is rediscovered. I look forward to serving you.",
  ];
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:${IVORY};font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${IVORY};padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid rgba(212,175,55,0.3);">
        <tr><td style="background:${NAVY};padding:34px 40px;text-align:center;">
          <div style="width:56px;height:56px;line-height:56px;border-radius:50%;background:rgba(212,175,55,0.15);color:${GOLD};font-size:26px;margin:0 auto 14px;">&#10013;</div>
          <div style="color:${IVORY};font-size:22px;letter-spacing:0.5px;">Heaven to Earth Christian Counseling</div>
          <div style="color:${GOLD};font-size:12px;font-style:italic;margin-top:6px;font-family:Arial,sans-serif;">Healed by Faith. Transformed with Purpose.</div>
        </td></tr>
        <tr><td style="padding:38px 40px;">
          <h1 style="font-size:24px;color:${NAVY};margin:0 0 22px;text-align:center;">Welcome</h1>
          <p style="font-size:15px;color:#3a4553;line-height:1.8;margin:0 0 16px;">Dear ${greetingName},</p>
          ${paras.map((p) => `<p style="font-size:15px;color:#3a4553;line-height:1.8;margin:0 0 16px;">${p}</p>`).join("")}
          <div style="margin-top:28px;padding-top:22px;border-top:1px solid rgba(212,175,55,0.3);">
            <div style="font-size:13px;color:#7a828c;font-family:Arial,sans-serif;">With faith and compassion,</div>
            <div style="font-size:18px;color:${NAVY};margin-top:6px;">Dr. Christina Blake, D.Hum.</div>
            <div style="font-size:12px;color:#7a828c;font-family:Arial,sans-serif;margin-top:4px;line-height:1.6;">Founder &amp; Faith-Centered Counseling and Recovery Support Specialist<br/>Heaven to Earth Christian Counseling</div>
            <div style="color:${GOLD};font-style:italic;margin-top:12px;font-size:15px;">Healed by Faith. Transformed with Purpose.</div>
          </div>
        </td></tr>
        <tr><td style="background:${NAVY};padding:18px 40px;text-align:center;">
          <div style="color:rgba(249,247,242,0.6);font-size:11px;font-family:Arial,sans-serif;">This is an automated message confirming your onboarding. Please do not reply.</div>
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

function adminEmailHtml(name: string, email: string, phone: string, when: string): string {
  const row = (k: string, v: string) =>
    `<tr><td style="padding:8px 0;color:#7a828c;font-size:13px;width:120px;">${k}</td><td style="padding:8px 0;color:${NAVY};font-size:14px;font-weight:600;">${v || "&mdash;"}</td></tr>`;
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:${IVORY};font-family:Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${IVORY};padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border:1px solid rgba(13,31,48,0.1);border-radius:12px;overflow:hidden;">
        <tr><td style="background:${NAVY};padding:22px 32px;">
          <div style="color:${GOLD};font-size:12px;letter-spacing:2px;text-transform:uppercase;">New Client Onboarding</div>
          <div style="color:${IVORY};font-size:20px;margin-top:4px;">A new packet was just submitted</div>
        </td></tr>
        <tr><td style="padding:28px 32px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${row("Name", esc(name))}
            ${row("Email", esc(email))}
            ${row("Phone", esc(phone))}
            ${row("Submitted", esc(when))}
          </table>
          <p style="font-size:13px;color:#3a4553;line-height:1.7;margin:24px 0 0;">Open your admin dashboard to review the full intake, agreements, and signatures.</p>
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY not configured" }, 500);

  // Secure the webhook with a shared secret header.
  if (WEBHOOK_SECRET) {
    const provided = req.headers.get("x-webhook-secret");
    if (provided !== WEBHOOK_SECRET) return json({ error: "Unauthorized" }, 401);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  // Supabase DB webhook payload = { type, table, record, old_record }
  const record = (body.record ?? body) as Record<string, unknown>;
  const payload = (record.payload ?? {}) as Record<string, unknown>;

  const name = String(record.full_name ?? payload.intake_full_name ?? "");
  const email = String(record.email ?? payload.intake_email ?? "").trim();
  const phone = String(record.phone ?? payload.intake_phone ?? "");
  const when = new Date(String(record.created_at ?? Date.now())).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const results: Record<string, unknown> = {};

  // 1) Welcome email to client
  if (email && /.+@.+\..+/.test(email)) {
    try {
      results.client = await sendEmail(
        email,
        "Welcome to Heaven to Earth Christian Counseling",
        welcomeEmailHtml(name),
      );
    } catch (e) {
      results.clientError = String(e);
    }
  } else {
    results.clientSkipped = "no valid client email";
  }

  // 2) Admin notification — with the signed PDF packet attached when available.
  if (ADMIN_EMAIL) {
    try {
      const pdfPath = String(payload._pdf_path ?? "");
      let attachments: Attachment[] | undefined;
      if (pdfPath) {
        const signed = await signPacketUrl(pdfPath);
        if (signed) {
          const fname = pdfPath.split("/").pop() || "intake-packet.pdf";
          attachments = [{ filename: fname, path: signed }];
        } else {
          results.attachmentSkipped = "could not sign packet URL";
        }
      }
      results.admin = await sendEmail(
        ADMIN_EMAIL,
        `New client onboarding: ${name || "Unnamed"}`,
        adminEmailHtml(name, email, phone, when),
        attachments,
      );
    } catch (e) {
      results.adminError = String(e);
    }
  } else {
    results.adminSkipped = "ADMIN_EMAIL not configured";
  }

  return json({ ok: true, results });
});
