const { z } = require('zod')
const fs = require('node:fs')
const { schema, defaults } = require('../src/config.cts')
const sample = structuredClone(defaults)
sample.browser.enabled = true
sample.services.push({ name: 'Local app', host: 'localhost', port: 3000, quick: true })
for (const [file, data] of [
  ['schema', z.toJSONSchema(schema)],
  ['example', sample],
])
  fs.writeFileSync('config/' + file + '.json', JSON.stringify(data, null, 2) + '\n')
