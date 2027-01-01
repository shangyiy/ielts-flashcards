import { SETS, SIZE, Study } from "./study.js";
import { Sync } from "./sync.js";
import { speak } from "./speech.js";

const $ = id => document.getElementById(id);
const key = "wordrise.ielts3000.v2";
const setName = i => `Set ${String(i + 1).padStart(2, "0")}`;
const parts = {
  "n.": "noun", "v.": "verb", "adj.": "adjective", "adv.": "adverb",
  "conj.": "conjunction", "prep.": "preposition", "num.": "numeral",
};
let study, cards, back = false;
let canSave = true;
let auth, account, timer, guest;

function warn(message) {
  $("notice").textContent = message;
  $("notice").hidden = false;
}

function restore() {
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) return new Study(JSON.parse(saved));
    const original = localStorage.getItem("wordrise.ielts3000.v1");
    return original === null ? new Study() : Study.fromOriginalOrder(JSON.parse(original), cards);
  } catch {
    // Don't overwrite an unreadable save with a new, empty deck.
    canSave = false;
    warn("Couldn’t load progress. This session won’t be saved.");
    return new Study();
  }
}

function save() {
  if (!canSave) return;
  try {
    if (account) {
      localStorage.setItem(account.key, JSON.stringify({ ...account.sync.cache(), givenName: account.givenName }));
    } else {
      localStorage.setItem(key, JSON.stringify(study.snapshot()));
    }
  } catch {
    canSave = false;
    warn("Browser storage unavailable. Unsynced progress may be lost if you leave.");
  }
}

function status(label, message, state = "") {
  $("account").textContent = account?.givenName || account?.user.name || label;
  $("account").title = account ? label : "";
  $("account").dataset.state = state;
  $("syncStatus").textContent = account ? `${label} · ${message}` : message;
  $("importGuest").hidden = true;
}

function schedule() {
  clearTimeout(timer);
  if (!account || account.blocked) return;
  if (!navigator.onLine) return status("Offline", "Changes will sync when you reconnect.", "warning");
  const delay = Math.max(0, account.sync.nextWrite - Date.now());
  status("Pending", "Changes will sync automatically. Keep this page open until it says Synced.");
  timer = setTimeout(refresh, delay);
}

async function refresh() {
  const active = account;
  if (!active || active.blocked || active.sync.busy) return;
  if (!navigator.onLine) return schedule();
  const { sync, user } = active;
  status("Syncing…", "Checking for changes…");
  try {
    const previous = sync.value;
    await sync.run(user);
    if (account !== active) return;
    save();
    if (JSON.stringify(previous) !== JSON.stringify(sync.value)) {
      const before = study.current.card;
      study = new Study(sync.value);
      if (before !== study.current.card) back = false;
      render();
    }
    if (sync.pending) return schedule();
    status("Synced", "Guest progress stays separate.", "saved");
    $("importGuest").hidden = !guest || !isEmpty(sync.value) || isEmpty(guest.snapshot());
  } catch (error) {
    if (account !== active) return;
    save();
    if (error instanceof RangeError || error.code === "permission-denied") {
      active.blocked = true;
      status("Paused", error instanceof RangeError
        ? "The cloud copy is invalid. It hasn’t been overwritten."
        : "Sync denied. Check that this Google account has access, then reload.", "warning");
    } else {
      status("Offline", "Sync failed. Your changes are pending. Retrying in 30 seconds.", "warning");
      clearTimeout(timer);
      timer = setTimeout(refresh, 30000);
    }
  }
}

function isEmpty(snapshot) {
  return snapshot.set === 0 && snapshot.sets.every(s => s.position === 0 && s.grades.every(g => g === null));
}

function changeAccount(user) {
  clearTimeout(timer);
  if (!account && !user) return;
  if (!account) guest = study;
  account = null;
  canSave = true;
  $("notice").hidden = true;
  $("identity").textContent = user?.email ?? "Guest";
  $("login").textContent = user ? "Sign out" : "Sign in with Google";
  if (user) {
    const userKey = `${key}.${user.uid}`;
    try {
      const cache = JSON.parse(localStorage.getItem(userKey)) ?? undefined;
      account = { key: userKey, sync: new Sync(cache), user, givenName: user.givenName || cache?.givenName };
    } catch {
      canSave = false;
      account = { key: userKey, sync: new Sync(), user, givenName: user.givenName };
      warn("Couldn’t load local account data. The existing browser copy won’t be overwritten.");
    }
    study = new Study(account.sync.value);
    refresh();
  } else {
    study = guest ?? restore();
    status("Sign in", "Progress stays in this browser. Sign in to sync across devices.");
  }
  back = false;
  if ($("library").open) $("library").close();
  render();
}

async function enableSync() {
  try {
    const { connect } = await import("./firebase.js");
    auth = connect(changeAccount);
    $("login").disabled = false;
  } catch {
    status("Guest", "Sign-in unavailable. You can study locally and reload to try again.", "warning");
  }
}

function showCard(card) {
  $("card").classList.toggle("back", back);
  $("pos").textContent = parts[card.pos] ?? card.pos;
  $("word").textContent = card.word;
  $("word").style.setProperty("--letters", card.word.length);
  $("ipa").textContent = card.ipa;
  $("ipa").hidden = back;
  $("answer").hidden = !back;
  if (!back) return;
  $("meaning").textContent = card.meaning;
  $("translation").textContent = card.translation;
  const match = card.example.match(new RegExp(`\\b${card.word}\\b`, "i"));
  if (!match) {
    $("example").textContent = card.example;
    return;
  }
  const mark = document.createElement("mark");
  mark.textContent = match[0];
  $("example").replaceChildren(card.example.slice(0, match.index), mark,
    card.example.slice(match.index + match[0].length));
}

