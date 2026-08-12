import { describe, expect, it } from "vitest";
import { protocols } from "../../src/protocols";
import { AssessmentSessionSchema, ProtocolDefinitionSchema } from "../../src/types";
import { focusLossFlag, interruptionFlag, microphoneDeniedFlag } from "../../src/lib/quality";
import { syntheticSession } from "../fixtures";

describe("public contracts and quality flags", () => {
  it("validates every versioned protocol and a synthetic session", () => {
    Object.values(protocols).forEach((protocol) => expect(ProtocolDefinitionSchema.parse(protocol).version).toBe("0.1.0"));
    expect(AssessmentSessionSchema.parse(syntheticSession()).manifest.sessionId).toBe("synthetic-session-001");
  });

  it("creates explicit flags for focus loss, interruption, and microphone denial", () => {
    expect(focusLossFlag("simple-reaction").code).toBe("focus-lost");
    expect(interruptionFlag("visual-memory").code).toBe("module-interrupted");
    expect(microphoneDeniedFlag()).toMatchObject({ code: "microphone-denied", moduleId: "spoken-expression" });
  });
});
