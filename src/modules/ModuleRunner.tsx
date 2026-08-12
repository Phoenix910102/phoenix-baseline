import type { ModuleId, ModuleResult, QualityFlag } from "../types";
import { ChoiceInhibition } from "./ChoiceInhibition";
import { SimpleReaction } from "./SimpleReaction";
import { SpokenExpression } from "./SpokenExpression";
import { TypingFormation } from "./TypingFormation";
import { VisualMemory } from "./VisualMemory";

export function ModuleRunner({ moduleId, sessionId, onComplete, onExit, onQualityFlag }: { moduleId: ModuleId; sessionId: string; onComplete: (result: ModuleResult) => void; onExit: () => void; onQualityFlag: (flag: QualityFlag) => void }) {
  const props = { sessionId, onComplete, onExit };
  if (moduleId === "simple-reaction") return <SimpleReaction {...props} />;
  if (moduleId === "choice-inhibition") return <ChoiceInhibition {...props} />;
  if (moduleId === "visual-memory") return <VisualMemory {...props} />;
  if (moduleId === "typing-formation") return <TypingFormation {...props} />;
  return <SpokenExpression {...props} onQualityFlag={onQualityFlag} />;
}
