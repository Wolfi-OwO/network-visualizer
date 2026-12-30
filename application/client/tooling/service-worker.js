// Writes dist/sw.js with the list of files of this build, so the app shell can be kept for offline use.
// The cache name carries a hash of that list: a new build is a new worker and a new cache.
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'

const PUBLIC_SHELL = ['/index.html', '/manifest.webmanifest', '/favicon.svg', '/icon-192.png']

export function serviceWorkerPlugin() {
  return {
    name: 'netviz-service-worker',
    apply: 'build',
    async generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        // Only the Latin woff2 fonts: every supporting browser reads woff2, and other scripts load when needed.
        .filter((file) => file.startsWith('assets/') && !file.endsWith('.map') && (!/\.woff2?$/.test(file) || /-latin-\d.*\.woff2$/.test(file)))
        .map((file) => `/${file}`)
      const files = [...PUBLIC_SHELL, ...assets].sort()
      const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8')
      const hash = createHash('sha256').update(template + files.join())
      // index.html and the public files keep their names across builds, so their content counts too.
      for (const file of await readdir(new URL('../public', import.meta.url))) hash.update(file)
      hash.update(await readFile(new URL('../index.html', import.meta.url)))
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)),
      })
    },
  }
}
