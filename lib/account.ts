import { env } from "cloudflare:workers";

export type Account = { id: string; username: string; displayName: string };
export class AccountError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const cookieName = "__Host-feltroom-session";
export const db = () => env.DB!;
const encode = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
export const randomSecret = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(value: string) {
  return encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
export async function passwordHash(password: string, salt = randomSecret()) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100000, hash: "SHA-256",
  }, key, 256);
  return salt + ":" + encode(new Uint8Array(bits));
}
export function equalSecret(a: string, b: string) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    difference |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return difference === 0;
}
export function sessionToken(req: Request) {
  return req.headers.get("cookie")?.split(";").map(part => part.trim())
    .find(part => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1) || "";
}
export function sessionCookie(token: string, maxAge = 2592000) {
  return cookieName + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge;
}
export async function currentAccount(req: Request): Promise<Account | null> {
  const token = sessionToken(req);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return db().prepare(
    "SELECT a.id,a.username,a.display_name AS displayName FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires>?"
  ).bind(await digest(token), Date.now()).first<Account>();
}
export async function requireAccount(req: Request) {
  const account = await currentAccount(req);
  if (!account) throw new AccountError("Log in to open your tables.", 401);
  return account;
}
export function requireAppRequest(req: Request) {
  // A custom header and JSON content type require a CORS preflight on other origins.
  if (req.headers.get("X-Feltroom-Request") !== "1" ||
      !req.headers.get("Content-Type")?.startsWith("application/json") ||
      req.headers.get("Sec-Fetch-Site") === "cross-site") {
    throw new AccountError("Reload Feltroom and try again.", 403);
  }
}
export async function throttle(key: string, limit: number, duration: number) {
  const now = Date.now();
  const row = await db().prepare(
    "INSERT INTO auth_attempts(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,expires=CASE WHEN expires<=? THEN ? ELSE expires END RETURNING count"
  ).bind(await digest(key), now + duration, now, now, now + duration).first<{count:number}>();
  if (row!.count > limit) throw new AccountError("Too many attempts. Try again in 15 minutes.", 429);
}
export async function claimBrowserTables(accountId: string, legacyKey: unknown) {
  if (typeof legacyKey !== "string" || !/^[0-9a-f-]{36}$/.test(legacyKey)) return;
  const actor = await digest(legacyKey);
  // The first authenticated account with the browser key owns this one-time import.
  await db().batch([
    db().prepare("INSERT INTO legacy_claims(actor,account_id) VALUES(?,?) ON CONFLICT(actor) DO NOTHING").bind(actor, accountId),
    db().prepare(
      "INSERT INTO members(actor,game,seat) SELECT ?,m.game,m.seat FROM members m JOIN legacy_claims c ON c.actor=m.actor WHERE m.actor=? AND c.account_id=? ON CONFLICT(actor,game) DO NOTHING"
    ).bind(accountId, actor, accountId),
    db().prepare(
      "DELETE FROM members WHERE actor=? AND EXISTS(SELECT 1 FROM legacy_claims c WHERE c.actor=members.actor AND c.account_id=?) AND EXISTS(SELECT 1 FROM members imported WHERE imported.actor=? AND imported.game=members.game AND imported.seat=members.seat)"
    ).bind(actor, accountId, accountId),
  ]);
}
