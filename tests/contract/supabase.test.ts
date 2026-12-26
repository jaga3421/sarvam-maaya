import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { memoryRateStore, memoryUserStore } from "@/adapters/memory/stores";
import { connectServer, connectSession, sessionDb } from "@/adapters/supabase/client";
import { supabaseDueStore, supabaseUsageStore, supabaseUserStore } from "@/adapters/supabase/stores";
import { makeRoom } from "@/domain/shorten";
import { addDays } from "@/domain/time";
import type { Id, UserDoc } from "@/domain/types";
import { normalise } from "@/domain/upkeep";
import type { UsageStore, UserStore } from "@/ports/store";
import { allowNetworkTo } from "../setup/no-network";
import { FIRST_DAY, idsOf, live, start } from "../domain/life";
import { extraContract } from "./extra.contract";
import { AT, actorOf, fullDoc } from "./sample";
import { storeContract } from "./store.contract";

// Runs only when the three variables are set. `pnpm test:db` sets them for a PostgreSQL on this machine.
// They may also name an EMPTY test project, never the live one: the tests count minutes from zero and remove
// what they made, and they stop at once if the project already has somebody in it.
const config = {
  url: process.env.SUPABASE_TEST_URL!,
  publishableKey: process.env.SUPABASE_TEST_PUBLISHABLE_KEY!,
  secretKey: process.env.SUPABASE_TEST_SECRET_KEY!,
};

/** Long enough for streaks, targets and mistakes to come and go. */
const DAYS = 200;
const TABLES = ["profiles", "workouts", "set_results", "mistakes", "calls", "push_devices", "call_tokens", "voice_usage"];
const FUNCTIONS: [name: string, args: Record<string, unknown>][] = [
  ["commit_user_doc", { p_user_id: randomUUID(), p_expected: 0, p_changes: {} }],
  ["due_users", { p_now: AT, p_ring_timeout: "60 seconds", p_call_timeout: "6 minutes", p_limit: 5 }],
  ["reserve_minutes", {
    p_user_id: randomUUID(), p_call_id: randomUUID(), p_minutes: 1, p_date: "2026-12-26", p_now: AT, p_daily: 9, p_app_day: 9, p_build: 9, p_live: 9,
  }],
  ["settle_minutes", { p_call_id: randomUUID(), p_minutes: 0 }],
  ["release_minutes", { p_call_id: randomUUID() }],
  ["total_minutes", {}],
  ["link_token", { p_token_hash: "x", p_user_id: randomUUID(), p_call_id: randomUUID(), p_seconds: 60 }],
  ["find_token", { p_token_hash: "x" }],
];

