// Kiểm thử công cụ phát hành (không cần trình duyệt): lint quyền riêng tư (v1.37).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scan, check } from './lint_privacy.mjs';

test('P5-T10: lint quyền riêng tư bắt được số tiền ghép vào chữ', () => {
  const bad = "const a = h('p', {}, `Còn ${Money.format(x)} và ${Money.compact(y)}`);\nconst ok = h('p', {}, 'Còn ', C.money(x));\nconst b = `${n} khoản`;";
  const hits = scan(bad);
  assert.equal(hits.length, 2); assert.deepEqual(hits.map(x => x.line), [1, 1]);
});
test('P5-T10: index.html không vượt mốc đã ghi (tools/privacy_baseline.json)', () => {
  const r = check();
  assert.ok(r.ok, `${r.count} > mốc ${r.baseline}`);
});
