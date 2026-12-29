import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWatermarkLines,
  buildWatermarkSvgDataUri,
  formatWatermarkTimestamp,
  getWatermarkConfigFromEnv,
} from './watermark';

test('watermark config, timestamp, line builder, and SVG data URI handle env toggles and XML escaping', () => {
  const defaultCfg = getWatermarkConfigFromEnv({});
  assert.equal(defaultCfg.enabled, true);
  assert.equal(defaultCfg.label, 'N2 DOJO · NỘI BỘ');
  assert.equal(defaultCfg.opacity, 0.06);

  const disabledCfg = getWatermarkConfigFromEnv({ VITE_WATERMARK_ENABLED: 'false' });
  assert.equal(disabledCfg.enabled, false);

  const customCfg = getWatermarkConfigFromEnv({
    VITE_WATERMARK_ENABLED: 'true',
    VITE_WATERMARK_TEXT: 'CUSTOM JLPT <N2>',
    VITE_WATERMARK_OPACITY: '0.99',
  });
  assert.equal(customCfg.enabled, true);
  assert.equal(customCfg.label, 'CUSTOM JLPT <N2>');
  assert.equal(customCfg.opacity, 0.25);

  const ts = formatWatermarkTimestamp(new Date(2026, 11, 29, 9, 5));
  assert.equal(ts, '2026-12-29 09:05');

  const lines = buildWatermarkLines({
    userIdentity: 'student@jlptn2.local (user)',
    sessionCode: 'AB12CD34',
    timestamp: ts,
    label: customCfg.label,
    scopeLabel: 'QUIZ',
  });
  assert.ok(lines[0].includes('CUSTOM JLPT <N2> [QUIZ]'));
  assert.ok(lines[0].includes('student@jlptn2.local'));
  assert.equal(lines[1], 'SID:AB12CD34 · 2026-12-29 09:05');

  const uri = buildWatermarkSvgDataUri(lines);
  assert.ok(uri.startsWith('data:image/svg+xml;charset=utf-8,'));
  const decoded = decodeURIComponent(uri.slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.ok(decoded.includes('&lt;N2&gt;'));
  assert.ok(decoded.includes('SID:AB12CD34'));
});
