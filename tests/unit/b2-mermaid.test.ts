import { describe, expect, it } from 'vitest';
import { validateMermaidBlocks } from '@/doc/blocks/mermaidValidate';
import { describeDiagramError, renderDiagram, sanitizeSvg } from '@/doc/blocks/parts/mermaidRender';
import { RESEARCH_MARKDOWN_GUIDE } from '@/doc/guide';
import { buildThemeVariables, diagramName, mix, opaque, parseColor, type DiagramTokens } from '@/doc/blocks/parts/mermaidTheme';

const fence = (lang: string, body: string) => '```' + lang + '\n' + body + '\n```\n';

describe('validateMermaidBlocks', () => {
  it('accepts every diagram the format guide shows, including its advice on labels', async () => {
    expect(await validateMermaidBlocks(RESEARCH_MARKDOWN_GUIDE)).toEqual([]);
    const advice = /double quotes inside the shape: (.+?)\. Don't/.exec(RESEARCH_MARKDOWN_GUIDE)?.[1];
    expect(advice).toContain('"');
    expect(await validateMermaidBlocks(fence('mermaid', `flowchart LR\n  ${advice}`))).toEqual([]);
  });

  it('returns nothing for a document without diagrams or with valid ones', async () => {
    expect(await validateMermaidBlocks('# Title\n\nJust text.')).toEqual([]);
    const doc = `Intro\n\n${fence('mermaid', 'flowchart LR\n  A[Sun] --> B[Panel]')}\n${fence('mermaid', 'sequenceDiagram\n  A->>B: Hi')}`;
    expect(await validateMermaidBlocks(doc)).toEqual([]);
  });

  it('reports broken, empty and unterminated diagrams with their block index and offsets', async () => {
    const broken = 'flowchart LR\n  A[Unclosed --> B';
    const doc = [
      fence('stats', '{"items":[]}'),
      fence('mermaid', 'flowchart LR\n  A --> B'),
      fence('mermaid', broken),
      fence('mermaid', '   '),
      fence('python', 'print("not a diagram")'),
      '```mermaid\nflowchart TD\n  A --> B',
    ].join('\n');
    const issues = await validateMermaidBlocks(doc);
    expect(issues.map((i) => i.index)).toEqual([2, 3, 5]);
    expect(issues.every((i) => i.lang === 'mermaid')).toBe(true);
    const [first, empty, open] = issues;
    expect(first.raw).toBe(broken);
    expect(first.error).toMatch(/line 2/i);
    expect(first.error).toMatch(/\]/);
    expect(doc.slice(first.start, first.end)).toBe(fence('mermaid', broken));
    expect(empty.error).toMatch(/empty/);
    expect(open.error).toMatch(/closing fence/);
    expect(open.end).toBe(doc.length);
  });

  it('flags text that is not a diagram type Mermaid knows', async () => {
    const [issue] = await validateMermaidBlocks(fence('mermaid', 'notadiagram\n  foo'));
    expect(issue.error).toMatch(/no diagram type/i);
  });
});

describe('diagram errors', () => {
  it('turns Mermaid errors into a short message and a line', async () => {
    const mermaid = (await import('mermaid')).default;
    const err = await mermaid.parse('flowchart LR\n  A[Unclosed --> B').catch((e: unknown) => e);
    const d = describeDiagramError(err);
    expect(d.line).toBe(2);
    expect(d.message).toMatch(/closing `\]`/);
    expect(d.detail).toMatch(/line 2, column 4/);
    const unknown = describeDiagramError(await mermaid.parse('nope').catch((e: unknown) => e));
    expect(unknown.line).toBeUndefined();
    expect(unknown.message).toMatch(/first line/);
    expect(describeDiagramError('plain')).toEqual({ message: 'plain', detail: 'plain' });
  });
});

