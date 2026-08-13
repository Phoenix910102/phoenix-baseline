export type TextSelection = [number | null, number | null];

export type TextDelta = {
  valueBefore: string;
  valueAfter: string;
  deletedText: string;
  insertedText: string;
  selectionBefore: TextSelection;
  selectionAfter: TextSelection;
};

export type TextCommitState = {
  observedValue: string;
  committedValue: string;
  composing: boolean;
};

export type ObservedTextInput = {
  state: TextCommitState;
  rawDelta: TextDelta | null;
  committedDelta: TextDelta | null;
};

export type TypingCounters = {
  firstCommittedInputMs: number | null;
  inputMutationCount: number;
  insertedCharacterCount: number;
  deletedCharacterCount: number;
};

const unchanged = (delta: TextDelta) =>
  delta.valueBefore === delta.valueAfter;

/**
 * Return the smallest contiguous replacement that transforms `before` into
 * `after`. DOM selections use UTF-16 offsets, so the diff uses the same index
 * space while character totals are counted separately as Unicode code points.
 */
export const computeTextDelta = (
  before: string,
  after: string,
  selectionBefore: TextSelection = [null, null],
  selectionAfter: TextSelection = [null, null],
): TextDelta => {
  let prefix = 0;
  const sharedLength = Math.min(before.length, after.length);
  while (prefix < sharedLength && before[prefix] === after[prefix]) prefix += 1;

  let beforeSuffix = before.length;
  let afterSuffix = after.length;
  while (
    beforeSuffix > prefix &&
    afterSuffix > prefix &&
    before[beforeSuffix - 1] === after[afterSuffix - 1]
  ) {
    beforeSuffix -= 1;
    afterSuffix -= 1;
  }

  return {
    valueBefore: before,
    valueAfter: after,
    deletedText: before.slice(prefix, beforeSuffix),
    insertedText: after.slice(prefix, afterSuffix),
    selectionBefore,
    selectionAfter,
  };
};

export const characterCount = (value: string) => Array.from(value).length;

export const createTextCommitState = (value = ""): TextCommitState => ({
  observedValue: value,
  committedValue: value,
  composing: false,
});

export const beginComposition = (state: TextCommitState): TextCommitState => ({
  ...state,
  composing: true,
});

/**
 * Capture every browser input mutation, but only expose a committed delta when
 * the input is outside an IME composition. Interim composition strings can
 * therefore be logged without being counted as multiple entered characters.
 */
export const observeTextInput = (
  state: TextCommitState,
  valueAfter: string,
  options: {
    isComposing: boolean;
    selectionBefore?: TextSelection;
    selectionAfter?: TextSelection;
  },
): ObservedTextInput => {
  const rawDelta = computeTextDelta(
    state.observedValue,
    valueAfter,
    options.selectionBefore,
    options.selectionAfter,
  );
  const composing = state.composing || options.isComposing;
  const committedDelta = composing
    ? null
    : computeTextDelta(
        state.committedValue,
        valueAfter,
        options.selectionBefore,
        options.selectionAfter,
      );

  return {
    state: {
      observedValue: valueAfter,
      committedValue:
        committedDelta && !unchanged(committedDelta)
          ? valueAfter
          : state.committedValue,
      composing,
    },
    rawDelta: unchanged(rawDelta) ? null : rawDelta,
    committedDelta:
      committedDelta && !unchanged(committedDelta) ? committedDelta : null,
  };
};

/** Commit the net IME result exactly once. A duplicate post-composition input
 * with the same value subsequently produces no committed delta. */
export const endComposition = (
  state: TextCommitState,
  valueAfter: string,
  selectionAfter: TextSelection = [null, null],
): ObservedTextInput => {
  const rawDelta = computeTextDelta(
    state.observedValue,
    valueAfter,
    [null, null],
    selectionAfter,
  );
  const committedDelta = computeTextDelta(
    state.committedValue,
    valueAfter,
    [null, null],
    selectionAfter,
  );
  return {
    state: {
      observedValue: valueAfter,
      committedValue: valueAfter,
      composing: false,
    },
    rawDelta: unchanged(rawDelta) ? null : rawDelta,
    committedDelta: unchanged(committedDelta) ? null : committedDelta,
  };
};

export const emptyTypingCounters = (): TypingCounters => ({
  firstCommittedInputMs: null,
  inputMutationCount: 0,
  insertedCharacterCount: 0,
  deletedCharacterCount: 0,
});

export const applyCommittedDelta = (
  counters: TypingCounters,
  delta: TextDelta | null,
  elapsedMs: number,
): TypingCounters => {
  if (!delta) return counters;
  return {
    firstCommittedInputMs:
      counters.firstCommittedInputMs ?? Math.max(0, elapsedMs),
    inputMutationCount: counters.inputMutationCount + 1,
    insertedCharacterCount:
      counters.insertedCharacterCount + characterCount(delta.insertedText),
    deletedCharacterCount:
      counters.deletedCharacterCount + characterCount(delta.deletedText),
  };
};

export const interKeyInterval = (
  previousMonotonicMs: number | null,
  currentMonotonicMs: number,
) =>
  previousMonotonicMs === null
    ? null
    : Math.max(0, currentMonotonicMs - previousMonotonicMs);

export const charactersPerMinute = (characters: number, durationMs: number) =>
  durationMs > 0 ? (characters * 60_000) / durationMs : 0;
