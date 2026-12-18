import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');

/**
 * The version is stamped in at build time. It used to be a literal in both
 * server.ts and main.ts, which drifted immediately: /health still reported
 * 0.2.0 at release 1.0.0, so the one endpoint meant for diagnosing "which
 * build is actually running" gave the wrong answer.
 */
const VERSION = JSON.parse(readFileSync('package.json', 'utf8')).version;
const define = { __MARKIT_VERSION__: JSON.stringify(VERSION) };
/** Release builds ship minified; watch builds stay readable for debugging. */
const minify = !watch;

/** The extension host half — Node, and `vscode` is provided by the editor. */
const extension = {
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
  sourcemap: true,
  define,
  minify,
};

/**
 * markit.js — the half that runs inside the user's own page. Served over HTTP
 * and dropped in with a single script tag, so it must be one self-contained
 * file with no imports at runtime.
 */
const page = {
  entryPoints: ['src/page/main.ts'],
  outfile: 'dist/markit.js',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  define,
  minify,
};

if (watch) {
  const contexts = await Promise.all([esbuild.context(extension), esbuild.context(page)]);
  await Promise.all(contexts.map((c) => c.watch()));
  console.log('markit: watching');
} else {
  await Promise.all([esbuild.build(extension), esbuild.build(page)]);
  console.log('markit: built');
}
