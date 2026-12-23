/**
 * The run's wall-clock ceiling, minus the time it spent waiting for a person.
 *
 * `FILMWRIGHT_TIMEOUT_MINUTES` exists to stop a run that is stuck or looping.
 * A plain `setTimeout` also counted the minutes somebody spent reading a
 * script at a review gate: one measured run was killed at 90 minutes having
 * worked for 58 of them. So the clock stops while a question is open.
 */
export type RunClock = {
  /** Stop counting. Nested pauses are counted, so overlapping waits are safe. */
  pause(): void;
  /** Resume counting once every pause has been matched. */
  resume(): void;
  /** Stop for good; `onExpire` will not fire after this. */
  clear(): void;
  /** Working time left, in milliseconds. */
  remaining(): number;
};

export function createRunClock(limitMs: number, onExpire: () => void): RunClock {
  let left = limitMs;
  let startedAt = Date.now();
  let pauses = 0;
  let over = false;
  let timer: NodeJS.Timeout | undefined;

  const start = () => {
    startedAt = Date.now();
    timer = setTimeout(() => {
      over = true;
      left = 0;
      onExpire();
    }, left);
  };
  const halt = () => {
    clearTimeout(timer);
    left = Math.max(0, left - (Date.now() - startedAt));
  };

  start();
  return {
    pause() {
      if (over) return;
      if (pauses++ === 0) halt();
    },
    resume() {
      if (over || pauses === 0) return;
      if (--pauses === 0) start();
    },
    clear() {
      over = true;
      clearTimeout(timer);
    },
    remaining: () =>
      over || pauses ? left : Math.max(0, left - (Date.now() - startedAt)),
  };
}
