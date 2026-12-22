import { LogicLevel } from '../types/circuit';

export interface GalEquationRule {
  targetPin: string;
  registered: boolean;
  expression: string;
  lineNumber: number;
}

export interface GalCompileResult {
  rules: GalEquationRule[];
  errors: Array<{ line: number; message: string }>;
  usedProductTerms: number;
  summary: string;
}

type Token =
  | { type: 'IDENT'; value: string }
  | { type: 'OP'; value: '!' | '&' | '|' | '^' }
  | { type: 'LPAREN' }
  | { type: 'RPAREN' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '!' || ch === '/' || ch === '~') {
      tokens.push({ type: 'OP', value: '!' });
      i++;
    } else if (ch === '&' || ch === '*') {
      tokens.push({ type: 'OP', value: '&' });
      i++;
    } else if (ch === '|' || ch === '+' || ch === '#') {
      tokens.push({ type: 'OP', value: '|' });
      i++;
    } else if (ch === '^' || ch === '$') {
      tokens.push({ type: 'OP', value: '^' });
      i++;
    } else if (ch === '(') {
      tokens.push({ type: 'LPAREN' });
      i++;
    } else if (ch === ')') {
      tokens.push({ type: 'RPAREN' });
      i++;
    } else if (/[A-Za-z0-9_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[A-Za-z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      tokens.push({ type: 'IDENT', value: ident.toUpperCase() });
    } else {
      throw new Error(`Neplatný znak '${ch}'`);
    }
  }
  return tokens;
}

type AstNode =
  | { kind: 'var'; name: string }
  | { kind: 'const'; val: boolean }
  | { kind: 'not'; child: AstNode }
  | { kind: 'bin'; op: '&' | '|' | '^'; left: AstNode; right: AstNode };

function parseExpression(expr: string): AstNode {
  const tokens = tokenize(expr);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr(): AstNode {
    let left = parseXor();
    while (peek()?.type === 'OP' && (peek() as { type: 'OP'; value: string }).value === '|') {
      consume();
      left = { kind: 'bin', op: '|', left, right: parseXor() };
    }
    return left;
  }

  function parseXor(): AstNode {
    let left = parseAnd();
    while (peek()?.type === 'OP' && (peek() as { type: 'OP'; value: string }).value === '^') {
      consume();
      left = { kind: 'bin', op: '^', left, right: parseAnd() };
    }
    return left;
  }

  function parseAnd(): AstNode {
    let left = parseUnary();
    while (peek()?.type === 'OP' && (peek() as { type: 'OP'; value: string }).value === '&') {
      consume();
      left = { kind: 'bin', op: '&', left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary(): AstNode {
    if (peek()?.type === 'OP' && (peek() as { type: 'OP'; value: string }).value === '!') {
      consume();
      return { kind: 'not', child: parseUnary() };
    }
    return parsePrimary();
  }

  function parsePrimary(): AstNode {
    const t = peek();
    if (!t) throw new Error('Neočekávaný konec výrazu');
    if (t.type === 'LPAREN') {
      consume();
      const node = parseOr();
      if (peek()?.type !== 'RPAREN') {
        throw new Error('Chybí uzavírací závorka )');
      }
      consume();
      return node;
    }
    if (t.type === 'IDENT') {
      consume();
      if (t.value === '0' || t.value === 'FALSE' || t.value === 'LOW') {
        return { kind: 'const', val: false };
      }
      if (t.value === '1' || t.value === 'TRUE' || t.value === 'HIGH') {
        return { kind: 'const', val: true };
      }
      return { kind: 'var', name: t.value };
    }
    throw new Error('Neočekávaný token ve výrazu');
  }

  const ast = parseOr();
  if (pos < tokens.length) {
    throw new Error('Neočekávaný token za koncem výrazu');
  }
  return ast;
}

function evalAst(node: AstNode, env: Record<string, boolean>): boolean {
  switch (node.kind) {
    case 'const':
      return node.val;
    case 'var':
      return Boolean(env[node.name]);
    case 'not':
      return !evalAst(node.child, env);
    case 'bin': {
      const l = evalAst(node.left, env);
      const r = evalAst(node.right, env);
      if (node.op === '&') return l && r;
      if (node.op === '|') return l || r;
      return l !== r;
    }
  }
}

interface CompiledGalProgram {
  source: string;
  result: GalCompileResult;
  astRules: Array<{ rule: GalEquationRule; ast: AstNode }>;
}

const compiledCache = new Map<string, CompiledGalProgram>();

export function compileGalEquations(source: string, validOutputs: string[]): CompiledGalProgram {
  const key = `${validOutputs.join(',')}::${source}`;
  const cached = compiledCache.get(key);
  if (cached) return cached;

  const lines = source.split(/\r?\n/);
  const rules: GalEquationRule[] = [];
  const astRules: Array<{ rule: GalEquationRule; ast: AstNode }> = [];
  const errors: Array<{ line: number; message: string }> = [];
  const validSet = new Set(validOutputs.map((s) => s.toUpperCase()));

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    // Strip // comments and ; terminator
    const line = rawLine.replace(/\/\/.*$/, '').replace(/;$/, '').trim();
    if (!line) return;

    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) {
      errors.push({ line: lineNum, message: 'Chybí operátor přiřazení "="' });
      return;
    }

    const lhsRaw = line.slice(0, eqIdx).trim().toUpperCase();
    const rhsRaw = line.slice(eqIdx + 1).trim();

    if (!rhsRaw) {
      errors.push({ line: lineNum, message: 'Pravá strana rovnice je prázdná' });
      return;
    }

    const registered = lhsRaw.endsWith('.D') || lhsRaw.endsWith('.R');
    const targetPin = registered ? lhsRaw.slice(0, -2).trim() : lhsRaw;

    if (!validSet.has(targetPin)) {
      errors.push({
        line: lineNum,
        message: `Neznámý výstupní pin '${targetPin}' (povoleno: ${validOutputs.join(', ')})`,
      });
      return;
    }

    try {
      const ast = parseExpression(rhsRaw);
      const rule: GalEquationRule = {
        targetPin,
        registered,
        expression: rhsRaw,
        lineNumber: lineNum,
      };
      rules.push(rule);
      astRules.push({ rule, ast });
    } catch (err) {
      errors.push({
        line: lineNum,
        message: err instanceof Error ? err.message : 'Chyba syntaxe výrazu',
      });
    }
  });

  const regCount = rules.filter((r) => r.registered).length;
  const combCount = rules.length - regCount;
  const summary =
    errors.length > 0
      ? `Chyba kompilace (${errors.length})`
      : `${rules.length} OLMC (${combCount} komb. / ${regCount} reg.)`;

  const program: CompiledGalProgram = {
    source,
    result: {
      rules,
      errors,
      usedProductTerms: rules.length,
      summary,
    },
    astRules,
  };
  compiledCache.set(key, program);
  return program;
}

