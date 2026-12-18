import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from './dom';

const LANG_LABELS: Record<string, string> = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  jsx: 'JSX',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  tsx: 'TSX',
  py: 'Python',
  python: 'Python',
  rb: 'Ruby',
  ruby: 'Ruby',
  go: 'Go',
  rs: 'Rust',
  rust: 'Rust',
  java: 'Java',
  kt: 'Kotlin',
  kotlin: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  'c++': 'C++',
  cs: 'C#',
  csharp: 'C#',
  php: 'PHP',
  r: 'R',
  sql: 'SQL',
  sh: 'Shell',
  bash: 'Bash',
  zsh: 'Shell',
  shell: 'Shell',
  console: 'Console',
  ps1: 'PowerShell',
  powershell: 'PowerShell',
  json: 'JSON',
  jsonc: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  ini: 'INI',
  xml: 'XML',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  md: 'Markdown',
  markdown: 'Markdown',
  diff: 'Diff',
  graphql: 'GraphQL',
  lua: 'Lua',
  perl: 'Perl',
  makefile: 'Makefile',
  dockerfile: 'Dockerfile',
  text: 'Text',
  txt: 'Text',
  plaintext: 'Text',
  math: 'LaTeX',
  latex: 'LaTeX',
  tex: 'LaTeX',
};

export const languageLabel = (lang: string): string => LANG_LABELS[lang.toLowerCase()] ?? lang;

/** A fenced code block: language label, copy button, horizontally scrollable body. */
export function CodeBlock({ lang, code, children, compact }: { lang?: string; code: string; children: ReactNode; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(code)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };
  const label = lang ? languageLabel(lang) : compact ? '' : 'Code';
  return (
    <div className="md-code" data-lang={lang || undefined}>
      <div className="md-code-head">
        <span className="md-code-lang">{label}</span>
        <button type="button" className="md-code-copy" onClick={copy} aria-label={copied ? 'Copied' : 'Copy code'}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="md-code-pre" tabIndex={0} aria-label={lang ? `${languageLabel(lang)} code` : 'Code'}>
        <code className={lang ? `hljs language-${lang}` : 'hljs'}>{children}</code>
      </pre>
    </div>
  );
}
