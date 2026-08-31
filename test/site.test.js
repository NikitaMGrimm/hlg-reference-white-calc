import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectRoot, 'app.js'), 'utf8');

function collectMatches(text, expression) {
    return [...text.matchAll(expression)].map((match) => match[1]);
}

test('all HTML IDs are unique and satisfy app references', () => {
    const htmlIds = collectMatches(html, /\bid="([^"]+)"/g);
    const uniqueIds = new Set(htmlIds);
    const appReferences = collectMatches(
        app,
        /byId\('([^']+)'\)/g
    );

    assert.equal(uniqueIds.size, htmlIds.length, 'duplicate HTML ID found');
    for (const id of appReferences) {
        assert.ok(uniqueIds.has(id), `app.js references missing HTML ID: ${id}`);
    }
});

test('the browser entry point is a local ES module', () => {
    const moduleScript = '<script type="module" src="app.js"></script>';
    assert.ok(html.includes(moduleScript), 'app.js module script is missing');

    const scriptSources = collectMatches(html, /<script[^>]+src="([^"]+)"/g);
    assert.deepEqual(scriptSources, ['app.js']);
    assert.match(app, /from '\.\/hlg\.js';/);
});

test('all local page assets exist', () => {
    const assetSources = [
        ...collectMatches(
            html,
            /<(?:script|img)[^>]+src="(?!https?:\/\/)([^"]+)"/g
        ),
        ...collectMatches(
            html,
            /<link[^>]+href="(?!https?:\/\/)([^"]+)"/g
        )
    ];

    for (const source of assetSources) {
        assert.ok(
            fs.existsSync(path.join(projectRoot, source)),
            `missing local asset: ${source}`
        );
    }
});

test('reference defaults and the standardized total signal range remain explicit', () => {
    assert.match(
        html,
        /id="peakNits"[^>]*value="1000"/
    );
    assert.match(
        html,
        /id="hlgSignalLevel"[^>]*value="75"/
    );
    assert.match(
        html,
        /id="blackLevelNits"[^>]*value="0"/
    );

    assert.match(
        html,
        /id="hlgSignalLevel"[^>]*min="-6\.84931506849315"[^>]*max="109\.01826484018264"/
    );
    assert.doesNotMatch(html, /QD-OLED|approximateQDOLEDBlack/);
    assert.doesNotMatch(app, /QD_OLED|estimateQdOledBlack/);
});

test('the gamma comparison uses the generated accessible SVG, not a stale raster chart', () => {
    const chartPath = path.join(projectRoot, 'extended_gamma_formula_comparison.svg');
    const chart = fs.readFileSync(chartPath, 'utf8');

    assert.match(html, /src="extended_gamma_formula_comparison\.svg"/);
    assert.doesNotMatch(html, /extended_gamma_formula_comparison(?:_v2)?\.png/);
    assert.match(chart, /role="img" aria-labelledby="chart-title chart-description"/);
    assert.match(chart, /logarithmic scale/);
    assert.equal((chart.match(/<path class="strict strict-segment"/g) ?? []).length, 3);
    assert.equal((chart.match(/<circle class="open-marker"/g) ?? []).length, 2);
    assert.equal((chart.match(/<circle class="filled-marker"/g) ?? []).length, 2);
});

test('numeric defaults align with their spinner step grid', () => {
    const inputs = collectMatches(html, /<input([^>]*type="number"[^>]*)>/g);

    for (const attributes of inputs) {
        const valueMatch = attributes.match(/\bvalue="([^"]+)"/);
        const stepMatch = attributes.match(/\bstep="([^"]+)"/);
        if (!valueMatch || !stepMatch || stepMatch[1] === 'any') {
            continue;
        }

        const minMatch = attributes.match(/\bmin="([^"]+)"/);
        const value = Number(valueMatch[1]);
        const step = Number(stepMatch[1]);
        const base = minMatch ? Number(minMatch[1]) : 0;
        const stepsFromBase = (value - base) / step;

        assert.ok(
            Math.abs(stepsFromBase - Math.round(stepsFromBase)) < 1e-9,
            `default ${value} is off the ${step} step grid from base ${base}`
        );
    }
});

test('calculator controls opt out of inconsistent browser form restoration', () => {
    const controls = collectMatches(html, /<input([^>]*)>/g);
    assert.ok(controls.length > 0);
    for (const attributes of controls) {
        assert.match(attributes, /\bautocomplete="off"/);
    }
});
