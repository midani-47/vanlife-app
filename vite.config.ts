import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite'

/** Every file below a folder, as paths relative to it. */
function walk(folder: string, root = folder): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    return statSync(path).isDirectory() ? walk(path, root) : [relative(root, path)]
  })
}

/**
 * Writes the service worker. It has to know the exact names of all built files
 * so that the app opens without a connection, and those names change with
 * every build.
 */
function offlineWorker(): Plugin {
  return {
    name: 'offline-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !/\.(map|woff)$|vietnamese/.test(f)) // every browser that runs this app takes the woff2 fonts
      const still = walk('public').filter((f) => !f.startsWith('data') && !f.startsWith('.') && f !== 'og.png')
      const files = ['./', ...new Set([...built, ...still])].filter((f) => f !== 'index.html')
      const source = readFileSync('src/sw.js', 'utf8')
      const hash = createHash('sha256').update(files.join() + source)
      for (const f of still) hash.update(readFileSync(join('public', f)))
      for (const f of Object.values(bundle)) hash.update(f.type === 'chunk' ? f.code : f.source)
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: source
          .replace('__FILES__', JSON.stringify(files))
          .replace('__VERSION__', hash.digest('hex').slice(0, 12)),
      })
    },
  }
}

/** What index.html has to know from public/config.json. */
function fromConfig(): Plugin {
  return {
    name: 'from-config',
    transformIndexHtml() {
      const { contactEmail, services } = JSON.parse(readFileSync('public/config.json', 'utf8'))
      // The map asks this file where its tiles are. Loading it early opens the line to the map server as well.
      const tags: HtmlTagDescriptor[] = [{ tag: 'link', attrs: { rel: 'preload', href: `${services.map}/planet`, as: 'fetch', crossorigin: 'anonymous' }, injectTo: 'head' }]
      // Search engines stay out until the file names someone to contact.
      if (!contactEmail) tags.push({ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' })
      return tags
    },
  }
}

export default defineConfig({
  base: './', // works in any folder, also under username.github.io/repository/
  plugins: [react(), offlineWorker(), fromConfig()],
  build: { target: 'es2023', chunkSizeWarningLimit: 2000 }, // the map library alone has 1.1 MB; it is stored on the device after the first visit
  worker: { format: 'es' }, // the map library starts its helper as a module
  test: { include: ['tests/unit/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0])
