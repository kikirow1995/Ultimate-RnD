/** ECharts, loaded on first use and remembered, so later charts are drawn without waiting. */
type Echarts = (typeof import('./echarts'))['echarts'];

let loaded: Echarts | null = null;
let loading: Promise<Echarts> | null = null;

/** ECharts if it is here already. */
export const echartsNow = (): Echarts | null => loaded;

export function loadEcharts(): Promise<Echarts> {
  loading ??= import('./echarts').then(
    (m) => (loaded = m.echarts),
    (err: unknown) => {
      loading = null;
      throw err;
    },
  );
  return loading;
}
