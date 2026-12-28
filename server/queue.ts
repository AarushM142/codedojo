import { Busy } from "./deps";

export type Who = "student" | "instructor";

export interface QueueOptions {
  /** Jobs that run at once. */
  slots: number;
  /** Jobs that may wait. One more is refused with Busy. */
  maxWaiting?: number;
}

interface Waiting { who: Who; start: () => void }

/**
 * First come, first served, in this process's memory. Instructors take at most one of the places when there are two or
 * more, so "Try it" cannot stop a class.
 */
export function createQueue(options: QueueOptions) {
  const { slots, maxWaiting = 60 } = options;
  const instructorLimit = Math.max(1, slots - 1);
  const waiting: Waiting[] = [];
  let running = 0;
  let runningInstructors = 0;

  function pump() {
    while (running < slots) {
      const next = waiting.findIndex((w) => w.who === "student" || runningInstructors < instructorLimit);
      if (next < 0) return;
      const [job] = waiting.splice(next, 1);
      job.start();
    }
  }

  return {
    run<T>(work: () => Promise<T>, who: Who): Promise<T> {
      if (waiting.length >= maxWaiting) return Promise.reject(new Busy());
      return new Promise<T>((resolve, reject) => {
        waiting.push({
          who,
          start: () => {
            running++;
            if (who === "instructor") runningInstructors++;
            // A job that throws before its first await still gives its place back.
            Promise.resolve()
              .then(work)
              .then(resolve, reject)
              .finally(() => {
                running--;
                if (who === "instructor") runningInstructors--;
                pump();
              });
          },
        });
        pump();
      });
    },
  };
}
