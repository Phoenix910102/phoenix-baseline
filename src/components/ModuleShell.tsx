import type { ReactNode } from "react";
import { protocols } from "../protocols";
import type { ModuleId } from "../types";

export function ModuleShell({ moduleId, progress, children, onExit }: { moduleId: ModuleId; progress: string; children: ReactNode; onExit: () => void }) {
  const protocol = protocols[moduleId];
  return (
    <main className="assessment-stage">
      <header className="assessment-topbar">
        <button className="text-button" type="button" onClick={onExit}>儲存並離開</button>
        <div className="assessment-title">
          <span>{protocol.shortName}</span>
          <strong>{protocol.name}</strong>
        </div>
        <span className="progress-label" aria-live="polite">{progress}</span>
      </header>
      <section className="assessment-panel">{children}</section>
    </main>
  );
}

export function Instruction({ eyebrow, title, body, children, onStart }: { eyebrow: string; title: string; body: string; children?: ReactNode; onStart: () => void }) {
  return (
    <div className="instruction-card">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{body}</p>
      {children}
      <button className="primary-button" type="button" onClick={onStart}>開始這一組</button>
    </div>
  );
}
