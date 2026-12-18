import type { LegendEntry } from './option';

/**
 * HTML legend above the chart: wraps naturally, reads well on phones, and each entry
 * toggles its series (at least one always stays visible) and highlights it on hover.
 */
export function ChartLegend({
  entries,
  hidden,
  onToggle,
  onHover,
}: {
  entries: LegendEntry[];
  hidden: ReadonlySet<string>;
  onToggle: (name: string) => void;
  onHover?: (name: string | null) => void;
}) {
  if (entries.length < 2) return null;
  return (
    <ul className="chart-legend" aria-label="Legend: select an entry to show or hide it">
      {entries.map((e) => {
        const on = !hidden.has(e.name);
        return (
          <li key={e.name}>
            <button
              type="button"
              aria-pressed={on}
              className="chart-legend-item"
              onClick={() => onToggle(e.name)}
              onMouseEnter={() => onHover?.(e.name)}
              onMouseLeave={() => onHover?.(null)}
              onFocus={() => onHover?.(e.name)}
              onBlur={() => onHover?.(null)}
            >
              <span className="chart-legend-key" data-shape={e.shape} style={{ background: e.color }} aria-hidden />
              <span>{e.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