function render() {
  const state = study.current;
  const done = state.card === null;
  const number = done ? SIZE : state.card % SIZE + 1;
  $("setName").textContent = setName(state.set);
  $("counter").textContent = done ? "Round complete" :
    `${state.fresh ? "Card" : "Review · Card"} ${number} of ${SIZE}`;
  $("position").max = SIZE;
  $("position").value = number;
  for (const field of ["fresh", "learning", "known"]) $(field).textContent = state[field];
  $("summary").hidden = $("advance").hidden = !done;
  $("review").hidden = !done || !state.learning;
  $("surface").hidden = done;
  $("listen").hidden = done || !globalThis.speechSynthesis;
  $("prev").hidden = $("next").hidden = done || (!state.fresh && state.learning === 1);
  $("flip").hidden = done || back;
  $("miss").hidden = $("got").hidden = done || !back;
  if (!done) return showCard(cards[state.card]);

  $("card").classList.remove("back");
  $("headline").textContent = state.learning ? "Round complete" : "Set complete!";
  $("result").textContent = `${state.known} of ${SIZE} known · ${state.learning} to review`;
  $("review").textContent = `Review ${state.learning} ${state.learning === 1 ? "word" : "words"}`;
  $("advance").classList.toggle("primary", !state.learning);
  $("advance").textContent = state.set + 1 < SETS ? "Next set" : "All sets";
}

function update() {
  globalThis.speechSynthesis?.cancel();
  back = false;
  if (account) {
    account.sync.edit(study.snapshot());
    if (!account.sync.busy) schedule();
  }
  save();
  render();
  if (study.current.card === null) {
    ($("review").hidden ? $("advance") : $("review")).focus({ preventScroll: true });
  } else {
    $("surface").focus({ preventScroll: true });
  }
}

function library() {
  const selected = study.current.set;
  let known = 0;
  $("choices").replaceChildren();
  for (let i = 0; i < SETS; i++) {
    const stats = study.stats(i);
    known += stats.known;
    const button = document.createElement("button");
    const count = document.createElement("small");
    count.textContent = `${stats.known}/${SIZE} known`;
    button.append(setName(i), count);
    if (i === selected) button.setAttribute("aria-current", "true");
    if (stats.known === SIZE) button.className = "complete";
    button.onclick = () => {
      $("library").close();
      study.select(i);
      update();
    };
    $("choices").append(button);
  }
  $("total").textContent = `${known.toLocaleString()} of ${cards.length.toLocaleString()} words known`;
  $("library").showModal();
  $("choices").children[selected].scrollIntoView({ block: "nearest" });
}

function bind() {
  $("sets").onclick = $("progress").onclick = library;
  $("account").onclick = $("settings").onclick = () => $("options").showModal();
  $("login").onclick = async () => {
    if (account?.sync.pending && !confirm("Unsynced changes won’t reach other devices until you sign back in. Sign out?")) return;
    $("login").disabled = true;
    try {
      if (account) await auth.signOut();
      else await auth.signIn();
    } catch (error) {
      $("syncStatus").textContent = error.code === "auth/popup-blocked"
        ? "Allow pop-ups for this site and try again."
        : `Couldn’t finish signing in or out (${error.code ?? "connection error"}). Try again.`;
    } finally {
      $("login").disabled = false;
    }
  };
  $("importGuest").onclick = () => {
    if (!account || !isEmpty(account.sync.value)) return;
    if (!confirm(`Copy this browser’s guest progress to ${account.user.email}?`)) return;
    study = new Study(guest.snapshot());
    $("options").close();
    update();
  };
  globalThis.addEventListener("online", refresh);
  globalThis.addEventListener("offline", schedule);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  $("reset").onclick = () => {
    if (!confirm(`Clear all progress for ${setName(study.current.set)}?`)) return;
    $("options").close();
    study.restart();
    update();
  };
  $("listen").onclick = () => {
    speak(cards[study.current.card].word, {
      synth: speechSynthesis,
      session: navigator.audioSession,
      Utterance: SpeechSynthesisUtterance,
      onError: e => {
        if (!["interrupted", "canceled"].includes(e.error)) warn("Pronunciation unavailable on this device.");
      },
    });
  };
  $("surface").onclick = $("flip").onclick = () => {
    back = !back;
    render();
    $("surface").focus({ preventScroll: true });
  };
  $("prev").onclick = () => { study.move(-1); update(); };
  $("next").onclick = () => { study.move(1); update(); };
  $("miss").onclick = () => { study.grade("again"); update(); };
  $("got").onclick = () => { study.grade("known"); update(); };
  $("review").onclick = () => { study.review(); update(); };
  $("advance").onclick = () => {
    const next = study.current.set + 1;
    if (next === SETS) return library();
    study.select(next);
    update();
  };
  document.addEventListener("keydown", e => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.repeat || document.querySelector("dialog[open]")) return;
    if (study.current.card === null) return;
    if (e.key === " " && e.target === document.body) {
      e.preventDefault();
      $("surface").click();
    }
    if (e.key === "ArrowLeft") $("prev").click();
    if (e.key === "ArrowRight") $("next").click();
    if (back && e.key === "1") $("miss").click();
    if (back && e.key === "2") $("got").click();
  });
}

try {
  const response = await fetch("./cards.json");
  if (!response.ok) throw new Error(response.statusText);
  cards = await response.json();
  if (cards.length !== SETS * SIZE) throw new Error("Incomplete deck");
  $("notice").hidden = true;
  study = restore();
  render();
  bind();
  $("study").hidden = false;
  enableSync();
} catch (error) {
  console.error(error);
  warn("Couldn’t open the deck. Refresh the page to try again.");
}
