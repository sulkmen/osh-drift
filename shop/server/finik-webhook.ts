// Сюда Finik сообщает об успешной оплате. Верим только сообщению с подписью Finik и только для нашего счёта.
import { ACCOUNT, BASE, canonical, MODE, rpc, signedBy } from "./finik.ts";

Deno.serve(async (req: Request) => {
  const end = (t: string, status = 200) => new Response(t, { status });
  if (req.method !== "POST") return end("method", 405);
  let b;
  try { const t = await req.text(); if (t.length > 50000) return end("big", 413); b = JSON.parse(t); } catch { return end("json", 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return end("json", 400);

  const h: Record<string, string> = { host: new URL(BASE).host };
  req.headers.forEach((v, k) => { if (k.startsWith("x-api-")) h[k] = v; });
  const by = signedBy(canonical("/functions/v1/finik-webhook", h, b), req.headers.get("signature") ?? "");
  if (!by) { console.error("подпись не подошла", Object.keys(h).join(), Object.keys(b).join()); return end("signature", 401); }
  if (String(b.status).toLowerCase() !== "succeeded") return end("ok");

  const id = String(b.fields?.paymentId ?? ""), account = String(b.data?.accountId ?? b.accountId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) { console.error("нет paymentId"); return end("ok"); }
  try {
    const r = await rpc("shop_paid", { p_id: id, p_tx: String(b.transactionId ?? b.id ?? ""), p_amount: Number(b.amount) || 0, p_mode: MODE, p_account_ok: ACCOUNT !== "" && account === ACCOUNT });
    console.log(id, r, "подпись", by);
    return end("ok");
  } catch (e) { console.error(String(e)); return end("retry", 500); }   // Finik повторит
});
