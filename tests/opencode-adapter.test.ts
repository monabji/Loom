import { expect, it } from 'vitest';
import { createServer } from 'node:http';
import { OpenCodeAdapter, privateEndpoint } from '../src/services/agents/opencode';
import { AgentRequestError } from '../src/services/agents/request-error';
import { sensitiveAllowGlobs, sensitivePathGlobs } from '../src/domain/sensitive';
it('restricts attachment to explicit loopback origins', () => {
  for (const url of [
    'https://127.0.0.1:1',
    'http://localhost:1',
    'http://example.com',
    'http://127.0.0.1:1/path',
    'http://user:password@127.0.0.1:1',
    'http://127.0.0.1:1?secret=x',
  ])
    expect(() => privateEndpoint(url)).toThrow();
  expect(privateEndpoint('http://127.0.0.1:1234')).toBe('http://127.0.0.1:1234');
});
it('requires approval outside the paper and denies sensitive files except templates', async () => {
  type Permission = { action: string; resource: string; effect: string };
  const patches: Array<{ permissions: Permission[] }> = [];
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part.toString();
    if (req.method === 'PATCH' && text) patches.push(JSON.parse(text));
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture address.');
  const adapter = new OpenCodeAdapter(`http://127.0.0.1:${address.port}`, 'synthetic-password');
  const model = {
    id: 'fixture',
    providerId: 'synthetic',
    name: 'Fixture model',
    images: false,
    tools: true,
  };
  try {
    await adapter.submit('session', 'Review the paper.', model, [], {
      permissionMode: 'auto-accept-edits',
      reasoning: '',
    });
    const expected: Permission[] = [
      { action: '*', resource: '*', effect: 'ask' },
      ...['read', 'glob', 'list', 'question'].map((action) => ({
        action,
        resource: '*',
        effect: 'allow',
      })),
      { action: 'grep', resource: '*', effect: 'ask' },
      ...['edit', 'write'].map((action) => ({ action, resource: '*', effect: 'allow' })),
      { action: 'external_directory', resource: '*', effect: 'ask' },
      ...sensitivePathGlobs.flatMap((resource) =>
        ['read', 'edit', 'write'].map((action) => ({ action, resource, effect: 'deny' })),
      ),
      ...sensitiveAllowGlobs.flatMap((resource) =>
        ['read', 'edit', 'write'].map((action) => ({ action, resource, effect: 'allow' })),
      ),
    ];
    expect(patches[0]!.permissions).toEqual(expected);
    expect(patches[0]!.permissions).toContainEqual({
      action: 'external_directory',
      resource: '*',
      effect: 'ask',
    });
    for (const resource of [
      '*.env',
      '*.env.*',
      '*.pem',
      '*.key',
      'id_rsa',
      '*/id_rsa.*',
      '*/credentials/*',
      '*/.ssh/*',
    ])
      expect(patches[0]!.permissions).toContainEqual({
        action: 'read',
        resource,
        effect: 'deny',
      });
    const envDeny = patches[0]!.permissions.findIndex(
      (rule) => rule.action === 'read' && rule.resource === '*.env.*' && rule.effect === 'deny',
    );
    const envTemplate = patches[0]!.permissions.findIndex(
      (rule) =>
        rule.action === 'read' && rule.resource === '*.env.example' && rule.effect === 'allow',
    );
    expect(envDeny).toBeGreaterThan(-1);
    expect(envTemplate).toBeGreaterThan(envDeny);
    await adapter.submit('session', 'Inspect.', model, [], {
      permissionMode: 'supervised',
      reasoning: '',
    });
    const supervised = patches[1]!.permissions;
    expect(supervised).not.toContainEqual({ action: 'edit', resource: '*', effect: 'allow' });
    expect(supervised).not.toContainEqual({ action: 'write', resource: '*', effect: 'allow' });
    expect(supervised).toContainEqual({
      action: 'external_directory',
      resource: '*',
      effect: 'ask',
    });
    expect(supervised).toContainEqual({ action: 'write', resource: '*.pem', effect: 'deny' });
    await adapter.submit('session', 'Full access.', model, [], {
      permissionMode: 'full-access',
      reasoning: '',
    });
    expect(patches[2]!.permissions).toEqual([{ action: '*', resource: '*', effect: 'allow' }]);
  } finally {
    await adapter.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 15_000);

it('waits for a cold OpenCode catalog instead of reporting no models', async () => {
  let reads = 0;
  const server = createServer(async (req, res) => {
    if (
      req.headers.authorization !==
      'Basic ' + Buffer.from('opencode:synthetic-password').toString('base64')
    ) {
      res.writeHead(401).end();
      return;
    }
    const path = new URL(req.url!, 'http://127.0.0.1').pathname;
    const value =
      path === '/api/info'
        ? { version: '2.3.2' }
        : path === '/api/model'
          ? {
              data:
                ++reads < 3
                  ? []
                  : [
                      {
                        id: 'fixture',
                        providerID: 'synthetic',
                        name: 'Synthetic model',
                        enabled: true,
                        type: 'chat',
                        capabilities: { tools: true, input: ['text'] },
                        variants: [],
                      },
                    ],
            }
          : {};
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture address.');
  const adapter = new OpenCodeAdapter(`http://127.0.0.1:${address.port}`, 'synthetic-password');
  try {
    await adapter.verify();
    expect(await adapter.models('/synthetic')).toEqual([
      {
        id: 'fixture',
        providerId: 'synthetic',
        name: 'Synthetic model',
        images: false,
        tools: true,
        reasoningEfforts: [],
      },
    ]);
    expect(reads).toBeGreaterThan(2);
  } finally {
    await adapter.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 15_000);
it('uses actual structured SDK permission/question bodies, refuses redirects and leaves attached server alive', async () => {
  let version = '2.2.1',
    redirect = false,
    rejectPrompt = false;
  const operations: Array<{ path: string; body: unknown }> = [];
  const server = createServer(async (req, res) => {
    if (
      req.headers.authorization !==
      'Basic ' + Buffer.from('opencode:synthetic-password').toString('base64')
    ) {
      res.writeHead(401).end();
      return;
    }
    const path = new URL(req.url!, 'http://127.0.0.1').pathname;
    if (path === '/api/info' && redirect) {
      res.writeHead(302, { Location: '/unexpected' }).end();
      return;
    }
    if (path === '/api/session/session/prompt' && rejectPrompt) {
      res
        .writeHead(413, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ name: 'Payload Too Large', data: { message: 'Image too large.' } }));
      return;
    }
    let body: unknown;
    let text = '';
    for await (const part of req) text += part.toString();
    if (text) body = JSON.parse(text);
    operations.push({ path, body });
    const value =
      path === '/api/info'
        ? version
          ? { version }
          : {}
        : path === '/api/model'
          ? { data: [] }
          : {};
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture address.');
  const endpoint = `http://127.0.0.1:${address.port}`,
    adapter = new OpenCodeAdapter(endpoint, 'synthetic-password');
  try {
    await adapter.verify();
    expect(await adapter.models('/synthetic')).toEqual([]);
    await adapter.permission('session', 'permission', 'once');
    await adapter.answer('session', 'question', { audience: 'Researchers' });
    expect(operations).toContainEqual({
      path: '/api/session/session/permission/permission/reply',
      body: { decision: 'once' },
    });
    expect(operations).toContainEqual({
      path: '/api/session/session/form/question/reply',
      body: { answer: { audience: 'Researchers' } },
    });
    rejectPrompt = true;
    await expect(
      adapter.request('POST', '/api/session/session/prompt', { files: [] }),
    ).rejects.toMatchObject<Partial<AgentRequestError>>({
      status: 413,
      disposition: 'rejected',
      message: expect.stringContaining('HTTP 413'),
    });
    rejectPrompt = false;
    version = '9.0.0';
    await expect(adapter.verify()).resolves.toBeUndefined();
    expect(adapter.version).toBe('9.0.0');
    for (version of ['nightly', '']) {
      const unknown = await OpenCodeAdapter.attach(endpoint, 'synthetic-password');
      expect(unknown).toBeInstanceOf(OpenCodeAdapter);
      expect(unknown.version).toBe('Unknown');
      await unknown.close();
    }
    redirect = true;
    await expect(adapter.verify()).rejects.toThrow('outcome is uncertain');
    expect(operations.some((o) => o.path === '/unexpected')).toBe(false);
    redirect = false;
    version = '2.2.1';
    await adapter.close();
    expect(
      (
        await fetch(endpoint + '/api/info', {
          headers: {
            Authorization: 'Basic ' + Buffer.from('opencode:synthetic-password').toString('base64'),
          },
        })
      ).status,
    ).toBe(200);
  } finally {
    await adapter.close();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 15_000);

it('does not downgrade a rejected OpenCode credential to another transport', async () => {
  const requests: string[] = [];
  let status = 401;
  const server = createServer((req, res) => {
    requests.push(req.url!);
    res.writeHead(status, { 'Content-Type': 'application/json' }).end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture address.');
    await expect(
      OpenCodeAdapter.attach('http://127.0.0.1:' + address.port, 'incorrect'),
    ).rejects.toMatchObject({ status: 401 });
    expect(requests).toEqual(['/api/info']);
    requests.length = 0;
    status = 404;
    await expect(
      OpenCodeAdapter.attach('http://127.0.0.1:' + address.port, 'synthetic-password'),
    ).rejects.toThrow('opencode serve --help');
    expect(requests).toEqual(['/api/info', '/global/health']);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
