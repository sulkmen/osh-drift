// Общее для finik-pay и finik-webhook: подпись Finik, ключи, база.
// Секреты лежат только в Supabase (Edge Functions → Secrets): FINIK_API_KEY, FINIK_ACCOUNT_ID, FINIK_PRIVATE_KEY, FINIK_MODE, FINIK_TESTER.
import crypto from "node:crypto";
import { Buffer } from "node:buffer";

const env = (k: string) => (Deno.env.get(k) ?? "").trim();
export const BASE = env("SUPABASE_URL");
export const MODE = env("FINIK_MODE").toLowerCase() === "prod" ? "prod" : "beta";
export const HOST = MODE === "prod" ? "api.acquiring.averspay.kg" : "beta.api.acquiring.averspay.kg";
export const API_KEY = env("FINIK_API_KEY");
export const ACCOUNT = env("FINIK_ACCOUNT_ID");
export const TESTER = env("FINIK_TESTER").toLowerCase();

// Открытые ключи Finik со страницы finik.kg/documentation/web-sdk/reference/
const PROD = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuF/PUmhMPPidcMxhZBPbBSGJoSphmCI+h6ru8fG8guAlcPMVlhs+ThTjw2LHABvciwtpj51ebJ4EqhlySPyThqSfXI6Jp5dPGJNDguxfocohaz98wvT+WAF86DEglZ8dEsfoumojFUy5sTOBdHEug94B4BbrJvjmBa1YIx9Azse4HFlWhzZoYPgyQpArhokeHOHIN2QFzJqeriANO+wVaUMta2AhRVZHbfyJ36XPhGO6A5FYQWgjzkI65cxZs5LaNFmRx6pjnhjIeVKKgF994OoYCzhuR9QmWkPl7tL4Kd68qa/xHLz0Psnuhm0CStWOYUu3J7ZpzRK8GoEXRcr8tQIDAQAB";
const BETA = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwlrlKz/8gLWd1ARWGA/8o3a3Qy8G+hPifyqiPosiTY6nCHovANMIJXk6DH4qAqqZeLu8pLGxudkPbv8dSyG7F9PZEAryMPzjoB/9P/F6g0W46K/FHDtwTM3YIVvstbEbL19m8yddv/xCT9JPPJTbLsSTVZq5zCqvKzpupwlGS3Q3oPyLAYe+ZUn4Bx2J1WQrBu3b08fNaR3E8pAkCK27JqFnP0eFfa817VCtyVKcFHb5ij/D0eUP519Qr/pgn+gsoG63W4pPHN/pKwQUUiAyuLSHqL5S2yu1dffyMcMVi9E/Q2HCTcez5OvOllgOtkNYHSv9pnrMRuws3u87+hNTZwIDAQAB";
const pem = (body: string, kind: string) => `-----BEGIN ${kind}-----\n${body.match(/.{1,64}/g)!.join("\n")}\n-----END ${kind}-----\n`;

// Ключ могли вставить одной строкой или с \n внутри: собираем заново
export function privateKey() {
  const raw = env("FINIK_PRIVATE_KEY").replace(/\\n/g, "\n"), m = raw.match(/-----BEGIN ((?:RSA )?PRIVATE KEY)-----([\s\S]+?)-----END/);
  if (!m) return null;
  try { return crypto.createPrivateKey(pem(m[2].replace(/[^A-Za-z0-9+/=]/g, ""), m[1])); } catch { return null; }
}

// Строка для подписи: метод, путь, host и x-api-*, тело. Сортируются только верхние ключи тела
export function canonical(path: string, headers: Record<string, string>, body: Record<string, unknown>) {
  const h = Object.keys(headers).sort().map((k) => `${k}:${headers[k]}`).join("&");
  return `post\n${path}\n${h}\n${JSON.stringify(Object.fromEntries(Object.keys(body).sort().map((k) => [k, body[k]])))}`;
}
export const sign = (text: string, key: crypto.KeyObject) => crypto.sign("RSA-SHA256", Buffer.from(text), key).toString("base64");
// Какой средой подписано сообщение. Тестовая подпись годится только в тестовом режиме
export function signedBy(text: string, signature: string): "prod" | "beta" | null {
  const s = Buffer.from(signature, "base64");
  if (crypto.verify("RSA-SHA256", Buffer.from(text), pem(PROD, "PUBLIC KEY"), s)) return "prod";
  if (MODE === "beta" && crypto.verify("RSA-SHA256", Buffer.from(text), pem(BETA, "PUBLIC KEY"), s)) return "beta";
  return null;
}

export async function rpc(name: string, args: unknown) {
  let key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!key) { try { key = JSON.parse(env("SUPABASE_SECRET_KEYS")).default; } catch { /* нет ключа */ } }
  const r = await fetch(`${BASE}/rest/v1/rpc/${name}`, { method: "POST", body: JSON.stringify(args),
    headers: { apikey: key, "content-type": "application/json", ...(key.startsWith("eyJ") ? { authorization: `Bearer ${key}` } : {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${name}: ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
