// Buzz: a vibration nudge you can send to someone you are already chatting with.
// The pattern is sent encrypted like any message. Only the pattern NAME travels; the
// receiving device decides what to do with it, so a modified client cannot make a phone
// vibrate longer than the patterns below.
//
// The Vibration API exists on Android browsers. iPhones cannot vibrate from a web page, so
// there the buzz shows up as a screen shake and an alert instead.

export const BUZZ = {
  tap:   { label: "Tap",       hint: "One short pulse.",                           ms: [140] },
  knock: { label: "Knock",     hint: "Knock, knock, pause, knock.",                ms: [110, 90, 110, 280, 110] },
  beat:  { label: "Heartbeat", hint: "Thump-thump, three times.",                  ms: [90, 80, 90, 520, 90, 80, 90, 520, 90, 80, 90] },
  // Browsers cap a single pulse at 10 s, so 20 s is two pulses with a blink between.
  long:  { label: "Long buzz", hint: "About 20 seconds. They can tap to stop it.", ms: [9900, 100, 9900] },
};
export const BUZZ_IDS = Object.keys(BUZZ);
export const isBuzz = (id) => typeof id === "string" && Object.hasOwn(BUZZ, id);
export const buzzMs = (id) => (isBuzz(id) ? BUZZ[id].ms.reduce((a, b) => a + b, 0) : 0);
export const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

export function vibrate(id) {
  if (!isBuzz(id) || !canVibrate()) return false;
  try { return navigator.vibrate(BUZZ[id].ms) === true; } catch { return false; }
}
export function stopVibrate() {
  try { if (canVibrate()) navigator.vibrate(0); } catch { /* ignore */ }
}
