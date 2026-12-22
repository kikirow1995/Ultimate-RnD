/** Totals per model for the selected range, with a total row (also the table view of the model chart). */
import { compactNumber } from '@/lib/utils';
import type { UsageTotals } from '@/types';
import { SettingsGroup } from '../ui';
import type { UsageGroup } from './aggregate';
import { formatMoney } from '../format';

const COLUMNS: { label: string; value: (t: UsageTotals) => string }[] = [
  { label: 'Requests', value: (t) => t.requests.toLocaleString('en-GB') },
  { label: 'Input', value: (t) => compactNumber(t.inputTokens) },
  { label: 'Output', value: (t) => compactNumber(t.outputTokens) },
  { label: 'Cache', value: (t) => compactNumber(t.cacheReadTokens + t.cacheWriteTokens) },
  { label: 'Searches', value: (t) => t.webSearches.toLocaleString('en-GB') },
  { label: 'Cost', value: (t) => formatMoney(t.costUsd) },
];

const cell = 'px-3 py-2.5 text-right whitespace-nowrap tabular last:pr-4 sm:last:pr-5';
const nameCell = 'sticky left-0 z-[1] bg-surface py-2.5 pr-3 pl-4 text-left sm:pl-5';

export function UsageTable({ groups, total }: { groups: UsageGroup[]; total: UsageTotals }) {
  return (
    <SettingsGroup title="Totals by model" footer="Input, output and cache are token counts. Cache covers prompt tokens read from or written to Claude’s prompt cache.">
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[620px] border-collapse text-[13px]">
          <caption className="sr-only">Usage totals by model for the selected range</caption>
          <thead>
            <tr className="border-b border-line text-[12px] text-fg-subtle">
              <th scope="col" className={`${nameCell} font-medium`}>
                Model
              </th>
              {COLUMNS.map((c) => (
                <th key={c.label} scope="col" className={`${cell} font-medium`}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {groups.map((g) => (
              <tr key={g.key} className="text-fg-muted">
                <th scope="row" className={`${nameCell} font-medium text-fg`}>
                  {g.label}
                </th>
                {COLUMNS.map((c) => (
                  <td key={c.label} className={cell}>
                    {c.value(g.totals)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong font-semibold text-fg">
              <th scope="row" className={nameCell}>
                Total
              </th>
              {COLUMNS.map((c) => (
                <td key={c.label} className={cell}>
                  {c.value(total)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </SettingsGroup>
  );
}
