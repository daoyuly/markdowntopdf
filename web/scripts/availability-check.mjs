#!/usr/bin/env node
// Lightweight availability probe for the public site.
// Usage: node scripts/availability-check.mjs [baseUrl]
const baseUrl = (process.argv[2] || process.env.AVAILABILITY_URL || 'https://markdowntopdf.cn').replace(/\/+$/, '')
const rounds = Math.max(1, Number(process.env.AVAILABILITY_ROUNDS || 5))

const checks = [
  { path: '/', expect: '<title>' },
  { path: '/about', expect: '写下想法，看见思路。' },
  { path: '/help', expect: '快速开始' },
  { path: '/terms', expect: '服务协议' },
  { path: '/privacy', expect: '隐私政策' },
  { path: '/health', expect: '"status":"healthy"' },
  { path: '/api/stats/summary?days=1', expect: '"timezone":"UTC+8"' },
  { path: '/robots.txt', expect: 'Sitemap: https://markdowntopdf.cn/sitemap.xml' },
  { path: '/sitemap.xml', expect: '<urlset' },
  { path: '/llms.txt', expect: '# Markdown to PDF' },
  { path: '/llms-full.txt', expect: '# Markdown to PDF' },
]

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]
}

const results = new Map(checks.map((c) => [c.path, { ok: 0, fail: 0, times: [], errors: [] }]))

for (let round = 0; round < rounds; round += 1) {
  for (const check of checks) {
    const started = performance.now()
    const bucket = results.get(check.path)
    try {
      const response = await fetch(`${baseUrl}${check.path}`, {
        headers: { accept: 'text/html,application/json,text/plain,xml' },
        signal: AbortSignal.timeout(10000),
      })
      const body = await response.text()
      const took = performance.now() - started
      if (!response.ok) {
        bucket.fail += 1
        bucket.errors.push(`HTTP ${response.status}`)
      } else if (!body.includes(check.expect)) {
        bucket.fail += 1
        bucket.errors.push(`missing marker: ${check.expect}`)
      } else {
        bucket.ok += 1
        bucket.times.push(took)
      }
    } catch (error) {
      bucket.fail += 1
      bucket.errors.push(error instanceof Error ? error.message : String(error))
    }
  }
}

let failures = 0
console.log(`Availability probe: ${baseUrl} · ${rounds} rounds · ${checks.length} endpoints`)
for (const [path, r] of results) {
  const total = r.ok + r.fail
  const ms = r.times.length
    ? `median ${Math.round(percentile(r.times, 0.5))}ms · p95 ${Math.round(percentile(r.times, 0.95))}ms · max ${Math.round(Math.max(...r.times))}ms`
    : 'no successful sample'
  console.log(`  ${r.fail ? 'FAIL' : 'OK  '} ${path.padEnd(30)} ${r.ok}/${total}  ${ms}`)
  if (r.fail) {
    failures += 1
    console.log('       ' + [...new Set(r.errors)].join(' | '))
  }
}
if (failures) {
  console.error(`Availability probe failed on ${failures} endpoint(s).`)
  process.exit(1)
}
console.log('AVAILABILITY CHECK PASSED')
