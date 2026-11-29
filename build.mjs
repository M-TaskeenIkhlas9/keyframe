import * as esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const watch = process.argv.includes('--watch');

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

// Static files are copied verbatim; only JS goes through the bundler.
for (const f of ['manifest.json', 'options.html', 'notebook.html', 'print.html']) {
  await cp(`src/${f}`, `dist/${f}`);
}
await cp('src/icons', 'dist/icons', { recursive: true }).catch(() => {});

const opts = {
  entryPoints: {
    sw: 'src/sw.js',
    content: 'src/content/index.js',
    options: 'src/options.js',
    notebook: 'src/notebook.js',
    print: 'src/print.js',
  },
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  sourcemap: watch ? 'inline' : false,
  minify: !watch,
  logLevel: 'info',
};

if (watch) {
  const ctx = await esbuild.context(opts);
  await ctx.watch();
  console.log('watching…');
} else {
  await esbuild.build(opts);
}
