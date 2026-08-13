import type { ModuleId } from "../types";
import { ChoiceInhibition } from "./ChoiceInhibition";
import { SimpleReaction } from "./SimpleReaction";
import { SpokenExpression } from "./SpokenExpression";
import { TypingFormation } from "./TypingFormation";
import { VisualMemory } from "./VisualMemory";
import type { ModuleExecutionProps } from "./shared";

type ModuleRunnerProps = ModuleExecutionProps & { moduleId: ModuleId };

export function ModuleRunner({ moduleId, ...props }: ModuleRunnerProps) {
  if (moduleId === "simple-reaction") return <SimpleReaction {...props} />;
  if (moduleId === "choice-inhibition") return <ChoiceInhibition {...props} />;
  if (moduleId === "visual-memory") return <VisualMemory {...props} />;
  if (moduleId === "typing-formation") return <TypingFormation {...props} />;
  return <SpokenExpression {...props} />;
}
