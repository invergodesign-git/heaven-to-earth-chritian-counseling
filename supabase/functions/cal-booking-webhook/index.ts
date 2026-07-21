// =============================================================================
//  Supabase Edge Function: cal-booking-webhook
//  Receives Cal.com webhooks and mirrors bookings into your own database so
//  they show up in the admin dashboard, and keeps the promo spot counter
//  (e.g. "Free 30-min, first 10 clients") in sync automatically.
//
//  Handled trigger events:
//    BOOKING_CREATED      -> new booking (free events, or before payment)
//    BOOKING_PAID         -> paid booking (payment-before-booking flow)
//    BOOKING_RESCHEDULED  -> updated time
//    BOOKING_CANCELLED    -> status = cancelled
//
//  Security: Cal.com signs the raw body with HMAC-SHA256 using your webhook
//  secret and sends it in the `x-cal-signature-256` header. We recompute and
//  compare before trusting anything.
//
//  Required environment variables (Supabase -> Edge Functions -> Secrets):
//    SUPABASE_URL               (auto-provided in Supabase)
//    SUPABASE_SERVICE_ROLE_KEY  (auto-provided in Supabase; bypasses RLS)
//    CAL_WEBHOOK_SECRET         The same "Secret" you set on the Cal.com webhook
//
//  Deploy:  supabase functions deploy cal-booking-webhook --no-verify-jwt
// =============================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAL_WEBHOOK_SECRET = Deno.env.get("CAL_WEBHOOK_SECRET");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-cal-signature-256",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Constant-time-ish comparison of two hex strings.
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// HMAC-SHA256(secret, rawBody) as lowercase hex.
async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Map a Cal.com trigger event to a booking status.
function statusFor(trigger: string, paid: boolean): string {
  switch (trigger) {
    case "BOOKING_CANCELLED":
      return "cancelled";
    case "BOOKING_REJECTED":
      return "rejected";
    case "BOOKING_PAID":
      return "paid";
    case "BOOKING_RESCHEDULED":
      return "rescheduled";
    case "BOOKING_REQUESTED":
      return "pending";
    default:
      return paid ? "paid" : "confirmed";
  }
}

// The event slug lives in `payload.type` (e.g. "15-minute-consultation").
// Package cal_links look like ".../<handle>/15-minute-consultation".
function matchPackageSlug(
  packages: Array<{ slug: string; cal_link: string | null; spots_limit: number | null }>,
  eventSlug: string,
): { slug: string; spots_limit: number | null } | null {
  if (!eventSlug) return null;
  const needle = eventSlug.toLowerCase().replace(/\/+$/, "");
  for (const p of packages) {
    const link = (p.cal_link ?? "").toLowerCase().replace(/\/+$/, "");
    if (link && (link.endsWith("/" + needle) || link.endsWith(needle))) {
      return { slug: p.slug, spots_limit: p.spots_limit };
    }
  }
  return null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // Read the RAW body first — signature must be computed over the exact bytes.
  const raw = await req.text();

  // Verify the Cal.com signature.
  if (CAL_WEBHOOK_SECRET) {
    const provided = (req.headers.get("x-cal-signature-256") ?? "").trim().toLowerCase();
    const expected = await hmacHex(CAL_WEBHOOK_SECRET, raw);
    if (!provided || !safeEqual(provided, expected)) {
      return json({ error: "Invalid signature" }, 401);
    }
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const trigger = String(body.triggerEvent ?? "");
  const p = (body.payload ?? {}) as Record<string, any>;
  if (!trigger || !p) return json({ error: "Missing triggerEvent/payload" }, 400);

  const uid = String(p.uid ?? p.bookingId ?? "");
  if (!uid) return json({ ok: true, skipped: "no booking uid" });

  const attendee = Array.isArray(p.attendees) && p.attendees.length ? p.attendees[0] : {};
  const responses = (p.responses ?? {}) as Record<string, any>;
  const phone =
    attendee?.phoneNumber ??
    responses?.phone?.value ??
    responses?.attendeePhoneNumber?.value ??
    responses?.location?.value?.optionValue ??
    "";

  // Cal.com sends price in the smallest currency unit (cents).
  const rawPrice = Number(p.price ?? 0);
  const amount = Number.isFinite(rawPrice) ? rawPrice / 100 : 0;
  const paid = Boolean(p.paid) || trigger === "BOOKING_PAID";

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const record = {
    client_name: String(attendee?.name ?? ""),
    email: String(attendee?.email ?? p.bookerEmail ?? "").trim(),
    phone: String(phone ?? ""),
    session_type: String(p.type ?? p.eventTitle ?? p.title ?? ""),
    starts_at: p.startTime ?? null,
    ends_at: p.endTime ?? null,
    amount,
    currency: String(p.currency ?? "usd").toLowerCase(),
    status: statusFor(trigger, paid),
    external_ref: uid,
    payload: body,
  };

  // Has this booking been seen before? (dedupe promo counting + confirmations)
  const { data: existing, error: selErr } = await supa
    .from("bookings")
    .select("id, status")
    .eq("external_ref", uid)
    .maybeSingle();
  if (selErr) return json({ error: "DB read failed", detail: selErr.message }, 500);

  const isNew = !existing;

  const { error: upErr } = await supa
    .from("bookings")
    .upsert(record, { onConflict: "external_ref" });
  if (upErr) return json({ error: "DB write failed", detail: upErr.message }, 500);

  const result: Record<string, unknown> = { ok: true, uid, isNew, status: record.status };

  // Promo counter: only count on the first confirmed/paid create, never on
  // cancellations, reschedules, or duplicate deliveries.
  const counts = isNew && (trigger === "BOOKING_CREATED" || trigger === "BOOKING_PAID");
  if (counts) {
    const { data: packages } = await supa
      .from("packages")
      .select("slug, cal_link, spots_limit");
    const match = matchPackageSlug(packages ?? [], record.session_type);
    if (match && match.spots_limit != null) {
      const { error: rpcErr } = await supa.rpc("increment_package_claimed", {
        p_slug: match.slug,
      });
      result.promo = rpcErr ? { error: rpcErr.message } : { incremented: match.slug };
    }
  }

  // If a booking gets cancelled, free the promo spot back up.
  if (trigger === "BOOKING_CANCELLED" && existing && existing.status !== "cancelled") {
    const { data: packages } = await supa
      .from("packages")
      .select("slug, cal_link, spots_limit");
    const match = matchPackageSlug(packages ?? [], record.session_type);
    if (match && match.spots_limit != null) {
      await supa.rpc("decrement_package_claimed", { p_slug: match.slug }).then((r) => {
        result.promo = r.error ? { error: r.error.message } : { decremented: match.slug };
      });
    }
  }

  return json(result);
});
