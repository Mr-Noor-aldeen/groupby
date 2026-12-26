/* Run with: node test.js */
const assert = require('assert');
const G = require('./core.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok   ' + name);
  } catch (err) {
    console.error('FAIL ' + name);
    console.error('     ' + err.message);
    process.exitCode = 1;
  }
}

const SALES = [
  ['region', 'rep', 'amount', 'status'],
  ['North', 'Ana', '1,240.50', 'won'],
  ['North', 'Ben', '980', 'won'],
  ['South', 'Ana', '1.000,25', 'won'],
  ['South', 'Cara', '(500)', 'lost'],
  ['East', 'Ben', '750', 'won'],
  ['East', 'Ben', '', 'open']
];

test('reads a thousands separator', () => {
  assert.strictEqual(G.parseNumber('1,240.50'), 1240.5);
});

test('reads European decimals', () => {
  assert.strictEqual(G.parseNumber('1.000,25'), 1000.25);
});

test('reads parentheses as negative', () => {
  assert.strictEqual(G.parseNumber('(500)'), -500);
});

test('reads a trailing minus', () => {
  assert.strictEqual(G.parseNumber('500-'), -500);
});

test('reads currency symbols and spaces', () => {
  assert.strictEqual(G.parseNumber(' EUR 1 234,50 '), 1234.5);
});

test('refuses a percentage rather than totalling it', () => {
  assert.strictEqual(G.parseNumber('12%'), null);
});

test('refuses text and blanks', () => {
  assert.strictEqual(G.parseNumber('n/a'), null);
  assert.strictEqual(G.parseNumber(''), null);
  assert.strictEqual(G.parseNumber(null), null);
});

test('counts rows per group', () => {
  const out = G.aggregate(SALES, { groupBy: [0], measures: [{ type: 'count' }] });
  assert.deepStrictEqual(out.rows[0], ['region', 'Rows']);
  assert.deepStrictEqual(out.rows.slice(1), [['North', 2], ['South', 2], ['East', 2]]);
  assert.strictEqual(out.groupCount, 3);
});

test('sums a column per group and skips blanks', () => {
  const out = G.aggregate(SALES, { groupBy: [0], measures: [{ type: 'sum', column: 2 }] });
  assert.deepStrictEqual(out.rows[0], ['region', 'Sum of amount']);
  const east = out.rows.find((row) => row[0] === 'East');
  assert.strictEqual(east[1], 750);
});

test('averages only the readable cells', () => {
  const out = G.aggregate(SALES, { groupBy: [0], measures: [{ type: 'avg', column: 2 }] });
  const south = out.rows.find((row) => row[0] === 'South');
  assert.strictEqual(south[1], 250.125);
});

test('min and max per group', () => {
  const out = G.aggregate(SALES, { groupBy: [0], measures: [{ type: 'min', column: 2 }, { type: 'max', column: 2 }] });
  const south = out.rows.find((row) => row[0] === 'South');
  assert.deepStrictEqual(south.slice(1), [-500, 1000.25]);
});

test('counts distinct values, ignoring case', () => {
  const rows = [
    ['region', 'rep'],
    ['North', 'Ana'],
    ['north', 'ana'],
    ['North', 'Ben']
  ];
  const out = G.aggregate(rows, { groupBy: [0], measures: [{ type: 'distinct', column: 1 }] });
  assert.strictEqual(out.rows.length, 2);
  assert.strictEqual(out.rows[1][1], 2);
  assert.strictEqual(out.rows[1][0], 'North');
});

test('groups on two columns', () => {
  const out = G.aggregate(SALES, { groupBy: [0, 3], measures: [{ type: 'count' }] });
  assert.deepStrictEqual(out.rows[0], ['region', 'status', 'Rows']);
  const eastWon = out.rows.find((row) => row[0] === 'East' && row[1] === 'won');
  assert.deepStrictEqual(eastWon, ['East', 'won', 1]);
  assert.strictEqual(out.groupCount, 5);
});

