import { expect, test } from "vite-plus/test";
import {
  FIRST_MUTATION_ID,
  nextMutationID,
  nextVersion,
  UNWRITTEN,
} from "@byearlybird/starling-protocol/ids";
import type { MutationID, Version } from "@byearlybird/starling-protocol/ids";
import { rebaseRecord, recordKey, recordWrites, replay, settleOutbox } from "./sync";
import type { ConfirmedRecord, PulledRecord, RecordWrite } from "./sync";
import { sameValue } from "./state";
import type { EntityValue, Mutation, PendingTransaction } from "./state";
import { epoch } from "@byearlybird/starling-protocol/test-utils";

// The record store must reach the state the log did: every transaction's mutations folded in the
// order the server accepted them. These histories run devices against a relay that keeps records
// as the record store does, with pushes that arrive late or whose answers are lost, and compare
// it with that fold after every step.

/** A seeded generator (mulberry32), so a failing history replays from its seed. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A push as it reaches the relay: one device's transactions, and the writes computed for them. */
type Push = { deviceID: string; transactions: PendingTransaction[]; writes: RecordWrite[] };

/** A relay as the record store keeps one, with the log's fold beside it as the oracle. */
function modelRelay() {
  let head: Version = UNWRITTEN;
  const records = new Map<string, PulledRecord>();
  const lastMutation = new Map<string, MutationID>();
  /** Every accepted transaction's mutations, in the order the relay accepted them. */
  const log: Mutation[] = [];
  const accepted = new Set<string>();
  const lastOf = (deviceID: string): MutationID | 0 => lastMutation.get(deviceID) ?? 0;

  function push({ deviceID, transactions, writes }: Push): "applied" | "stale" {
    const last = lastOf(deviceID);
    const mutationID = transactions.at(-1)!.mutationID;
    // A retry of transactions the relay already holds.
    if (mutationID <= last) return "applied";
    for (const write of writes) {
      const current = records.get(recordKey(write.collection, write.entityID));
      if ((current?.version ?? UNWRITTEN) !== write.base) return "stale";
    }
    for (const write of writes) {
      if (write.kind === "check") continue;
      head = nextVersion(head);
      const { collection, entityID, value } = write;
      records.set(recordKey(collection, entityID), { collection, entityID, value, version: head });
    }
    lastMutation.set(deviceID, mutationID);
    for (const transaction of transactions) {
      if (transaction.mutationID <= last) continue;
      log.push(...transaction.mutations);
      accepted.add(`${deviceID}/${transaction.mutationID}`);
    }
    return "applied";
  }

  /** Everything written after `after`, read at once, as a pull to the head returns it. */
  const pull = (deviceID: string, after: Version) => ({
    rows: [...records.values()].filter((row) => row.version > after),
    acknowledged: lastOf(deviceID),
    head,
  });

  /** The log's fold, record by record. */
  function folded(): Map<string, EntityValue> {
    const state = new Map<string, EntityValue>();
    for (const mutation of log) {
      const key = recordKey(mutation.collection, mutation.entityID);
      state.set(key, replay(state.get(key), [mutation]));
    }
    return state;
  }

  return { records, accepted, push, pull, folded };
}

type Relay = ReturnType<typeof modelRelay>;

function modelDevice(deviceID: string) {
  const confirmed = new Map<string, ConfirmedRecord>();
  let outbox: PendingTransaction[] = [];
  let nextID: MutationID = FIRST_MUTATION_ID;
  let cursor: Version = UNWRITTEN;
  const confirmedOf = (collection: string, entityID: string): ConfirmedRecord =>
    confirmed.get(recordKey(collection, entityID)) ?? { version: UNWRITTEN, value: undefined };

  return {
    deviceID,
    confirmed,
    get outbox() {
      return outbox;
    },
    commit(mutations: Mutation[]) {
      outbox.push({ mutationID: nextID, mutations, epoch: epoch(1) });
      nextID = nextMutationID(nextID);
    },
    /** A push of the whole outbox, computed now. */
    push(): Push | undefined {
      if (!outbox.length) return undefined;
      return { deviceID, transactions: [...outbox], writes: recordWrites(outbox, confirmedOf) };
    },
    pull(relay: Relay) {
      const { rows, acknowledged, head } = relay.pull(deviceID, cursor);
      const settled = settleOutbox(outbox, acknowledged);
      const dropped = new Set(settled.confirmedOutbox);
      outbox = outbox.filter(({ mutationID }) => !dropped.has(mutationID));
      const shown = new Map<string, EntityValue>();
      for (const row of rows) {
        const key = recordKey(row.collection, row.entityID);
        const pending = settled.pending.get(key) ?? [];
        const rebased = rebaseRecord(confirmedOf(row.collection, row.entityID), row, pending);
        confirmed.set(key, rebased.confirmed);
        shown.set(key, rebased.visible);
      }
      cursor = head;
      // What the rebase says each pulled record shows is what the device shows for it.
      const visible = this.visible();
      expectSameState(shown, new Map([...shown.keys()].map((key) => [key, visible.get(key)])));
    },
    /** What this device shows: confirmed values with pending mutations on top. */
    visible(): Map<string, EntityValue> {
      const state = new Map<string, EntityValue>();
      for (const [key, { value }] of confirmed) state.set(key, value);
      for (const { mutations } of outbox)
        for (const mutation of mutations) {
          const key = recordKey(mutation.collection, mutation.entityID);
          state.set(key, replay(state.get(key), [mutation]));
        }
      return state;
    },
  };
}

