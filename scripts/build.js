import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { buildSync, transformSync } from 'esbuild';
import { chartContents } from './generate-gamma-comparison-svg.js';

// One response contains everything needed to paint and interact, even on a cold load.
const options = { minify: true, target: ['safari16', 'chrome110'], charset: 'utf8' };
const app = buildSync({
    ...options, entryPoints: ['app.js'], bundle: true, format: 'iife', write: false
}).outputFiles[0].text;
const css = transformSync(readFileSync('styles.css', 'utf8'), { ...options, loader: 'css' }).code;
const chart = 'extended_gamma_formula_comparison.svg';
// Parse the app before the body, then run it as soon as the controls exist.
const html = readFileSync('index.html', 'utf8')
    .replace('<link rel="stylesheet" href="styles.css">', () => '<style>' + css + '</style>')
    .replace(/<link rel="modulepreload"[^>]+>/g, '')
    .replace('<script type="module" src="app.js"></script>', () =>
        '<script>function startCalculator(){' + app + '}</script>')
    .replace(/<img (id="extendedGammaComparisonImage" class="gamma-image") [^>]*alt="([^"]*)"[^>]*>/,
        (_, attrs, alt) => `<svg ${attrs} role="img" aria-label="${alt}" viewBox="0 0 400 372">${chartContents()}</svg>`)
    .replace(/\n +</g, '\n<')
    .replace('</body>', '<script>startCalculator()</script>\n</body>');

mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
// Retain the standalone version for opening the comparison in a new tab.
copyFileSync(chart, 'dist/' + chart);