describe('diagram theme', () => {
  it('parses the colour syntaxes the browser hands back', () => {
    expect(parseColor('#abc')).toEqual({ rgb: [170, 187, 204], alpha: 1 });
    expect(parseColor('#14161bff')?.alpha).toBe(1);
    expect(parseColor('rgb(20, 22, 27)')).toEqual({ rgb: [20, 22, 27], alpha: 1 });
    expect(parseColor('rgba(255, 255, 255, 0.075)')).toEqual({ rgb: [255, 255, 255], alpha: 0.075 });
    expect(parseColor('rgb(255 0 0 / 50%)')).toEqual({ rgb: [255, 0, 0], alpha: 0.5 });
    expect(parseColor('color(srgb 1 0.5 0 / 0.25)')).toEqual({ rgb: [255, 127.5, 0], alpha: 0.25 });
    expect(parseColor('oklab(0.5 0.1 0.1)')).toBeNull();
    expect(parseColor('#12345')).toBeNull();
  });

  it('mixes and flattens translucent colours onto their surface', () => {
    expect(mix('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(mix('#ff0000', '#0000ff', 1)).toBe('#ff0000');
    expect(opaque('rgba(255, 255, 255, 0.1)', '#000000')).toBe('#1a1a1a');
    expect(opaque('#123456', '#ffffff')).toBe('#123456');
    expect(opaque('not a colour', '#ffffff')).toBe('#ffffff');
  });

  const tokens: DiagramTokens = {
    dark: true,
    surface: '#14161b',
    surface2: '#1a1d24',
    surface3: '#23272f',
    line: '#24272d',
    lineStrong: '#33363c',
    fg: '#eef0f3',
    fgMuted: '#a7adb9',
    fgSubtle: '#7f8694',
    accent: '#ff7a45',
    onAccent: '#1a0b05',
    warning: '#fbb315',
    chart: ['#338ced', '#e76624', '#00a888'],
    fontFamily: 'Inter, sans-serif',
  };

  it('builds theme variables from the tokens', () => {
    const v = buildThemeVariables(tokens);
    expect(v).toMatchObject({ darkMode: true, background: '#14161b', primaryTextColor: '#eef0f3', fontFamily: 'Inter, sans-serif', lineColor: '#7f8694' });
    expect(v.seriesColorArray).toEqual(tokens.chart);
    expect((v.cScale as string[]).length).toBe(3);
    expect((v.cScale as string[]).every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    expect(v.pieSectionTextColor).toBe('#0b0d10');
    expect(buildThemeVariables({ ...tokens, dark: false }).pieSectionTextColor).toBe('#ffffff');
    // Every plain colour is opaque hex, which Mermaid's colour maths can read.
    for (const [key, value] of Object.entries(v))
      if (typeof value === 'string' && /color|bkg|border/i.test(key)) expect(value, key).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('names diagram types for people', () => {
    expect(diagramName('flowchart-v2')).toBe('Flowchart');
    expect(diagramName('sequence')).toBe('Sequence diagram');
    expect(diagramName('mindmap')).toBe('Mind map');
    expect(diagramName('somethingNew')).toBe('Diagram');
    expect(diagramName(undefined)).toBe('Diagram');
  });

  it('renders with the theme and keeps diagram directives from changing it', async () => {
    const code = '%%{init: {"theme": "forest", "themeVariables": {"primaryColor": "#00ff00"}}}%%\nflowchart LR\n  A[Sun] --> B[Panel]';
    const out = await renderDiagram(code, { id: 'test-render', tokens });
    expect(out.diagramType).toMatch(/flowchart/);
    expect(out.width).toBeGreaterThan(0);
    expect(out.svg).toContain('<svg');
    expect(out.svg).not.toMatch(/#00ff00/i);
    expect(out.svg).toContain(buildThemeVariables(tokens).primaryColor as string);
  });

  it('draws sequence diagrams more compactly for phone-width columns', async () => {
    const code = 'sequenceDiagram\n  User->>App: Ask a research question\n  App->>Claude: Plan and brief agents\n  Claude-->>App: Findings with sources';
    const wide = await renderDiagram(code, { id: 'test-seq-wide', tokens });
    const phone = await renderDiagram(code, { id: 'test-seq-phone', tokens, availableWidth: 336 });
    expect(phone.diagramType).toMatch(/sequence/);
    expect(phone.width).toBeLessThan(wide.width * 0.8);
  });
});

describe('sanitizeSvg', () => {
  it('removes scripts, handlers and script URLs but keeps the drawing', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">' +
      '<script>alert(2)</script><a href="javascript:alert(3)"><rect width="10" height="10" onclick="x()"/></a>' +
      '<a xlink:href=" JaVaScRiPt:alert(4)"><text>t</text></a><a href="https://example.com"><text>ok</text></a>' +
      '<image href="data:text/html;base64,AAAA"/><image href="data:image/png;base64,AAAA"/></svg>';
    const out = sanitizeSvg(svg);
    expect(out).toContain('<rect');
    expect(out).toContain('https://example.com');
    expect(out).toContain('data:image/png');
    expect(out).not.toMatch(/onload|onclick|<script|javascript:|data:text\/html/i);
  });

  it('refuses markup that is not an SVG', () => {
    expect(sanitizeSvg('<div>hi</div>')).toBe('');
  });
});