type Device = ReturnType<typeof modelDevice>;

/** Two maps of record values agree, treating a record one lacks as unknown. */
function expectSameState(actual: Map<string, EntityValue>, expected: Map<string, EntityValue>) {
  for (const key of new Set([...actual.keys(), ...expected.keys()])) {
    const [left, right] = [actual.get(key), expected.get(key)];
    if (!sameValue(left, right)) expect({ key, value: left }).toEqual({ key, value: right });
  }
}

const relayState = (relay: Relay) =>
  new Map([...relay.records].map(([key, { value }]) => [key, value as EntityValue]));

function randomMutation(next: () => number): Mutation {
  const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
  const collection = pick(["notes", "tasks"]);
  const entityID = pick(["a", "b", "c"]);
  const amount = Math.floor(next() * 7) - 3;
  switch (pick(["create", "create", "update", "update", "unset", "increment", "delete"])) {
    case "create":
      return {
        kind: "create",
        collection,
        entityID,
        value: { title: pick(["x", "y"]), n: amount },
      };
    case "update":
      return { kind: "update", collection, entityID, value: { title: pick(["x", "y", "z"]) } };
    case "unset":
      return { kind: "update", collection, entityID, value: { done: true }, unset: ["title"] };
    case "increment":
      return { kind: "increment", collection, entityID, value: { n: amount } };
    default:
      return { kind: "delete", collection, entityID };
  }
}

/** Runs one random history and checks it against the log after every step. */
function runHistory(seed: number) {
  const next = random(seed);
  const relay = modelRelay();
  const devices: Device[] = ["d1", "d2", "d3"].map(modelDevice);
  /** Pushes sent but not yet arrived; whatever the relay answers them is lost. */
  const inFlight: Push[] = [];
  let made = 0;

  for (let step = 0; step < 40; step++) {
    const device = devices[Math.floor(next() * devices.length)]!;
    const roll = next();
    if (roll < 0.4) {
      const count = 1 + Math.floor(next() * 3);
      device.commit(Array.from({ length: count }, () => randomMutation(next)));
      made++;
    } else if (roll < 0.6) {
      const push = device.push();
      if (push) relay.push(push);
    } else if (roll < 0.7) {
      const push = device.push();
      if (push) inFlight.push(push);
    } else if (roll < 0.8) {
      const arrived = inFlight.splice(Math.floor(next() * inFlight.length), 1)[0];
      if (arrived) relay.push(arrived);
    } else {
      device.pull(relay);
      expectSameState(
        new Map([...device.confirmed].map(([key, { value }]) => [key, value])),
        relayState(relay),
      );
    }
    expectSameState(relayState(relay), relay.folded());
  }

  // Late pushes land, then every device syncs until it has nothing pending.
  for (const push of inFlight.splice(0)) relay.push(push);
  for (const device of devices) {
    for (let round = 0; device.outbox.length; round++) {
      if (round > 10) throw new Error(`Device ${device.deviceID} never got its pushes in`);
      const push = device.push()!;
      relay.push(push);
      device.pull(relay);
    }
  }
  for (const device of devices) device.pull(relay);

  const expected = relay.folded();
  expectSameState(relayState(relay), expected);
  for (const device of devices) expectSameState(device.visible(), expected);
  // Each transaction reached the log once.
  expect(relay.accepted.size).toBe(made);
}

test("the record store reaches the state the log's fold does, for random histories", () => {
  for (let seed = 1; seed <= 3000; seed++) {
    try {
      runHistory(seed);
    } catch (error) {
      throw new Error(`History ${seed} diverged`, { cause: error });
    }
  }
});

test("a push of a record it leaves unknown still fails once another device creates it", () => {
  const relay = modelRelay();
  const [early, other] = [modelDevice("early"), modelDevice("other")];
  // Computed while nothing holds the record, so it changes nothing, and arrives late.
  early.commit([{ kind: "update", collection: "notes", entityID: "a", value: { title: "late" } }]);
  const late = early.push()!;
  other.commit([{ kind: "create", collection: "notes", entityID: "a", value: { title: "first" } }]);
  relay.push(other.push()!);

  expect(relay.push(late)).toBe("stale");
  early.pull(relay);
  relay.push(early.push()!);
  expectSameState(relayState(relay), relay.folded());
  expect(relayState(relay).get(recordKey("notes", "a"))).toEqual({ title: "late" });
});
