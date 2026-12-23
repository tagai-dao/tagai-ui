import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import { resolve, dirname } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import vueDevTools from 'vite-plugin-vue-devtools'
import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver, VantResolver } from 'unplugin-vue-components/resolvers'
import Icons from 'unplugin-icons/vite'
import IconsResolver from 'unplugin-icons/resolver'
import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite'
import { viteCommonjs } from '@originjs/vite-plugin-commonjs'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import { VitePWA } from 'vite-plugin-pwa'
// @ts-ignore
import veauryVitePlugins from "veaury/vite/esm"

// https://vitejs.dev/config/
export default defineConfig( (): any => {
  let outputDir: string
  return {
    plugins: [
      // vue(),
      // vueJsx(),
      // vueDevTools(),
      // react(),
      veauryVitePlugins({
        type: 'vue'
      }),
      AutoImport({
        resolvers: [
          ElementPlusResolver(),
          VantResolver(),
          IconsResolver({
            prefix: 'Icon',
          }),
        ],
      }),
      Components({
        resolvers: [
          ElementPlusResolver(),
          VantResolver(),
          IconsResolver({
            enabledCollections: ['ep'],
          }),
        ],
      }),
      Icons({
        autoInstall: true,
      }),
      VueI18nPlugin({
        /* options */
        // locale messages resource pre-compile option
        include: resolve(dirname(fileURLToPath(import.meta.url)), './src/lang/locales/**'),
      }),
      viteCommonjs(),
      {
        name: 'tagai-precache-output',
        configResolved(config: import('vite').ResolvedConfig) {
          outputDir = resolve(config.root, config.build.outDir)
        },
      },
      VitePWA({
        // disable: true,
        registerType: 'prompt',
        strategies: 'injectManifest',
        devOptions: {
          enabled: false
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          globPatterns: ['**/*.{react_vue_utils,css,html}']
        },
        injectManifest: {
          // Keep the original chunks and module graph for normal page loads.
          // Only the installing worker uses this optional transport bundle.
          manifestTransforms: [async entries => {
            const scripts = entries.filter(e => !e.revision && !e.integrity &&
              /^assets\/[^/]+-[\w-]{8}\.js$/.test(e.url))
            const small: Record<string, string> = {}
            const metadata = new Map<string, { sha256: string, refs: string[], packed?: boolean }>()
            for (const script of scripts) {
              const bytes = await readFile(resolve(outputDir, script.url))
              const source = bytes.toString('utf8')
              const sha256 = createHash('sha256').update(bytes).digest('base64')
              const refs = [...new Set(Array.from(source.matchAll(/-([\w-]{8})\.js\b/g), m => m[1]))]
              const packed = bytes.length <= 64 * 1024
              if (packed) small[script.url] = source
              metadata.set(script.url, { sha256, refs, packed: packed || undefined })
            }
            const json = JSON.stringify(small)
            const digest = createHash('sha256').update(json).digest()
            const url = 'assets/pwa-' + digest.toString('hex').slice(0, 24) + '.json'
            await writeFile(resolve(outputDir, url), json)
            const pack = { url, integrity: 'sha256-' + digest.toString('base64') }
            return { manifest: entries.map(e => e.url === 'index.html' ? { ...e, pack }
              : { ...e, ...metadata.get(e.url) }), warnings: [] }
          }],
          globIgnores: ['**/downloads/**', '**/app-updates/**', 'assets/studio-account.html', 'assets/distribution-pay.html', 'assets/studio-privy-pay.html', 'assets/studio-token.html', 'assets/studio-nutbox.html', 'assets/studio-draw.html', 'assets/df-spawn-sign.html', 'assets/df-transaction-review.html'],
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024
        },
        includeAssets: ['favicon.ico'],
        manifest: {
          id: 'TagAI',
          name: 'TagAI',
          short_name: 'TagAI',
          description: '',
          background_color: '#FE913F',
          theme_color: '#ffffff',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        }
      }),
      nodePolyfills({
        globals: {
          Buffer: true,
          global: true,
          process: true
        }
      }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '~@': fileURLToPath(new URL('./src', import.meta.url)),
        // Mock React Native dependencies for web
        '@react-native-async-storage/async-storage': fileURLToPath(new URL('./src/mocks/async-storage.ts', import.meta.url))
      },
      extensions: ['.js', '.jsx', '.ts', '.tsx', '.json', '.vue', '.mjs']
    },
    build: {
      rollupOptions: {input: {main: resolve("index.html"), draw: resolve("pokemon-draw.html"), studio: resolve("assets/studio-account.html"), distribution: resolve("assets/distribution-pay.html"), studioPrivy: resolve("assets/studio-privy-pay.html"), studioDraw: resolve("assets/studio-draw.html"), studioNutbox: resolve("assets/studio-nutbox.html"), studioToken: resolve("assets/studio-token.html"), dfTransactionReview: resolve("assets/df-transaction-review.html")}},
      target: "es2022",
      commonjsOptions: {
        transformMixedEsModules: true,
      },
      minify: 'terser',
      terserOptions: {
        compress: {
          // 安全: 生产环境移除 console 输出，防止敏感信息泄露
          drop_console: true,
          drop_debugger: true,
          // 移除特定的 console 方法
          pure_funcs: ['console.log', 'console.info', 'console.debug', 'console.trace'],
        },
        format: {
          comments: false, // 安全: 移除注释
        },
        mangle: true,
      },
    },
    esbuild: {
      rollupOptions: {input: {main: resolve("index.html"), draw: resolve("pokemon-draw.html"), studio: resolve("assets/studio-account.html"), distribution: resolve("assets/distribution-pay.html"), studioPrivy: resolve("assets/studio-privy-pay.html"), studioDraw: resolve("assets/studio-draw.html"), studioNutbox: resolve("assets/studio-nutbox.html"), studioToken: resolve("assets/studio-token.html"), dfTransactionReview: resolve("assets/df-transaction-review.html")}},
      target: "es2022"
    },
    optimizeDeps:{
      include: ['react', 'react-dom'],
      esbuildOptions: {
        target: "es2022",
      }
    },
    server: {
      port: 5173,
      strictPort: false
    }
  }
})
