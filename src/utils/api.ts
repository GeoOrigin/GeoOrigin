const RAW_API_BASE =
  typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
    ? String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, '')
    : '';

const RAW_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
    ? String(import.meta.env.BASE_URL)
    : '/';

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'x-admin-passcode',
  'cookie',
  'set-cookie',
  'x-api-key',
]);

export function isStaticGitHubHost(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().endsWith('.github.io')
  );
}

export function getNormalizedBasePath(): string {
  const cleaned = RAW_BASE_URL.trim();
  if (!cleaned || cleaned === '/') return '';
  return `/${cleaned.replace(/^\/+|\/+$/g, '')}`;
}

export function hasExternalApiBase(): boolean {
  return /^https?:\/\/[^/\s]+/i.test(RAW_API_BASE);
}

export function isBackendApiConfigured(): boolean {
  if (hasExternalApiBase()) return true;
  return !isStaticGitHubHost();
}

export function getCandidateApiUrls(endpoint: string): string[] {
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const basePath = getNormalizedBasePath();

  if (hasExternalApiBase()) {
    const urls = [`${RAW_API_BASE}${normalizedEndpoint}`];
    if (basePath && !normalizedEndpoint.startsWith(`${basePath}/`)) {
      urls.push(`${RAW_API_BASE}${basePath}${normalizedEndpoint}`);
    }
    return urls;
  }

  if (isStaticGitHubHost()) {
    return [];
  }

  const urls = [normalizedEndpoint];
  if (basePath && !normalizedEndpoint.startsWith(`${basePath}/`)) {
    urls.push(`${basePath}${normalizedEndpoint}`);
  }
  return urls;
}

function resolveFullUrl(candidateUrl: string): string {
  if (/^https?:\/\//i.test(candidateUrl)) return candidateUrl;
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      return new URL(candidateUrl, window.location.origin).href;
    } catch {
      return candidateUrl;
    }
  }
  return candidateUrl;
}

function sanitizeHeadersForLog(headersInit?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;

  const entries: Array<[string, string]> =
    headersInit instanceof Headers
      ? Array.from(headersInit.entries())
      : Array.isArray(headersInit)
      ? headersInit.map(([k, v]) => [String(k), String(v)])
      : Object.entries(headersInit).map(([k, v]) => [String(k), String(v)]);

  for (const [rawKey, rawVal] of entries) {
    const key = rawKey.toLowerCase();
    if (SENSITIVE_HEADER_KEYS.has(key)) {
      if (key === 'authorization' && rawVal.startsWith('Bearer ')) {
        out[key] = 'Bearer [REDACTED]';
      } else {
        out[key] = '[REDACTED]';
      }
    } else {
      out[key] = rawVal;
    }
  }
  return out;
}

function extractResponseHeadersForLog(headers: Headers): Record<string, string> {
  const keys = [
    'content-type',
    'cache-control',
    'access-control-allow-origin',
    'access-control-allow-methods',
    'access-control-allow-headers',
    'vary',
  ];
  const out: Record<string, string> = {};
  for (const key of keys) {
    const val = headers.get(key);
    if (val) out[key] = val;
  }
  return out;
}

function extractErrorDetails(err: unknown, isCrossOrigin: boolean) {
  const errObj = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : null;
  const causeObj =
    errObj && typeof errObj.cause === 'object' && errObj.cause !== null
      ? (errObj.cause as Record<string, unknown>)
      : null;

  const name = err instanceof Error ? err.name : 'UnknownError';
  const message = err instanceof Error ? err.message : String(err);
  const rawCode =
    (errObj && typeof errObj.code === 'string' && errObj.code) ||
    (causeObj && typeof causeObj.code === 'string' && causeObj.code) ||
    null;

  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  let errorCode = rawCode;
  if (!errorCode) {
    if (!online) {
      errorCode = 'ERR_BROWSER_OFFLINE';
    } else if (name === 'AbortError') {
      errorCode = 'ERR_REQUEST_ABORTED';
    } else if (name === 'SyntaxError') {
      errorCode = 'ERR_INVALID_JSON';
    } else if (isCrossOrigin && name === 'TypeError') {
      errorCode = 'ERR_CORS_OR_NETWORK';
    } else if (name === 'TypeError') {
      errorCode = 'ERR_NETWORK_FETCH';
    } else {
      errorCode = 'ERR_UNKNOWN_FETCH';
    }
  }

  return { name, errorCode, message, online };
}

