import { describe, expect, it } from "vitest";
import { Busy } from "../../server/deps";
import { createQueue } from "../../server/queue";

/** A job that waits until the test lets it finish. */
function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { wait, open };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the run queue", () => {
  it("runs at most `slots` jobs at once and starts waiting jobs first come, first served", async () => {
    const queue = createQueue({ slots: 2 });
    const order: string[] = [];
    const gates = [gate(), gate(), gate()];
    const jobs = ["a", "b", "c"].map((name, i) =>
      queue.run(async () => { order.push(`start ${name}`); await gates[i].wait; order.push(`end ${name}`); }, "student"));
    await tick();
    expect(order).toEqual(["start a", "start b"]);
    gates[0].open();
    await tick();
    expect(order).toEqual(["start a", "start b", "end a", "start c"]);
    gates[1].open();
    gates[2].open();
    await Promise.all(jobs);
  });

  it("lets an instructor take only one of the two places, so a student can always start", async () => {
    const queue = createQueue({ slots: 2 });
    const started: string[] = [];
    const held = gate();
    const first = queue.run(async () => { started.push("instructor 1"); await held.wait; }, "instructor");
    const second = queue.run(async () => { started.push("instructor 2"); }, "instructor");
    const student = queue.run(async () => { started.push("student"); }, "student");
    await tick();
    expect(started).toEqual(["instructor 1", "student"]);
    held.open();
    await Promise.all([first, second, student]);
    expect(started).toEqual(["instructor 1", "student", "instructor 2"]);
  });

  it("refuses with Busy when 60 jobs are already waiting, and recovers once they finish", async () => {
    const queue = createQueue({ slots: 1, maxWaiting: 60 });
    const held = gate();
    const running = queue.run(() => held.wait, "student");
    const waiting = Array.from({ length: 60 }, () => queue.run(async () => {}, "student"));
    await expect(queue.run(async () => {}, "student")).rejects.toBeInstanceOf(Busy);
    held.open();
    await Promise.all([running, ...waiting]);
    await expect(queue.run(async () => "free again", "student")).resolves.toBe("free again");
  });

  it("frees the place when a job throws, and passes the error on", async () => {
    const queue = createQueue({ slots: 1 });
    await expect(queue.run(async () => { throw new Error("boom"); }, "student")).rejects.toThrow("boom");
    await expect(queue.run(async () => "next", "student")).resolves.toBe("next");
  });
});
