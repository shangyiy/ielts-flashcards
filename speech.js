export function speak(word, { synth, session, Utterance, onError }) {
  // Playback is the media session. The default session can stay silent on an iPhone.
  try {
    if (session) session.type = "playback";
  } catch {
    // A browser that rejects the session change can still speak.
  }
  const utterance = new Utterance(word);
  utterance.lang = "en-GB";
  utterance.rate = .9;
  if (onError) utterance.onerror = onError;
  synth.cancel();
  synth.speak(utterance);
}
