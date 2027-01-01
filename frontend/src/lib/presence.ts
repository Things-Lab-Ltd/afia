// Whether someone is really using this page. A hidden tab, or one nobody has touched for a while,
// is "asleep": it drops its live connection and stops its regular checks, because each of those
// keeps our server running (or starts it again) for nobody.

const HIDDEN_GRACE_MS = 60_000; // a quick look at another tab or app doesn't count as leaving
const IDLE_MS = 10 * 60_000;

const listeners = new Set<(awake: boolean) => void>();
let awake = true;
let started = false;
let lastTouch = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const isVisible = () => document.visibilityState === "visible";

function set(next: boolean) {
  if (awake === next) return;
  awake = next;
  for (const l of [...listeners]) l(next);
}

// Goes to sleep when the time is up, or looks again later if the page was used meanwhile.
function plan() {
  clearTimeout(timer);
  const left = isVisible() ? lastTouch + IDLE_MS - Date.now() : HIDDEN_GRACE_MS;
  timer = setTimeout(() => {
    if (isVisible() && Date.now() - lastTouch < IDLE_MS) plan();
    else set(false);
  }, Math.max(left, 0));
}

function touch() {
  lastTouch = Date.now();
  if (awake || !isVisible()) return;
  set(true);
  plan();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  lastTouch = Date.now();
  // Barcode scanners type like a keyboard, so a busy till counts as in use.
  for (const type of ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"]) {
    window.addEventListener(type, touch, { passive: true, capture: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (isVisible()) {
      lastTouch = Date.now();
      set(true);
    }
    plan();
  });
  plan();
}

export function isAwake() {
  start();
  return awake;
}

/** Calls listener each time the page falls asleep (false) or is used again (true). */
export function onPresence(listener: (awake: boolean) => void) {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
