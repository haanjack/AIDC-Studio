/**
 * Builds asked for, one a task, in the order asked.
 *
 * A rack model takes from 40 ms to half a second to build, and nothing else runs while it is built. Built where React renders
 * — as they were — the first models of the 3D view held the page for all of them at once: measured on a desktop, 1.3–1.8 s
 * at the first opening of a view and 1.5–2.5 s at the first switch to the presentation preset. One a task, the page gets a
 * turn between each: what the user does in between is done then.
 */
type Job = () => void;
const nothing = (): void => {};
let queue: Job[] = [];
let scheduled = false;

function runOne(): void {
  scheduled = false;
  const job = queue.shift();
  if (!job) return;
  try {
    job();
  } finally {
    // Whatever came of that one, the page gets its turn before the next is started.
    if (queue.length) schedule();
  }
}

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(runOne, 0);
}

/** Asks for `job` to be run in a task of its own, after the ones asked for before it. Returns what takes the request back. */
export function buildLater(job: Job): () => void {
  queue.push(job);
  schedule();
  return () => {
    const at = queue.indexOf(job);
    if (at >= 0) queue[at] = nothing;
  };
}

/** How many builds are asked for and not run. */
export function pendingBuilds(): number {
  return queue.length;
}
