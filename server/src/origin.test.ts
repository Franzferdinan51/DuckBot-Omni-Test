import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isAllowedOrigin, isAllowedRequestOrigin, isSameOrigin } from './origin.js';

describe('CORS origin allowlist', () => {
  it('allows localhost and loopback origins by default', () => {
    assert.equal(isAllowedOrigin('http://localhost:5173'), true);
    assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true);
    assert.equal(isAllowedOrigin('http://[::1]:5173'), true);
    assert.equal(isAllowedOrigin('https://localhost:3456'), true);

    assert.equal(isAllowedOrigin('https://evil.example'), false);
    assert.equal(isAllowedOrigin('http://localhost.evil.example'), false);
    assert.equal(isAllowedOrigin('http://localhost@evil.example'), false);
    assert.equal(isAllowedOrigin('null'), false);
    assert.equal(isAllowedOrigin('file://localhost'), false);
    assert.equal(isAllowedOrigin('tauri://localhost'), false);
  });

  it('allows configured LAN HTTPS origins only when explicitly passed', () => {
    const allowed = new Set(['https://10.0.0.150:9530']);
    assert.equal(isAllowedOrigin('https://10.0.0.150:9530', allowed), true);
    assert.equal(isAllowedOrigin('http://10.0.0.150:9530', allowed), false);
    assert.equal(isAllowedOrigin('https://10.0.0.151:9530', allowed), false);
    assert.equal(isAllowedOrigin('https://10.0.0.150:9530'), false);

    // Same-origin checks used behind reverse proxies / Tailscale Serve.
    assert.equal(
      isSameOrigin('https://duckbot.example:8450', 'duckbot.example:8450'),
      true
    );
    assert.equal(isSameOrigin('https://evil.example', 'duckbot.example:8450'), false);
    assert.equal(isSameOrigin('not a url', 'localhost:3456'), false);
    assert.equal(isSameOrigin(undefined, 'localhost:3456'), false);

    // Unified guard for HTTP + WebSocket upgrades: no Origin = non-browser client;
    // an Origin must be allowlisted or same-host, and cross-site pages are rejected.
    assert.equal(isAllowedRequestOrigin(undefined, '127.0.0.1:3456'), true);
    assert.equal(isAllowedRequestOrigin('http://127.0.0.1:5173', '127.0.0.1:3456'), true);
    assert.equal(isAllowedRequestOrigin('https://duckbot.example:8450', 'duckbot.example:8450'), true);
    assert.equal(isAllowedRequestOrigin('https://evil.example', 'duckbot.example:8450'), false);
    assert.equal(isAllowedRequestOrigin('https://evil.example', undefined), false);
    });
});
