import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import electronPath from 'electron'

const server = await createServer({ configFile: 'vite.config.ts' })
await server.listen()

const url = server.resolvedUrls.local[0].replace(/\/$/, '')
console.log(`\n[dev] renderer: ${url}`)

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url, NODE_ENV: 'development' },
})

child.on('close', async (code) => {
  await server.close()
  process.exit(code ?? 0)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    child.kill()
    server.close().then(() => process.exit(0))
  })
}
