import { describe, expect, it } from "vitest";
import {
  sessionGuardMatches,
  type SessionGuard,
} from "../../src/lib/session-guard";

const guard: SessionGuard = {
  sessionId: "session-a",
  generation: 2,
  moduleId: "simple-reaction",
  runId: "run-a",
};

describe("App async session guard", () => {
  it("accepts only the current session, generation, module and run", () => {
    expect(
      sessionGuardMatches(guard, {
        sessionId: "session-a",
        generation: 2,
        moduleId: "simple-reaction",
        runId: "run-a",
      }),
    ).toBe(true);
    expect(
      sessionGuardMatches(guard, {
        sessionId: null,
        generation: 3,
        moduleId: null,
        runId: null,
      }),
    ).toBe(false);
    expect(
      sessionGuardMatches(guard, {
        sessionId: "session-b",
        generation: 3,
        moduleId: "simple-reaction",
        runId: "run-a",
      }),
    ).toBe(false);
    expect(
      sessionGuardMatches(guard, {
        sessionId: "session-a",
        generation: 2,
        moduleId: "simple-reaction",
        runId: "run-b",
      }),
    ).toBe(false);
  });
});
