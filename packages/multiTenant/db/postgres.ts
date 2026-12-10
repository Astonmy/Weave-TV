import { SQL } from "bun";
import { and, asc, count, desc, eq, getTableColumns, sql } from "drizzle-orm";
import type { SQL as SQLWrapper } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { postgresAdmin, postgresBillingLedger, postgresModelRouting, postgresSettings, postgresSourceMapping, postgresUser, postgresWallet, postgresWebSession } from "./postgresSchema";
import type { AdminDatabase, WalletRecord } from "./schema";
import { maxWalletMicros, validateWalletAmount, walletBalanceOverflow, walletSettlementExceeded, walletStateConflict } from "./billing";

const uniqueViolation = "23505";
const undefinedTable = "42P01";

type ColumnRow = { columnName: string };

export function connectPostgres(url: string): AdminDatabase {
  // 连接串只进入驱动；构造失败时也不能把 URL 带进错误信息。
  let client: SQL;
  try {
    client = new SQL(url, { adapter: "postgres", max: 5, idleTimeout: 30, connectionTimeout: 10, tls: "verify-full", prepare: false });
  } catch {
    throw new Error("PostgreSQL 连接配置无效");
  }
  const db = drizzle(client);
  type PostgresExecutor = Pick<typeof db, "execute">;
  let accountColumn: boolean | undefined;
  let initialized = false;
  let databaseInitialization: Promise<void> | undefined;
  let settingsInitialization: Promise<void> | undefined;
  let sourceMappingInitialization: Promise<void> | undefined;
  let modelRoutingInitialization: Promise<void> | undefined;
  let billingInitialization: Promise<void> | undefined;
  let billingStorage: Promise<void> | undefined;
  function runInitialization(
    current: () => Promise<void> | undefined,
    set: (value: Promise<void> | undefined) => void,
    start: () => Promise<void>,
  ) {
    const opening = current();
    if (opening) return opening;
    const initializing = start();
    set(initializing);
    return initializing.catch(error => {
      if (current() === initializing) set(undefined);
      throw error;
    });
  }
  async function lockSchema(tx: { execute(query: SQLWrapper): Promise<unknown> }) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(1464223301, 1297374274)`);
  }
  async function columns(tableName: string, executor: PostgresExecutor = db) {
    return executor.execute<ColumnRow>(sql`
      SELECT column_name AS "columnName"
      FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = ${tableName}
    `);
  }
  async function ensureColumn(tableName: string, columnName: string, migration: SQLWrapper, executor: PostgresExecutor = db) {
    if ((await columns(tableName, executor)).some(column => column.columnName === columnName)) return;
    await executor.execute(migration);
  }
  function errorCode(error: unknown) {
    const failure = error as { code?: string; errno?: string; cause?: { code?: string; errno?: string } };
    // Bun 的 code 是 ERR_POSTGRES_SERVER_ERROR，SQLSTATE 在 errno。
    return failure.cause?.errno ?? failure.cause?.code ?? failure.errno ?? failure.code;
  }
  function requireWallet(wallet: WalletRecord | undefined) {
    if (!wallet || !Number.isSafeInteger(wallet.balanceMicros) || !Number.isSafeInteger(wallet.reservedMicros)
      || wallet.balanceMicros < 0 || wallet.balanceMicros > maxWalletMicros || wallet.reservedMicros < 0
      || wallet.reservedMicros > wallet.balanceMicros) walletStateConflict();
    return wallet;
  }
  async function requireBillingStorage() {
    if (billingStorage) return billingStorage;
    const checking = (async () => {
      const [row] = await db.execute<{ total: number }>(sql`
        SELECT count(*)::int AS "total"
        FROM information_schema.tables
        WHERE table_schema = current_schema() AND table_name IN ('multiTenantWallet', 'multiTenantBillingLedger')
      `);
      if (row?.total !== 2) {
        throw Object.assign(new Error("钱包数据表尚未初始化或不支持事务"), { code: "walletStorageUnavailable", status: 503 });
      }
    })();
    billingStorage = checking;
    try { await checking; }
    catch (error) {
      if (billingStorage === checking) billingStorage = undefined;
      throw error;
    }
  }
  const insufficientWallet = new Error("余额不足");
  return {
    async initializeBilling() {
      await runInitialization(() => billingInitialization, value => { billingInitialization = value; }, async () => {
        await db.transaction(async tx => {
          await lockSchema(tx);
          await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantWallet" (
            "userId" VARCHAR(36) NOT NULL,
            "currency" TEXT NOT NULL,
            "balanceMicros" BIGINT NOT NULL DEFAULT 0,
            "reservedMicros" BIGINT NOT NULL DEFAULT 0,
            CONSTRAINT "multiTenantWalletPkey" PRIMARY KEY ("userId", "currency"),
            CONSTRAINT "multiTenantWalletCurrencyCheck" CHECK ("currency" IN ('CNY', 'USD')),
            CONSTRAINT "multiTenantWalletBalanceMicrosCheck" CHECK ("balanceMicros" >= 0 AND "balanceMicros" <= 9007199254740991),
            CONSTRAINT "multiTenantWalletReservedMicrosCheck" CHECK ("reservedMicros" >= 0 AND "reservedMicros" <= "balanceMicros")
          )`);
          await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantBillingLedger" (
            "requestId" VARCHAR(36) PRIMARY KEY,
            "userId" VARCHAR(36) NOT NULL,
            "currency" TEXT NOT NULL,
            "kind" TEXT NOT NULL,
            "status" TEXT NOT NULL,
            "requestHash" VARCHAR(64) NOT NULL,
            "reservedMicros" BIGINT NOT NULL DEFAULT 0,
            "amountMicros" BIGINT NOT NULL DEFAULT 0,
            "details" JSON NOT NULL,
            "usage" JSON,
            "createdAt" BIGINT NOT NULL,
            "updatedAt" BIGINT NOT NULL,
            CONSTRAINT "multiTenantBillingLedgerCurrencyCheck" CHECK ("currency" IN ('CNY', 'USD')),
            CONSTRAINT "multiTenantBillingLedgerKindCheck" CHECK ("kind" IN ('credit', 'model')),
            CONSTRAINT "multiTenantBillingLedgerStatusCheck" CHECK ("status" IN ('reserved', 'settled', 'released')),
            CONSTRAINT "multiTenantBillingLedgerReservedMicrosCheck" CHECK ("reservedMicros" >= 0 AND "reservedMicros" <= 9007199254740991),
            CONSTRAINT "multiTenantBillingLedgerAmountMicrosCheck" CHECK ("amountMicros" >= 0 AND "amountMicros" <= 9007199254740991)
          )`);
          await tx.execute(sql`CREATE INDEX IF NOT EXISTS "multiTenantBillingLedgerUserCreatedAt" ON "multiTenantBillingLedger" ("userId", "createdAt")`);
        });
        await requireBillingStorage();
      });
    },
    async getWallets(userId) {
      try {
        const wallets = await db.select().from(postgresWallet).where(eq(postgresWallet.userId, userId)).orderBy(asc(postgresWallet.currency));
        return wallets.map(requireWallet);
      }
      catch (error) {
        if (errorCode(error) === undefinedTable) return [];
        throw error;
      }
    },
    async getBillingRecord(requestId) {
      try { return (await db.select().from(postgresBillingLedger).where(eq(postgresBillingLedger.requestId, requestId)).limit(1))[0]; }
      catch (error) {
        if (errorCode(error) === undefinedTable) return;
        throw error;
      }
    },
    async listBillingRecords(userId, limit) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("账单查询数量必须为 1 至 100 条");
      try {
        return await db.select().from(postgresBillingLedger).where(eq(postgresBillingLedger.userId, userId))
          .orderBy(desc(postgresBillingLedger.createdAt), desc(postgresBillingLedger.requestId)).limit(limit);
      } catch (error) {
        if (errorCode(error) === undefinedTable) return [];
        throw error;
      }
    },
    async creditWallet(record) {
      validateWalletAmount(record.amountMicros);
      await requireBillingStorage();
      try {
        return await db.transaction(async tx => {
          // PostgreSQL 事务内语句报错会中止事务，所以流水主键冲突不能就地捕获；
          // 重复流水是事务第一条语句，让它中止事务并在外层映射为 duplicate。
          await tx.insert(postgresBillingLedger).values({ ...record, kind: "credit", status: "settled", reservedMicros: 0,
            usage: null, updatedAt: record.createdAt });
          // 所有资金事务先锁请求流水，再锁钱包；不能反向持锁等待其他流水。
          await tx.insert(postgresWallet).values({ userId: record.userId, currency: record.currency, balanceMicros: 0, reservedMicros: 0 })
            .onConflictDoNothing();
          const [found] = await tx.select().from(postgresWallet)
            .where(and(eq(postgresWallet.userId, record.userId), eq(postgresWallet.currency, record.currency))).limit(1).for("update");
          const wallet = requireWallet(found);
          if (wallet.balanceMicros > maxWalletMicros - record.amountMicros) walletBalanceOverflow();
          if (record.amountMicros > 0) {
            const updated = await tx.update(postgresWallet).set({ balanceMicros: sql`${postgresWallet.balanceMicros} + ${record.amountMicros}` })
              .where(and(eq(postgresWallet.userId, record.userId), eq(postgresWallet.currency, record.currency),
                sql`${postgresWallet.balanceMicros} <= ${maxWalletMicros - record.amountMicros}`))
              .returning({ userId: postgresWallet.userId });
            if (updated.length !== 1) walletStateConflict();
          }
          return "created" as const;
        });
      } catch (error) {
        if (errorCode(error) === uniqueViolation) return "duplicate";
        throw error;
      }
    },
    async reserveWallet(record) {
      validateWalletAmount(record.reservedMicros);
      await requireBillingStorage();
      try {
        return await db.transaction(async tx => {
          await tx.insert(postgresBillingLedger).values({ ...record, kind: "model", status: "reserved", amountMicros: 0,
            usage: null, updatedAt: record.createdAt });
          await tx.insert(postgresWallet).values({ userId: record.userId, currency: record.currency, balanceMicros: 0, reservedMicros: 0 })
            .onConflictDoNothing();
          const [found] = await tx.select().from(postgresWallet)
            .where(and(eq(postgresWallet.userId, record.userId), eq(postgresWallet.currency, record.currency))).limit(1).for("update");
          const wallet = requireWallet(found);
          // 抛出仅用于事务回滚；余额不足时，新流水与零钱包都不提交。
          if (wallet.balanceMicros - wallet.reservedMicros < record.reservedMicros) throw insufficientWallet;
          if (record.reservedMicros > 0) {
            const updated = await tx.update(postgresWallet).set({ reservedMicros: sql`${postgresWallet.reservedMicros} + ${record.reservedMicros}` })
              .where(and(eq(postgresWallet.userId, record.userId), eq(postgresWallet.currency, record.currency),
                sql`${postgresWallet.balanceMicros} - ${postgresWallet.reservedMicros} >= ${record.reservedMicros}`))
              .returning({ userId: postgresWallet.userId });
            if (updated.length !== 1) walletStateConflict();
          }
          return "created" as const;
        });
      } catch (error) {
        if (error === insufficientWallet) return "insufficient";
        if (errorCode(error) === uniqueViolation) return "duplicate";
        throw error;
      }
    },
    async settleWallet(requestId, userId, amountMicros, usage, at) {
      validateWalletAmount(amountMicros);
      await requireBillingStorage();
      return db.transaction(async tx => {
        const [record] = await tx.select().from(postgresBillingLedger).where(eq(postgresBillingLedger.requestId, requestId)).limit(1).for("update");
        if (!record || record.userId !== userId || record.kind !== "model" || record.status !== "reserved") return false;
        if (!Number.isSafeInteger(record.reservedMicros) || record.reservedMicros < 0 || record.reservedMicros > maxWalletMicros
          || record.amountMicros !== 0) walletStateConflict();
        if (amountMicros > record.reservedMicros) walletSettlementExceeded();
        const [found] = await tx.select().from(postgresWallet)
          .where(and(eq(postgresWallet.userId, userId), eq(postgresWallet.currency, record.currency))).limit(1).for("update");
        const wallet = requireWallet(found);
        if (wallet.reservedMicros < record.reservedMicros || wallet.balanceMicros < amountMicros) walletStateConflict();
        if (record.reservedMicros > 0 || amountMicros > 0) {
          const updated = await tx.update(postgresWallet).set({ balanceMicros: sql`${postgresWallet.balanceMicros} - ${amountMicros}`,
            reservedMicros: sql`${postgresWallet.reservedMicros} - ${record.reservedMicros}` })
            .where(and(eq(postgresWallet.userId, userId), eq(postgresWallet.currency, record.currency),
              sql`${postgresWallet.balanceMicros} >= ${amountMicros}`, sql`${postgresWallet.reservedMicros} >= ${record.reservedMicros}`))
            .returning({ userId: postgresWallet.userId });
          if (updated.length !== 1) walletStateConflict();
        }
        const settled = await tx.update(postgresBillingLedger).set({ status: "settled", amountMicros, usage, updatedAt: at })
          .where(and(eq(postgresBillingLedger.requestId, requestId), eq(postgresBillingLedger.userId, userId), eq(postgresBillingLedger.status, "reserved")))
          .returning({ requestId: postgresBillingLedger.requestId });
        if (settled.length !== 1) walletStateConflict();
        return true;
      });
    },
    async releaseWallet(requestId, userId, at, usage) {
      await requireBillingStorage();
      return db.transaction(async tx => {
        const [record] = await tx.select().from(postgresBillingLedger).where(eq(postgresBillingLedger.requestId, requestId)).limit(1).for("update");
        if (!record || record.userId !== userId || record.kind !== "model" || record.status !== "reserved") return false;
        if (!Number.isSafeInteger(record.reservedMicros) || record.reservedMicros < 0 || record.reservedMicros > maxWalletMicros
          || record.amountMicros !== 0) walletStateConflict();
        const [found] = await tx.select().from(postgresWallet)
          .where(and(eq(postgresWallet.userId, userId), eq(postgresWallet.currency, record.currency))).limit(1).for("update");
        const wallet = requireWallet(found);
        if (wallet.reservedMicros < record.reservedMicros) walletStateConflict();
        if (record.reservedMicros > 0) {
          const updated = await tx.update(postgresWallet).set({ reservedMicros: sql`${postgresWallet.reservedMicros} - ${record.reservedMicros}` })
            .where(and(eq(postgresWallet.userId, userId), eq(postgresWallet.currency, record.currency),
              sql`${postgresWallet.reservedMicros} >= ${record.reservedMicros}`))
            .returning({ userId: postgresWallet.userId });
          if (updated.length !== 1) walletStateConflict();
        }
        const released = await tx.update(postgresBillingLedger).set({ status: "released", amountMicros: 0, usage: usage ?? record.usage, updatedAt: at })
          .where(and(eq(postgresBillingLedger.requestId, requestId), eq(postgresBillingLedger.userId, userId), eq(postgresBillingLedger.status, "reserved")))
          .returning({ requestId: postgresBillingLedger.requestId });
        if (released.length !== 1) walletStateConflict();
        return true;
      });
    },
    async initializeSettings() {
      await runInitialization(() => settingsInitialization, value => { settingsInitialization = value; }, () => db.transaction(async tx => {
        await lockSchema(tx);
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantSettings" (
          "id" INTEGER PRIMARY KEY,
          "registrationEnabled" BOOLEAN NOT NULL DEFAULT TRUE
        )`);
        await tx.insert(postgresSettings).values({ id: 1, registrationEnabled: true }).onConflictDoNothing();
      }));
    },
    async getRegistrationEnabled() {
      try {
        const [settings] = await db.select({ enabled: postgresSettings.registrationEnabled }).from(postgresSettings).where(eq(postgresSettings.id, 1)).limit(1);
        return settings?.enabled ?? true;
      } catch (error) {
        if (errorCode(error) === undefinedTable) return true;
        throw error;
      }
    },
    async setRegistrationEnabled(enabled) {
      await db.insert(postgresSettings).values({ id: 1, registrationEnabled: enabled })
        .onConflictDoUpdate({ target: postgresSettings.id, set: { registrationEnabled: enabled } });
    },
    async getSourceMapping() {
      try {
        const [mapping] = await db.select({ mappings: postgresSourceMapping.mappings, revision: postgresSourceMapping.revision })
          .from(postgresSourceMapping).where(eq(postgresSourceMapping.id, 1)).limit(1);
        return mapping;
      } catch (error) {
        if (errorCode(error) === undefinedTable) return;
        throw error;
      }
    },
    async initializeSourceMapping() {
      await runInitialization(() => sourceMappingInitialization, value => { sourceMappingInitialization = value; }, () => db.transaction(async tx => {
        await lockSchema(tx);
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantSourceMapping" (
          "id" INTEGER PRIMARY KEY,
          "mappings" JSON NOT NULL,
          "revision" INTEGER NOT NULL
        )`);
      }));
    },
    async writeSourceMapping(mappings, expectedRevision) {
      if (expectedRevision === 0) {
        try {
          await db.insert(postgresSourceMapping).values({ id: 1, mappings, revision: 1 });
          return true;
        } catch (error) {
          if (errorCode(error) === uniqueViolation) return false;
          throw error;
        }
      }
      const updated = await db.update(postgresSourceMapping).set({ mappings, revision: expectedRevision + 1 })
        .where(and(eq(postgresSourceMapping.id, 1), eq(postgresSourceMapping.revision, expectedRevision)))
        .returning({ id: postgresSourceMapping.id });
      return updated.length === 1;
    },
    async getModelRouting() {
      try {
        const [routing] = await db.select({ configuration: postgresModelRouting.configuration, revision: postgresModelRouting.revision })
          .from(postgresModelRouting).where(eq(postgresModelRouting.id, 1)).limit(1);
        return routing;
      } catch (error) {
        if (errorCode(error) === undefinedTable) return;
        throw error;
      }
    },
    async initializeModelRouting() {
      await runInitialization(() => modelRoutingInitialization, value => { modelRoutingInitialization = value; }, () => db.transaction(async tx => {
        await lockSchema(tx);
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantModelRouting" (
          "id" INTEGER PRIMARY KEY,
          "configuration" JSON NOT NULL,
          "revision" INTEGER NOT NULL
        )`);
      }));
    },
    async writeModelRouting(configuration, expectedRevision) {
      if (expectedRevision === 0) {
        try {
          await db.insert(postgresModelRouting).values({ id: 1, configuration, revision: 1 });
          return true;
        } catch (error) {
          if (errorCode(error) === uniqueViolation) return false;
          throw error;
        }
      }
      const updated = await db.update(postgresModelRouting).set({ configuration, revision: expectedRevision + 1 })
        .where(and(eq(postgresModelRouting.id, 1), eq(postgresModelRouting.revision, expectedRevision)))
        .returning({ id: postgresModelRouting.id });
      return updated.length === 1;
    },
    async initialize() {
      if (initialized) return;
      await runInitialization(() => databaseInitialization, value => { databaseInitialization = value; }, () => db.transaction(async tx => {
        await lockSchema(tx);
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantAdmin" (
          "id" INTEGER PRIMARY KEY,
          "userName" VARCHAR(64) NOT NULL DEFAULT 'admin',
          "passwordHash" VARCHAR(255) NOT NULL,
          "sessionHash" VARCHAR(64),
          "sessionExpiresAt" BIGINT NOT NULL DEFAULT 0,
          "failedAttempts" INTEGER NOT NULL DEFAULT 0,
          "lockedUntil" BIGINT NOT NULL DEFAULT 0
        )`);
        await ensureColumn("multiTenantAdmin", "userName", sql`ALTER TABLE "multiTenantAdmin" ADD COLUMN IF NOT EXISTS "userName" VARCHAR(64) NOT NULL DEFAULT 'admin'`, tx);
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantUser" (
          "id" VARCHAR(36) PRIMARY KEY,
          "userName" VARCHAR(64) NOT NULL,
          "userNameKey" VARCHAR(64) NOT NULL,
          "passwordHash" VARCHAR(255) NOT NULL,
          "failedAttempts" INTEGER NOT NULL DEFAULT 0,
          "lockedUntil" BIGINT NOT NULL DEFAULT 0,
          "settings" JSON,
          "settingsRevision" INTEGER NOT NULL DEFAULT 0,
          "disabled" BOOLEAN NOT NULL DEFAULT FALSE,
          "authVersion" INTEGER NOT NULL DEFAULT 0,
          "createdAt" BIGINT NOT NULL DEFAULT 0,
          "lastLoginAt" BIGINT NOT NULL DEFAULT 0,
          CONSTRAINT "multiTenantUserUserNameKeyUnique" UNIQUE ("userNameKey")
        )`);
        for (const [name, migration] of [
          ["settings", sql`ALTER TABLE "multiTenantUser" ADD COLUMN IF NOT EXISTS "settings" JSON`],
          ["settingsRevision", sql`ALTER TABLE "multiTenantUser" ADD COLUMN IF NOT EXISTS "settingsRevision" INTEGER NOT NULL DEFAULT 0`],
          ["disabled", sql`ALTER TABLE "multiTenantUser" ADD COLUMN IF NOT EXISTS "disabled" BOOLEAN NOT NULL DEFAULT FALSE`],
          ["authVersion", sql`ALTER TABLE "multiTenantUser" ADD COLUMN IF NOT EXISTS "authVersion" INTEGER NOT NULL DEFAULT 0`],
          ["createdAt", sql`ALTER TABLE "multiTenantUser" ADD COLUMN IF NOT EXISTS "createdAt" BIGINT NOT NULL DEFAULT 0`],
          ["lastLoginAt", sql`ALTER TABLE "multiTenantUser" ADD COLUMN IF NOT EXISTS "lastLoginAt" BIGINT NOT NULL DEFAULT 0`],
        ] as const) {
          await ensureColumn("multiTenantUser", name, migration, tx);
        }
        await tx.execute(sql`CREATE TABLE IF NOT EXISTS "multiTenantWebSession" (
          "tokenHash" VARCHAR(64) PRIMARY KEY,
          "userId" VARCHAR(36) NOT NULL,
          "role" TEXT NOT NULL,
          "expiresAt" BIGINT NOT NULL,
          "authVersion" INTEGER NOT NULL DEFAULT 0,
          CONSTRAINT "multiTenantWebSessionRoleCheck" CHECK ("role" IN ('admin', 'user'))
        )`);
        const sessionMigration = sql`ALTER TABLE "multiTenantWebSession" ADD COLUMN IF NOT EXISTS "authVersion" INTEGER NOT NULL DEFAULT 0`;
        await ensureColumn("multiTenantWebSession", "authVersion", sessionMigration, tx);
      }).then(() => {
        accountColumn = true;
        initialized = true;
      }));
    },
    async getAdmin() {
      if (accountColumn === undefined) {
        const current = await columns("multiTenantAdmin");
        if (!current.length) return;
        accountColumn = current.some(column => column.columnName === "userName");
      }
      return (await db.select({ ...getTableColumns(postgresAdmin), userName: accountColumn ? postgresAdmin.userName : sql<string>`${"admin"}` })
        .from(postgresAdmin).where(eq(postgresAdmin.id, 1)).limit(1))[0];
    },
    async createAdmin(userName, passwordHash) {
      await db.insert(postgresAdmin).values({ id: 1, userName, passwordHash });
    },
    async updateAdmin(values) {
      await db.update(postgresAdmin).set(values).where(eq(postgresAdmin.id, 1));
    },
    async getUser(userNameKey) {
      return (await db.select().from(postgresUser).where(eq(postgresUser.userNameKey, userNameKey)).limit(1))[0];
    },
    async getUserById(id) {
      return (await db.select().from(postgresUser).where(eq(postgresUser.id, id)).limit(1))[0];
    },
    async createUser(user) {
      await db.insert(postgresUser).values({ ...user, settings: {}, settingsRevision: 0 });
    },
    async updateUser(id, values, expectedAuthVersion) {
      await db.update(postgresUser).set(values).where(and(eq(postgresUser.id, id),
        expectedAuthVersion === undefined ? undefined : eq(postgresUser.authVersion, expectedAuthVersion)));
    },
    async completeUserLogin(id, expectedAuthVersion, at) {
      const updated = await db.update(postgresUser).set({ failedAttempts: 0, lockedUntil: 0, lastLoginAt: at })
        .where(and(eq(postgresUser.id, id), eq(postgresUser.disabled, false), eq(postgresUser.authVersion, expectedAuthVersion)))
        .returning({ id: postgresUser.id });
      return updated.length === 1;
    },
    async listUsers(options) {
      const pattern = `%${options.search.replace(/[!%_]/g, "!$&")}%`;
      const condition = and(options.search ? sql`${postgresUser.userNameKey} LIKE ${pattern} ESCAPE '!'` : undefined,
        options.status === "all" ? undefined : eq(postgresUser.disabled, options.status === "disabled"));
      const [total] = await db.select({ value: count() }).from(postgresUser).where(condition);
      const items = await db.select({ id: postgresUser.id, userName: postgresUser.userName, disabled: postgresUser.disabled,
        createdAt: postgresUser.createdAt, lastLoginAt: postgresUser.lastLoginAt }).from(postgresUser).where(condition)
        .orderBy(desc(postgresUser.createdAt), asc(postgresUser.userNameKey)).limit(options.pageSize).offset((options.page - 1) * options.pageSize);
      return { items, total: total!.value };
    },
    async setUserDisabled(id, disabled) {
      const updated = await db.update(postgresUser).set({ disabled, authVersion: sql`${postgresUser.authVersion} + 1` })
        .where(eq(postgresUser.id, id)).returning({ id: postgresUser.id });
      return updated.length === 1;
    },
    async resetUserPassword(id, passwordHash) {
      const updated = await db.update(postgresUser).set({ passwordHash, failedAttempts: 0, lockedUntil: 0, authVersion: sql`${postgresUser.authVersion} + 1` })
        .where(eq(postgresUser.id, id)).returning({ id: postgresUser.id });
      return updated.length === 1;
    },
    async createWebSession(session) {
      await db.insert(postgresWebSession).values(session);
    },
    async getWebSession(tokenHash) {
      try { return (await db.select().from(postgresWebSession).where(eq(postgresWebSession.tokenHash, tokenHash)).limit(1))[0]; }
      catch (error) {
        if (errorCode(error) === undefinedTable) return;
        throw error;
      }
    },
    async expireWebSession(tokenHash) {
      await db.update(postgresWebSession).set({ expiresAt: 0 }).where(eq(postgresWebSession.tokenHash, tokenHash));
    },
    async writeUserSettings(userId, settings, expectedRevision) {
      const updated = await db.update(postgresUser).set({ settings, settingsRevision: expectedRevision + 1 })
        .where(and(eq(postgresUser.id, userId), eq(postgresUser.settingsRevision, expectedRevision)))
        .returning({ id: postgresUser.id });
      return updated.length === 1;
    },
  };
}
