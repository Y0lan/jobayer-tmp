import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  define: {
    global: 'globalThis',
    'process.env': {},
    'process.version': '"v16.0.0"',
    'process.browser': 'true',
    // Fix Buffer is not defined error
    __dirname: '""',
    __filename: '""',
  },
  resolve: {
    alias: {
      process: "process/browser",
      stream: false, // Disable stream entirely
      zlib: "browserify-zlib",
      util: 'util',
      events: 'events',
      buffer: 'buffer',
      http: 'stream-http',
      https: 'https-browserify',
      os: 'os-browserify/browser',
      crypto: 'crypto-browserify',
      // Fix fs and path issues
      'fs': false,
      'path': 'path-browserify',
      // Simplify Node.js module imports
      'node:stream': false,
      'node:process': 'process/browser',
      'node:buffer': 'buffer',
      'node:crypto': 'crypto-browserify',
      'node:util': 'util',
      // Completely disable problematic stream modules
      'readable-stream': false,
      'stream-browserify': false
    }
  },
  optimizeDeps: {
    include: [
      'buffer',
      'events',
      'util',
      'crypto-browserify',
      'path-browserify'
    ],
    exclude: [
      'readable-stream',
      'stream-browserify',
      'stream',
      'process',
      'fsevents'
    ],
    esbuildOptions: {
      define: {
        global: 'globalThis',
      }
    }
  },
  build: {
    rollupOptions: {
      // Externalize modules that shouldn't be bundled
      external: ['fsevents'],
      output: {
        globals: {
          buffer: 'Buffer',
          process: 'process'
        }
      }
    },
    commonjsOptions: {
      transformMixedEsModules: true
    }
  },
  server: {
    host: true,
    port: 5174, // Match the port mentioned in requirements
    fs: {
      // Allow serving files from one level up to the project root
      allow: ['..'],
    },
    // Handle CORS and other development issues
    cors: true
  }
})