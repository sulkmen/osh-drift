// Создаёт оплату Finik QR. Принимает только номер набора, цену берёт из базы. Игрок должен войти через Google.
import { ACCOUNT, API_KEY, BASE, canonical, HOST, MODE, privateKey, rpc, sign, TESTER } from "./finik.ts";

const SITE = "https://oshdrift.com.kg";
Deno.serve(async (req: Request) => {
  const head = { "access-control-allow-origin": SITE, "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "GET, POST", vary: "origin", "content-type": "application/json", "cache-control": "no-store" };
  const say = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: head });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: head });

  const key = privateKey();
  const missing = [["FINIK_API_KEY", API_KEY], ["FINIK_ACCOUNT_ID", ACCOUNT], ["FINIK_PRIVATE_KEY", key]].filter((x) => !x[1]).map((x) => x[0]);
  if (req.method === "GET") return say({ ready: !missing.length, missing, mode: MODE, tester: !!TESTER });   // проверка настройки, самих ключей тут нет
  if (req.method !== "POST") return say({ error: "method" }, 405);
  if (missing.length || !key) return say({ error: "closed" });

  const who = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: req.headers.get("apikey") ?? "", authorization: req.headers.get("authorization") ?? "" } });
  if (!who.ok) return say({ error: "login" }, 401);
  const user = await who.json(), ask = await req.json().catch(() => ({}));
  if (!user?.id) return say({ error: "login" }, 401);
  const tester = TESTER !== "" && !!user.email_confirmed_at && String(user.email ?? "").toLowerCase() === TESTER;

  let order;
  try { order = await rpc("shop_start", { p_user: user.id, p_pack: String(ask.pack ?? ""), p_mode: MODE, p_tester: tester }); }
  catch (e) { console.error(String(e)); return say({ error: "server" }, 500); }
  if (order.error) return say({ error: order.error });

  const now = Date.now(), body = {
    Amount: order.price, CardType: "FINIK_QR", PaymentId: order.id, RedirectUrl: `${SITE}/shop/?done=1`,
    Lang: ["ky", "ru", "en"].includes(ask.lang) ? ask.lang : "ru",
    Data: { accountId: ACCOUNT, name_en: "Osh Drift", webhookUrl: `${BASE}/functions/v1/finik-webhook`, description: `Osh Drift: ${order.gold} gold`, startDate: now - 60000, endDate: now + 3600000 },
  };
  const h = { host: HOST, "x-api-key": API_KEY, "x-api-timestamp": String(now) };
  try {
    const r = await fetch(`https://${HOST}/v1/payment`, { method: "POST", redirect: "manual", body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      headers: { "content-type": "application/json", "x-api-key": API_KEY, "x-api-timestamp": String(now), signature: sign(canonical("/v1/payment", h, body), key) } });
    const url = r.headers.get("location") ?? "";
    if (r.status >= 300 && r.status < 400 && url.startsWith("https://")) return say({ url });
    throw new Error(`Finik ${r.status}: ${(await r.text()).slice(0, 200)}`);
  } catch (e) {
    console.error(String(e));
    await rpc("shop_failed", { p_id: order.id, p_note: String(e) }).catch(() => {});
    return say({ error: "finik" }, 502);
  }
});
