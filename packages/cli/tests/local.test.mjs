import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveServer, serverUrl } from '../dist/config.js';
import { helpText } from '../dist/help.js';

test('explicit loopback overrides environment and profile', () => {
  assert.equal(resolveServer('http://[::1]:3000/', 'https://env.invalid', 'https://profile.invalid'), 'http://[::1]:3000');
  for (const url of ['http://localhost.invalid', 'https://user@host.invalid', 'https://host.invalid/?key=x']) {
    assert.throws(() => serverUrl(url));
  }
});

test('onboarding commands have discoverable help', () => {
  for (const command of ['login', 'whoami', 'status', 'overview', 'vm list', 'approvals list']) {
    assert.ok(helpText(command.split(' ')).includes(command), command);
  }
});