export function evaluateGalInstance(
  equations: string,
  device: string,
  inputs: Record<string, LogicLevel>,
  state: Record<string, unknown>,
): Record<string, LogicLevel> {
  const validOutputs =
    device === 'GAL22V10'
      ? ['IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9']
      : ['IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7'];

  const prog = compileGalEquations(equations, validOutputs);

  if (!state.regs) {
    state.regs = {} as Record<string, boolean>;
  }
  const regs = state.regs as Record<string, boolean>;
  const prevClk = (state.prevClk as LogicLevel) ?? '0';
  const clk = inputs.CLK === '1' ? '1' : '0';
  const risingEdge = prevClk === '0' && clk === '1';
  state.prevClk = clk;

  // Build evaluation environment from input pins + previous registered outputs (for feedback like IO7.D = !IO7)
  const env: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(inputs)) {
    env[k.toUpperCase()] = v === '1';
  }
  // Map CLK also to I0
  env['I0'] = clk === '1';
  if (inputs.OE !== undefined) {
    env['I9'] = inputs.OE === '1';
  }
  for (const outPin of validOutputs) {
    if (regs[outPin] !== undefined) {
      env[outPin] = regs[outPin];
    }
  }

  const nextRegs: Record<string, boolean> = { ...regs };
  const outputs: Record<string, LogicLevel> = {};
  const oeDisabled = device === 'GAL16V8' && inputs.OE === '1';

  for (const { rule, ast } of prog.astRules) {
    if (rule.registered) {
      if (risingEdge) {
        nextRegs[rule.targetPin] = evalAst(ast, env);
      }
      const val = Boolean(nextRegs[rule.targetPin]);
      outputs[rule.targetPin] = oeDisabled ? 'Z' : val ? '1' : '0';
    } else {
      const val = evalAst(ast, env);
      nextRegs[rule.targetPin] = val;
      outputs[rule.targetPin] = oeDisabled ? 'Z' : val ? '1' : '0';
    }
  }

  state.regs = nextRegs;
  state.compileSummary = prog.result.summary;
  state.compileErrors = prog.result.errors;

  return outputs;
}
