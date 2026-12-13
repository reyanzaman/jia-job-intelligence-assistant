import type { ReactNode } from "react";

export function StageHead({ eyebrow, title, lead, art }: { eyebrow: string; title: ReactNode; lead?: ReactNode; art?: ReactNode }) {
  return (
    <header className="stage-head">
      <div className="stack" style={{ gap: 8 }}>
        <span className="eyebrow">{eyebrow}</span>
        <h1 className="display">{title}</h1>
        {/* Kept to two lines by CSS; write leads as one short sentence. */}
        {lead && <p className="lead" style={{ marginTop: 4 }}>{lead}</p>}
      </div>
      {art && <div className="art" aria-hidden>{art}</div>}
    </header>
  );
}
