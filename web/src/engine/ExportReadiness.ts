// Track asynchronous resources that can replace an already visible fallback.
// Missing optional game assets settle normally and retain their existing fallback.
let pending = 0;
export function beginRenderAsset(): () => void {
  pending++;
  let done = false;
  return () => {
    if (!done) pending--;
    done = true;
  };
}

export function trackRenderAsset<T>(promise: Promise<T>): Promise<T> {
  const finish = beginRenderAsset();
  return promise.finally(finish);
}

export interface CapturePreparation {
  camera: () => string | null;
  warmFrame: () => void;
  audio?: Promise<void>;
  report: (message: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Wait for the exact flight and its scene. A warm frame can request another
 * texture when a previously pending model has become available. */
export async function waitForCapture(prep: CapturePreparation): Promise<void> {
  const started = performance.now();
  let audioPending = !!prep.audio;
  let audioFailure: Error | undefined;
  prep.audio?.then(() => { audioPending = false; }, () => {
    audioFailure = new Error('Audio preparation failed. Retry or disable audio.');
  });
  let previous = '', warmed = false;
  for (;;) {
    prep.signal?.throwIfAborted();
    if (audioFailure) throw audioFailure;
    const camera = prep.camera();
    const status = camera ?? (pending ? 'Loading textures and models (' + pending + ' remaining)…'
      : audioPending ? 'Preparing audio…' : 'Preparing first frame…');
    if (status !== previous) prep.report(status);
    previous = status;
    if (performance.now() - started > (prep.timeoutMs ?? 90000)) {
      throw new Error('Timed out while preparing the recording. ' + status + ' Retry after loading finishes.');
    }
    if (!camera && !audioPending && !pending) {
      if (warmed) return;
      prep.warmFrame();
      warmed = !pending;
    } else {
      warmed = false;
    }
    await new Promise(resolve => setTimeout(resolve, 40));
  }
}
