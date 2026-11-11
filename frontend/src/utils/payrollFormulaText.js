/**
 * Translates stored payroll formulas (JavaScript expressions) to and from a list
 * of plain-math tokens, so they can be shown and edited without any code.
 *
 * A formula that uses anything beyond basic math (conditions, dates, ...) makes
 * parseExpression return null. Such formulas must never be re-serialized, because
 * the tokens could not represent them and the logic would be lost.
 */

export const FIELDS = [
  { value: 'rateNbc584', label: 'Basic Rate (NBC 584)', category: 'Salary' },
  { value: 'rateNbc594', label: 'Basic Rate (NBC 594)', category: 'Salary' },
  { value: 'nbc594', label: 'NBC 594', category: 'Salary' },
  { value: 'nbcDiffl597', label: 'NBC Adjustment', category: 'Salary' },
  { value: 'increment', label: 'Salary Increment', category: 'Salary' },
  { value: 'h', label: 'Absent Hours', category: 'Absences' },
  { value: 'm', label: 'Absent Minutes', category: 'Absences' },
  { value: 's', label: 'Absent Seconds', category: 'Absences' },
  { value: 'withholdingTax', label: 'Withholding Tax', category: 'Government' },
  { value: 'PhilHealthContribution', label: 'PhilHealth', category: 'Government' },
  { value: 'pagibigFundCont', label: 'Pag-IBIG Contribution', category: 'Government' },
  { value: 'pagibig2', label: 'Pag-IBIG 2', category: 'Government' },
  { value: 'gsisSalaryLoan', label: 'GSIS Salary Loan', category: 'Loans' },
  { value: 'gsisPolicyLoan', label: 'GSIS Policy Loan', category: 'Loans' },
  { value: 'gfal', label: 'GFAL', category: 'Loans' },
  { value: 'gsisArrears', label: 'GSIS Arrears', category: 'Loans' },
  { value: 'cpl', label: 'CPL', category: 'Loans' },
  { value: 'mpl', label: 'MPL', category: 'Loans' },
  { value: 'eal', label: 'EAL', category: 'Loans' },
  { value: 'mplLite', label: 'MPL Lite', category: 'Loans' },
  { value: 'emergencyLoan', label: 'Emergency Loan', category: 'Loans' },
  { value: 'multiPurpLoan', label: 'Multi-Purpose Loan', category: 'Loans' },
  { value: 'landbankSalaryLoan', label: 'Landbank Salary Loan', category: 'Loans' },
  { value: 'gsisOthers', label: 'GSIS Others', category: 'Loans' },
  { value: 'pagibigCalLoan', label: 'Pag-IBIG Calamity Loan', category: 'Loans' },
  { value: 'pagibigOthers', label: 'Pag-IBIG Others', category: 'Loans' },
  { value: 'mtslaSalaryLoan', label: 'MTSLA Salary Loan', category: 'Loans' },
  { value: 'liquidatingCash', label: 'Liquidating Cash', category: 'Other' },
  { value: 'earistCreditCoop', label: 'EARIST Credit Coop', category: 'Other' },
  { value: 'feu', label: 'FEU', category: 'Other' },
  { value: 'ec', label: 'EC', category: 'Other' },
  { value: 'grossSalary', label: 'Gross Salary', category: 'Computed Results' },
  { value: 'lwopRatePerDay', label: 'Leave Without Pay Rate per Day', category: 'Computed Results' },
  { value: 'abs', label: 'Absence Deductions', category: 'Computed Results' },
  { value: 'personalLifeRetIns', label: 'Personal Life Retirement Insurance', category: 'Computed Results' },
  { value: 'netSalary', label: 'Net Salary', category: 'Computed Results' },
  { value: 'totalGsisDeds', label: 'Total GSIS Deductions', category: 'Computed Results' },
  { value: 'totalPagibigDeds', label: 'Total Pag-IBIG Deductions', category: 'Computed Results' },
  { value: 'totalOtherDeds', label: 'Total Other Deductions', category: 'Computed Results' },
  { value: 'totalDeductions', label: 'Total Deductions', category: 'Computed Results' },
  { value: 'netAmountDue', label: 'Net Amount Due', category: 'Computed Results' },
  { value: 'pay1stCompute', label: '1st Half Pay (Computed)', category: 'Computed Results' },
  { value: 'pay2ndCompute', label: '2nd Half Pay (Computed)', category: 'Computed Results' },
  { value: 'pay1st', label: '1st Half Pay', category: 'Computed Results' },
  { value: 'pay2nd', label: '2nd Half Pay', category: 'Computed Results' },
  { value: 'rtIns', label: 'Retirement Insurance', category: 'Computed Results' },
];

