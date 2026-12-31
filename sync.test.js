import assert from "node:assert/strict";
import { test } from "node:test";
import { Study } from "./study.js";
import { Sync } from "./sync.js";

function rated(result = "known") {
  const study = new Study();
  study.grade(result);
  return study.snapshot();
}

// A single account's transactional document, with a controlled server clock.
function documentFor(value = null) {
  return {
    value, updated: 0, reads: 0, writes: 0,
    exchange(decide) {
      this.reads++;
      const result = decide(this.value, this.updated);
      if (result.write) {
        this.writes++;
        this.value = result.value;
      }
      return result;
    },
  };
}

const start = 100_000;

test("signing in restores progress without uploading an empty deck", async () => {
  const cloud = documentFor(rated());
  const sync = new Sync();
  await sync.run(cloud, start);
  assert.deepEqual(sync.value, rated());
  assert.equal(cloud.writes, 0);
});

test("an empty account stays empty until the user studies or imports", async () => {
  const cloud = documentFor();
  const sync = new Sync();
  await sync.run(cloud, start);
  assert.equal(cloud.writes, 0);
  assert.deepEqual(sync.value, new Study().snapshot());
});

test("foreground refreshes are coalesced and eventually pick up a second device", async () => {
  const cloud = documentFor();
  const sync = new Sync();
  await sync.run(cloud, start);
  cloud.value = rated();
  await sync.run(cloud, start + 29999);
  assert.equal(cloud.reads, 1);
  await sync.run(cloud, start + 30000);
  assert.deepEqual(sync.value, rated());
});

test("changes within 30 seconds produce one trailing write of the latest state", async () => {
  const sync = new Sync();
  const cloud = documentFor();
  sync.edit(rated());
  await sync.run(cloud, start);
  sync.edit(rated("again"));
  await sync.run(cloud, start + 29999);
  assert.equal(cloud.writes, 1);
  assert.equal(sync.pending, true);
  await sync.run(cloud, start + 30000);
  assert.equal(cloud.writes, 2);
  assert.deepEqual(cloud.value, rated("again"));
  assert.equal(sync.pending, false);
});

test("a recent write from another device defers local edits until its cooldown expires", async () => {
  const cloud = documentFor(rated());
  cloud.updated = start - 1000;
  const sync = new Sync();
  sync.edit(rated("again"));
  await sync.run(cloud, start);
  assert.equal(cloud.writes, 0);
  assert.equal(sync.pending, true);
  assert.equal(sync.nextWrite, start + 29000);
  await sync.run(cloud, sync.nextWrite);
  assert.deepEqual(cloud.value, rated("again"));
});

test("offline changes survive reload and combine with other-device ratings", async () => {
  const sync = new Sync();
  sync.edit(rated());
  await assert.rejects(sync.run({ exchange: () => Promise.reject(Error("offline")) }, start), /offline/);
  const restored = new Sync(JSON.parse(JSON.stringify(sync.cache())));
  assert.equal(restored.pending, true);
  const other = new Study();
  other.move(1);
  other.grade("again");
  const cloud = documentFor(other.snapshot());
  await restored.run(cloud, start + 30000);
  assert.deepEqual(cloud.value.sets[0].grades.slice(0, 2), ["known", "again"]);
  assert.deepEqual(restored.value, cloud.value);
});

test("a reset clears the previously synced set without reverting another device's other set", async () => {
  const cloud = documentFor(rated());
  const sync = new Sync();
  await sync.run(cloud, start);
  const other = new Study(cloud.value);
  other.select(1);
  other.grade("known");
  cloud.value = other.snapshot();
  sync.edit(new Study().snapshot());
  await sync.run(cloud, start + 30000);
  assert.equal(cloud.value.sets[0].grades[0], null);
  assert.equal(cloud.value.sets[1].grades[0], "known");
});

test("edits during a request stay pending and another refresh cannot overlap it", async () => {
  const cloud = documentFor();
  const sync = new Sync();
  sync.edit(rated());
  const running = sync.run(cloud, start);
  sync.edit(rated("again"));
  await Promise.all([running, sync.run(cloud, start)]);
  assert.equal(cloud.reads, 1);
  assert.equal(sync.pending, true);
  assert.deepEqual(sync.value, rated("again"));
});

test("invalid cloud data is not saved over a valid local copy", async () => {
  const sync = new Sync();
  sync.edit(rated());
  const cloud = documentFor({ set: 0, sets: Array(100).fill(null) });
  await assert.rejects(sync.run(cloud, start), RangeError);
  assert.deepEqual(sync.value, rated());
  assert.equal(cloud.writes, 0);
});
