import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preview } from './server.mjs';

test('preview is isolated and refuses API and mutation requests', async t => {
  const app = preview().listen(0, '127.0.0.1');
  t.after(() => app.close());
  await once(app, 'listening');
  const url = 'http://127.0.0.1:' + app.address().port;
  const response = await fetch(url);
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  const page = await response.text();
  assert.doesNotMatch(page, /<script|<form|href=|src=/i);
  for (const label of ['Juniper Labs', 'Harbor Studio', 'Budget alert', 'Approval pending', 'Kubernetes']) {
    assert.ok(page.includes(label));
  }
  const amounts = [...page.matchAll(/<td>\$(\d+)<\/td>/g)].map(m => Number(m[1]));
  assert.equal(amounts.length, 3);
  assert.ok(page.includes('<strong>$' + amounts.reduce((a,b) => a+b) + '</strong>'));
  assert.equal((await fetch(url + '/api/resources')).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 404);
});

test('local setup creates distinct keys and will not overwrite them', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'panoptes-'));
  t.after(() => rmSync(cwd, { recursive: true }));
  const setup = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/setup-local.mjs', import.meta.url))], { cwd });
  assert.equal(setup().status, 0);
  const read = () => readFileSync(join(cwd, '.env'), 'utf8');
  const before = read();
  assert.ok(new Set(before.match(/[a-f0-9]{64}/g)).size === 2);
  assert.equal(setup().status, 1);
  assert.ok(read() === before);
});
