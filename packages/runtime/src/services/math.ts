import { all, create } from 'mathjs';

/**
 * Locked-down mathjs instance: expression evaluation only. Functions that can define code, import,
 * create units, re-enter the parser, or allocate huge structures are disabled.
 */
const math = create(all, { number: 'number', matrix: 'Array' });
const evaluateFn = math.evaluate.bind(math);

const disabled = (name: string) => () => {
  throw new Error(`Function "${name}" is disabled`);
};
const DISABLED = [
  'import',
  'createUnit',
  'evaluate',
  'parse',
  'compile',
  'simplify',
  'simplifyConstant',
  'simplifyCore',
  'derivative',
  'resolve',
  'rationalize',
  'reviver',
  'replacer',
  'chain',
  'help',
  'parser',
  'config',
  'zeros',
  'ones',
  'identity',
  'range',
  'sparse',
  'diag',
  'resize',
  'kron',
  'map',
  'forEach',
  'filter',
  'apply',
  'print',
  'format',
] as const;
math.import(Object.fromEntries(DISABLED.map((n) => [n, disabled(n)])), { override: true });

const MAX_EXPRESSION = 1000;

/** Evaluate a math expression; returns a number (or boolean/string for comparisons/conversions). */
export function evaluateMath(expression: string): unknown {
  const expr = expression.trim();
  if (!expr) throw new Error('Expression is empty');
  if (expr.length > MAX_EXPRESSION) throw new Error(`Expression is too long (max ${MAX_EXPRESSION} characters)`);
  let result: unknown;
  try {
    result = evaluateFn(expr, {});
  } catch (e) {
    throw new Error(`Invalid expression: ${(e as Error).message}`);
  }
  if (typeof result === 'function') throw new Error('Expression must produce a value, not a function');
  if (result && typeof result === 'object') {
    const r = result as { entries?: unknown[]; toNumber?: () => number; toArray?: () => unknown[]; isResultSet?: boolean };
    if (r.isResultSet && Array.isArray(r.entries)) result = r.entries[r.entries.length - 1];
    else if (typeof r.toArray === 'function') result = r.toArray();
    else if (typeof r.toNumber === 'function') {
      try {
        result = r.toNumber();
      } catch {
        result = String(result);
      }
    }
  }
  if (typeof result === 'number' && !Number.isFinite(result)) throw new Error('Result is not a finite number');
  return result;
}
