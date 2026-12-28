import { Refusal, type Executor } from "../contract";

/** Stub until Python is built (F6). Until then no Python runs in the browser. */
export const execute: Executor = () => {
  throw new Refusal("language_off", "Python is not ready yet.");
};
