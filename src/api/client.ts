import { createLogger, type Logger } from '../logging/logger.js';
import { redactSecrets } from '../logging/redact.js';
import { assertSchema } from './schema.js';
import type { z } from 'zod';

export interface ApiClientOptions {
  baseUrl: string;
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  logger?: Logger;
  /** Extra strings to treat as secrets in logs (tokens, passwords). */
  redactValues?: string[];
}

export interface ApiRequestOptions {
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  timeoutMs?: number;
  expectedStatus?: number | number[];
  /** Optional Zod 4 schema. When set, `data` is replaced with the parsed output. */
  schema?: z.ZodType<unknown>;
}

export interface ApiResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  data: T;
  text: string;
  durationMs: number;
  url: string;
}

function buildUrl(base: string, path: string, query?: ApiRequestOptions['query']): string {
  const u = new URL(path.replace(/^\//, ''), base.endsWith('/') ? base : `${base}/`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined) continue;
      u.searchParams.set(k, String(v));
    }
  }
  return u.toString();
}

function statusOk(status: number, expected?: number | number[]): boolean {
  if (expected == null) return status >= 200 && status < 300;
  const list = Array.isArray(expected) ? expected : [expected];
  return list.includes(status);
}

function secretForms(values: string[]): string[] {
  const forms = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    forms.add(value);
    forms.add(JSON.stringify(value).slice(1, -1));
    forms.add(new URLSearchParams({ v: value }).toString().slice(2));
  }
  return [...forms].sort((a, b) => b.length - a.length);
}

export class ApiClient {
  private readonly log: Logger;
  private readonly timeoutMs: number;
  private readonly headers: Record<string, string>;
  private readonly redactValues: string[];

  constructor(private readonly options: ApiClientOptions) {
    this.log = options.logger ?? createLogger({ name: 'ApiClient' });
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.headers = { Accept: 'application/json', ...(options.defaultHeaders ?? {}) };
    this.redactValues = secretForms(options.redactValues ?? []);
  }

  withAuthBearer(token: string): ApiClient {
    return new ApiClient({
      ...this.options,
      defaultHeaders: {
        ...this.headers,
        Authorization: `Bearer ${token}`,
      },
      redactValues: [...(this.options.redactValues ?? []), token],
      logger: this.log,
    });
  }

  async request<T = unknown>(
    method: string,
    path: string,
    opts: ApiRequestOptions = {},
  ): Promise<ApiResponse<T>> {
    const url = buildUrl(this.options.baseUrl, path, opts.query);
    const headers: Record<string, string> = { ...this.headers, ...(opts.headers ?? {}) };
    let body: string | undefined;
    if (opts.body !== undefined) {
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
      }
      body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? this.timeoutMs);
    const started = Date.now();

    this.log.info('api.request', {
      method,
      url: this.redactText(url),
      headers: this.redactDeep(redactSecrets(headers)),
    });

    try {
      const res = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
      const text = await res.text();
      const durationMs = Date.now() - started;
      let data: T;
      try {
        data = text ? (JSON.parse(text) as T) : (undefined as T);
      } catch {
        data = text as unknown as T;
      }

      if (opts.schema) {
        try {
          data = assertSchema(data, opts.schema as z.ZodType<T>, `${method} ${path}`);
        } catch (err) {
          if (err instanceof Error) err.message = this.redactText(err.message);
          throw err;
        }
      }

      const response: ApiResponse<T> = {
        status: res.status,
        ok: res.ok,
        headers: res.headers,
        data,
        text,
        durationMs,
        url,
      };

      this.log.info('api.response', {
        method,
        url: this.redactText(url),
        status: res.status,
        durationMs,
        body: this.redactDeep(
          redactSecrets(
            typeof data === 'object' ? data : { text: this.redactText(text).slice(0, 500) },
          ),
        ),
      });

      if (!statusOk(res.status, opts.expectedStatus)) {
        const want = opts.expectedStatus ?? '2xx';
        throw new Error(
          `API ${method} ${this.redactText(url)} expected status ${want} but got ${res.status}: ${this.redactText(text).slice(0, 300)}`,
        );
      }

      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  get<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('GET', path, opts);
  }

  post<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('POST', path, opts);
  }

  put<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('PUT', path, opts);
  }

  patch<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('PATCH', path, opts);
  }

  delete<T = unknown>(path: string, opts?: ApiRequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('DELETE', path, opts);
  }

  private redactText(text: string): string {
    let out = text;
    for (const secret of this.redactValues) {
      out = out.split(secret).join('[REDACTED]');
    }
    return out;
  }

  private redactDeep<T>(value: T): T {
    if (this.redactValues.length === 0 || value == null) return value;
    if (typeof value === 'string') return this.redactText(value) as T;
    if (typeof value === 'number' && this.redactValues.includes(String(value))) {
      return '[REDACTED]' as T;
    }
    if (Array.isArray(value)) return value.map((v) => this.redactDeep(v)) as T;
    if (typeof value === 'object') {
      const { toJSON } = value as { toJSON?: () => unknown };
      if (typeof toJSON === 'function') return this.redactDeep(toJSON.call(value)) as T;
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [this.redactText(k), this.redactDeep(v)]),
      ) as T;
    }
    return value;
  }
}
