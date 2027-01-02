import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { MailpitClient, loadMailpitConfig } from './mailpit.js';

describe('loadMailpitConfig', () => {
  it('returns null without base url', () => {
    expect(loadMailpitConfig({})).toBeNull();
  });

  it('loads base url and auth', () => {
    expect(
      loadMailpitConfig({
        MAILPIT_BASE_URL: 'http://10.255.255.1:8025',
        MAILPIT_USER: 'u',
        MAILPIT_PASSWORD: 'p',
      }),
    ).toEqual({
      baseUrl: 'http://10.255.255.1:8025',
      user: 'u',
      password: 'p',
    });
  });
});

describe('MailpitClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('waits for matching message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes('/api/v1/search')) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                messages: [
                  {
                    ID: 'abc',
                    Subject: 'Reset your password',
                    To: [{ Address: 'e2e@example.com' }],
                    Date: new Date().toISOString(),
                  },
                ],
              }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ID: 'abc',
              Subject: 'Reset your password',
              To: [{ Address: 'e2e@example.com' }],
              HTML: '<a href="https://punimtagdev.levkin.ca/reset-password?token=x">Reset</a>',
            }),
        };
      }),
    );

    const client = new MailpitClient({ baseUrl: 'http://mailpit.test' });
    const msg = await client.waitForEmail({
      to: 'e2e@example.com',
      subject: /reset/i,
      timeoutMs: 1000,
      pollMs: 50,
    });
    expect(msg.ID).toBe('abc');
    expect(msg.HTML).toContain('reset-password');
  });

  describe('search', () => {
    const inbox = [
      { ID: 'newest', Subject: 'Newsletter', To: [{ Address: 'other@example.com' }] },
      { ID: 'verify', Subject: 'Verify', To: [{ Address: 'e2e+1@example.com' }] },
    ];
    let requests: URL[];

    beforeEach(() => {
      requests = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL) => {
          const u = new URL(String(url));
          requests.push(u);
          const query = u.searchParams.get('query') ?? '';
          let body: unknown;
          if (u.pathname === '/api/v1/messages') body = { messages: inbox };
          else if (u.pathname === '/api/v1/search') {
            body = { messages: /Verify|e2e\+1@example\.com/.test(query) ? [inbox[1]] : [] };
          } else body = inbox.find((m) => u.pathname === `/api/v1/message/${m.ID}`);
          return { ok: true, status: 200, text: async () => JSON.stringify(body) };
        }),
      );
    });

    const client = new MailpitClient({ baseUrl: 'http://mailpit.test' });

    it('honors a search-only wait through /api/v1/search', async () => {
      const msg = await client.waitForEmail({ search: 'subject:"Verify"', timeoutMs: 500 });
      expect(msg.ID).toBe('verify');
      expect(requests[0].pathname).toBe('/api/v1/search');
      expect(requests[0].searchParams.get('query')).toBe('subject:"Verify"');
      expect(requests[0].searchParams.get('limit')).toBe('50');
    });

    it('searches by recipient when only `to` is given', async () => {
      const msg = await client.waitForEmail({ to: 'e2e+1@example.com', timeoutMs: 500 });
      expect(msg.ID).toBe('verify');
      expect(requests[0].searchParams.get('query')).toBe('to:"e2e+1@example.com"');
    });

    it('lists /api/v1/messages without a search term', async () => {
      expect(await client.listMessages({ search: '' })).toHaveLength(2);
      expect(requests[0].pathname).toBe('/api/v1/messages');
      expect(requests[0].searchParams.has('query')).toBe(false);
    });
  });
});
