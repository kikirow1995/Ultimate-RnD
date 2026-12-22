import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, ClipboardList, Download, Search, X } from 'lucide-react';
import type { MenuItem } from '@/components/ui';
import { cn, downloadBlob, LOCALE, slugify } from '@/lib/utils';
import type { BlockProps } from './types';
import { BlockFrame } from './BlockFrame';
import { InlineMarkdown } from '../InlineMarkdown';
import { ScrollArea } from '../markdown/ScrollArea';
import { copyWithToast } from '../markdown/dom';
import { usePaper } from './parts/paper';
import {
  barGeometry,
  buildTable,
  defaultDir,
  describeSort,
  filterRows,
  initialSort,
  numWidthCh,
  sortRows,
  tableToCsv,
  type SortState,
  type TableColumn,
  type TableRow,
} from '../charts/datatable';
import '../charts/datatable.css';

/** Tables longer than this get a filter box. */
const FILTER_FROM = 9;
/** Rows drawn at first, and how many more each time the reader gets near the last one. */
const FIRST_ROWS = 100;
const MORE_ROWS = 200;

const num = (n: number) => n.toLocaleString(LOCALE);

/**
 * A sortable, filterable data table: typed number formatting, inline bars, sticky header
 * and first column, CSV copy and download. Sorting, filtering and CSV cover every row;
 * long tables draw theirs in batches.
 */
