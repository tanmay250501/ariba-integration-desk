import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const origin = "https://ariba-integration-desk.vercel.app";
const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_ANON_KEY")!;
const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ownerEmail = "tanmaysawwalakhe2@gmail.com";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const copyKeys = ["siteName", "brand", "workspaceLabel", "overviewTitle", "overviewDescription"];
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const privileged = createClient(url, secret, { auth });
const identity = createClient(url, key, { auth });
const bucket = privileged.storage.from("ariba-account-evidence");
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
function requireData<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}
function offset(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Math.min(Number(value), 1000000) : 0;
}
async function accessToken(token: string) {
  const { data: { user }, error } = await identity.auth.getUser(token);
  if (error || !user || user.email?.toLowerCase() !== ownerEmail || !user.email_confirmed_at) return null;
  // getUser verifies the token before using its signed session and MFA claims.
  const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const claims = JSON.parse(atob(encoded));
  const recent = claims.amr?.some((entry: { method: string; timestamp: number }) =>
    entry.method === "totp" && entry.timestamp >= Date.now() / 1000 - 900);
  if (!uuid.test(claims.session_id) || claims.aal !== "aal2" || !recent) return null;
  const allowed = requireData(await privileged.rpc("ariba_admin_identity", {
    actor: user.id, session_key: claims.session_id,
  }));
  return allowed ? user : null;
}
async function record(target: string | null, operation: string) {
  requireData(await privileged.rpc("ariba_admin_mutation", { target, operation }));
}

Deno.serve(async (req) => {
  if (req.headers.get("origin") !== origin) return json({ error: "Access denied." }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Method unavailable." }, 405);
  try {
    const token = req.headers.get("authorization")?.match(/^Bearer ([\w.-]+)$/)?.[1];
    const actor = token && await accessToken(token);
    if (!actor) return json({ error: "Owner access requires a recent authenticator check." }, 403);
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "Request is too large." }, 413);
    const input = JSON.parse(raw);
    if (input.action === "overview") {
      return json(requireData(await privileged.rpc("ariba_admin_overview", {
        search_text: String(input.search ?? "").trim().slice(0, 160), page_start: offset(input.offset),
      })));
    }
    if (input.action === "copy") {
      const entries = Object.entries(input.values ?? {});
      if (!entries.length || entries.some(([key, value]) =>
        !copyKeys.includes(key) || typeof value !== "string" || !value.trim() || value.trim().length > 220)) {
        return json({ error: "Enter a heading between 1 and 220 characters." }, 400);
      }
      requireData(await privileged.from("ariba_site_copy").upsert(entries.map(([key, value]) =>
        ({ key, value: String(value).trim() }))));
      await record(null, "copy_updated");
      return json({ ok: true });
    }

    const target = String(input.target ?? "");
    if (!uuid.test(target)) return json({ error: "Invalid account." }, 400);
    if (input.action === "detail") {
      if (!input.rows && !input.images && target !== actor.id) await record(target, "inspect");
      return json(requireData(await privileged.rpc("ariba_admin_detail", {
        target, row_offset: offset(input.rows), image_offset: offset(input.images),
      })));
    }
    if (input.action === "payload") {
      if (!/^ariba-desk-(projects-v1|active-project|records-v2|transports-v1)(:[0-9a-f-]{36})?$/.test(input.key)) {
        return json({ error: "Invalid workspace collection." }, 400);
      }
      return json(requireData(await privileged.rpc("ariba_admin_payload", {
        target, row_key: input.key, item_offset: offset(input.offset),
      })));
    }
    if (input.action === "image") {
      const id = String(input.id ?? "");
      if (!uuid.test(id)) return json({ error: "Invalid attachment." }, 400);
      const attachment = requireData(await bucket.download(target + "/" + id));
      const type = attachment.type;
      if (!/^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(type)) return json({ error: "Unsupported image format." }, 415);
      return new Response(attachment, { headers: { ...headers, "Content-Type": type } });
    }
    if (target === actor.id) return json({ error: "The owner account is protected." }, 403);
    const { user } = requireData(await privileged.auth.admin.getUserById(target));
    if (!user) return json({ error: "Account no longer exists." }, 404);
    if (input.action === "lock") {
      await record(target, "lock");
      requireData(await privileged.auth.admin.updateUserById(target, { ban_duration: "876000h" }));
    } else if (input.action === "unlock") {
      await record(target, "unlock");
      requireData(await privileged.auth.admin.updateUserById(target, { ban_duration: "none" }));
    } else if (input.action === "reset") {
      if (!user.email) return json({ error: "This account has no email address." }, 400);
      const mailer = createClient(url, key, { auth: { ...auth, flowType: "implicit" } });
      const captchaToken = typeof input.captchaToken === "string" ? input.captchaToken : undefined;
      const { error } = await mailer.auth.resetPasswordForEmail(user.email, { redirectTo: origin + "/", captchaToken });
      if (error) return json({ error: "Supabase rejected the reset email. Check SMTP delivery and rate limits." }, 502);
      await record(target, "reset_requested");
    } else if (input.action === "delete") {
      if (!user.email || input.confirm !== user.email) return json({ error: "Type the exact account email." }, 400);
      await record(target, "delete_started");
      requireData(await privileged.auth.admin.updateUserById(target, { ban_duration: "876000h" }));
      // Bound each request so large accounts can resume cleanup on the next attempt.
      for (let batch = 0; batch < 5; batch++) {
        const paths = requireData(await privileged.rpc("ariba_admin_image_paths", { target }));
        if (!paths.length) {
          requireData(await privileged.auth.admin.deleteUser(target));
          await record(target, "deleted");
          return json({ ok: true });
        }
        requireData(await bucket.remove(paths));
      }
      return json({ pending: true });
    } else {
      return json({ error: "Unknown action." }, 400);
    }
    return json({ ok: true });
  } catch (error) {
    console.error("Admin request failed", (error as { code?: string })?.code ?? (error as Error)?.name ?? "unknown");
    return json({ error: "The request could not be completed. Refresh before retrying." }, 500);
  }
});
