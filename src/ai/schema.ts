/**
 * Zod schemas → JSON Schema for structured outputs (`output_config.format`), and parsing
 * Claude's JSON back through zod.
 *
 * The API accepts a subset of JSON Schema: every object needs `additionalProperties:
 * false`; numeric bounds, string lengths, `maxItems`, `minItems` above 1, `oneOf`, `not`
 * and unlisted string formats are rejected, and only simple regex patterns compile.
 * Those constraints (patterns included, so a complex one can't fail the request) are
 * dropped from the schema and described in the property's `description` instead, so
 * Claude still sees them and zod still enforces them afterwards. Optional properties stay
 * optional (the API allows up to 24 across a request).
 */
import { z } from 'zod';

type Json = Record<string, unknown>;

const SUPPORTED_FORMATS = new Set(['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'uri', 'ipv4', 'ipv6', 'uuid']);

/** Keywords passed through unchanged (sub-schemas are handled separately). */
const KEPT_KEYWORDS = new Set(['type', 'enum', 'const', 'title', 'description', 'default', 'required', '$ref']);

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** zod's `.int()` adds ±MAX_SAFE_INTEGER bounds: noise, not a real constraint. */
const isSafeIntBound = (v: unknown) => v === Number.MAX_SAFE_INTEGER || v === Number.MIN_SAFE_INTEGER;

/** The constraints the schema can't carry, as sentences for the property's description. */
function constraintNotes(node: Json): string[] {
  const num = (key: string) => (typeof node[key] === 'number' && !isSafeIntBound(node[key]) ? (node[key] as number) : undefined);
  const pairs: [string, (n: number) => string | undefined][] = [
    ['minimum', (n) => `at least ${n}`],
    ['exclusiveMinimum', (n) => `more than ${n}`],
    ['maximum', (n) => `at most ${n}`],
    ['exclusiveMaximum', (n) => `less than ${n}`],
    ['multipleOf', (n) => `a multiple of ${n}`],
    ['minLength', (n) => `at least ${n} characters long`],
    ['maxLength', (n) => `at most ${n} characters long`],
    // minItems 0 and 1 are supported and stay in the schema.
    ['minItems', (n) => (n > 1 ? `at least ${n} items` : undefined)],
    ['maxItems', (n) => `at most ${n} items`],
  ];
  const bounds = pairs.flatMap(([key, say]) => {
    const n = num(key);
    const text = n === undefined ? undefined : say(n);
    return text ? [text] : [];
  });
  const notes: string[] = [];
  if (bounds.length) notes.push(`${'minItems' in node || 'maxItems' in node ? 'Must have' : 'Must be'} ${bounds.join(', ')}.`);
  const supportedFormat = typeof node.format === 'string' && SUPPORTED_FORMATS.has(node.format);
  if (typeof node.format === 'string' && !supportedFormat) notes.push(`Format: ${node.format}.`);
  // A pattern that comes from a supported format is implied by it; others are worth stating.
  if (typeof node.pattern === 'string' && !supportedFormat) notes.push(`Must match the regular expression ${node.pattern}`);
  return notes;
}

function sanitize(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(sanitize);
  if (!isObject(node)) return node;
  const out: Json = {};
  for (const key of KEPT_KEYWORDS) if (key in node) out[key] = node[key];

  if (Array.isArray(node.anyOf) || Array.isArray(node.oneOf)) out.anyOf = ((node.anyOf ?? node.oneOf) as unknown[]).map(sanitize);
  if (Array.isArray(node.allOf)) out.allOf = node.allOf.map(sanitize);
  for (const defsKey of ['$defs', 'definitions'] as const) {
    const defs = node[defsKey];
    if (isObject(defs)) out[defsKey] = Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, sanitize(v)]));
  }

  const types = Array.isArray(node.type) ? node.type : [node.type];
  const isObjectType = types.includes('object') || isObject(node.properties);
  if (isObjectType) {
    const props: Json = isObject(node.properties) ? { ...node.properties } : {};
    const required = Array.isArray(node.required) ? [...(node.required as string[])] : [];
    // z.record(z.enum([...]), V) lists its keys in propertyNames: turn them into properties.
    const names = isObject(node.propertyNames) ? node.propertyNames.enum : undefined;
    if (Array.isArray(names) && isObject(node.additionalProperties)) {
      for (const name of names) {
        if (typeof name !== 'string' || name in props) continue;
        props[name] = node.additionalProperties;
        if (!required.includes(name)) required.push(name);
      }
    }
    out.properties = Object.fromEntries(Object.entries(props).map(([k, v]) => [k, sanitize(v)]));
    if (required.length) out.required = required;
    out.additionalProperties = false;
  }

  if (types.includes('array') || 'items' in node || Array.isArray(node.prefixItems)) {
    if (Array.isArray(node.prefixItems)) {
      // Tuples: the API has no positional items, so allow any of the tuple's types.
      const variants = node.prefixItems.map(sanitize);
      out.items = variants.length === 1 ? variants[0] : { anyOf: variants };
    } else if (isObject(node.items)) out.items = sanitize(node.items);
    if (node.minItems === 1 || (typeof node.minItems === 'number' && node.minItems > 1)) out.minItems = 1;
  }

  if (typeof node.format === 'string' && SUPPORTED_FORMATS.has(node.format)) out.format = node.format;

  const notes = constraintNotes(node);
  if (notes.length) {
    const note = notes.join(' ');
    out.description = typeof out.description === 'string' && out.description ? `${out.description} (${note})` : note;
  }
  return out;
}

