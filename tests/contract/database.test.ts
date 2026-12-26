import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Call, Device, Id, Mistake, SetResult, UserDoc, Workout } from "@/domain/types";
import type { UsageStore } from "@/ports/store";
import { AT, actorOf, fullDoc, sparseDoc } from "./sample";

// Runs the first three migrations on a real PostgreSQL. `pnpm test:db` starts one, loads them and sets the variable.
// The fourth needs extensions that only Supabase has.
const socket = process.env.DB_TEST_SOCKET;

/** A signed-in person cannot read the last two at all. */
const TABLES = ["profiles", "workouts", "set_results", "mistakes", "calls", "push_devices", "call_tokens", "voice_usage"];

/** Runs SQL on its own connection, so parallel calls really race. Gives the last line of the answer. */
function run(sql: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const options = ["-h", socket!, "-U", "postgres", "-d", "sql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
    const psql = spawn("psql", options);
    let out = "";
    let error = "";
    psql.stdout.setEncoding("utf8").on("data", (text: string) => (out += text));
    psql.stderr.setEncoding("utf8").on("data", (text: string) => (error += text));
    psql.on("error", reject);
    psql.on("close", (code) => (code === 0 ? resolve(out.trimEnd().split("\n").at(-1)!) : reject(new Error(error))));
    psql.stdin.end(sql);
  });
}
const text = (value: string | null) => (value === null ? "null" : `'${value.replaceAll("'", "''")}'`);
const json = (value: unknown) => `${text(JSON.stringify(value))}::jsonb`;

type Role = "anon" | "authenticated" | "service_role";
/** As a request with one of the project's keys. `userId` is the signed-in person. */
const as = (role: Role, sql: string, userId: Id | "" = "") =>
  run(`set request.jwt.claim.sub = ${text(userId)}; set role ${role}; ${sql}`);
const server = (sql: string) => as("service_role", sql);

const signUp = (userId: Id) => run(`insert into auth.users values (${text(userId)}) on conflict do nothing`);
const load = (userId: Id) => `select public.load_user_doc(${text(userId)})`;
const commit = async (userId: Id, expected: number, changes: object) =>
  Number(await server(`select public.commit_user_doc(${text(userId)}, ${expected}, ${json(changes)})`));

/** Straight to the functions, without our adapter. */
const store = {
  async create(doc: UserDoc) {
    await signUp(doc.userId);
    expect(await commit(doc.userId, 0, doc)).toBe(1);
  },
  read: async ({ userId }: { userId: Id }) => JSON.parse((await server(load(userId))) || "null") as UserDoc | null,
};

const asked = ({ minutes, date, now, caps }: Parameters<UsageStore["check"]>[0]) =>
  `${minutes}, ${text(date)}, ${text(now)}, ${caps.daily}, ${caps.appDay}, ${caps.build}, ${caps.live}`;
const reserve = (r: Parameters<UsageStore["reserve"]>[0]) =>
  `select public.reserve_minutes(${text(r.userId)}, ${text(r.callId)}, ${asked(r)})`;
const usage = {
  async reserve(r: Parameters<UsageStore["reserve"]>[0]) {
    await signUp(r.userId);
    return server(reserve(r));
  },
  totalMinutes: async () => Number(await server("select public.total_minutes()")),
};

/**
 * Every field there is. `Required` makes the type check fail here when the app gains a field, and then
 * the database needs a new migration.
 */
function everyField(): UserDoc {
  const doc = fullDoc();
  const workout = doc.workouts[0] as Required<Workout>;
  const set: Required<SetResult> = { ...(doc.sets[0] as Required<SetResult>), holdSeconds: 20.5, weightKg: 2.25 };
  const mistake: Required<Mistake> = doc.mistakes[0]!;
  const call: Required<Call> = {
    ...(doc.calls[0] as Required<Call>), mistakeId: mistake.id,
    events: [{ at: AT, action: "update_workout", key: "k", response: { nothing: null, inside: { nothing: null } }, left: "x" }],
  };
  const device: Required<Device> = { ...(doc.devices[0] as Required<Device>), lastStatus: 0 };
  // The type gains this field with the language model part.
  const coachLine = { coachLine: { madeFrom: "m", own: "வணக்கம்", english: "Hello" } };
  const whole: Required<UserDoc> = {
    ...(doc as Required<UserDoc>), restUntil: "2026-12-28T01:30:00.001Z",
    workouts: [workout], sets: [set], mistakes: [mistake], devices: [device],
    calls: [{ ...call, ...coachLine }, ...doc.calls.slice(1)],
  };
  return whole;
}

