import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatCOPAmount, parseCOPAmount } from '../src/utils/cop.mjs';

test('COP format uses grouping dots and parses only whole pesos', () => {
  for (const [value, expected] of [[0, '0'], [45000, '45.000'], [1250000, '1.250.000'], [100000000, '100.000.000']]) {
    assert.equal(formatCOPAmount(value), expected);
    assert.equal(parseCOPAmount(expected), value);
    assert.equal(parseCOPAmount(String(value)), value);
    assert.equal(parseCOPAmount(`$ ${expected} COP`), value);
  }
  assert.equal(parseCOPAmount(' COP $ 1.250.000,00 '), 1250000);
  for (const invalid of ['', ' ', '-1', '+1', '1e6', '2E5', 'Infinity', 'NaN', '12,50', '1.25', '1,250,000', '1.250.000,50', '10 pesos', '1<script>', '9007199254740992', null, 45000]) assert.equal(parseCOPAmount(invalid), null, String(invalid));
  for (const invalid of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => formatCOPAmount(invalid));
});
