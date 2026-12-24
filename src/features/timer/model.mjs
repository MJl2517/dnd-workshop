export const checkpointInterval = 15_000;
const gapLimit = 22_000;
const isTimedMode = mode => mode === 'prep' || mode === 'play';
const keyFor = ({ campaignId, mode }) => `${campaignId}:${mode}`;

export function createTimer({ entries, persist, clock }) {
  const saved = new Map(entries.map(entry => [keyFor(entry), entry]));
  const dirty = new Set();
  let context = { mode: 'home', campaignId: null };
  let running = null;
  let saveFailed = false;

  function elapsedSince(now) {
    const elapsed = now.monotonic - running.since.monotonic;
    // A missed sleep notification must not turn a delayed checkpoint into play time.
    return elapsed >= 0 && elapsed <= gapLimit && now.wall - running.since.wall <= gapLimit ? elapsed : null;
  }

  function sample() {
    if (!running) return;
    const now = clock();
    const elapsed = elapsedSince(now);
    if (elapsed === null) {
      running = null;
      return;
    }
    if (elapsed > 0) {
      const { campaignId, mode } = running;
      const key = keyFor(running);
      saved.set(key, { campaignId, mode, milliseconds: (saved.get(key)?.milliseconds ?? 0) + elapsed });
      dirty.add(key);
    }
    running.since = now;
  }

  function snapshot() {
    const totals = {};
    for (const { campaignId, mode, milliseconds } of saved.values()) {
      (totals[campaignId] ??= {})[mode] = milliseconds;
    }
    if (running) {
      const { mode, campaignId } = running;
      const elapsed = elapsedSince(clock());
      if (elapsed !== null) {
        const times = totals[campaignId] ??= {};
        times[mode] = (times[mode] ?? 0) + elapsed;
      }
    }
    return { totals, running: running && { mode: running.mode, campaignId: running.campaignId }, saveFailed };
  }

  function flush() {
    if (!dirty.size) return;
    try {
      // Persist absolute totals, so retrying the same checkpoint cannot count it twice.
      persist([...dirty].map(key => saved.get(key)));
      dirty.clear();
      saveFailed = false;
    } catch {
      saveFailed = true;
    }
  }

  function pause(accountElapsed = true) {
    if (accountElapsed) sample();
    running = null;
    flush();
    return snapshot();
  }

  return {
    snapshot, pause,
    forget(campaignId) {
      for(const [key,row] of saved) if(row.campaignId===campaignId) {
        saved.delete(key);
        dirty.delete(key);
      }
    },
    needsCheckpoint: () => Boolean(running || dirty.size),
    checkpoint() {
      sample();
      flush();
      return snapshot();
    },
    setContext(mode, campaignId) {
      if (mode === context.mode && campaignId === context.campaignId) return;
      if (!isTimedMode(mode) || campaignId !== context.campaignId) pause();
      context = { mode, campaignId };
    },
    toggle(mode, campaignId) {
      if (!isTimedMode(mode) || !campaignId || mode !== (running?.mode ?? context.mode) || campaignId !== context.campaignId) {
        throw new Error('Таймер недоступен для этого режима или кампании');
      }
      if (running) return pause();
      running = { mode, campaignId, since: clock() };
      return snapshot();
    }
  };
}
