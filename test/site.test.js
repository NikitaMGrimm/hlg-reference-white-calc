const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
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
        /getElementById\('([^']+)'\)/g
    );

    assert.equal(uniqueIds.size, htmlIds.length, 'duplicate HTML ID found');
    for (const id of appReferences) {
        assert.ok(uniqueIds.has(id), `app.js references missing HTML ID: ${id}`);
    }
});

test('static scripts load locally in dependency order', () => {
    const hlgScript = '<script src="hlg.js"></script>';
    const appScript = '<script src="app.js"></script>';
    const hlgPosition = html.indexOf(hlgScript);
    const appPosition = html.indexOf(appScript);

    assert.ok(hlgPosition >= 0, 'hlg.js script tag is missing');
    assert.ok(appPosition >= 0, 'app.js script tag is missing');
    assert.ok(hlgPosition < appPosition, 'hlg.js must load before app.js');

    const scriptSources = collectMatches(html, /<script[^>]+src="([^"]+)"/g);
    assert.deepEqual(scriptSources, ['hlg.js', 'app.js']);
});

test('all local page assets exist', () => {
    const assetSources = collectMatches(
        html,
        /<(?:script|img)[^>]+src="(?!https?:\/\/)([^"]+)"/g
    );

    for (const source of assetSources) {
        assert.ok(
            fs.existsSync(path.join(projectRoot, source)),
            `missing local asset: ${source}`
        );
    }
});

test('reference defaults remain explicit and experimental mode stays off', () => {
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

    const qdOledInput = html.match(
        /<input[^>]*id="approximateQDOLEDBlack"[^>]*>/
    );
    assert.ok(qdOledInput, 'QD-OLED experimental input is missing');
    assert.doesNotMatch(qdOledInput[0], /\bchecked\b/);
});
