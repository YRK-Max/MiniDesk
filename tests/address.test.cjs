const test = require('node:test')
const assert = require('node:assert/strict')
const { address } = require('../src/browser/address.cts').createAddress({
  services: [4301, 4302].map((port) => ({ port, host: '192.0.2.222' })),
  reservedPorts: [8750],
})
for (const [input, url] of [
  ['4301', 'http://192.0.2.222:4301/'],
  ['4302', 'http://192.0.2.222:4302/'],
  ['5173', 'http://localhost:5173/'],
  ['192.0.2.1', 'http://192.0.2.1/'],
  ['192.0.2.25:8123/test', 'http://192.0.2.25:8123/test'],
  ['nas.local:5000', 'http://nas.local:5000/'],
  ['https://example.org', 'https://example.org/'],
  ['example.org', 'https://example.org/'],
  ['8750', undefined],
  ['65536', undefined],
  ['file:///etc/hosts', undefined],
  ['javascript:alert(1)', undefined],
])
  test('address ' + input, () => assert.equal(address(input), url))

test('search engine only applies to keywords', () => {
  assert.equal(address('hello world'), 'https://www.google.com/search?q=hello%20world')
  assert.equal(address('hello world', 'bing'), 'https://www.bing.com/search?q=hello%20world')
  for (const value of ['localhost', '127.0.0.1', 'localhost:5173', '127.0.0.1:3000/a?b=1', '4301'])
    assert.equal(address(value, 'bing'), address(value))
})