export const FUNCTIONS = [
  { value: 'Math.floor', label: 'Round Down', hint: '3.7 becomes 3' },
  { value: 'Math.ceil', label: 'Round Up', hint: '3.2 becomes 4' },
  { value: 'Math.round', label: 'Round', hint: '3.5 becomes 4' },
  { value: 'Math.min', label: 'Lower of', hint: 'Uses the smaller of two values', twoValues: true },
  { value: 'Math.max', label: 'Higher of', hint: 'Uses the bigger of two values', twoValues: true },
];

const SYMBOL_LABELS = { '+': '+', '-': '−', '*': '×', '/': '÷', '(': '(', ')': ')', ',': ',' };
const OPERATORS = ['+', '-', '*', '/'];

const FIELD_LABELS = Object.fromEntries(FIELDS.map((f) => [f.value, f.label]));
const FUNCTION_BY_VALUE = Object.fromEntries(FUNCTIONS.map((f) => [f.value, f]));

/** Shows a key that has no label yet as words: "payrollMonthDays" -> "Payroll Month Days". */
export const fieldLabel = (key) =>
  FIELD_LABELS[key] ||
  key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/** Shows clean fractions as percentages (0.09 -> 9%). The stored number is unchanged. */
const numberLabel = (value) => {
  const n = Number(value);
  if (n > 0 && n < 1) {
    const percent = n * 100;
    const rounded = Math.round(percent * 100) / 100;
    if (Math.abs(percent - rounded) < 1e-9) return `${rounded}%`;
  }
  return value;
};

export const tokenLabel = (token) => {
  if (token.type === 'field') return fieldLabel(token.value);
  if (token.type === 'number') return numberLabel(token.value);
  if (token.type === 'func') return `${FUNCTION_BY_VALUE[token.value].label} (`;
  return SYMBOL_LABELS[token.value];
};

