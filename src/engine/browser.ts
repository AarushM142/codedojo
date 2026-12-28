// The executor for the practice pages: every request runs in its own hidden sandboxed frame, which is thrown away afterwards.
import { runJob } from "../sandbox";
import type { Executor, ExecRequest } from "./contract";

export const browserExecutor = (async (request: ExecRequest) => runJob({ type: "engine", request })) as Executor;
