import assert from "node:assert/strict";
import { test } from "node:test";
import { speak } from "./speech.js";

const BRITISH = "en-GB";
const RATE = 0.9;

function speaker() {
  const events = [];
  const synth = {
    cancel() { events.push("cancel"); },
    speak(utterance) { events.push(utterance); },
  };
  class Utterance {
    constructor(text) { this.text = text; }
  }
  return { events, synth, Utterance };
}

function spoken(events) {
  return events.find(event => event && typeof event === "object");
}

test("a present audio session becomes playback before the word is spoken", () => {
  const { events, synth, Utterance } = speaker();
  const session = {
    current: "auto",
    set type(value) {
      this.current = value;
      events.push("playback");
    },
    get type() { return this.current; },
  };
  speak("find", { synth, session, Utterance });
  const utterance = spoken(events);
  assert.equal(session.type, "playback");
  assert.equal(utterance.text, "find");
  assert.equal(utterance.lang, BRITISH);
  assert.equal(utterance.rate, RATE);
  assert.deepEqual(events.slice(0, 2), ["playback", "cancel"]);
  assert.equal(events[2], utterance);
});

test("the word is still spoken when the browser has no audio session", () => {
  const { events, synth, Utterance } = speaker();
  speak("time", { synth, session: undefined, Utterance });
  const utterance = spoken(events);
  assert.equal(utterance.text, "time");
  assert.equal(utterance.lang, BRITISH);
  assert.deepEqual(events, ["cancel", utterance]);
});

test("the word is still spoken when setting the audio session fails", () => {
  const { events, synth, Utterance } = speaker();
  const session = {
    set type(_) { throw new Error("session locked"); },
  };
  speak("first", { synth, session, Utterance });
  const utterance = spoken(events);
  assert.equal(utterance.text, "first");
  assert.deepEqual(events, ["cancel", utterance]);
});
