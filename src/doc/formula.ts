// STUB — to be replaced by the document-renderer agent (B2). Keep the export names and signatures.
/**
 * Safe arithmetic for calculator blocks (no eval / Function). Grammar: see FORMULA_HELP
 * in src/doc/spec.ts.
 */
export class FormulaError extends Error {}

/** Compile once, evaluate many times. Throws FormulaError on syntax errors / unknown names. */
export function compileFormula(source: string, knownIds: string[]): (vars: Record<string, number>) => number {
  void source;
  void knownIds;
  return () => NaN;
}

export function evaluateFormula(source: string, vars: Record<string, number>): number {
  return compileFormula(source, Object.keys(vars))(vars);
}
