import type { ModuleId } from "../types";

export type SessionGuard = {
  sessionId: string;
  generation: number;
  moduleId?: ModuleId;
  runId?: string;
};

export const sessionGuardMatches = (
  guard: SessionGuard,
  current: {
    sessionId: string | null;
    generation: number;
    moduleId: ModuleId | null;
    runId: string | null;
  },
) =>
  current.sessionId === guard.sessionId &&
  current.generation === guard.generation &&
  (!guard.moduleId || current.moduleId === guard.moduleId) &&
  (!guard.runId || current.runId === guard.runId);