export function DatatableBlock({ spec, raw, sources, onCitationClick, compact }: BlockProps<'datatable'>) {
  const model = useMemo(() => buildTable(spec), [spec]);
  const initial = useMemo(() => initialSort(spec, model.columns), [spec, model.columns]);
  const [sort, setSort] = useState<SortState | null>(initial);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const sorted = useMemo(() => (sort ? sortRows(model.rows, sort, model.columns) : model.rows), [model, sort]);
  const visible = useMemo(() => filterRows(sorted, deferredQuery), [sorted, deferredQuery]);
  const filterable = model.rows.length >= FILTER_FROM;
  const columns = model.columns;
  const stickyFirst = columns.length > 2 && !columns[0].numeric;
  // Bar columns reserve the widest number so the bars line up row to row.
  const numWidths = useMemo(
    () => columns.map((col, i) => (col.bar ? Math.max(...model.rows.map((r) => numWidthCh(r.text[i]))) : 0)),
    [columns, model.rows],
  );
  const changed = (sort?.col ?? -1) !== (initial?.col ?? -1) || (sort?.dir ?? '') !== (initial?.dir ?? '');

  // Another order or filter starts at the top again.
  const paper = usePaper();
  const [limit, setLimit] = useState(FIRST_ROWS);
  const [listed, setListed] = useState(visible);
  if (listed !== visible) {
    setListed(visible);
    setLimit(FIRST_ROWS);
  }
  const rows = paper || visible.length <= limit ? visible : visible.slice(0, limit);
  const left = visible.length - rows.length;

  const total = model.rows.length;
  const count = visible.length === total ? `${num(total)} ${total === 1 ? 'row' : 'rows'}` : `${num(visible.length)} of ${num(total)} rows`;
  const sortText = sort ? `Sorted by ${describeSort(sort, columns)}` : '';

  const toggle = (col: number) =>
    setSort((cur) => {
      if (cur?.col !== col) return { col, dir: defaultDir(columns[col]) };
      return { col, dir: cur.dir === 'asc' ? 'desc' : 'asc' };
    });

  const name = spec.title?.trim() || 'Data table';
  const menuItems: MenuItem[] = [
    { label: 'Copy as CSV', icon: ClipboardList, onSelect: () => void copyWithToast(tableToCsv(model, sorted), 'CSV copied') },
    {
      label: 'Download CSV',
      icon: Download,
      onSelect: () => downloadBlob(new Blob([tableToCsv(model, sorted)], { type: 'text/csv;charset=utf-8' }), `${slugify(spec.title ?? '') || 'table'}.csv`),
    },
  ];

  return (
    <BlockFrame
      lang="datatable"
      title={spec.title}
      subtitle={spec.caption}
      source={spec.source}
      raw={raw}
      sources={sources}
      onCitationClick={onCitationClick}
      menuItems={menuItems}
      ariaLabel={spec.title ? undefined : 'Data table'}
      bleed
      className={cn('dt', compact && 'is-compact-table')}
    >
      {filterable && (
        <div className="dt-controls">
          <label className="dt-filter">
            <Search size={15} aria-hidden className="dt-filter-icon" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={query}
              placeholder="Filter rows"
              aria-label={`Filter rows of ${name}`}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              spellCheck={false}
              autoComplete="off"
            />
            {query && (
              <button type="button" className="dt-filter-clear" aria-label="Clear filter" onClick={() => setQuery('')}>
                <X size={14} aria-hidden />
              </button>
            )}
          </label>
        </div>
      )}
      <ScrollArea className={cn('dt-scroll', stickyFirst && 'has-sticky')} label={`Table: ${name}`}>
        <table className="dt-table" aria-rowcount={left ? visible.length + 1 : undefined}>
          <caption className="sr-only">
            {name}
            {sortText ? `. ${sortText}.` : ''}
          </caption>
          <thead>
            <tr>
              {columns.map((col, i) => {
                const active = sort?.col === i;
                const Icon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ChevronsUpDown;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cn(col.numeric && 'is-num', col.bar && 'has-bar', i === 0 && stickyFirst && 'is-sticky', active && 'is-sorted')}
                  >
                    <button type="button" className="dt-sort" onClick={() => toggle(i)} title={`Sort by ${col.label}`}>
                      <span className="dt-sort-label">{col.label}</span>
                      <Icon size={13} aria-hidden className="dt-sort-icon" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row
                key={row.index}
                row={row}
                columns={columns}
                numWidths={numWidths}
                stickyFirst={stickyFirst}
                sources={sources}
                onCitationClick={onCitationClick}
              />
            ))}
            {left > 0 && <MoreRows left={left} columns={columns.length} onMore={() => setLimit(rows.length + MORE_ROWS)} />}
            {!visible.length && (
              <tr>
                <td className="dt-empty" colSpan={columns.length}>
                  No rows match “{deferredQuery.trim()}”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="dt-fade" aria-hidden />
      </ScrollArea>
      <div className="dt-meta">
        <span aria-live="polite">{count}</span>
        {sort && (
          <span className="dt-meta-sort">
            <span aria-hidden>·</span> {sortText}
            {changed && (
              <button type="button" className="dt-reset" onClick={() => setSort(initial)}>
                Reset
              </button>
            )}
          </span>
        )}
      </div>
    </BlockFrame>
  );
}

/** The last row of a table that has more: they follow as the reader comes near, or with the button. */
function MoreRows({ left, columns, onMore }: { left: number; columns: number; onMore: () => void }) {
  const ref = useRef<HTMLTableRowElement>(null);
  const more = useRef(onMore);
  useEffect(() => {
    more.current = onMore;
  });
  // Observed anew after each batch, since the row may still be in reach then.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more.current(), {
      root: el.closest('.urnd-scroll-inner'),
      rootMargin: '400px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [left]);
  return (
    <tr ref={ref}>
      <td className="dt-more" colSpan={columns}>
        <button type="button" onClick={onMore}>
          Show more rows ({num(left)} left)
        </button>
      </td>
    </tr>
  );
}

const Row = memo(function Row({
  row,
  columns,
  numWidths,
  stickyFirst,
  sources,
  onCitationClick,
}: {
  row: TableRow;
  columns: TableColumn[];
  numWidths: number[];
  stickyFirst: boolean;
  sources?: BlockProps['sources'];
  onCitationClick?: (n: number) => void;
}) {
  return (
    <tr>
      {columns.map((col, i) => {
        const value = row.cells[i];
        const empty = value === null;
        const content = empty ? (
          <span className="dt-null" aria-label="No value">
            –
          </span>
        ) : col.numeric && typeof value === 'number' ? (
          col.bar ? (
            <BarCell value={value} text={row.text[i]} col={col} numWidth={numWidths[i]} />
          ) : (
            row.text[i]
          )
        ) : col.type === 'text' ? (
          <span className="dt-text">
            <InlineMarkdown text={String(value)} inline sources={sources} onCitationClick={onCitationClick} />
          </span>
        ) : (
          row.text[i]
        );
        const className = cn(col.numeric && 'is-num', col.type === 'date' && 'is-date', col.bar && 'has-bar', i === 0 && stickyFirst && 'is-sticky');
        return i === 0 && !col.numeric ? (
          <th key={col.key} scope="row" className={className}>
            {content}
          </th>
        ) : (
          <td key={col.key} className={className}>
            {content}
          </td>
        );
      })}
    </tr>
  );
});

function BarCell({ value, text, col, numWidth }: { value: number; text: string; col: TableColumn; numWidth: number }) {
  const g = barGeometry(value, col);
  const style = {
    '--bar-left': `${g.left}%`,
    '--bar-width': `${Math.max(g.width, value ? 0.8 : 0)}%`,
    '--bar-zero': `${g.zero}%`,
  } as CSSProperties;
  return (
    <span className="dt-barcell">
      <span className={cn('dt-bar', col.min < 0 && 'has-zero')} style={style} aria-hidden>
        <span className={cn('dt-bar-fill', g.negative && 'is-negative')} />
      </span>
      <span className="dt-num" style={{ '--num-w': `${numWidth}ch` } as CSSProperties}>
        {text}
      </span>
    </span>
  );
}
