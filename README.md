# feltroom

poker ledger

[Open Feltroom](https://feltroom-poker-ledger.harshalgangwal.chatgpt.site/)

Track home poker games with friends. Set the buy-in once, tap a player to add one to three buy-ins, and enter final chip values or net results. When the totals balance, the host closes the table and everyone sees who owes whom. Feltroom records payments without transferring funds.

## Playing with friends

Invite friends by username or share the table link. A host can also add guests without accounts. Each account tracks its own history. Removing a completed table from your history excludes its results from your totals and preserves everyone else's records.

## Local development

Use Node.js 22.13 or newer and npm. The React frontend and API routes run together using Vinext and a Cloudflare Worker. The included DB configuration is for local development only.

1. Run `npm ci` and `npm run build`.
2. Initialise the local D1 database from the project root in Bash.

```bash
for migration in drizzle/*.sql; do
  node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file "$migration" || exit 1
done
```

3. Run `npm start` and open the loopback address shown in the terminal. Create a test account and save its recovery code. Run `npm run dev` for hot reload.

Use a fresh database for the initial migration loop. Apply only new migrations to an existing database. For hosting, configure your own D1 binding named DB, use HTTPS and keep secrets outside Git.

## Project map

- `app/page.tsx` contains the lobby, history and table views.
- `app/api/` handles accounts, friends, invitations and ledger updates.
- `lib/game.ts` calculates settlements and personal totals in integer paise.
- `db/schema.ts` and `drizzle/` define the database and migrations.

## License

MIT for the project code. Third-party components retain their original licenses.
