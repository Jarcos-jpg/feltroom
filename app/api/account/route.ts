import {
  AccountError, currentAccount, db, digest, equalSecret, passwordHash, randomSecret,
  requireAppRequest, sessionCookie, sessionToken, throttle, claimBrowserTables,
} from "../../../lib/account";

export const dynamic = "force-dynamic";
const response = (data: unknown, status = 200, cookie?: string) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) },
});
function failure(error: unknown) {
  return error instanceof AccountError
    ? response({ error: error.message }, error.status)
    : response({ error: "Could not complete that request. Please try again." }, 500);
}
export async function GET(req: Request) {
  try { return response({ user: await currentAccount(req) }); } catch (error) { return failure(error); }
}
type StoredAccount = { id: string; username: string; display_name: string; password_hash: string; recovery_hash: string };
export async function POST(req: Request) {
  try {
    requireAppRequest(req);
    const body = await req.json() as Record<string, unknown>;
    if (body.action === "logout") {
      await db().prepare("DELETE FROM sessions WHERE token_hash=?").bind(await digest(sessionToken(req))).run();
      return response({ user: null }, 200, sessionCookie("", 0));
    }
    if (!["signup", "login", "recover"].includes(String(body.action))) throw new AccountError("Choose log in or create account.");
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^[a-z0-9_]{3,24}$/.test(username)) throw new AccountError("Use 3–24 letters, numbers or underscores for your username.");
    if (password.length > 128 || !password) throw new AccountError("Enter your password.");
    await throttle("account:" + username, 12, 15 * 60 * 1000);
    const ip = req.headers.get("CF-Connecting-IP");
    if (ip) await throttle("ip:" + ip, 60, 15 * 60 * 1000);
    await db().batch([
      db().prepare("DELETE FROM sessions WHERE expires<?").bind(Date.now()),
      db().prepare("DELETE FROM auth_attempts WHERE expires<?").bind(Date.now()),
    ]);
    let account = await db().prepare("SELECT * FROM accounts WHERE username=?").bind(username).first<StoredAccount>();
    let recoveryCode: string | undefined;
    if (body.action === "signup") {
      if (password.length < 5) throw new AccountError("Use a password with at least 5 characters.");
      const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
      if (!displayName || displayName.length > 24) throw new AccountError("Enter your name, up to 24 characters.");
      if (account) throw new AccountError("That username is taken. Choose another or log in.", 409);
      recoveryCode = randomSecret();
      account = {
        id: crypto.randomUUID(), username, display_name: displayName,
        password_hash: await passwordHash(password), recovery_hash: await digest(recoveryCode),
      };
      const created = await db().prepare(
        "INSERT INTO accounts(id,username,display_name,password_hash,recovery_hash,created) VALUES(?,?,?,?,?,?) ON CONFLICT(username) DO NOTHING"
      ).bind(account.id, username, displayName, account.password_hash, account.recovery_hash, Date.now()).run();
      if (!created.meta.changes) throw new AccountError("That username is taken. Choose another or log in.", 409);
    } else if (body.action === "recover") {
      const code = typeof body.recoveryCode === "string" ? body.recoveryCode.trim().toLowerCase().replace(/\s/g, "") : "";
      if (!account || !equalSecret(await digest(code), account.recovery_hash)) throw new AccountError("Username or recovery code is incorrect.", 401);
      if (password.length < 5) throw new AccountError("Use a password with at least 5 characters.");
      recoveryCode = randomSecret();
      const nextHash = await passwordHash(password);
      const result = await db().batch([
        db().prepare("UPDATE accounts SET password_hash=?,recovery_hash=? WHERE id=? AND recovery_hash=?")
          .bind(nextHash, await digest(recoveryCode), account.id, account.recovery_hash),
        db().prepare("DELETE FROM sessions WHERE account_id=? AND EXISTS(SELECT 1 FROM accounts WHERE id=? AND password_hash=?)").bind(account.id, account.id, nextHash),
      ]);
      if (!result[0].meta.changes) throw new AccountError("This recovery code has already been used.", 401);
      account.password_hash = nextHash;
    } else {
      const candidate = await passwordHash(password, account?.password_hash.split(":")[0] || "unknown-account-dummy-salt");
      if (!account || !equalSecret(candidate, account.password_hash)) throw new AccountError("Username or password is incorrect.", 401);
    }
    await claimBrowserTables(account.id, body.legacyKey);
    const token = randomSecret();
    const session = await db().prepare("INSERT INTO sessions(token_hash,account_id,expires) SELECT ?,id,? FROM accounts WHERE id=? AND password_hash=?")
      .bind(await digest(token), Date.now() + 2592000000, account.id, account.password_hash).run();
    if (!session.meta.changes) throw new AccountError("Your credentials changed. Log in again.", 401);
    return response({
      user: {id: account.id, username: account.username, displayName: account.display_name}, recoveryCode,
    }, 200, sessionCookie(token));
  } catch (error) { return failure(error); }
}