export const tokensToText = (tokens, label = tokenLabel) =>
  tokens
    .map((token) => label(token))
    .join(' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+,/g, ',');

const NOT_A_FIELD =
  /^(?:item|Math|parseFloat|parseInt|Number|true|false|null|undefined|NaN|Infinity|new|typeof|void|this|function|var|let|const|return|if|else|in|of|instanceof|delete|await|yield|class)$/;

// "|| 0" is only accepted inside parentheses. Outside them it would apply to the
// whole sum to its left, which a single field token cannot represent.
const FIELD_PATTERNS = [
  /\(\s*(?:parseFloat|Number)\(\s*(?:item\.)?([A-Za-z_]\w*)\s*\)\s*\|\|\s*0\s*\)/y,
  /\(\s*item\.([A-Za-z_]\w*)\s*\|\|\s*0\s*\)/y,
  /(?:parseFloat|Number)\(\s*(?:item\.)?([A-Za-z_]\w*)\s*(?:\|\|\s*0\s*)?\)/y,
  /item\.([A-Za-z_]\w*)/y,
];
const FUNCTION_PATTERN = /Math\.(floor|ceil|round|min|max)\s*\(/y;
const NUMBER_PATTERN = /(?:\d+(?:\.\d+)?|\.\d+)(?![\w.])/y;
const BARE_FIELD_PATTERN = /([A-Za-z_]\w*)(?!\s*[.(\w])/y;

const matchAt = (pattern, text, index) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};

/** @returns {Array|null} tokens, or null if the formula is more than basic math */
export function parseExpression(expression) {
  if (!expression || typeof expression !== 'string') return null;

  const tokens = [];
  let i = 0;

  scan: while (i < expression.length) {
    if (/\s/.test(expression[i])) {
      i += 1;
      continue;
    }

    for (const pattern of FIELD_PATTERNS) {
      const match = matchAt(pattern, expression, i);
      if (match) {
        if (NOT_A_FIELD.test(match[1])) return null;
        tokens.push({ type: 'field', value: match[1] });
        i += match[0].length;
        continue scan;
      }
    }

    const func = matchAt(FUNCTION_PATTERN, expression, i);
    if (func) {
      tokens.push({ type: 'func', value: `Math.${func[1]}` });
      i += func[0].length;
      continue;
    }

    const number = matchAt(NUMBER_PATTERN, expression, i);
    if (number) {
      tokens.push({ type: 'number', value: number[0] });
      i += number[0].length;
      continue;
    }

    if ('+-*/(),'.includes(expression[i])) {
      // "**", "++" and "--" look like two symbols but mean something else in code.
      if (/^(?:\*\*|\+\+|--|\/\/|\/\*)/.test(expression.slice(i))) return null;
      tokens.push({ type: 'symbol', value: expression[i] });
      i += 1;
      continue;
    }

    const bare = matchAt(BARE_FIELD_PATTERN, expression, i);
    if (bare && !NOT_A_FIELD.test(bare[1])) {
      tokens.push({ type: 'field', value: bare[1] });
      i += bare[0].length;
      continue;
    }

    return null;
  }

  return validateTokens(tokens) ? null : tokens;
}

export const serializeTokens = (tokens) =>
  tokens
    .map((token) => {
      if (token.type === 'field') return `parseFloat(item.${token.value} || 0)`;
      if (token.type === 'func') return `${token.value}(`;
      return token.value;
    })
    .join(' ');

/** @returns {string|null} a plain-language problem, or null if the formula is complete */
export function validateTokens(tokens) {
  if (tokens.length === 0) return 'Add at least one item to the formula.';

  const open = [];
  let needValue = true;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const isValue = token.type === 'field' || token.type === 'number';
    const previous = i > 0 ? tokens[i - 1] : null;

    if (needValue) {
      if (isValue) {
        needValue = false;
      } else if (token.type === 'func') {
        open.push({ func: FUNCTION_BY_VALUE[token.value], commas: 0 });
      } else if (token.value === '(') {
        open.push({ func: null, commas: 0 });
      } else if (token.value === '-') {
        // A minus sign in front of a value, such as -5.
      } else if (previous && (previous.type === 'func' || previous.value === '(') && token.value === ')') {
        return 'The brackets are empty. Put a value inside them.';
      } else if (previous) {
        return `A value is missing between "${tokenLabel(previous)}" and "${tokenLabel(token)}".`;
      } else {
        return `The formula cannot start with "${tokenLabel(token)}".`;
      }
    } else if (token.type === 'symbol' && OPERATORS.includes(token.value)) {
      needValue = true;
    } else if (token.value === ')') {
      const group = open.pop();
      if (!group) return 'There is a ")" without a matching "(".';
      if (group.func?.twoValues && group.commas !== 1) {
        return `"${group.func.label}" needs two values separated by a comma.`;
      }
    } else if (token.value === ',') {
      const group = open[open.length - 1];
      if (!group?.func?.twoValues) return 'A comma can only be used inside "Lower of" or "Higher of".';
      group.commas += 1;
      needValue = true;
    } else {
      return `Add + − × or ÷ between "${tokenLabel(previous)}" and "${tokenLabel(token)}".`;
    }
  }

  if (needValue) return 'The formula is not finished. Add a value at the end.';
  if (open.length > 0) return 'A bracket is still open. Add a ")" to close it.';
  return null;
}

/*
 * Steps: a formula written as a top-to-bottom list, like using a calculator.
 *   [{ op: 'start', terms: [{ op: null, value: token }] },
 *    { op: 'add',   terms: [{ op: null, value: token }, { op: '*', value: token }] }]
 * Each step applies to the total so far. Its terms multiply or divide together
 * first, so "Add Absent Hours times Rate" is a single step.
 */

export const STEP_OPTIONS = [
  { value: 'add', label: 'Add' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'multiply', label: 'Multiply by' },
  { value: 'divide', label: 'Divide by' },
  { value: 'roundDown', label: 'Round down', noValue: true },
  { value: 'roundUp', label: 'Round up', noValue: true },
  { value: 'round', label: 'Round off', noValue: true },
  { value: 'noMoreThan', label: 'But no more than' },
  { value: 'noLessThan', label: 'But no less than' },
];

const ROUND_FUNCTIONS = { roundDown: 'Math.floor', roundUp: 'Math.ceil', round: 'Math.round' };
const LIMIT_FUNCTIONS = { noMoreThan: 'Math.min', noLessThan: 'Math.max' };
const STEP_SYMBOLS = { add: '+', subtract: '-', multiply: '*', divide: '/' };
const STEP_BY_SYMBOL = { '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide' };
const STEP_BY_FUNCTION = {
  'Math.floor': 'roundDown',
  'Math.ceil': 'roundUp',
  'Math.round': 'round',
  'Math.min': 'noMoreThan',
  'Math.max': 'noLessThan',
};

const stepNeedsValue = (step) => !ROUND_FUNCTIONS[step.op];

/** Builds a syntax tree with normal math precedence. Tokens must already be valid. */
function buildTree(tokens) {
  let i = 0;
  const peek = () => tokens[i]?.value;

  const parsePrimary = () => {
    const token = tokens[i];
    i += 1;
    if (token.type === 'field' || token.type === 'number') return { kind: 'value', token };
    if (token.type === 'func') {
      const args = [parseSum()];
      while (peek() === ',') {
        i += 1;
        args.push(parseSum());
      }
      i += 1; // ")"
      return { kind: 'func', name: token.value, args };
    }
    if (token.value === '-') return { kind: 'negative', operand: parsePrimary() };
    const inner = parseSum(); // "("
    i += 1; // ")"
    return inner;
  };

  const parseProduct = () => {
    let node = parsePrimary();
    while (peek() === '*' || peek() === '/') {
      const op = peek();
      i += 1;
      node = { kind: 'binary', op, left: node, right: parsePrimary() };
    }
    return node;
  };

  function parseSum() {
    let node = parseProduct();
    while (peek() === '+' || peek() === '-') {
      const op = peek();
      i += 1;
      node = { kind: 'binary', op, left: node, right: parseProduct() };
    }
    return node;
  }

  return parseSum();
}

/** A plain value, or values joined only by × and ÷. @returns terms or null */
function toTerms(node) {
  if (node.kind === 'value') return [{ op: null, value: node.token }];
  if (node.kind === 'binary' && (node.op === '*' || node.op === '/') && node.right.kind === 'value') {
    const left = toTerms(node.left);
    return left && [...left, { op: node.op, value: node.right.token }];
  }
  return null;
}

function toSteps(node) {
  const terms = toTerms(node);
  if (terms) return [{ op: 'start', terms }];

  if (node.kind === 'binary') {
    const op = STEP_BY_SYMBOL[node.op];
    const rightTerms = toTerms(node.right);
    if (rightTerms) {
      const steps = toSteps(node.left);
      return steps && [...steps, { op, terms: rightTerms }];
    }
    // a + b equals b + a, so a complex right side can go first.
    const leftTerms = node.op === '+' || node.op === '*' ? toTerms(node.left) : null;
    if (leftTerms) {
      const steps = toSteps(node.right);
      return steps && [...steps, { op, terms: leftTerms }];
    }
    return null;
  }

  if (node.kind === 'func') {
    const op = STEP_BY_FUNCTION[node.name];
    if (node.args.length === 1) {
      const steps = toSteps(node.args[0]);
      return steps && [...steps, { op, terms: [] }];
    }
    const [first, second] = node.args;
    const secondTerms = toTerms(second);
    if (secondTerms) {
      const steps = toSteps(first);
      return steps && [...steps, { op, terms: secondTerms }];
    }
    const firstTerms = toTerms(first);
    if (firstTerms) {
      const steps = toSteps(second);
      return steps && [...steps, { op, terms: firstTerms }];
    }
  }

  return null;
}

/** @returns {Array|null} steps, or null if the formula cannot be written as steps */
export function parseSteps(expression) {
  const tokens = parseExpression(expression);
  return tokens ? toSteps(buildTree(tokens)) : null;
}

const termsToExpression = (terms) =>
  serializeTokens(
    terms.flatMap((term) => (term.op ? [{ type: 'symbol', value: term.op }, term.value] : [term.value])),
  );

/** Steps must be complete (see validateSteps). */
export function serializeSteps(steps) {
  let expression = '';
  let endsInSum = false;

  steps.forEach((step) => {
    const terms = termsToExpression(step.terms);
    if (step.op === 'start') {
      expression = terms;
    } else if (step.op === 'add' || step.op === 'subtract') {
      expression = `${expression} ${STEP_SYMBOLS[step.op]} ${terms}`;
      endsInSum = true;
      return;
    } else if (step.op === 'multiply' || step.op === 'divide') {
      const left = endsInSum ? `(${expression})` : expression;
      const right = step.terms.length > 1 ? `(${terms})` : terms;
      expression = `${left} ${STEP_SYMBOLS[step.op]} ${right}`;
    } else if (ROUND_FUNCTIONS[step.op]) {
      expression = `${ROUND_FUNCTIONS[step.op]}(${expression})`;
    } else {
      expression = `${LIMIT_FUNCTIONS[step.op]}(${expression}, ${terms})`;
    }
    endsInSum = false;
  });

  return expression;
}

/** @returns {string|null} a plain-language problem, or null if every step is filled in */
export function validateSteps(steps) {
  const incomplete = steps.some(
    (step) => stepNeedsValue(step) && step.terms.some((term) => !term.value),
  );
  if (incomplete) return 'Fill in every box, or remove the steps you do not need.';

  const dividesByZero = steps.some((step) =>
    step.terms.some(
      (term, i) =>
        term.value.type === 'number' && Number(term.value.value) === 0 &&
        (term.op === '/' || (i === 0 && step.op === 'divide')),
    ),
  );
  return dividesByZero ? 'A number cannot be divided by zero.' : null;
}

/** Reads what a person typed: "500" or "9%". @returns a number token, or null */
export function parseTypedNumber(text) {
  const match = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(%?)\s*$/.exec(text);
  if (!match) return null;
  const value = match[2] ? +(Number(match[1]) / 100).toFixed(10) : Number(match[1]);
  return { type: 'number', value: String(value) };
}
