export interface WatermarkConfig {
  enabled: boolean;
  label: string;
  opacity: number;
}

export interface WatermarkIdentity {
  userIdentity: string;
  sessionCode: string;
}

const DEFAULT_LABEL = 'N2 DOJO · NỘI BỘ';
const DEFAULT_OPACITY = 0.06;

function readEnvRecord(overrideEnv?: Record<string, string | undefined>): Record<string, string | undefined> {
  if (overrideEnv) {
    return overrideEnv;
  }
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (metaEnv && typeof metaEnv === 'object') {
    return metaEnv;
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

export function getWatermarkConfigFromEnv(
  overrideEnv?: Record<string, string | undefined>
): WatermarkConfig {
  const env = readEnvRecord(overrideEnv);
  const rawEnabled = (env.VITE_WATERMARK_ENABLED ?? 'true').trim().toLowerCase();
  const enabled = rawEnabled !== 'false' && rawEnabled !== '0' && rawEnabled !== 'off';

  const rawLabel = (env.VITE_WATERMARK_TEXT ?? '').trim();
  const label = rawLabel || DEFAULT_LABEL;

  const parsedOpacity = Number(env.VITE_WATERMARK_OPACITY);
  const opacity = Number.isFinite(parsedOpacity)
    ? Math.min(0.25, Math.max(0.02, parsedOpacity))
    : DEFAULT_OPACITY;

  return { enabled, label, opacity };
}

export function formatWatermarkTimestamp(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export function buildWatermarkLines(params: {
  userIdentity: string;
  sessionCode: string;
  timestamp: string;
  label: string;
  scopeLabel?: string;
}): [string, string] {
  const scope = params.scopeLabel ? ` [${params.scopeLabel}]` : '';
  const line1 = `${params.label}${scope} · ${params.userIdentity}`.slice(0, 96);
  const line2 = `SID:${params.sessionCode} · ${params.timestamp}`.slice(0, 96);
  return [line1, line2];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildWatermarkSvgDataUri(
  lines: [string, string],
  color = '#64748b'
): string {
  const safeLine1 = escapeXml(lines[0]);
  const safeLine2 = escapeXml(lines[1]);
  const safeColor = escapeXml(color);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="200" viewBox="0 0 360 200">` +
    `<g transform="translate(180 100) rotate(-24)">` +
    `<text x="0" y="-6" text-anchor="middle" fill="${safeColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="600" letter-spacing="0.4">${safeLine1}</text>` +
    `<text x="0" y="12" text-anchor="middle" fill="${safeColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" letter-spacing="0.5">${safeLine2}</text>` +
    `</g>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
