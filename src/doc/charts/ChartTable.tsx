import { useMemo } from 'react';
import type { ChartSpec } from '../spec';
import { ScrollArea } from '../markdown/ScrollArea';
import { chartToTable, formatCell } from './table';

/** The chart's data as an accessible table (the "Table" view). */
export function ChartTable({ spec }: { spec: ChartSpec }) {
  const table = useMemo(() => chartToTable(spec), [spec]);
  return (
    <ScrollArea className="chart-table-wrap" label={spec.title ? `Data for ${spec.title}` : 'Chart data'}>
      <table className="chart-table">
        {spec.title && <caption className="sr-only">{spec.title}</caption>}
        <thead>
          <tr>
            {table.columns.map((c, i) => (
              <th key={i} scope="col" className={c.numeric ? 'is-num' : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) =>
                i === 0 && !table.columns[0].numeric ? (
                  <th key={i} scope="row">
                    {formatCell(cell, table.columns[i])}
                  </th>
                ) : (
                  <td key={i} className={table.columns[i].numeric ? 'is-num' : undefined}>
                    {formatCell(cell, table.columns[i])}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollArea>
  );
}
