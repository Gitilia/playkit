import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Logger } from '../logging/logger.js';
import { ApiClient } from './client.js';

const SECRET = 'fake-s3cret';

function setup(body: string, status = 200, secret = SECRET) {
  const logs: unknown[] = [];
  const record = (msg: string, meta?: Record<string, unknown>) => {
    logs.push({ msg, meta });
  };
  const logger: Logger = {
    debug: record,
    info: record,
    warn: record,
    error: record,
    child: () => logger,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status })),
  );
  const client = new ApiClient({ baseUrl: 'http://api.test', logger, redactValues: [secret] });
  return { client, logged: () => JSON.stringify(logs) };
}

describe('ApiClient redactValues', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('redacts request headers in logs but still sends them', async () => {
    const { client, logged } = setup('{}');
    await client.get('/me', { headers: { 'X-Auth-Key': SECRET } });
    expect(logged()).not.toContain(SECRET);
    expect(logged()).toContain('[REDACTED]');
    const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ 'X-Auth-Key': SECRET });
  });

  it('redacts nested JSON body values in logs but returns them intact', async () => {
    let deep: unknown = { session: SECRET };
    for (let i = 0; i < 12; i++) deep = { inner: deep };
    const payload = { session: `id=${SECRET}`, list: [{ [SECRET]: SECRET }], tokens: [SECRET], deep };
    const { client, logged } = setup(JSON.stringify(payload));
    const res = await client.get('/me');
    expect(logged()).not.toContain(SECRET);
    expect(res.data).toEqual(payload);
  });

  it('redacts plain-text bodies, including across the truncation point', async () => {
    const { client, logged } = setup(`${SECRET}${' '.repeat(500 - SECRET.length - 5)}${SECRET}`);
    await client.get('/me');
    expect(logged()).not.toContain(SECRET.slice(0, 5));
  });

  it('redacts the URL and body in unexpected-status errors', async () => {
    const { client } = setup(JSON.stringify({ session: SECRET }), 500);
    const err = await client.get(`/me/${SECRET}`).catch((e: Error) => e);
    expect((err as Error).message).toContain('expected status 2xx but got 500');
    expect((err as Error).message).not.toContain(SECRET);
  });

  it('redacts encoded forms of the secret in errors', async () => {
    const secret = 'fake"s3cret/x';
    const { client } = setup(JSON.stringify({ session: secret }), 500, secret);
    const err = (await client.get('/me', { query: { k: secret } }).catch((e: Error) => e)) as Error;
    expect(err.message).not.toContain('s3cret');
  });

  it('redacts schema assertion errors', async () => {
    const { client } = setup('{}');
    const err = (await client
      .get(`/me/${SECRET}`, { schema: z.object({ id: z.string() }) })
      .catch((e: Error) => e)) as Error;
    expect(err.message).toContain('Schema assertion failed');
    expect(err.message).not.toContain(SECRET);
  });
});
