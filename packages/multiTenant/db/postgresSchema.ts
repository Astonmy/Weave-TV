import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  json,
  pgTable,
  primaryKey,
  text,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

export const postgresAdmin = pgTable("multiTenantAdmin", {
  id: integer("id").primaryKey(),
  userName: varchar("userName", { length: 64 }).notNull().default("admin"),
  passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
  sessionHash: varchar("sessionHash", { length: 64 }),
  sessionExpiresAt: bigint("sessionExpiresAt", { mode: "number" }).notNull().default(0),
  failedAttempts: integer("failedAttempts").notNull().default(0),
  lockedUntil: bigint("lockedUntil", { mode: "number" }).notNull().default(0),
});

export const postgresUser = pgTable(
  "multiTenantUser",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userName: varchar("userName", { length: 64 }).notNull(),
    userNameKey: varchar("userNameKey", { length: 64 }).notNull(),
    passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
    failedAttempts: integer("failedAttempts").notNull().default(0),
    lockedUntil: bigint("lockedUntil", { mode: "number" }).notNull().default(0),
    settings: json("settings").$type<Record<string, unknown>>(),
    settingsRevision: integer("settingsRevision").notNull().default(0),
    disabled: boolean("disabled").notNull().default(false),
    authVersion: integer("authVersion").notNull().default(0),
    createdAt: bigint("createdAt", { mode: "number" }).notNull().default(0),
    lastLoginAt: bigint("lastLoginAt", { mode: "number" }).notNull().default(0),
  },
  (table) => [
    unique("multiTenantUserUserNameKeyUnique").on(table.userNameKey),
  ],
);

export const postgresWebSession = pgTable(
  "multiTenantWebSession",
  {
    tokenHash: varchar("tokenHash", { length: 64 }).primaryKey(),
    userId: varchar("userId", { length: 36 }).notNull(),
    role: text("role", { enum: ["admin", "user"] }).notNull(),
    expiresAt: bigint("expiresAt", { mode: "number" }).notNull(),
    authVersion: integer("authVersion").notNull().default(0),
  },
  (table) => [
    check("multiTenantWebSessionRoleCheck", sql`${table.role} IN ('admin', 'user')`),
  ],
);

export const postgresSettings = pgTable("multiTenantSettings", {
  id: integer("id").primaryKey(),
  registrationEnabled: boolean("registrationEnabled").notNull().default(true),
});

export const postgresSourceMapping = pgTable("multiTenantSourceMapping", {
  id: integer("id").primaryKey(),
  mappings: json("mappings").$type<Record<string, unknown>>().notNull(),
  revision: integer("revision").notNull(),
});

export const postgresModelRouting = pgTable("multiTenantModelRouting", {
  id: integer("id").primaryKey(),
  configuration: json("configuration").$type<Record<string, unknown>>().notNull(),
  revision: integer("revision").notNull(),
});

export const postgresWallet = pgTable(
  "multiTenantWallet",
  {
    userId: varchar("userId", { length: 36 }).notNull(),
    currency: text("currency", { enum: ["CNY", "USD"] }).notNull(),
    balanceMicros: bigint("balanceMicros", { mode: "number" }).notNull().default(0),
    reservedMicros: bigint("reservedMicros", { mode: "number" }).notNull().default(0),
  },
  (table) => [
    primaryKey({ name: "multiTenantWalletPkey", columns: [table.userId, table.currency] }),
    check("multiTenantWalletCurrencyCheck", sql`${table.currency} IN ('CNY', 'USD')`),
    check(
      "multiTenantWalletBalanceMicrosCheck",
      sql`${table.balanceMicros} >= 0 AND ${table.balanceMicros} <= 9007199254740991`,
    ),
    check(
      "multiTenantWalletReservedMicrosCheck",
      sql`${table.reservedMicros} >= 0 AND ${table.reservedMicros} <= ${table.balanceMicros}`,
    ),
  ],
);

export const postgresBillingLedger = pgTable(
  "multiTenantBillingLedger",
  {
    requestId: varchar("requestId", { length: 36 }).primaryKey(),
    userId: varchar("userId", { length: 36 }).notNull(),
    currency: text("currency", { enum: ["CNY", "USD"] }).notNull(),
    kind: text("kind", { enum: ["credit", "model"] }).notNull(),
    status: text("status", { enum: ["reserved", "settled", "released"] }).notNull(),
    requestHash: varchar("requestHash", { length: 64 }).notNull(),
    reservedMicros: bigint("reservedMicros", { mode: "number" }).notNull().default(0),
    amountMicros: bigint("amountMicros", { mode: "number" }).notNull().default(0),
    details: json("details").$type<Record<string, unknown>>().notNull(),
    usage: json("usage").$type<Record<string, unknown>>(),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
    updatedAt: bigint("updatedAt", { mode: "number" }).notNull(),
  },
  (table) => [
    index("multiTenantBillingLedgerUserCreatedAt").on(table.userId, table.createdAt),
    check(
      "multiTenantBillingLedgerCurrencyCheck",
      sql`${table.currency} IN ('CNY', 'USD')`,
    ),
    check("multiTenantBillingLedgerKindCheck", sql`${table.kind} IN ('credit', 'model')`),
    check(
      "multiTenantBillingLedgerStatusCheck",
      sql`${table.status} IN ('reserved', 'settled', 'released')`,
    ),
    check(
      "multiTenantBillingLedgerReservedMicrosCheck",
      sql`${table.reservedMicros} >= 0 AND ${table.reservedMicros} <= 9007199254740991`,
    ),
    check(
      "multiTenantBillingLedgerAmountMicrosCheck",
      sql`${table.amountMicros} >= 0 AND ${table.amountMicros} <= 9007199254740991`,
    ),
  ],
);
