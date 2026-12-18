import type { ReactNode } from 'react';
import { Info, Lightbulb, MessageSquareWarning, OctagonAlert, Sparkles, TriangleAlert, type LucideIcon } from 'lucide-react';

const CALLOUTS: Record<string, { label: string; icon: LucideIcon }> = {
  note: { label: 'Note', icon: Info },
  tip: { label: 'Tip', icon: Lightbulb },
  insight: { label: 'Key insight', icon: Sparkles },
  important: { label: 'Important', icon: MessageSquareWarning },
  warning: { label: 'Warning', icon: TriangleAlert },
  caution: { label: 'Caution', icon: OctagonAlert },
};

/** A GitHub-style alert card: tinted surface, icon and label, optional title. */
export function Callout({ type, title, children }: { type: string; title?: string; children: ReactNode }) {
  const meta = CALLOUTS[type] ?? CALLOUTS.note;
  const Icon = meta.icon;
  return (
    <div role="note" aria-label={title ? `${meta.label}: ${title}` : meta.label} className="md-callout" data-callout={type in CALLOUTS ? type : 'note'}>
      <div className="md-callout-head">
        <span className="md-callout-icon" aria-hidden>
          <Icon size={15} strokeWidth={2.2} />
        </span>
        <span>{meta.label}</span>
      </div>
      {title && <p className="md-callout-title">{title}</p>}
      <div className="md-callout-body">{children}</div>
    </div>
  );
}
