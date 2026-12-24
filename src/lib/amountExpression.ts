// Safe arithmetic parser for amount fields. No eval / Function.
// Supports + - * / (also × ÷ −), brackets, unary +/-, implicit
// multiplication (2(3+4)), thousands commas, ₹ prefix, and %
// (postfix: 50% = 0.5; after + or - it means percent of the left
// side, so 1000+10% = 1100 like a normal calculator).

type Node = { value: number; percent?: boolean };

const MAX_LENGTH = 120;

export function isAmountExpression(text: string): boolean {
  // A plain number (optionally signed / decimal) is not an expression.
  const cleaned = text.replace(/[₹,\s]/g, '');
  if (!cleaned) return false;
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return false;
  return /[+\-*/×÷−%()]/.test(cleaned);
}

export function evaluateAmountExpression(text: string): number | null {
  const src = text.replace(/[₹,\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!src || src.length > MAX_LENGTH) return null;
  if (!/^[0-9.+\-*/%()]+$/.test(src)) return null;

  let pos = 0;
  const peek = () => src[pos];
  const fail = (): never => { throw new Error('invalid'); };

  function parseExpression(): Node {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = src[pos++];
      const right = parseTerm();
      const rightValue = right.percent ? (left.value * right.value) / 100 : right.value;
      left = { value: op === '+' ? left.value + rightValue : left.value - rightValue };
    }
    return left;
  }

  function parseTerm(): Node {
    let left = parseFactor();
    for (;;) {
      const ch = peek();
      if (ch === '*' || ch === '/') {
        pos++;
        const right = parseFactor();
        const rightValue = right.percent ? right.value / 100 : right.value;
        if (ch === '/' && rightValue === 0) fail();
        left = { value: ch === '*' ? left.value * rightValue : left.value / rightValue };
      } else if (ch === '(' || (left.percent && ch !== undefined && /[0-9.]/.test(ch))) {
        // Implicit multiplication: 2(3+4), (2)(3), 50%2
        const right = parseFactor();
        const rightValue = right.percent ? right.value / 100 : right.value;
        const leftValue = left.percent ? left.value / 100 : left.value;
        left = { value: leftValue * rightValue };
      } else {
        return left;
      }
    }
  }

  function parseFactor(): Node {
    let sign = 1;
    while (peek() === '+' || peek() === '-') {
      if (src[pos++] === '-') sign = -sign;
    }
    const node = parsePrimary();
    return { value: sign * node.value, percent: node.percent };
  }

  function parsePrimary(): Node {
    let node: Node;
    if (peek() === '(') {
      pos++;
      node = parseExpression();
      if (peek() !== ')') fail();
      pos++;
    } else {
      const match = /^(\d+\.?\d*|\.\d+)/.exec(src.slice(pos));
      if (!match) fail();
      pos += match[0].length;
      node = { value: Number(match[0]) };
    }
    while (peek() === '%') {
      pos++;
      node = node.percent
        ? { value: node.value / 100 }
        : { value: node.value, percent: true };
    }
    return node;
  }

  try {
    const result = parseExpression();
    if (pos !== src.length) return null;
    const value = result.percent ? result.value / 100 : result.value;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** Evaluate, tolerating a trailing operator / open bracket while typing. */
export function evaluateAmountExpressionPartial(text: string): number | null {
  const direct = evaluateAmountExpression(text);
  if (direct !== null) return direct;
  let trimmed = text.replace(/[₹,\s]/g, '');
  // Drop trailing operators and close any open brackets, then retry once.
  trimmed = trimmed.replace(/[+\-*/×÷−.(]+$/, '');
  const open = (trimmed.match(/\(/g) || []).length;
  const close = (trimmed.match(/\)/g) || []).length;
  if (open > close) trimmed += ')'.repeat(open - close);
  if (!trimmed || trimmed === text.replace(/[₹,\s]/g, '')) return null;
  return evaluateAmountExpression(trimmed);
}

export function roundAmountResult(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON * Math.sign(value)) * factor) / factor;
}

export function formatAmountResult(value: number, decimals: number): string {
  const rounded = roundAmountResult(value, decimals);
  // Avoid "-0" and long float tails in the field / saved value.
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function decimalsForStep(step: string | number | undefined): number {
  if (step === undefined) return 2;
  if (step === 'any') return 8;
  const text = String(step);
  if (/e-(\d+)$/i.test(text)) return Math.min(8, Number(/e-(\d+)$/i.exec(text)![1]));
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : Math.min(8, text.length - dot - 1);
}
