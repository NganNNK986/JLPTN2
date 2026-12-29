export const ALLOWED_SOURCE_FILE_MIMES = [
  'text/plain',
  'text/markdown',
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const MAX_SOURCE_FILE_BYTES = 4 * 1024 * 1024; // 4 MB

export interface SourceCitation {
  title: string;
  uri: string;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv6 unique-local (fc00::/7) or link-local (fe80::/10)
  if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(host) && host.includes(':')) {
    return true;
  }

  // IPv4 numeric check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  return false;
}

/**
 * Validates that a user-provided article URL is a safe, public HTTP(S) URL.
 */
export function validatePublicArticleUrl(raw: string): {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Vui lòng nhập đường link (URL) bài báo hoặc đề thi.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: 'Đường link quá dài. Vui lòng kiểm tra lại URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Đường link không hợp lệ. Vui lòng nhập URL đầy đủ bắt đầu bằng https://',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Chỉ hỗ trợ liên kết web http:// hoặc https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Không hỗ trợ URL chứa thông tin đăng nhập.',
    };
  }

  if (!parsed.hostname || !parsed.hostname.includes('.') || isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      ok: false,
      error: 'Vui lòng nhập đường link bài báo công khai (không hỗ trợ địa chỉ nội bộ/localhost).',
    };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

export function sanitizeCitations(raw: unknown): SourceCitation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SourceCitation[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawUri = typeof rec.uri === 'string' ? rec.uri.trim() : '';
    const check = validatePublicArticleUrl(rawUri);
    if (!check.ok || !check.normalizedUrl) continue;
    if (seen.has(check.normalizedUrl)) continue;
    seen.add(check.normalizedUrl);

    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim().slice(0, 140)
        : new URL(check.normalizedUrl).hostname;
    out.push({ title, uri: check.normalizedUrl });
  }

  return out;
}
