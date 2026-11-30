const test = require('node:test');
const assert = require('node:assert/strict');
const { isYouTubeUrl, normalizeUrl, contentDisposition, server } = require('./server.js');
const { validateHeaderValue } = require('node:http');

test('accepts supported YouTube URL variants', () => {
  for (const value of [
    'https://www.youtube.com/watch?v=abc123',
    'http://youtube.com/shorts/abc123',
    'https://m.youtube.com/live/abc123',
    'https://music.youtube.com/watch?v=abc123',
    'https://www.youtube-nocookie.com/embed/abc123',
    'https://youtu.be/abc123'
  ]) assert.equal(isYouTubeUrl(value), true, value);
});

test('rejects unsafe or unrelated URLs', () => {
  for (const value of [
    'https://evil.com/watch?v=abc123',
    'https://youtube.com.evil.com/watch?v=abc123',
    'javascript:alert(1)',
    '-o /tmp/x',
    ''
  ]) assert.equal(isYouTubeUrl(value), false, value);
});

test('normalizes schemeless YouTube URLs while preserving strict validation', () => {
  for (const value of ['youtu.be/abc123', '  www.youtube.com/watch?v=abc123  ']) {
    assert.equal(isYouTubeUrl(normalizeUrl(value)), true, value);
  }
  assert.equal(normalizeUrl('  youtu.be/abc123  '), 'https://youtu.be/abc123');
  assert.equal(normalizeUrl('http://youtu.be/abc123'), 'http://youtu.be/abc123');
  assert.equal(isYouTubeUrl('youtu.be/abc123'), false);
  for (const value of ['-o /tmp/x', 'evil.com/watch?v=x', null, 123]) {
    assert.equal(isYouTubeUrl(normalizeUrl(value)), false, String(value));
  }
});

test('content disposition uses an ASCII fallback and an encoded UTF-8 filename', () => {
  const name = 'Café 🎵 "test".mp4';
  const header = contentDisposition(name);
  assert.match(header, /^[\x20-\x7e]+$/);
  assert.ok(header.includes(`filename*=UTF-8''${encodeURIComponent(name)}`));
  assert.ok(header.includes('filename="Caf_ __ _test_.mp4"'));
  assert.doesNotThrow(() => validateHeaderValue('Content-Disposition', header));

  const unsafeName = 'a\\b\r\n\t\x7f".mp4';
  assert.ok(contentDisposition(unsafeName).includes('filename="a_b_____.mp4"'));
});

test('asset route serves only image files from assets/', async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const p of ['/assets/..%2Fserver.js', '/assets/../server.js', '/assets/server.js', '/assets/missing.png']) {
      assert.notEqual((await fetch(base + p)).status, 200, p);
    }
  } finally {
    server.close();
  }
});
