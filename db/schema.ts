import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";

export const tables = sqliteTable("game_tables", {
  id: text().primaryKey(),
  state: text().notNull(),
  revision: integer().notNull().default(1),
});
export const seats = sqliteTable("members", {
  actor: text().notNull(),
  game: text().notNull(),
  seat: text().notNull(),
  historyHidden: integer("history_hidden").notNull().default(0),
}, row => [primaryKey({ columns: [row.actor, row.game] })]);

export const accounts = sqliteTable("accounts", {
  id: text().primaryKey(),
  username: text().notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  recoveryHash: text("recovery_hash").notNull(),
  created: integer().notNull(),
});
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  accountId: text("account_id").notNull().references(() => accounts.id),
  expires: integer().notNull(),
});
export const authAttempts = sqliteTable("auth_attempts", {
  key: text().primaryKey(),
  count: integer().notNull(),
  expires: integer().notNull(),
});
export const legacyClaims = sqliteTable("legacy_claims", {
  actor: text().primaryKey(),
  accountId: text("account_id").notNull().references(() => accounts.id),
});

export const friendships = sqliteTable("friendships", {
  a: text().notNull(), b: text().notNull(), requester: text().notNull(),
  status: text().notNull().default("pending"), created: integer().notNull(),
}, row => [primaryKey({columns:[row.a,row.b]})]);
export const tableInvites = sqliteTable("table_invites", {
  sender: text().notNull(), recipient: text().notNull(), game: text().notNull(),
  created: integer().notNull(), dismissed: integer().notNull().default(0),
}, row => [primaryKey({columns:[row.sender,row.recipient,row.game]})]);
