import { Study } from "./study.js";

const interval = 30_000;

// Apply only changes since the last shared snapshot. On a same-word
// conflict the pending local rating wins; untouched ratings stay remote.
function merge(base, local, remote) {
  const sets = remote.sets.map((other, index) => {
    const before = base.sets[index];
    const here = local.sets[index];
    const grades = here.grades.map((grade, i) =>
      grade === before.grades[i] ? other.grades[i] : grade);
    let position = here.position === before.position ? other.position : here.position;
    const fresh = grades.indexOf(null);
    if (fresh < 0 && grades[position] !== "again") position = null;
    if (fresh >= 0 && (position === null ||
        (grades[position] !== null && here.grades[position] === null))) position = fresh;
    return { grades, position };
  });
  return { set: local.set, sets };
}

// One instance per signed-in account. Only cache() is persisted; edits
// replace immutable snapshots so an in-flight save cannot clear later edits.
export class Sync {
  #base;
  #nextRead = 0;
  busy = false;

  constructor(cache = {}) {
    this.#base = new Study(cache.base).snapshot();
    this.value = cache.pending ? new Study(cache.pending).snapshot() : this.#base;
    this.nextWrite = Number.isFinite(cache.nextWrite) ? cache.nextWrite : 0;
  }

  get pending() { return this.value !== this.#base; }

  edit(snapshot) { this.value = snapshot; }

  cache() {
    return { base: this.#base, pending: this.pending ? this.value : null, nextWrite: this.nextWrite };
  }

  // exchange runs the decision against the latest document in a transaction.
  async run(cloud, now = Date.now()) {
    if (this.busy || now < (this.pending ? this.nextWrite : this.#nextRead)) return;
    this.busy = true;
    this.#nextRead = now + interval;
    const sent = this.value;
    const dirty = this.pending;
    try {
      const result = await cloud.exchange((data, updated) => {
        const remote = data === null ? this.#base : new Study(data).snapshot();
        if (!dirty) return { value: remote, write: false };
        const value = merge(this.#base, sent, remote);
        const ready = updated + interval;
        if (data && ready > now) return { value, write: false, remote, ready };
        return { value, write: true };
      });
      this.#base = result.remote ?? result.value;
      if (result.write) this.nextWrite = now + interval;
      if (result.ready) this.nextWrite = result.ready;
      this.value = this.value === sent ? result.value : merge(sent, this.value, result.value);
    } catch (error) {
      this.nextWrite = now + interval;
      throw error;
    } finally {
      this.busy = false;
    }
  }
}