const cache = new WeakMap<z.ZodType, Json>();

/**
 * The JSON Schema to send as `output_config.format.schema`. Cached per zod schema so the
 * bytes stay identical between calls (a changed format invalidates the prompt cache).
 */
export function toOutputSchema(schema: z.ZodType, name?: string): Json {
  let base = cache.get(schema);
  if (!base) {
    // io "input": what Claude writes is what zod parses (transforms and defaults apply after).
    // cycles "throw": recursive schemas are not supported by the API, so fail early and clearly.
    const raw = z.toJSONSchema(schema, { io: 'input', cycles: 'throw' }) as Json;
    delete raw.$schema;
    base = sanitize(raw) as Json;
    cache.set(schema, base);
  }
  return name ? { ...base, title: name } : base;
}

/* ───────────────────────────── Parsing ───────────────────────────── */

function resolveRef(node: Json, root: Json): Json {
  const ref = node.$ref;
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return node;
  let cur: unknown = root;
  for (const part of ref.slice(2).split('/')) cur = isObject(cur) ? cur[part] : undefined;
  return isObject(cur) ? cur : node;
}

/** Every variant of a node: itself plus its anyOf/allOf branches, refs resolved. */
function variants(node: unknown, root: Json, depth = 0): Json[] {
  if (!isObject(node) || depth > 8) return [];
  const n = resolveRef(node, root);
  const out = [n];
  for (const key of ['anyOf', 'allOf'] as const) {
    const list = n[key];
    if (Array.isArray(list)) for (const v of list) out.push(...variants(v, root, depth + 1));
  }
  return out;
}

/**
 * Structured outputs don't guarantee the capitalisation of enum/const strings. Snap values
 * that match an allowed string case-insensitively to its exact spelling.
 */
export function normalizeEnumCase(value: unknown, schema: Json, root: Json = schema): unknown {
  const options = variants(schema, root);
  if (typeof value === 'string') {
    const allowed = options.flatMap((o) => [...(Array.isArray(o.enum) ? o.enum : []), ...('const' in o ? [o.const] : [])]);
    const strings = allowed.filter((a): a is string => typeof a === 'string');
    if (!strings.length || strings.includes(value)) return value;
    return strings.find((s) => s.toLowerCase() === value.toLowerCase()) ?? value;
  }
  // Union branches can each describe the same item or key: consider all of them.
  if (Array.isArray(value)) {
    const items = options.map((o) => o.items).filter(isObject);
    return items.length ? value.map((v) => normalizeEnumCase(v, { anyOf: items }, root)) : value;
  }
  if (isObject(value)) {
    const out: Json = {};
    for (const [key, v] of Object.entries(value)) {
      const props = options.map((o) => (isObject(o.properties) ? o.properties[key] : undefined)).filter(isObject);
      out[key] = props.length ? normalizeEnumCase(v, { anyOf: props }, root) : v;
    }
    return out;
  }
  return value;
}

/** JSON from a reply: tolerates code fences or stray text around the value. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch (first) {
    const unfenced = trimmed.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '');
    const start = unfenced.search(/[[{]/);
    const end = Math.max(unfenced.lastIndexOf('}'), unfenced.lastIndexOf(']'));
    if (start === -1 || end <= start) throw first;
    return JSON.parse(unfenced.slice(start, end + 1));
  }
}

export type StructuredParse<T> = { ok: true; data: T } | { ok: false; issues: string[] };

/** Parse Claude's JSON text and validate it with zod. Issues are short, human-readable lines. */
export function parseStructured<T>(text: string, schema: z.ZodType<T>, jsonSchema: Json): StructuredParse<T> {
  let value: unknown;
  try {
    value = extractJson(text);
  } catch (err) {
    return { ok: false, issues: [`the reply is not valid JSON (${err instanceof Error ? err.message : String(err)})`] };
  }
  const result = schema.safeParse(normalizeEnumCase(value, jsonSchema));
  if (result.success) return { ok: true, data: result.data };
  const issues = result.error.issues.slice(0, 12).map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`);
  if (result.error.issues.length > 12) issues.push(`…and ${result.error.issues.length - 12} more`);
  return { ok: false, issues };
}
