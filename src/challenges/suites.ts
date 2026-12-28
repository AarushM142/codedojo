// Imported by the runner only, so the check code is not part of the page bundle's own modules.
import * as saved from "./saved/tests";
import * as cart from "./cart/tests";
import * as notes from "./notes/tests";
import type { ProbeDef, TestDef } from "../runner/harness";

export const suites: Record<string, { tests: TestDef[]; probes: ProbeDef[] }> = { saved, cart, notes };