export interface ApiFetchResult<T> {
  ok: boolean;
  status: number;
  url: string | null;
  data: T | null;
  error: string | null;
  errorCode: string | null;
  isCorsOrNetworkError: boolean;
  isHtmlFallback: boolean;
  isStaticHostSkipped: boolean;
}

export async function fetchApiJson<T>(
  endpoint: string,
  init: RequestInit = {},
  contextLabel = 'GeoOrigin'
): Promise<ApiFetchResult<T>> {
  const candidates = getCandidateApiUrls(endpoint);
  const method = (init.method || 'GET').toUpperCase();
  const safeReqHeaders = sanitizeHeadersForLog(init.headers);

  if (candidates.length === 0) {
    const skippedFullUrl = resolveFullUrl(
      `${getNormalizedBasePath()}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`
    );
    console.info(`[${contextLabel} API] Request skipped on static host`, {
      endpoint,
      wouldHaveRequestedUrl: skippedFullUrl,
      method,
      headers: safeReqHeaders,
      origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
      basePath: getNormalizedBasePath() || '/',
      viteApiBaseConfigured: hasExternalApiBase(),
      errorCode: 'SKIPPED_STATIC_GITHUB_HOST',
    });
    return {
      ok: false,
      status: 0,
      url: null,
      data: null,
      error: 'Static GitHub Pages host without external backend URL',
      errorCode: 'SKIPPED_STATIC_GITHUB_HOST',
      isCorsOrNetworkError: false,
      isHtmlFallback: false,
      isStaticHostSkipped: true,
    };
  }

  let lastResult: ApiFetchResult<T> = {
    ok: false,
    status: 0,
    url: resolveFullUrl(candidates[0]),
    data: null,
    error: 'No API candidates succeeded',
    errorCode: 'ERR_ALL_CANDIDATES_FAILED',
    isCorsOrNetworkError: false,
    isHtmlFallback: false,
    isStaticHostSkipped: false,
  };

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const fullUrl = resolveFullUrl(candidate);
    const isCrossOrigin =
      typeof window !== 'undefined' &&
      /^https?:\/\//i.test(fullUrl) &&
      !fullUrl.startsWith(window.location.origin);
    const mode: RequestMode = isCrossOrigin ? 'cors' : init.mode || 'same-origin';
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

    console.debug(`[${contextLabel} API] -> ${method} ${fullUrl}`, {
      attempt: `${i + 1}/${candidates.length}`,
      endpoint,
      fullUrl,
      method,
      mode,
      crossOrigin: isCrossOrigin,
      basePath: getNormalizedBasePath() || '/',
      headers: safeReqHeaders,
    });

    try {
      const res = await fetch(fullUrl, {
        ...init,
        method,
        mode,
        cache: init.cache || 'no-store',
      });

      const durationMs = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      );
      const safeResHeaders = extractResponseHeadersForLog(res.headers);
      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.toLowerCase().includes('application/json');
      const isHtml = contentType.toLowerCase().includes('text/html');

      if (!isJson) {
        const snippet = await res.text().catch(() => '');
        const looksHtml = isHtml || snippet.trimStart().startsWith('<');
        const errorCode = looksHtml ? `ERR_HTML_FALLBACK_${res.status}` : `ERR_NON_JSON_${res.status}`;
        console.warn(`[${contextLabel} API] <- ${method} ${fullUrl} (${errorCode})`, {
          fullUrl,
          status: res.status,
          statusText: res.statusText,
          durationMs,
          requestHeaders: safeReqHeaders,
          responseHeaders: safeResHeaders,
          basePath: getNormalizedBasePath() || '/',
          errorCode,
          bodyPreview: snippet.slice(0, 120),
        });
        lastResult = {
          ok: false,
          status: res.status,
          url: fullUrl,
          data: null,
          error: looksHtml
            ? `Received HTML instead of JSON (HTTP ${res.status})`
            : `Unexpected content-type "${contentType}" (HTTP ${res.status})`,
          errorCode,
          isCorsOrNetworkError: false,
          isHtmlFallback: looksHtml,
          isStaticHostSkipped: false,
        };
        continue;
      }

      const rawText = await res.text();
      if (!rawText || rawText.trim().length === 0) {
        const errorCode = `ERR_EMPTY_BODY_${res.status}`;
        console.warn(`[${contextLabel} API] <- ${method} ${fullUrl} (${errorCode})`, {
          fullUrl,
          status: res.status,
          statusText: res.statusText,
          durationMs,
          requestHeaders: safeReqHeaders,
          responseHeaders: safeResHeaders,
          errorCode,
        });
        lastResult = {
          ok: false,
          status: res.status,
          url: fullUrl,
          data: null,
          error: `Empty JSON response (HTTP ${res.status})`,
          errorCode,
          isCorsOrNetworkError: false,
          isHtmlFallback: false,
          isStaticHostSkipped: false,
        };
        continue;
      }

      let parsed: T;
      try {
        parsed = JSON.parse(rawText) as T;
      } catch (parseErr) {
        const parseMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        const errorCode = `ERR_JSON_PARSE_${res.status}`;
        console.warn(`[${contextLabel} API] <- ${method} ${fullUrl} (${errorCode})`, {
          fullUrl,
          status: res.status,
          durationMs,
          requestHeaders: safeReqHeaders,
          responseHeaders: safeResHeaders,
          errorCode,
          error: parseMsg,
        });
        lastResult = {
          ok: false,
          status: res.status,
          url: fullUrl,
          data: null,
          error: `Invalid JSON response: ${parseMsg}`,
          errorCode,
          isCorsOrNetworkError: false,
          isHtmlFallback: false,
          isStaticHostSkipped: false,
        };
        continue;
      }

      if (!res.ok) {
        const errMessage =
          typeof parsed === 'object' &&
          parsed !== null &&
          'error' in parsed &&
          typeof (parsed as { error?: unknown }).error === 'string'
            ? (parsed as { error: string }).error
            : `HTTP ${res.status}`;
        const errorCode =
          typeof parsed === 'object' &&
          parsed !== null &&
          'code' in parsed &&
          typeof (parsed as { code?: unknown }).code === 'string'
            ? (parsed as { code: string }).code
            : `HTTP_${res.status}`;

        console.warn(`[${contextLabel} API] <- ${method} ${fullUrl} (${errorCode})`, {
          fullUrl,
          status: res.status,
          statusText: res.statusText,
          durationMs,
          requestHeaders: safeReqHeaders,
          responseHeaders: safeResHeaders,
          errorCode,
          error: errMessage,
        });
        return {
          ok: false,
          status: res.status,
          url: fullUrl,
          data: parsed,
          error: errMessage,
          errorCode,
          isCorsOrNetworkError: false,
          isHtmlFallback: false,
          isStaticHostSkipped: false,
        };
      }

      console.debug(`[${contextLabel} API] <- ${method} ${fullUrl} HTTP ${res.status}`, {
        fullUrl,
        status: res.status,
        durationMs,
        requestHeaders: safeReqHeaders,
        responseHeaders: safeResHeaders,
      });

      return {
        ok: true,
        status: res.status,
        url: fullUrl,
        data: parsed,
        error: null,
        errorCode: null,
        isCorsOrNetworkError: false,
        isHtmlFallback: false,
        isStaticHostSkipped: false,
      };
    } catch (err) {
      const durationMs = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      );
      const details = extractErrorDetails(err, isCrossOrigin);
      console.error(`[${contextLabel} API] !! ${method} ${fullUrl} (${details.errorCode})`, {
        fullUrl,
        method,
        mode,
        crossOrigin: isCrossOrigin,
        durationMs,
        navigatorOnline: details.online,
        errorName: details.name,
        errorCode: details.errorCode,
        error: details.message,
        requestHeaders: safeReqHeaders,
      });
      lastResult = {
        ok: false,
        status: 0,
        url: fullUrl,
        data: null,
        error: details.message,
        errorCode: details.errorCode,
        isCorsOrNetworkError: true,
        isHtmlFallback: false,
        isStaticHostSkipped: false,
      };
    }
  }

  return lastResult;
}