test('names an empty group value instead of dropping it', () => {
  const rows = [['team', 'hours'], ['', '4'], ['Ops', '5']];
  const out = G.aggregate(rows, { groupBy: [0], measures: [{ type: 'count' }] });
  assert.deepStrictEqual(out.rows[1], ['(blank)', 1]);
});

test('reports cells it could not read', () => {
  const rows = [['team', 'hours'], ['Ops', '4'], ['Ops', 'twelve'], ['Ops', '']];
  const out = G.aggregate(rows, { groupBy: [0], measures: [{ type: 'sum', column: 1 }] });
  assert.deepStrictEqual(out.badValues, [{ column: 1, name: 'hours', count: 1 }]);
  assert.strictEqual(out.rows[1][1], 4);
});

test('leaves a total blank when no cell was readable', () => {
  const rows = [['team', 'hours'], ['Ops', 'n/a']];
  const out = G.aggregate(rows, { groupBy: [0], measures: [{ type: 'sum', column: 1 }] });
  assert.strictEqual(out.rows[1][1], '');
});

test('labels measures by the column they use', () => {
  const out = G.aggregate(SALES, { groupBy: [0], measures: [{ type: 'sum', column: 2 }, { type: 'distinct', column: 1 }] });
  assert.deepStrictEqual(out.rows[0], ['region', 'Sum of amount', 'Distinct rep']);
});

test('rounds float noise out of totals', () => {
  const rows = [['team', 'hours'], ['Ops', '0.1'], ['Ops', '0.2']];
  const out = G.aggregate(rows, { groupBy: [0], measures: [{ type: 'sum', column: 1 }] });
  assert.strictEqual(out.rows[1][1], 0.3);
});

test('keeps group order of first appearance', () => {
  const rows = [['team'], ['b'], ['a'], ['b']];
  const out = G.aggregate(rows, { groupBy: [0], measures: [{ type: 'count' }] });
  assert.deepStrictEqual(out.rows.slice(1), [['b', 2], ['a', 1]]);
});

test('parses quoted CSV and re-writes it', () => {
  const rows = G.parseCsv('name,note\n"Ruiz, Ana","said ""hi"""\n');
  assert.deepStrictEqual(rows, [['name', 'note'], ['Ruiz, Ana', 'said "hi"']]);
  assert.strictEqual(G.toCsv(rows), 'name,note\n"Ruiz, Ana","said ""hi"""');
});

test('parses semicolon files', () => {
  assert.deepStrictEqual(G.parseCsv('a;b\n1;2\n'), [['a', 'b'], ['1', '2']]);
});

test('sorts a table by a numeric column', () => {
  const table = [['team', 'total'], ['a', 10], ['b', 2], ['c', 33]];
  const sorted = G.sortTable(table, 1, true);
  assert.deepStrictEqual(sorted.map((row) => row[0]), ['team', 'c', 'a', 'b']);
});

test('sorts text groups by name', () => {
  const table = [['team', 'total'], ['South', 1], ['East', 2], ['North', 3]];
  const sorted = G.sortTable(table, 0, false);
  assert.deepStrictEqual(sorted.map((row) => row[0]), ['team', 'East', 'North', 'South']);
});

test('reads Arabic-Indic digits as a number', () => {
  assert.strictEqual(G.parseNumber('\u0661\u0662\u0663\u0664'), 1234);
});

test('reads a UTF-16 file the way Excel writes one for Arabic', () => {
  const text = '\u0627\u0644\u0627\u0633\u0645';
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes[0] = 0xFF; bytes[1] = 0xFE;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes[2 + i * 2] = code & 0xFF;
    bytes[3 + i * 2] = code >> 8;
  }
  const out = G.decodeBytes(bytes);
  assert.strictEqual(out.encoding, 'utf-16le');
  assert.strictEqual(out.text, text);
});

test('still guesses Windows-1256 for a page of Arabic bytes', () => {
  const out = G.decodeBytes(new Uint8Array([0xE3, 0xCD, 0xE3, 0xCF]));
  assert.strictEqual(out.encoding, 'windows-1256');
  assert.strictEqual(out.text, '\u0645\u062D\u0645\u062F');
});

console.log('\n' + passed + ' checks passed');
