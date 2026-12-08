import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATE_FILTERS, parseDuration, parseTemplate, formatDuration } from '@genius/shared';
import { FILTERS, renderTemplate, renderText } from '../src/engine/template';
import { formatDate, parseDate } from '../src/engine/dates';

const scope = {
  user: { id: '1', username: 'alice', mention: '<@1>' },
  guild: { id: 'g1', name: 'Guild' },
  var: { items: [{ name: 'a', value: 3 }, { name: 'b', value: 10 }], count: 5, text: '  Hi There ', empty: '', nested: { deep: { x: 42 } }, list: [3, 1, 2] },
  option: { reason: '' },
};

test('paths, whole-string raw values and interpolation', () => {
  assert.equal(renderTemplate('Hello {user.username}!', scope), 'Hello alice!');
  assert.deepEqual(renderTemplate('{var.items}', scope), scope.var.items);
  assert.equal(renderTemplate('{var.count}', scope), 5);
  assert.equal(renderTemplate(' {var.count} ', scope), 5, 'surrounding whitespace still counts as whole-string');
  assert.equal(renderTemplate('{var.items.1.name}', scope), 'b');
  assert.equal(renderTemplate('{var.items.-1.value}', scope), 10);
  assert.equal(renderTemplate('{var.nested.deep.x}', scope), 42);
  assert.equal(renderTemplate('n={var.missing.path}.', scope), 'n=.');
  assert.equal(renderTemplate('{var.missing}', scope), undefined);
  assert.equal(renderTemplate('{server.name}', scope), 'Guild', 'server aliases guild');
  assert.equal(renderTemplate('{var.items.length}', scope), 2);
  assert.equal(renderTemplate('Hi {user}', scope), 'Hi <@1>', 'objects with mention stringify to the mention');
});

test('escapes and non-expressions are literal', () => {
  assert.equal(renderTemplate('\\{user.username\\}', scope), '{user.username}');
  assert.equal(renderTemplate('{"a": 1}', scope), '{"a": 1}');
  assert.equal(renderTemplate('{"name": "{user.username}"}', scope), '{"name": "alice"}');
  assert.equal(renderTemplate('{}', scope), '{}');
  assert.equal(renderTemplate('a { b', scope), 'a { b');
  assert.equal(renderTemplate('\\d{2,3}', scope), '\\d{2,3}', 'regex quantifiers survive');
  assert.equal(renderTemplate(42 as unknown as string, scope), 42);
});

test('filters', () => {
  const r = (s: string) => renderTemplate(s, scope);
  assert.equal(r('{user.username | upper}'), 'ALICE');
  assert.equal(r('{var.text | trim | lower}'), 'hi there');
  assert.equal(r('{option.reason | default:"No reason"}'), 'No reason');
  assert.equal(r('{var.missing | default:user.username}'), 'alice', 'path arguments');
  assert.equal(r('{var.count | plus:2 | times:3}'), 21);
  assert.equal(r('{var.count | divide:3 | round:2}'), 1.67);
  assert.equal(r('{var.items | map:"name" | join:", "}'), 'a, b');
  assert.equal(r('{var.items | length}'), 2);
  assert.deepEqual(r('{var.list | sort}'), [1, 2, 3]);
  assert.deepEqual(r('{var.items | sort:"value" | reverse | first}'), { name: 'b', value: 10 });
  assert.equal(r('{var.items | map:"value" | sum}'), 13);
  assert.equal(r('{var.count | json}'), '5');
  assert.equal(r('{"hello world" | title}'), 'Hello World');
  assert.equal(r('{"abcdef" | truncate:4}'), 'abc…');
  assert.equal(r('{"a,b , c" | split:"," | length}'), 3);
  assert.equal(r('{"x y" | url_encode}'), 'x%20y');
  assert.equal(r('{"hi" | base64 | base64_decode}'), 'hi');
  assert.equal(r('{1 | ordinal}'), '1st');
  assert.equal(r('{22 | ordinal}'), '22nd');
  assert.equal(r('{1234567.891 | format_number:2}'), '1,234,567.89');
  assert.equal(r('{"123" | mention}'), '<@123>');
  assert.equal(r('{5400 | duration}'), '1h 30m');
  assert.equal(r('{"2024-01-02T03:04:05Z" | date:"YYYY/MM/DD HH:mm"}'), '2024/01/02 03:04');
  assert.equal(r('{"2024-01-02T03:04:05Z" | timestamp:"R"}'), '<t:1704164645:R>');
  assert.equal(r('{"2024-01-02T03:04:05Z" | unix}'), 1704164645);
  assert.equal(r('{var.list | at:-1}'), 2);
  assert.deepEqual(r('{var.list | slice:0,2}'), [3, 1]);
  assert.equal(r('{"Hello" | contains:"ell"}'), true);
  assert.equal(r('{"*bold*" | escape_markdown}'), '\\*bold\\*');
  assert.equal(r('{7 | pad_start:3,"0"}'), '007');
  assert.equal(r('{"x" | nosuchfilter}'), 'x', 'unknown filters are ignored');
  assert.equal(renderText('{var.items | map:"name"}', scope), 'a, b');
});

test('every documented filter is implemented and vice versa', () => {
  const documented = TEMPLATE_FILTERS.map((f) => f.name).sort();
  const implemented = Object.keys(FILTERS).sort();
  assert.deepEqual(implemented, documented);
  for (const f of TEMPLATE_FILTERS) {
    const parts = parseTemplate(f.example);
    assert.ok(parts.some((p) => p.kind === 'expr' && p.expr.filters.some((x) => x.name === f.name)), `example for ${f.name} parses`);
  }
});

test('durations and dates', () => {
  assert.equal(parseDuration('10m'), 600);
  assert.equal(parseDuration('1h30m'), 5400);
  assert.equal(parseDuration('1h 5m 3s'), 3903);
  assert.equal(parseDuration('2 days'), 172800);
  assert.equal(parseDuration(90), 90);
  assert.equal(parseDuration('90'), 90);
  assert.equal(parseDuration('abc'), null);
  assert.equal(parseDuration('10x'), null);
  assert.equal(formatDuration(3661), '1h 1m 1s');
  assert.equal(formatDuration(3661, true), '1 hour, 1 minute, 1 second');
  const now = Date.UTC(2024, 0, 1, 12, 0, 0);
  assert.equal(parseDate('in 2h', now)?.getTime(), now + 7200_000);
  assert.equal(parseDate('3 days ago', now)?.getTime(), now - 3 * 86400_000);
  assert.equal(parseDate('1704067200', now)?.toISOString(), '2024-01-01T00:00:00.000Z');
  assert.equal(parseDate('<t:1704067200:R>', now)?.toISOString(), '2024-01-01T00:00:00.000Z');
  assert.equal(parseDate('tomorrow', now)?.toISOString(), '2024-01-02T00:00:00.000Z');
  assert.equal(parseDate('garbage'), null);
  const d = new Date('2024-03-05T14:07:09Z');
  assert.equal(formatDate(d, 'dddd D MMMM YYYY, h:mm A'), 'Tuesday 5 March 2024, 2:07 PM');
  assert.equal(formatDate(d, 'HH:mm [UTC]'), '14:07 UTC');
  assert.equal(formatDate(d, 'HH:mm Z', 'Asia/Tokyo'), '23:07 +09:00');
});
