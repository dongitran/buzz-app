/** Keeps the screen of a phone from going dark, which would end the sound of a
 * call. The browser drops the lock whenever the page is hidden, so it is asked
 * for again when the page comes back. Returns how to let go. */
export function keepAwake(): () => void {
  const locks = navigator.wakeLock;
  if (!locks) return () => {};
  let held: WakeLockSentinel | undefined;
  let done = false;
  const take = () => {
    if (done || document.visibilityState !== "visible") return;
    locks.request("screen").then(
      (lock) => {
        if (done) return void lock.release();
        held = lock;
      },
      // A low battery can refuse it; the call goes on all the same.
      () => {},
    );
  };
  take();
  document.addEventListener("visibilitychange", take);
  return () => {
    done = true;
    document.removeEventListener("visibilitychange", take);
    void held?.release();
  };
}