describe.skipIf(!config.url || !config.publishableKey || !config.secretKey)("supabase", () => {
  const quiet = { auth: { persistSession: false, autoRefreshToken: false } };
  const password = `test-${randomUUID()}`;
  const emailOf = (id: Id) => `${id}@example.com`;
  const people = new Map<Id, Promise<unknown>>();
  const sessions = new Map<Id, Promise<SupabaseClient>>();
  let admin: SupabaseClient;

  /** Somebody has to be able to sign in before they can have a document or minutes. */
  const signUp = (id: Id) => {
    const made = people.get(id) ?? admin.auth.admin.createUser({ id, email: emailOf(id), password, email_confirm: true })
      .then(({ error }) => expect(error).toBeNull());
    people.set(id, made);
    return made;
  };
  const signIn = (id: Id) => {
    const made = sessions.get(id) ?? (async () => {
      const client = createClient(config.url, config.publishableKey, quiet);
      expect((await client.auth.signInWithPassword({ email: emailOf(id), password })).error).toBeNull();
      return client;
    })();
    sessions.set(id, made);
    return made;
  };

  const server = () => connectServer(config);
  const userStore = (now: () => string = () => AT): UserStore => {
    const db = server();
    const store = supabaseUserStore({
      server: db, now,
      // Somebody who never signed up has no session. The server asks for them.
      session: async (id) => (people.has(id) ? sessionDb(await signIn(id)) : db),
    });
    // Signed in before anything else, because nobody can log in to an account that a test has deleted.
    return { ...store, create: async (doc) => (await signUp(doc.userId), await signIn(doc.userId), store.create(doc)) };
  };
  /** Every set of stores counts from zero, on one database, so earlier minutes are removed first. */
  const usageStore = async (): Promise<UsageStore> => {
    const { error } = await admin.from("voice_usage").delete().not("call_id", "is", null);
    expect(error).toBeNull();
    const usage = supabaseUsageStore(server());
    return { ...usage, reserve: async (r) => (await signUp(r.userId), usage.reserve(r)) };
  };

  beforeAll(async () => {
    allowNetworkTo(config.url);
    admin = createClient(config.url, config.secretKey, quiet);
    for (const table of ["profiles", "voice_usage"]) {
      const { data, error } = await admin.from(table).select("user_id").limit(1);
      if (error || data.length > 0) throw new Error(`The test project must have our tables, and ${table} must be empty`);
    }
  });
  afterAll(async () => {
    await admin.from("voice_usage").delete().not("call_id", "is", null);
    for (const id of people.keys()) await admin.auth.admin.deleteUser(id);
  });

  storeContract("supabase", async () => ({ store: userStore(), usage: await usageStore() }));
  extraContract("supabase", async () => ({ store: userStore(), rate: memoryRateStore() }));

  const saved = async (store = userStore()) => {
    const doc = fullDoc();
    await store.create(doc);
    return doc;
  };

  it("ten changes at once to one document lose nothing", async () => {
    const store = userStore();
    const doc = await saved(store);
    const add = async (): Promise<void> => {
      const id = randomUUID();
      // The page or the voice service sends it again when it hears CONFLICT.
      for (;;) {
        const error = await store.update(actorOf(doc.userId), (now) => ({
          doc: { ...now, calls: [...now.calls, { ...now.calls[1]!, id }] }, result: null,
        })).catch((reason: { code?: string }) => reason);
        if (!error) return;
        expect(error.code).toBe("CONFLICT");
      }
    };
    await Promise.all(Array.from({ length: 10 }, add));
    const after = await store.read(actorOf(doc.userId));
    expect([after?.calls.length, after?.version]).toEqual([12, 11]);
  });

  it("removes and changes devices, and leaves out text that the database refuses", async () => {
    const store = userStore();
    const doc = await saved(store);
    const actor = actorOf(doc.userId);
    await store.update(actor, (now) => ({
      doc: { ...now, devices: [], profile: { ...now.profile!, displayName: "A\0b\ud83d 💪" } }, result: null,
    }));
    const after = await store.read(actor);
    expect(after?.devices).toEqual([]);
    expect(after?.profile?.displayName).toBe("Ab\ufffd 💪");
  });

  it("a second token does not take away the first, and a token does not change the document", async () => {
    const store = userStore();
    const doc = await saved(store);
    const ref = { userId: doc.userId, callId: doc.calls[0]!.id };
    const [first, second] = [randomUUID(), randomUUID()];
    await store.linkToken(first, ref, 60);
    await store.linkToken(second, ref, 60);
    expect([await store.findByToken(first), await store.findByToken(second)]).toEqual([ref, ref]);
    expect(await store.read(actorOf(doc.userId))).toStrictEqual(doc);
  });

  it("names the people with a call that is due", async () => {
    const doc = await saved();
    const due = supabaseDueStore(server());
    expect(await due.dueUsers(AT, 500)).toContain(doc.userId);
    expect(await due.dueUsers("2026-12-26T01:29:59.999Z", 500)).toEqual([]);
  });

  it("closes a call that has waited for 20 days, so that it does not block the timer", async () => {
    const store = userStore();
    const [doc, due] = [fullDoc(), supabaseDueStore(server())];
    const old = { ...doc.calls[1]!, dueAt: addDays(AT.slice(0, 10), -20) + AT.slice(10) };
    await store.create({ ...doc, calls: [old] });
    const actor = actorOf(doc.userId);
    expect(await due.dueUsers(AT, 1)).toEqual([doc.userId]);
    await store.update(actor, (now) => ({ doc: normalise(now, { now: AT, newId: randomUUID }, { retry: true }), result: null }));
    expect((await store.read(actor))?.calls.map(({ id }) => id)).not.toContain(old.id);
    expect(await due.dueUsers(old.dueAt, 500)).toEqual([]);
  });

  it("lives through many months like the memory store", { timeout: 180_000 }, async () => {
    let now = AT;
    const [database, memory] = [userStore(() => now), memoryUserStore()];
    const [ids, others] = [idsOf(), idsOf()];
    const doc = { ...start(), userId: randomUUID() };
    const actor = actorOf(doc.userId);
    await Promise.all([database.create(doc), memory.create(doc)]);
    let removed = 0;
    for (let day = 0; day < DAYS; day++) {
      const date = addDays(FIRST_DAY, day);
      now = `${date}T17:00:00.000Z`;
      const before = await memory.read(actor);
      await database.update(actor, (saved) => ({ doc: live(saved, date, day, ids), result: null }));
      await memory.update(actor, (saved) => ({ doc: live(saved, date, day, others), result: null }));
      const after = await memory.read(actor);
      removed += before!.workouts.length + before!.calls.length + before!.sets.length > after!.workouts.length + after!.calls.length + after!.sets.length ? 1 : 0;
      expect(await database.read(actor), date).toStrictEqual(after);
    }
    expect(removed).toBeGreaterThan(5);
    // And on a day when it is too big.
    const squeeze = (saved: UserDoc) => ({ doc: makeRoom({ ...saved }, saved, now, true, 1), result: null });
    await Promise.all([database.update(actor, squeeze), memory.update(actor, squeeze)]);
    expect(await database.read(actor)).toStrictEqual(await memory.read(actor));
  });

  it("never puts a person's data in an error", async () => {
    const error = await server().call("commit_user_doc", { p_user_id: "private-id", p_expected: 0, p_changes: {} }).catch((reason: unknown) => reason);
    expect(String(error)).toBe("Error: Supabase commit_user_doc failed (22P02)");
    expect((error as Error).cause).toBeUndefined();
  });

  it("S1 a signed-in person gets nothing of anybody else", async () => {
    const store = userStore();
    const [a, b] = [await saved(store), await saved(store)];
    const client = await signIn(b.userId);
    expect(await sessionDb(client).call("load_user_doc", { p_user_id: a.userId })).toBeNull();
    for (const table of TABLES.slice(0, -2)) {
      const { data, error } = await client.from(table).select("*");
      expect(error, table).toBeNull();
      expect(data!.length, table).toBeGreaterThan(0);
      expect(data!.filter((row) => row.user_id !== b.userId), table).toEqual([]);
    }
  });

  const refusesWrites = async (client: SupabaseClient) => {
    const nobody = randomUUID();
    const answers = await Promise.all([
      ...TABLES.flatMap((table) => [
        client.from(table).insert({ user_id: nobody }), client.from(table).update({ user_id: nobody }).eq("user_id", nobody),
        client.from(table).delete().eq("user_id", nobody),
      ]),
      ...TABLES.slice(-2).map((table) => client.from(table).select("*")),
      ...FUNCTIONS.map(([name, args]) => client.rpc(name, args)),
    ]);
    expect(answers.map(({ error }) => error?.code)).toEqual(answers.map(() => "42501"));
  };

  it("S2 a signed-in person can write nothing", async () => {
    const { userId } = await saved();
    await refusesWrites(await signIn(userId));
  });

  it("S3 without a session nothing can be read or written", async () => {
    const { userId } = await saved();
    const client = createClient(config.url, config.publishableKey, quiet);
    await refusesWrites(client);
    for (const table of TABLES) expect((await client.from(table).select("*")).error?.code, table).toBe("42501");
    // The same through the connection of the app, for a visitor without cookies.
    const visitor = connectSession(config, { getAll: () => [], set: () => undefined }, false);
    await expect(visitor.call("load_user_doc", { p_user_id: userId })).rejects.toMatchObject({ code: "NOT_SIGNED_IN" });
  });
});