describe.skipIf(!socket)("database", () => {
  const saved = async (doc = fullDoc()) => {
    await store.create(doc);
    return doc;
  };

  it("keeps every field, and a field that is gone stays gone", async () => {
    const doc = await saved(everyField());
    const actor = actorOf(doc.userId);
    expect(await store.read(actor)).toStrictEqual(doc);
    const { restUntil: _, ...rested } = doc;
    const [first, ...others] = doc.calls;
    const { tokenHash: __, tokenExpiresAt: ___, ...call } = first!;
    const after: UserDoc = { ...rested, calls: [call, ...others] };
    await commit(doc.userId, 1, { ...after, restUntil: null });
    expect(await store.read(actor)).toStrictEqual({ ...after, version: 2 });
  });

  it("keeps every field that is added later", async () => {
    const doc = everyField();
    const { id, date, startAt, type, items, createdAt } = doc.workouts[0]!;
    const { events: _, ...call } = doc.calls[1]!;
    const { lastOkAt: __, lastStatus: ___, ...device } = doc.devices[0]!;
    await saved({
      ...sparseDoc(), userId: doc.userId, kind: doc.kind, persona: doc.persona!, sets: doc.sets,
      workouts: [{ id, date, startAt, type, items, createdAt, state: "planned", virtualPt: false }],
      mistakes: [{ ...doc.mistakes[0]!, state: "fixed", timesRaised: 9, baselineRate: 1, latestRate: 1, lastSeenAt: "2026-12-27T01:30:00.000Z" }],
      calls: [{ ...call, id: doc.calls[0]!.id, events: [], kind: "pre_workout", attempt: 1, origin: "manual" }, doc.calls[1]!],
      devices: [device],
    });
    await commit(doc.userId, 1, doc);
    expect(await store.read(actorOf(doc.userId))).toStrictEqual({ ...doc, version: 2 });
  });

  it("saves a change of every field of a workout, a mistake, a call and a phone", async () => {
    const doc = await saved(everyField());
    const [workout, mistake, call, device] = [doc.workouts[0]!, doc.mistakes[0]!, doc.calls[0]!, doc.devices[0]!];
    const later = "2026-12-27T02:00:00.002Z";
    const [id, other] = [randomUUID(), { ...workout, id: randomUUID() }];
    const changed = {
      workouts: {
        id: workout.id, date: "2026-12-27", startAt: later, state: "skipped", type: "yoga", items: [], virtualPt: false, movedFrom: id,
        reason: "pain", log: { ...workout.log!, felt: "hard" }, createdAt: later, doneAt: later, ownDay: 0,
      } satisfies Required<Workout>,
      mistakes: {
        id: mistake.id, exerciseId: "curl", fault: "curl.half_rep", state: "fixed", firstSeenAt: later, lastSeenAt: later, timesRaised: 4,
        baselineRate: 1, latestRate: 0, openedInWorkoutId: id, latestWorkoutId: id,
      } satisfies Required<Mistake>,
      calls: {
        id: call.id, workoutId: other.id, kind: "post_workout", dueAt: later, state: "failed", attempt: 2, origin: "later", engine: "voice_agent",
        ringingAt: later, answeredAt: later, connectedAt: later, endedAt: later, endedBy: "timeout", endReason: "other", tokenHash: id,
        tokenExpiresAt: later, interactionId: "other", replacedBy: call.id, mistakeId: id, outcome: { source: "hook" }, events: [],
        coachLine: { madeFrom: "n", own: "b", english: "c" },
      } satisfies Required<Call>,
      devices: {
        id, endpoint: device.endpoint, keys: { p256dh: "b", auth: "c" }, platform: "ios", createdAt: later, lastOkAt: later, failures: 3, lastStatus: 500,
      } satisfies Required<Device>,
    };
    /** All that a save of an existing item leaves as it is. */
    const FIXED = { workouts: ["id"], mistakes: ["id"], calls: ["id"], devices: ["endpoint"] };
    const before = { workouts: workout, mistakes: mistake, calls: call, devices: device };
    for (const kind of ["workouts", "mistakes", "calls", "devices"] as const) {
      const [old, now] = [before[kind], changed[kind]] as unknown as Record<string, unknown>[];
      const same = Object.keys(now!).filter((key) => JSON.stringify(now![key]) === JSON.stringify(old![key]));
      expect([same, Object.keys(old!).filter((key) => !(key in now!))], kind).toEqual([FIXED[kind], []]);
    }
    await commit(doc.userId, 1, {
      workouts: [other, changed.workouts], mistakes: [changed.mistakes], calls: [changed.calls], devices: [changed.devices],
    });
    expect(await store.read(actorOf(doc.userId))).toStrictEqual({
      ...doc, version: 2, workouts: [changed.workouts, other], mistakes: [changed.mistakes],
      calls: [changed.calls, ...doc.calls.slice(1)], devices: [changed.devices],
    });
  });

  it("keeps things in the order they were added, whatever their times are", async () => {
    const doc = fullDoc();
    const [workout] = doc.workouts;
    const later = [5, 1, 3].map((day) => ({ ...workout!, id: randomUUID(), startAt: `2026-12-0${day}T01:30:00.000Z`, date: `2026-12-0${day}` }));
    await saved({ ...doc, workouts: [workout!, ...later] });
    const added = { ...workout!, id: randomUUID(), startAt: "2026-11-30T01:30:00.000Z" };
    await commit(doc.userId, 1, { workouts: [added] });
    await commit(doc.userId, 2, { workouts: [{ ...later[1]!, state: "skipped" }] });
    const after = await store.read(actorOf(doc.userId));
    expect(after?.workouts.map(({ id }) => id)).toEqual([workout!, ...later, added].map(({ id }) => id));
  });

  it("changes only what was sent, and refuses a stale save", async () => {
    const doc = await saved(everyField());
    expect(await commit(doc.userId, 1, { consents: {}, removedDevices: [doc.devices[0]!.id] })).toBe(2);
    const after = { ...doc, version: 2, consents: {}, devices: [] };
    expect(await store.read(actorOf(doc.userId))).toStrictEqual(after);
    expect(await commit(doc.userId, 1, { profile: null, restUntil: null })).toBe(0);
    expect(await commit(randomUUID(), 1, { profile: null })).toBe(0);
    expect(await store.read(actorOf(doc.userId))).toStrictEqual(after);
  });

  it("loads everything, however old, and removes what it is told to", async () => {
    const [doc, other] = [await saved(), await saved()];
    const { workouts: [workout], sets: [set], calls } = doc;
    const old = { ...workout!, id: randomUUID(), date: "2019-01-01", startAt: "2019-01-01T01:30:00.000Z" };
    const [oldSet, oldCall] = [{ ...set!, id: randomUUID(), workoutId: old.id }, { ...calls[1]!, id: randomUUID(), workoutId: old.id, dueAt: old.startAt }];
    await commit(doc.userId, 1, { workouts: [old], sets: [oldSet], calls: [oldCall] });
    expect(await store.read(actorOf(doc.userId))).toStrictEqual({
      ...doc, version: 2, workouts: [workout, old], sets: [set, oldSet], calls: [...calls, oldCall],
    });
    // A workout does not take its sets with it unseen, but a call may stay a little longer.
    await expect(commit(doc.userId, 2, { removedWorkouts: [old.id] })).rejects.toThrow("foreign key");
    const theirs = { removedWorkouts: [other.workouts[0]!.id], removedSets: [other.sets[0]!.id], removedCalls: [other.calls[0]!.id] };
    expect(await commit(doc.userId, 2, theirs)).toBe(3);
    expect(await store.read(actorOf(other.userId))).toStrictEqual(other);
    expect(await commit(doc.userId, 3, { removedWorkouts: [old.id], removedSets: [oldSet.id] })).toBe(4);
    expect(await store.read(actorOf(doc.userId))).toStrictEqual({ ...doc, version: 4, calls: [...calls, oldCall] });
    expect(await commit(doc.userId, 4, { removedCalls: [oldCall.id], sets: [{ ...set!, perRep: [] }] })).toBe(5);
    expect(await store.read(actorOf(doc.userId))).toStrictEqual({ ...doc, version: 5, sets: [{ ...set!, perRep: [] }] });
  });

  it("never touches a row of somebody else, and saves nothing of such a change", async () => {
    const [a, b] = [await saved(), await saved()];
    const own = { ...b.workouts[0]!, id: randomUUID() };
    const changes = [
      { workouts: [a.workouts[0]] }, { mistakes: [{ ...a.mistakes[0]!, fault: "pushup.hips_sag" }] },
      { calls: [{ ...a.calls[0]!, workoutId: own.id, tokenHash: "x" }] }, { sets: [{ ...a.sets[0]!, workoutId: own.id }] },
    ];
    for (const change of changes) {
      await expect(commit(b.userId, 1, { workouts: [own], ...change })).rejects.toThrow("FOREIGN_ROW");
    }
    // Nor can a new set hang on somebody else's workout.
    await expect(commit(b.userId, 1, { sets: [{ ...a.sets[0]!, id: randomUUID() }] })).rejects.toThrow("foreign key");
    expect(await store.read(actorOf(a.userId))).toStrictEqual(a);
    expect(await store.read(actorOf(b.userId))).toStrictEqual(b);
  });

  it("moves a phone to the person who signed in on it last", async () => {
    const [a, b] = [await saved(), await saved()];
    const phone = { ...a.devices[0]!, id: randomUUID() };
    await commit(b.userId, 1, { devices: [phone] });
    expect((await store.read(actorOf(a.userId)))?.devices).toEqual([]);
    expect((await store.read(actorOf(b.userId)))?.devices).toContainEqual(phone);
    // A save of what `a` had read before does not bring it back.
    expect(await commit(a.userId, 1, { devices: [{ ...a.devices[0]!, failures: 1 }] })).toBe(0);
    expect(await commit(a.userId, 2, { consents: {} })).toBe(3);
  });

  it("two people who save the same phones at once both get through", async () => {
    const [a, b] = [await saved(), await saved()];
    const phones = [0, 1, 2, 3].map(() => `https://push.test/${randomUUID()}`);
    const devices = (order: string[]) => order.map((endpoint) => ({ ...a.devices[0]!, id: randomUUID(), endpoint }));
    const save = (userId: Id, order: string[]) => server(
      `do $$ begin for i in 1..60 loop perform public.commit_user_doc(${text(userId)},
         (select version from public.profiles where user_id = ${text(userId)}), ${json({ devices: devices(order) })}); commit; end loop; end $$`);
    await Promise.all([save(a.userId, phones), save(b.userId, phones.toReversed()), save(a.userId, phones.toReversed()), save(b.userId, phones)]);
    const [one, two] = [await store.read(actorOf(a.userId)), await store.read(actorOf(b.userId))];
    const held = [...one!.devices, ...two!.devices].map(({ endpoint }) => endpoint).filter((endpoint) => phones.includes(endpoint));
    expect(held.toSorted()).toEqual(phones.toSorted());
  });

  it("lets a signed-in person read their own rows only", async () => {
    const [a, b] = [await saved(), await saved()];
    await usage.reserve({ userId: b.userId, callId: randomUUID(), minutes: 1, date: "2026-12-26", now: AT, caps: { daily: 99, appDay: 999, build: 999, live: 99 } });
    expect(JSON.parse(await as("authenticated", load(b.userId), b.userId))).toStrictEqual(b);
    expect(await as("authenticated", load(a.userId), b.userId)).toBe("");
    for (const table of TABLES.slice(0, -2)) {
      const count = `select count(*) filter (where user_id = ${text(a.userId)}) || '/' || count(*) filter (where user_id = ${text(b.userId)}) from public.${table}`;
      expect(await as("authenticated", count, b.userId), table).toMatch(/^0\/[1-9]/);
    }
  });

  it("has row security on every table, and gives none of them to visitors", async () => {
    expect(await run("select string_agg(relname, ',') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity")).toBe("");
    expect(await run(`select string_agg(distinct grantee || ' ' || privilege_type, ',') from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('PUBLIC', 'anon', 'authenticated')`)).toBe("authenticated SELECT");
  });

  // It starts psql some 80 times, which takes a while on a busy machine.
  it("lets nobody write, or see minutes, with the public key", { timeout: 60_000 }, async () => {
    const { userId } = await saved();
    const id = text(userId);
    for (const role of ["anon", "authenticated"] as const) {
      const refused = async (sql: string) => expect(as(role, sql, role === "anon" ? "" : userId), `${role}: ${sql}`).rejects.toThrow("permission denied");
      for (const table of TABLES) {
        await refused(`insert into public.${table} default values`);
        await refused(`update public.${table} set user_id = user_id`);
        await refused(`delete from public.${table}`);
        await refused(`truncate public.${table}`);
        if (role === "anon" || TABLES.indexOf(table) >= TABLES.length - 2) await refused(`select 1 from public.${table}`);
      }
      await refused(`select public.commit_user_doc(${id}, 1, '{}')`);
      await refused("select public.due_users(now(), '1 minute', '6 minutes', 5)");
      await refused(`select public.reserve_minutes(${id}, ${id}, 1, '2026-12-26', now(), 9, 9, 9, 9)`);
      await refused(`select public.check_minutes(${id}, 1, '2026-12-26', now(), 9, 9, 9, 9)`);
      await refused(`select public.settle_minutes(${id}, 0)`);
      await refused(`select public.release_minutes(${id})`);
      await refused("select public.total_minutes()");
      await refused(`select public.link_token('x', ${id}, ${id}, 60)`);
      await refused("select public.find_token('x')");
      await refused("select nextval('public.calls_seq_seq')");
    }
    await expect(as("anon", load(userId))).rejects.toThrow("permission denied");
  });

  it("holds the daily limit when two calls reserve at once", async () => {
    await run("truncate public.voice_usage");
    const userId = randomUUID();
    await signUp(userId);
    const call = () => ({ userId, callId: randomUUID(), minutes: 6, date: "2026-12-26", now: AT, caps: { daily: 10, appDay: 500, build: 190, live: 4 } });
    // The first has reserved but not finished when the second one asks.
    const first = server(`begin; ${reserve(call())}; select pg_sleep(1); commit;`);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const second = usage.reserve(call());
    await first;
    expect(await second).toBe("daily");
    expect(await usage.totalMinutes()).toBe(6);
  });

  it("an account that is deleted leaves no row with its ID in any table, and its minutes without a name", async () => {
    const doc = await saved(everyField());
    const callId = randomUUID();
    await server(`select public.link_token(${text(randomUUID())}, ${text(doc.userId)}, ${text(doc.calls[0]!.id)}, 60)`);
    const caps = { daily: 1_000, appDay: 1_000_000, build: 1_000_000, live: 1_000 };
    await usage.reserve({ userId: doc.userId, callId, minutes: 3, date: "2026-12-26", now: AT, caps });
    // Asked of the database, so that a table made later is in it too.
    const tables = (await run("select string_agg(table_name, ',') from information_schema.columns where table_schema = 'public' and column_name = 'user_id'")).split(",");
    expect(tables.toSorted()).toEqual(TABLES.toSorted());
    const count = async () => Object.fromEntries(await Promise.all(
      tables.map(async (table) => [table, Number(await run(`select count(*) from public.${table} where user_id = ${text(doc.userId)}`))] as const)));
    expect(Object.values(await count()).every((rows) => rows > 0)).toBe(true);
    await run(`delete from auth.users where id = ${text(doc.userId)}`);
    expect(Object.values(await count()).every((rows) => rows === 0)).toBe(true);
    expect(await run(`select reserved_minutes from public.voice_usage where call_id = ${text(callId)} and user_id is null`)).toBe("3");
  });

  it("names the people the timer has something to do for, the longest waiting first", async () => {
    await run("truncate auth.users cascade");
    const now = "2026-12-26T02:00:00.000Z";
    const person = async (change: Partial<Call>) => {
      const doc = fullDoc();
      const base: Call = { id: randomUUID(), workoutId: doc.workouts[0]!.id, kind: "pre_workout", dueAt: AT, state: "scheduled", attempt: 1, origin: "plan", events: [] };
      return (await saved({ ...doc, calls: [{ ...base, ...change }] })).userId;
    };
    const due = await person({ dueAt: now });
    await person({ dueAt: "2026-12-26T02:00:00.001Z" });
    await person({ state: "missed" });
    const rang = await person({ state: "ringing", ringingAt: "2026-12-26T01:59:00.000Z", dueAt: "2026-12-26T01:58:00.000Z" });
    await person({ state: "ringing", ringingAt: "2026-12-26T01:59:01.000Z" });
    const stuck = await person({ state: "in_call", answeredAt: "2026-12-26T01:54:00.000Z" });
    const users = (limit: number) => server(
      `select array_to_string(public.due_users(${text(now)}, '60 seconds', '6 minutes', ${limit}), ',')`);
    expect((await users(50)).split(",")).toEqual([stuck, rang, due]);
    expect(await users(1)).toBe(stuck);
  });

  it("deleting a person removes all their rows and leaves only nameless minutes", async () => {
    await run("truncate public.voice_usage");
    const [a, b] = [await saved(everyField()), await saved()];
    await server(`select public.link_token('gone', ${text(a.userId)}, ${text(a.calls[0]!.id)}, 60)`);
    await usage.reserve({ userId: a.userId, callId: randomUUID(), minutes: 3, date: "2026-12-26", now: AT, caps: { daily: 10, appDay: 500, build: 190, live: 4 } });
    await run(`delete from auth.users where id = ${text(a.userId)}`);
    for (const table of TABLES) {
      expect(await run(`select count(*) from public.${table} where user_id = ${text(a.userId)}`), table).toBe("0");
    }
    expect(await usage.totalMinutes()).toBe(3);
    expect(await store.read(actorOf(b.userId))).toStrictEqual(b);
  });

  it("keeps a document without a profile", async () => {
    const doc = await saved(sparseDoc());
    expect(await store.read(actorOf(doc.userId))).toStrictEqual(doc);
  });
});
