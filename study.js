export const SIZE = 30;
export const SETS = 100;

function newSet() {
  return { position: 0, grades: Array(SIZE).fill(null) };
}

function validIndex(index, limit) {
  return Number.isInteger(index) && index >= 0 && index < limit;
}

function validSet(row) {
  if (!Array.isArray(row?.grades) || row.grades.length !== SIZE ||
      !row.grades.every(g => [null, "known", "again"].includes(g))) return false;
  if (row.position === null) return !row.grades.includes(null);
  return validIndex(row.position, SIZE) &&
    (row.grades.includes(null) || row.grades[row.position] === "again");
}

// One grade per word. A null position is the summary between passes.
export class Study {
  #set = 0;
  #sets;

  // Accept only complete, consistent snapshots of this deck.
  constructor(saved) {
    if (saved === undefined) {
      this.#sets = Array.from({ length: SETS }, newSet);
      return;
    }
    if (!validIndex(saved?.set, SETS) || !Array.isArray(saved.sets) ||
        saved.sets.length !== SETS || !saved.sets.every(validSet)) {
      throw new RangeError("Invalid study progress");
    }
    this.#set = saved.set;
    this.#sets = structuredClone(saved.sets);
  }

  // Card IDs are the original deck indices. Resume each reshuffled set
  // at its first unrated word, or at the summary if all words were rated.
  static fromOriginalOrder(saved, cards) {
    const study = new Study(saved);
    const original = study.#sets.flatMap(row => row.grades);
    const reordered = cards.map(card => original[card.id] ?? null);
    study.#sets.forEach((row, i) => {
      row.grades = reordered.slice(i * SIZE, (i + 1) * SIZE);
      const first = row.grades.indexOf(null);
      row.position = first < 0 ? null : first;
    });
    return study;
  }

  snapshot() {
    return { set: this.#set, sets: structuredClone(this.#sets) };
  }

  // Set and card numbers are zero-based. A card is an absolute deck index.
  get current() {
    const set = this.#set;
    const { position } = this.#sets[set];
    const card = position === null ? null : set * SIZE + position;
    return { set, card, ...this.stats(set) };
  }

  stats(set) {
    const { grades } = this.#sets[set];
    const known = grades.filter(g => g === "known").length;
    const learning = grades.filter(g => g === "again").length;
    return { known, learning, fresh: SIZE - known - learning };
  }

  select(set) {
    if (!validIndex(set, SETS)) throw new RangeError("Unknown set");
    this.#set = set;
  }

  restart() {
    this.#sets[this.#set] = newSet();
  }

  // Browse without grading. After the first pass, only missed words remain.
  move(direction) {
    const row = this.#sets[this.#set];
    if (row.position === null || ![-1, 1].includes(direction)) return;
    const reviewing = !row.grades.includes(null);
    do {
      row.position = (row.position + direction + SIZE) % SIZE;
    } while (reviewing && row.grades[row.position] !== "again");
  }

  // First pass wraps to skipped words. Reviews stop after the last miss.
  grade(result) {
    const row = this.#sets[this.#set];
    if (row.position === null || !["again", "known"].includes(result)) return;
    const target = row.grades.includes(null) ? null : "again";
    row.grades[row.position] = result;
    let next = row.grades.indexOf(target, row.position + 1);
    if (next < 0 && target === null) next = row.grades.indexOf(null);
    row.position = next < 0 ? null : next;
  }

  // Start a new pass only from a summary with missed words.
  review() {
    const row = this.#sets[this.#set];
    const first = row.grades.indexOf("again");
    if (row.position === null && first >= 0) row.position = first;
  }
}
