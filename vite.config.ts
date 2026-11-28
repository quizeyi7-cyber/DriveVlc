import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const rootDir = import.meta.dirname || path.resolve('.');

export default defineConfig(({command}) => {
  const isBuild = command === 'build';

  return {
    base: './',
    define: isBuild
      ? {
          'process.env.NODE_ENV': JSON.stringify('production'),
        }
      : undefined,
    plugins: [
      react(),
      tailwindcss(),
      // Strips the raw-static-root fallback loader from dist/index.html during Vite build
      // so dist/ deploys never double-load scripts.
      {
        name: 'clean-dist-index-html',
        apply: 'build',
        transformIndexHtml(html: string): string {
          return html
            .replace(/<script\s+data-static-fallback[^>]*>[\s\S]*?<\/script>/g, '')
            .replace(/\s+onerror="window\.__bootStaticFallback\s*&&\s*window\.__bootStaticFallback\(\)"/g, '');
        },
      },
      // Copies src/assets into dist/ and mirrors compiled assets to root /assets/
      // so Cloudflare Pages works cleanly whether deploying dist/ or root / directly.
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
            const rootAssetsDir = path.resolve(rootDir, 'assets');
            if (fs.existsSync(builtAssetsDir)) {
              fs.rmSync(rootAssetsDir, {recursive: true, force: true});
              fs.mkdirSync(rootAssetsDir, {recursive: true});
              fs.cpSync(builtAssetsDir, rootAssetsDir, {recursive: true, force: true});

              const files = fs.readdirSync(builtAssetsDir);
              const entryJs =
                files.find((f) => /^index-.*\.js$/.test(f)) ||
                files.find((f) => f.endsWith('.js'));
              const entryCss =
                files.find((f) => /^index-.*\.css$/.test(f)) ||
                files.find((f) => f.endsWith('.css'));

              if (entryJs) {
                fs.copyFileSync(
                  path.resolve(builtAssetsDir, entryJs),
                  path.resolve(rootAssetsDir, 'drivevlc-app.js')
                );
              }
              if (entryCss) {
                fs.copyFileSync(
                  path.resolve(builtAssetsDir, entryCss),
                  path.resolve(rootAssetsDir, 'drivevlc-app.css')
                );
              }
            }

            // Keep root /sw.js, /manifest.json, and /_headers synced with /public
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
      target: ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'],
      minify: true,
      chunkSizeWarningLimit: 1200,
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
