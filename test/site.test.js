import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    HLG_EXTENDED_RANGE_SIGNAL,
    HLG_TOTAL_RANGE_MIN_SIGNAL,
    calculateSignalLuminance,
    calculateSystemGamma
} from '../hlg.js';
import { compactNumber, formatNumber, numberBounds, parseMeasurement, steppedValue } from '../numbers.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(projectRoot, 'app.js'), 'utf8');

function collectMatches(text, expression) {
    return [...text.matchAll(expression)].map((match) => match[1]);
}

function numberInput(id) {
    const tag = html.match(new RegExp(`<input type="number" id="${id}"[^>]*>`))[0];
    const attributes = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)]
        .map(([, key, value]) => [key, value]));
    return {
        min: attributes.min ?? '',
        max: attributes.max ?? '',
        step: attributes.step,
        defaultValue: attributes.value,
        valueAsNumber: Number(attributes.value),
        dataset: {
            stepDelta: attributes['data-step-delta'],
            exclusiveMin: tag.includes('data-exclusive-min') ? '' : undefined
        }
    };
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

test('the initial page settings reproduce EBU reference white', () => {
    assert.match(html, /<option value="5" selected>Studio · 5 nits<\/option>/);
    const peak = numberInput('peakNits').valueAsNumber;
    const surround = numberInput('ambientNits').valueAsNumber;
    const signal = numberInput('hlgSignalLevel').valueAsNumber;
    const black = numberInput('blackLevelNits').valueAsNumber;
    assert.deepEqual([peak, surround, signal, black], [1000, 5, 75, 0]);
    assert.match(html, /<option value="extended" selected>Extended<\/option>/);
    const { effectiveGamma } = calculateSystemGamma(peak, surround, true);
    const reading = formatNumber(calculateSignalLuminance(signal / 100, peak, effectiveGamma), 2);
    assert.equal(reading, '203.15');
    assert.ok(html.includes(`id="resultSignalLuminance">${reading}</strong>`));
    assert.ok(html.includes(`id="probeNits">${reading} nits</strong>`));
    assert.ok(html.includes(`id="optionSummary">${signal}% HLG · Extended</span>`));
    assert.match(html, /data-scale="log" aria-pressed="true"/);
    assert.doesNotMatch(html, /QD-OLED|approximateQDOLEDBlack/);
    assert.doesNotMatch(app, /QD_OLED|estimateQdOledBlack/);
});

test('the signal and code fields agree on both 10-bit endpoints', () => {
    const signal = numberInput('hlgSignalLevel');
    const { min, max } = numberBounds(signal);
    assert.equal(min, 100 * (4 - 64) / (940 - 64));
    assert.equal(max, 100 * (1019 - 64) / (940 - 64));
    assert.equal(min / 100, HLG_TOTAL_RANGE_MIN_SIGNAL);
    assert.equal(max / 100, HLG_EXTENDED_RANGE_SIGNAL);
    const code = numberInput('codeValue');
    assert.equal(Number(code.min), 4);
    assert.equal(Number(code.max), 1019);
    assert.equal(code.valueAsNumber, 721);
    assert.equal(code.step, '1');
    assert.equal(steppedValue({ ...signal, valueAsNumber: -6.8 }, -1), min);
    assert.equal(steppedValue({ ...signal, valueAsNumber: 109 }, 1), max);
    for (const [endpoint, inward] of [[min, 1], [max, -1]]) {
        const away = steppedValue({ ...signal, valueAsNumber: endpoint }, inward);
        assert.equal(steppedValue({ ...signal, valueAsNumber: away }, -inward), endpoint);
        assert.equal(steppedValue({ ...signal, valueAsNumber: endpoint }, -inward), null);
    }
});

test('empty or unrepresentable measurements never become zero', () => {
    for (const raw of ['', ' ', '1e-500', '-1e-500', '1e500']) {
        assert.ok(!Number.isFinite(parseMeasurement(raw)));
    }
    assert.equal(parseMeasurement('0.00e-500'), 0);
    assert.equal(parseMeasurement('5e-324'), Number.MIN_VALUE);
});

test('near-black readings retain detail alongside ordinary two-decimal results', () => {
    assert.equal(formatNumber(-0, 2), '0.00');
    assert.equal(formatNumber(0.0149, 2), '0.0149');
    assert.equal(formatNumber(calculateSignalLuminance(0.015, 1000, 1.2), 2), '0.0112221');
    assert.equal(formatNumber(calculateSignalLuminance(0.016, 1000, 1.2), 2), '0.0131021');
    assert.equal(formatNumber(1810.881648, 2), '1810.88');
});

test('compact readouts remove trailing zeros and preserve small nonzero values', () => {
    assert.equal(compactNumber(75), '75');
    assert.equal(compactNumber(62.962032), '62.96');
    assert.equal(compactNumber(0.0036074235, 4), '0.0036');
    assert.equal(compactNumber(0.0000001234), '1.23e-7');
    assert.equal(compactNumber(-0.0000001234), '-1.23e-7');
    assert.equal(compactNumber(-0), '0');
});

test('the gamma comparison uses the generated accessible SVG, not a stale raster chart', () => {
    const chartPath = path.join(projectRoot, 'extended_gamma_formula_comparison.svg');
    const chart = fs.readFileSync(chartPath, 'utf8');

    assert.match(html, /href="extended_gamma_formula_comparison\.svg"/);
    assert.match(html, /src="extended_gamma_formula_comparison\.svg"/);
    assert.doesNotMatch(html, /extended_gamma_formula_comparison(?:_v2)?\.png/);
    assert.match(chart, /role="img" aria-labelledby="chart-title chart-description"/);
    assert.match(chart, /logarithmic scale/);
    assert.equal((chart.match(/<path class="strict strict-segment"/g) ?? []).length, 3);
    assert.equal((chart.match(/<circle class="open-marker"/g) ?? []).length, 2);
    assert.equal((chart.match(/<circle class="filled-marker"/g) ?? []).length, 2);
});

test('fractional measurements are independent of spinner increments', () => {
    for (const id of ['peakNits', 'ambientNits', 'roomLux', 'reflectivity', 'blackLevelNits', 'hlgSignalLevel']) {
        const input = numberInput(id);
        assert.equal(input.step, 'any');
        assert.ok(Number(input.dataset.stepDelta) > 0);
        assert.equal(steppedValue({ ...input, valueAsNumber: NaN }, 1), input.valueAsNumber);
    }
    const surround = numberInput('ambientNits');
    assert.equal(steppedValue({ ...surround, valueAsNumber: 0.5 }, -1), null);
    assert.equal(steppedValue({ ...surround, valueAsNumber: 0.5 }, 1), 1);
    assert.equal(steppedValue({ ...numberInput('peakNits'), valueAsNumber: 1000.5 }, 1), 1001.5);
    assert.equal(steppedValue({ ...numberInput('reflectivity'), valueAsNumber: 0.995 }, 1), 1);
    assert.equal(steppedValue({ ...numberInput('blackLevelNits'), valueAsNumber: 0.00005 }, -1), 0);
});

test('calculator controls opt out of inconsistent browser form restoration', () => {
    const controls = collectMatches(html, /<input([^>]*)>/g);
    assert.ok(controls.length > 0);
    for (const attributes of controls) {
        assert.match(attributes, /\bautocomplete="off"/);
    }
});
