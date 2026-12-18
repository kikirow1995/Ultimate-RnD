// STUB — to be replaced by the research-UX agent (D). Keep the export names and props.
import type { Effort } from '@/types';

/**
 * Model picker: featured models (with badge, blurb, price per MTok) plus any extra models
 * the key can use (settings.liveModels). Shows availability when live data exists.
 */
export function ModelSelect({
  value,
  onChange,
  label,
  help,
  className,
}: {
  value: string;
  onChange: (modelId: string) => void;
  label?: string;
  help?: string;
  className?: string;
}) {
  void label;
  void help;
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value={value}>{value}</option>
    </select>
  );
}

/** Effort levels supported by `modelId` (segmented control with descriptions). */
export function EffortPicker({
  value,
  onChange,
  modelId,
  className,
}: {
  value: Effort;
  onChange: (effort: Effort) => void;
  modelId: string;
  className?: string;
}) {
  void modelId;
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value as Effort)}>
      {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((e) => (
        <option key={e} value={e}>
          {e}
        </option>
      ))}
    </select>
  );
}
