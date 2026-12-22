/** A stand-in for `window.claude`, what Claude gives a page that runs inside it. */
import type { SampleOptions, SampleResult, SampleTurn } from '@/hosted/claude';

type Data = Record<string, unknown>;

/** The account's storage. Give the same one to two devices. */
export class FakeCloud {
  docs = new Map<string, string>();
  writes = 0;
  /** Throw this from every call. */
  down: { code: string } | null = null;
  fromCache = false;

  private enter() {
    if (this.down) throw this.down;
  }

  private snapshot(path: string) {
    const raw = this.docs.get(path);
    return { id: path.split('/').pop()!, exists: raw !== undefined, data: () => (raw === undefined ? undefined : (JSON.parse(raw) as Data)), metadata: { fromCache: this.fromCache } };
  }

  doc = (path: string) => {
    if (path.split('/').length % 2 || path.split('/').some((p) => !/^[A-Za-z0-9 _\-.~:@+]{1,200}$/.test(p))) throw { code: 'invalid_argument', message: path };
    return {
      get: async () => (this.enter(), this.snapshot(path)),
      set: async (data: Data) => {
        this.enter();
        const text = JSON.stringify(data);
        if (text.length > 256 * 1024) throw { code: 'resource_exhausted' };
        this.writes++;
        this.docs.set(path, text);
      },
      delete: async () => {
        this.enter();
        this.docs.delete(path);
      },
    };
  };

  collection = (path: string) => {
    if (path.split('/').length % 2 === 0) throw { code: 'invalid_argument', message: path };
    const query = (after: string, max: number) => ({
      where: (_field: string, _op: string, value: unknown) => query(String(value), max),
      orderBy: () => query(after, max),
      limit: (n: number) => query(after, n),
      get: async () => {
        this.enter();
        const paths = [...this.docs.keys()].filter((p) => p.startsWith(`${path}/`));
        const docs = paths.map((p) => this.snapshot(p)).sort((a, b) => (String(a.data()?.k) < String(b.data()?.k) ? -1 : 1));
        return { docs: docs.filter((d) => String(d.data()?.k) > after).slice(0, max), metadata: { fromCache: this.fromCache } };
      },
    });
    return query('', 100);
  };
}

export type Answer = (turns: SampleTurn[], options: SampleOptions) => SampleResult | Promise<SampleResult>;

export function fakeSample(answer: Answer) {
  const calls: { turns: SampleTurn[]; options: SampleOptions }[] = [];
  const sample = Object.assign(
    async (turns: SampleTurn[], options: SampleOptions = {}) => {
      calls.push({ turns, options });
      return answer(turns, options);
    },
    { limits: async () => ({ maxPromptBytes: 262_144, webSearch: true }) },
  );
  return { sample, calls };
}

export function installClaude(parts: Data): void {
  (window as unknown as { claude?: unknown }).claude = { use: async (name: string) => parts[name] ?? null };
}
