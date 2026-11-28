import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const rootDir = import.meta.dirname || path.resolve('.');

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ and syncs pre-compiled static bundles
      // to root / and /public so deploying either / or /dist to Cloudflare Pages works out of the box.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const publicDir = path.resolve(rootDir, 'public');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          try {
            const builtAssetsDir = path.resolve(distDir, 'assets');
            if (fs.existsSync(builtAssetsDir)) {
              const files = fs.readdirSync(builtAssetsDir);
              const jsFile = files.find((f) => f.endsWith('.js'));
              const cssFile = files.find((f) => f.endsWith('.css'));

              if (jsFile) {
                const jsSrc = path.resolve(builtAssetsDir, jsFile);
                fs.copyFileSync(jsSrc, path.resolve(rootDir, 'app.bundle.js'));
                fs.copyFileSync(jsSrc, path.resolve(publicDir, 'app.bundle.js'));
                fs.copyFileSync(jsSrc, path.resolve(distDir, 'app.bundle.js'));
              }
              if (cssFile) {
                const cssSrc = path.resolve(builtAssetsDir, cssFile);
                fs.copyFileSync(cssSrc, path.resolve(rootDir, 'app.bundle.css'));
                fs.copyFileSync(cssSrc, path.resolve(publicDir, 'app.bundle.css'));
                fs.copyFileSync(cssSrc, path.resolve(distDir, 'app.bundle.css'));
              }
            }

            // Also keep root /sw.js, /manifest.json, and /_headers in sync with /public
            for (const staticFile of ['sw.js', 'manifest.json', '_headers']) {
              const pubFile = path.resolve(publicDir, staticFile);
              if (fs.existsSync(pubFile)) {
                fs.copyFileSync(pubFile, path.resolve(rootDir, staticFile));
              }
            }
          } catch (_) {}
        },
      },
    ],
    resolve: {
      alias: {
        '@': rootDir,
      },
    },
    build: {
      chunkSizeWarningLimit: 2000,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
