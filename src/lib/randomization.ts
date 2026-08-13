import {
  ITEM_BANK_VERSION,
  RANDOMIZATION_VERSION,
  type ModuleId,
  type ProtocolAssignment,
} from "../types";

export const hashSeed = (value: string) => {
  let hash = 1779033703 ^ value.length;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  return () => {
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    return (hash ^= hash >>> 16) >>> 0;
  };
};

export const createSeededRandom = (seed: string) => {
  let state = hashSeed(seed)();
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

export const deriveSeed = (rootSeed: string, stream: string) =>
  `${rootSeed}:${stream}:${hashSeed(`${rootSeed}:${stream}`)().toString(16)}`;

export const randomSeed = () => {
  const values = new Uint32Array(4);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => value.toString(16).padStart(8, "0")).join(
    "",
  );
};

export const seededShuffle = <T>(items: readonly T[], seed: string) => {
  const random = createSeededRandom(seed);
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
};

export const foreperiodFor = (
  seed: string,
  plannedTrialId: string,
  attemptNumber: number,
  minimumMs: number,
  maximumMs: number,
) => {
  const random = createSeededRandom(
    deriveSeed(seed, `foreperiod:${plannedTrialId}:${attemptNumber}`),
  );
  return Math.round(minimumMs + random() * (maximumMs - minimumMs));
};

export type ChoiceStimulus = "left" | "right" | "nogo";

const permittedNext = (sequence: ChoiceStimulus[], candidate: ChoiceStimulus) => {
  const previous = sequence.at(-1);
  if (candidate === "nogo" && previous === "nogo") return false;
  if (candidate !== "nogo" && sequence.slice(-3).every((item) => item === candidate))
    return false;
  return true;
};

export const generateChoiceOrder = (seed: string): ChoiceStimulus[] => {
  const target: Record<ChoiceStimulus, number> = {
    left: 18,
    right: 18,
    nogo: 12,
  };
  const sequence: ChoiceStimulus[] = [];
  const solve = (): boolean => {
    if (sequence.length === 48) return true;
    const candidates = seededShuffle<ChoiceStimulus>(
      ["left", "right", "nogo"],
      deriveSeed(seed, `position:${sequence.length}:${sequence.join("-")}`),
    ).filter((candidate) => target[candidate] > 0 && permittedNext(sequence, candidate));
    for (const candidate of candidates) {
      sequence.push(candidate);
      target[candidate] -= 1;
      if (solve()) return true;
      target[candidate] += 1;
      sequence.pop();
    }
    return false;
  };
  if (!solve()) throw new Error("Unable to create a constrained choice form.");
  return sequence;
};

export const validateChoiceOrder = (sequence: ChoiceStimulus[]) => {
  const counts = {
    left: sequence.filter((item) => item === "left").length,
    right: sequence.filter((item) => item === "right").length,
    nogo: sequence.filter((item) => item === "nogo").length,
  };
  let directionRun = 1;
  let maximumDirectionRun = 1;
  let adjacentNoGo = false;
  for (let index = 1; index < sequence.length; index += 1) {
    if (sequence[index] === "nogo" && sequence[index - 1] === "nogo")
      adjacentNoGo = true;
    if (
      sequence[index] !== "nogo" &&
      sequence[index] === sequence[index - 1]
    ) {
      directionRun += 1;
      maximumDirectionRun = Math.max(maximumDirectionRun, directionRun);
    } else directionRun = 1;
  }
  return {
    valid:
      sequence.length === 48 &&
      counts.left === 18 &&
      counts.right === 18 &&
      counts.nogo === 12 &&
      !adjacentNoGo &&
      maximumDirectionRun <= 3,
    counts,
    adjacentNoGo,
    maximumDirectionRun,
  };
};

export const digitSequence = (seed: string, length: number) => {
  const random = createSeededRandom(seed);
  const digits: number[] = [];
  while (digits.length < length) {
    const candidate = Math.floor(random() * 9) + 1;
    const adjacentRepeat = digits.at(-1) === candidate;
    const lastTwo = digits.slice(-2);
    const createsRun =
      lastTwo.length === 2 &&
      lastTwo[1] - lastTwo[0] === candidate - lastTwo[1] &&
      Math.abs(candidate - lastTwo[1]) === 1;
    if (!adjacentRepeat && !createsRun) digits.push(candidate);
  }
  return digits;
};

export const makeAssignments = (
  modules: ModuleId[],
  rootSeed: string,
): Partial<Record<ModuleId, ProtocolAssignment>> =>
  Object.fromEntries(
    modules.map((moduleId) => {
      const rngSeed = deriveSeed(rootSeed, moduleId);
      const conditionOrder =
        moduleId === "choice-inhibition"
          ? generateChoiceOrder(rngSeed)
          : moduleId === "visual-memory"
            ? seededShuffle(["forward", "backward"], rngSeed)
            : moduleId === "spoken-expression"
              ? seededShuffle(
                  ["reading", "familiar", "unfamiliar", "unfair"],
                  rngSeed,
                )
              : moduleId === "typing-formation"
                ? ["copy-baseline", ...seededShuffle(["self-process", "unfair-interviewer"], rngSeed)]
                : [];
      return [
        moduleId,
        {
          moduleId,
          formId: `${moduleId}-form-a`,
          rngSeed,
          itemBankVersion: ITEM_BANK_VERSION,
          randomizationAlgorithmVersion: RANDOMIZATION_VERSION,
          conditionOrder,
          reproducible: true,
        },
      ];
    }),
  );
