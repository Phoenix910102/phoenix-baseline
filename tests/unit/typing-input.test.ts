import { describe, expect, it } from "vitest";
import {
  applyCommittedDelta,
  beginComposition,
  charactersPerMinute,
  computeTextDelta,
  createTextCommitState,
  emptyTypingCounters,
  endComposition,
  interKeyInterval,
  observeTextInput,
} from "../../src/lib/text-input";

describe("typing input measurement helpers", () => {
  it("describes insertions, deletions, and replacements as text deltas", () => {
    expect(computeTextDelta("我喜歡", "我很喜歡")).toMatchObject({
      insertedText: "很",
      deletedText: "",
    });
    expect(computeTextDelta("今天下雨", "今天晴天")).toMatchObject({
      insertedText: "晴天",
      deletedText: "下雨",
    });
  });

  it("logs IME interim values but commits the final text exactly once", () => {
    let state = beginComposition(createTextCommitState(""));
    const interim = observeTextInput(state, "ㄋ", { isComposing: true });
    state = interim.state;
    expect(interim.rawDelta?.insertedText).toBe("ㄋ");
    expect(interim.committedDelta).toBeNull();

    const secondInterim = observeTextInput(state, "你", { isComposing: true });
    state = secondInterim.state;
    expect(secondInterim.committedDelta).toBeNull();

    const committed = endComposition(state, "你");
    state = committed.state;
    expect(committed.committedDelta?.insertedText).toBe("你");

    const duplicateInput = observeTextInput(state, "你", {
      isComposing: false,
    });
    expect(duplicateInput.committedDelta).toBeNull();
  });

  it("counts only committed text mutations and starts timing on the first one", () => {
    const insertion = computeTextDelta("", "你");
    const deletion = computeTextDelta("你好", "你");
    const afterInsert = applyCommittedDelta(
      emptyTypingCounters(),
      insertion,
      812.4,
    );
    const afterDelete = applyCommittedDelta(afterInsert, deletion, 1200);
    expect(afterDelete).toEqual({
      firstCommittedInputMs: 812.4,
      inputMutationCount: 2,
      insertedCharacterCount: 1,
      deletedCharacterCount: 1,
    });
  });

  it("preserves every inter-key interval and computes an elapsed-time rate", () => {
    expect(interKeyInterval(null, 100)).toBeNull();
    expect(interKeyInterval(100, 245.5)).toBe(145.5);
    expect(charactersPerMinute(30, 30_000)).toBe(60);
  });
});
