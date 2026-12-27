import { calculateBaseSystemGamma, calculateSurroundLuminance, HLG_EXTENDED_RANGE_SIGNAL } from './hlg.js';
import { displayModel, matchesCode, nearestCode, signalFromCode, solvePeaks, solveSignal } from './calculator.js';
import { compactNumber, formatNumber, numberBounds, parseMeasurement, steppedValue } from './numbers.js';
import { createCurve, gammaAxes } from './curve.js';

const byId = id => document.getElementById(id);
const peak = byId('peakNits');
const black = byId('blackLevelNits');
const percent = byId('hlgSignalLevel');
const code = byId('codeValue');
const target = byId('targetNits');
const ambient = byId('ambientNits');
const lux = byId('roomLux');
const reflectivity = byId('reflectivity');
const preset = byId('preset');
const gammaMode = byId('gammaMode');
const showCodes = byId('showCodes');
const shortcuts = document.querySelectorAll('[data-code]');
const choices = byId('peakChoices');
const message = byId('messageArea');
const copy = byId('copyLink');
const fallback = document.querySelector('.fallback');
const theme = byId('theme');
const compact = byId('compactResult');
const enlarged = byId('enlarged');
const frame = byId('zoomFrame');
const zoom = byId('zoom');
const comparisonPlot = document.querySelector('.gamma-plot');
const inputs = [...document.querySelectorAll('input[type=number]')];
const steppers = new Map();
const scales = document.querySelectorAll('[data-scale]');
const nits = n => formatNumber(n, 2) + ' nits';

function setText(id, value) {
    const element = byId(id);
    if (element.textContent !== value) element.textContent = value;
}

// Keep the answer in sight during edits without pinning the input controls.
new IntersectionObserver(([entry]) => {
    compact.hidden = entry.isIntersecting || entry.boundingClientRect.top >= 0;
}, { rootMargin: '-40px 0px 0px' }).observe(byId('resultsSection'));

theme.value = document.documentElement.dataset.theme || 'system';
theme.addEventListener('change', () => {
    const root = document.documentElement;
    if (theme.value === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme.value;
    applyTheme();
    try {
        if (root.dataset.theme) localStorage.setItem('hlg-theme', root.dataset.theme);
        else localStorage.removeItem('hlg-theme');
    } catch { /* The selection still works for this page. */ }
});

document.querySelector('#comparison a').addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const plot = comparisonPlot.cloneNode(true);
    plot.querySelector('.gamma-image').removeAttribute('id');
    frame.replaceChildren(plot);
    frame.classList.remove('zoomed');
    frame.tabIndex = -1;
    zoom.textContent = 'Zoom in';
    enlarged.showModal();
});
zoom.addEventListener('click', () => {
    const zoomed = frame.classList.toggle('zoomed');
    zoom.textContent = zoomed ? 'Fit' : 'Zoom in';
    frame.tabIndex = zoomed ? 0 : -1;
    // Keep the axis labels and the start of the headings in view.
    frame.scrollTo(0, 0);
});
enlarged.addEventListener('click', event => {
    if (event.target === enlarged || event.target === frame) enlarged.close();
});

let mode = 'luminance';
let codeEntry = false;
let logarithmic = true;
let peakIndex = 0;
let result = null;
const updateCurve = createCurve((value, solvedPeak) => {
    const chart = byId('curve');
    const before = chart.getBoundingClientRect().top;
    mode = 'luminance';
    peak.value = solvedPeak;
    code.value = value;
    syncPercent();
    update();
    // Applying a point can replace inverse controls above the plot.
    const delta = chart.getBoundingClientRect().top - before;
    if (Math.abs(delta) >= 1) {
        keepPosition(window.scrollY + delta);
        window.scrollBy(0, delta);
    }
});

// A shorter document would force the browser to scroll up as a section closes.
// Retain only the space needed at the bottom, releasing it as the user scrolls up.
let retainedOffset = 0;
function keepPosition(position = window.scrollY) {
    const offset = Math.max(0, Math.ceil(position));
    if (retainedOffset === offset) return;
    retainedOffset = offset;
    document.documentElement.style.minHeight = retainedOffset ? 'calc(100dvh + ' + retainedOffset + 'px)' : '';
}
window.addEventListener('scroll', () => {
    if (retainedOffset && Math.ceil(window.scrollY) < retainedOffset) keepPosition();
});
for (const summary of document.querySelectorAll('summary')) {
    summary.addEventListener('click', () => {
        if (summary.parentElement.open) keepPosition();
    });
}

function read(input) {
    const label = input.labels[0].textContent;
    const value = parseMeasurement(input.value);
    const { min, max, exclusiveMin } = numberBounds(input);
    let error;
    if (!Number.isFinite(value)) error = 'Enter a number for ' + label.toLowerCase() + '.';
    else if (input === code && (!Number.isInteger(value) || value < min || value > max)) {
        error = 'Enter a whole number from 4 to 1019.';
    } else if (value < min || (exclusiveMin && value === min)) {
        error = label + ' must be ' + (exclusiveMin ? 'above ' : 'at least ') + min + '.';
    } else if (value > max) error = label + ' must be ' + max + ' or less.';
    if (error) {
        markInvalid(input, error);
        throw new RangeError(error);
    }
    return value;
}

function markInvalid(input, text) {
    input.setCustomValidity(text);
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', 'messageArea');
    const section = input.closest('details');
    if (section) section.open = true;
}

function syncPercent() {
    codeEntry = true;
    const value = code.valueAsNumber;
    percent.value = Number.isInteger(value) && value >= 4 && value <= 1019
        ? 100 * (value - 64) / 876 : '';
}

function syncCode() {
    codeEntry = false;
    const value = parseMeasurement(percent.value);
    code.value = value >= Number(percent.min) && value <= Number(percent.max)
        ? nearestCode(value / 100) : '';
}

function syncScale() {
    for (const button of scales) {
        button.setAttribute('aria-pressed', button.dataset.scale === (logarithmic ? 'log' : 'linear'));
    }
}

function syncLayout() {
    byId('mode').value = mode;
    // Put the target in the slot of the quantity being solved for.
    const targetGroup = byId('targetGroup');
    const replaced = byId(mode === 'signal' ? 'signalGroup' : 'peakGroup');
    if (targetGroup.nextElementSibling !== replaced) replaced.before(targetGroup);
    byId('peakGroup').hidden = mode === 'peak';
    targetGroup.hidden = mode === 'luminance';
    byId('signalGroup').hidden = mode === 'signal';
    byId('codeGroup').hidden = !showCodes.checked || mode === 'signal';
    for (const button of shortcuts) {
        const presetPercent = 100 * (Number(button.dataset.code) - 64) / 876;
        button.setAttribute('aria-pressed', percent.valueAsNumber === presetPercent);
    }
    byId('nitsInput').hidden = preset.value !== 'custom';
    byId('luxInputs').hidden = preset.value !== 'lux';
    for (const input of inputs) {
        if (input.getAttribute('aria-invalid') !== 'false') {
            input.setCustomValidity('');
            input.setAttribute('aria-invalid', 'false');
            if (input === code) input.setAttribute('aria-describedby', 'codeHelp');
            else input.removeAttribute('aria-describedby');
        }
        const [decrease, increase] = steppers.get(input);
        decrease.disabled = steppedValue(input, -1) === null;
        increase.disabled = steppedValue(input, 1) === null;
        // Keep the exact number for editing, calculations and shared links.
        const field = input.parentElement;
        if (input.value.length > 9 && Number.isFinite(input.valueAsNumber)) {
            const compact = String(Number(input.valueAsNumber.toPrecision(6)));
            field.dataset.compact = '≈' + (compact.length <= 8 ? compact : input.valueAsNumber.toExponential(2));
        } else {
            delete field.dataset.compact;
        }
    }
    setText('messageArea', '');
}

function calculate() {
    const surround = preset.value === 'lux' ? calculateSurroundLuminance(read(lux), read(reflectivity)) : read(ambient);
    if (surround === 0) throw new RangeError('Surround luminance is too low to calculate.');
    const blackNits = read(black);
    const desired = mode === 'luminance' ? null : read(target);
    let signal;
    if (mode !== 'signal') {
        signal = codeEntry ? signalFromCode(read(code)) : read(percent) / 100;
        if (signal === 0 && percent.valueAsNumber !== 0) throw new RangeError('HLG signal is too close to zero to calculate.');
    }
    const extended = gammaMode.value === 'extended';
    const peaks = mode === 'peak'
        ? solvePeaks(desired, signal, surround, blackNits, extended)
        : [read(peak)];
    if (!peaks[peakIndex]) peakIndex = 0;
    const model = displayModel(peaks[peakIndex], surround, blackNits, extended);
    if (mode === 'signal') signal = solveSignal(desired, model);
    return { signal, model, peaks, surround, luminance: model.luminance(signal) };
}

function optionalNits(model, signal) {
    try {
        return nits(model.luminance(signal));
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return 'Out of range';
    }
}

let markedPeak;
function markPeak(peak) {
    if (peak === markedPeak) return;
    markedPeak = peak;
    const visible = peak >= 100 && peak <= 10000;
    const marker = comparisonPlot.querySelector('.peak-marker');
    marker.toggleAttribute('hidden', !visible);
    let label = '';
    if (visible) {
        const x = gammaAxes.x(peak);
        const delta = calculateBaseSystemGamma(peak, true) - calculateBaseSystemGamma(peak, false);
        const dot = marker.querySelector('circle');
        dot.setAttribute('cx', x);
        dot.setAttribute('cy', gammaAxes.deltaY(delta));
        label = compactNumber(peak) + ' nits · Δγ ' + compactNumber(delta, 4);
        marker.querySelector('path').setAttribute('transform', 'translate(' + x + ' 0)');
    }
    for (const key of document.querySelectorAll('.peak-key')) {
        key.textContent = label;
    }
}

// Hold the peak and signal fixed, even when either is the solved value.
function compareGamma({ model, signal, surround }, signalValue) {
    markPeak(model.peak);
    setText('comparisonContext', signalValue + '% HLG · ' + compactNumber(model.peak) + ' nits peak');
    const outputs = {};
    for (const name of ['extended', 'standard']) {
        try {
            const extended = name === 'extended';
            const display = extended === (gammaMode.value === 'extended') ? model
                : displayModel(model.peak, surround, black.valueAsNumber, extended);
            setText(name + 'Base', formatNumber(display.gamma.baseGamma, 4));
            outputs[name] = display.luminance(signal);
            setText(name + 'Nits', nits(outputs[name]));
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            byId(name + 'Base').textContent = '—';
            byId(name + 'Nits').textContent = 'Out of range';
        }
    }
    const difference = outputs.extended - outputs.standard;
    setText('difference', !Number.isFinite(difference) ? ''
        : difference === 0 ? 'Both models give the same output.'
        : 'Extended is ' + compactNumber(Math.abs(difference)) + ' nits ' + (difference > 0 ? 'brighter.' : 'dimmer.'));
}

function showResult({ signal, model, peaks, surround, luminance }) {
    const nearest = nearestCode(signal);
    const exactCode = matchesCode(signal, nearest);
    const nearestLuminance = optionalNits(model, signalFromCode(nearest));
    const signalValue = Number((100 * signal).toPrecision(8));
    const shortSignal = compactNumber(signal * 100);
    const reading = mode === 'signal' ? shortSignal : formatNumber(mode === 'peak' ? model.peak : luminance, 2);
    setText('resultMainLabel', mode === 'signal' ? (luminance === 0 ? 'HLG signal at black clipping'
        : 'HLG signal for ' + compactNumber(target.valueAsNumber) + ' nits')
        : mode === 'peak' ? 'Display peak'
        : signal === 0.75 ? 'Reference white · 75% HLG' : 'Luminance at ' + shortSignal + '% HLG');
    const output = byId('resultSignalLuminance');
    if (output.textContent !== reading) {
        output.textContent = reading;
        output.parentElement.style.setProperty('--characters', reading.length);
    }
    setText('resultUnit', mode === 'signal' ? '%' : 'nits');
    setText('resultContext', mode === 'signal' && showCodes.checked
        ? (exactCode ? 'Code ' : 'Nearest code ') + nearest + ' · ' + nearestLuminance : '');
    choices.hidden = peaks.length < 2;
    if (!choices.hidden) {
        choices.replaceChildren(...peaks.map((value, index) =>
            new Option((index + 1) + ' of ' + peaks.length + ' · ' + formatNumber(value, 2), index)));
        choices.selectedIndex = peakIndex;
    }
    const gammaLabel = gammaMode.selectedOptions[0].textContent;
    const inputLabel = mode === 'signal' ? compactNumber(target.valueAsNumber) + ' nits target'
        : shortSignal + '% HLG';
    setText('optionSummary', inputLabel + ' · ' + gammaLabel);
    setText('codeLabel', exactCode ? '10-bit code' : 'Nearest code');
    setText('codeHelp', exactCode ? 'Code ' + nearest + ' equals ' + shortSignal + '% HLG.'
        : 'This percentage sits between codes.');
    byId('applyNearest').hidden = exactCode;
    if (!exactCode) setText('applyNearest', 'Use code ' + nearest);
    byId('codeOutput').hidden = !showCodes.checked;
    setText('codeOutputLabel', exactCode ? 'Code' : 'Nearest code');
    setText('resultHLGSignalUsed', signalValue + '%');
    setText('resultCode', String(nearest));
    setText('resultCodeNits', nearestLuminance);
    setText('resultPeak', compactNumber(model.peak) + ' nits');
    setText('resultBlack', compactNumber(black.valueAsNumber, 6) + ' nits');
    setText('resultGammaMode', gammaLabel);
    setText('resultSurroundLuminance', compactNumber(surround, 3) + ' nits');
    setText('resultBlackLiftValue', compactNumber(model.beta, 6));
    setText('resultDisplayBaseGamma', formatNumber(model.gamma.baseGamma, 4));
    setText('resultSurroundGammaFactor', '×' + compactNumber(model.gamma.surroundFactor, 6));
    setText('resultEffectiveGamma', formatNumber(model.gamma.effectiveGamma, 4));
    setText('resultLuminanceAt109', optionalNits(model, HLG_EXTENDED_RANGE_SIGNAL));
    compareGamma({ model, signal, surround }, shortSignal);
    updateCurve({ signal, model, logarithmic, showCodes: showCodes.checked });
}

function stateHash() {
    const params = new URLSearchParams({ mode, black: black.value });
    if (mode !== 'peak') params.set('peak', peak.value);
    if (mode !== 'luminance') params.set('target', target.value);
    if (mode !== 'signal') params.set(codeEntry ? 'code' : 'signal', codeEntry ? code.value : percent.value);
    if (preset.value === 'lux') {
        params.set('lux', lux.value);
        params.set('reflectivity', reflectivity.value);
    } else {
        params.set('surround', ambient.value);
        if (preset.value === 'custom') params.set('custom', '1');
    }
    if (peakIndex) params.set('solution', peakIndex);
    params.set('extended', gammaMode.value === 'extended' ? '1' : '0');
    params.set('codes', showCodes.checked ? '1' : '0');
    if (byId('comparison').open) params.set('compare', '1');
    params.set('curve', byId('analysis').open ? '1' : '0');
    if (byId('metrics').open) params.set('details', '1');
    params.set('scale', logarithmic ? 'log' : 'linear');
    return '#' + params;
}

let addressTimer;
function replaceHash(hash) {
    clearTimeout(addressTimer);
    const url = new URL(location.href);
    url.hash = hash;
    if (location.href !== url.href) history.replaceState(null, '', url);
    return url.href;
}

function syncReset() {
    byId('reset').classList.toggle('changed', !result || inputs.some(input => input.value !== input.defaultValue) ||
        mode !== 'luminance' || preset.value !== '5' || gammaMode.value !== 'extended' || showCodes.checked || !logarithmic);
}

function update(writeAddress = true) {
    clearTimeout(addressTimer);
    if (writeAddress) keepPosition();
    syncLayout();
    try {
        result = calculate();
        showResult(result);
        if (writeAddress) addressTimer = setTimeout(() => replaceHash(stateHash()), 250);
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        result = null;
        byId('resultMainLabel').textContent = 'Check inputs';
        byId('resultSignalLuminance').textContent = '—';
        byId('resultContext').textContent = '';
        choices.hidden = true;
        byId('optionSummary').textContent = '';
        setText('codeLabel', '10-bit code');
        setText('codeHelp', 'Enter a whole number from 4 to 1019.');
        byId('applyNearest').hidden = true;
        byId('comparisonContext').textContent = 'Enter valid inputs to compare both models.';
        byId('difference').textContent = '';
        markPeak(null);
        message.textContent = error.message;
        if (error.message.startsWith('Black')) markInvalid(black, error.message);
        byId('codeOutput').hidden = true;
        document.querySelectorAll('dd, #comparison td').forEach(cell => { cell.textContent = '—'; });
        updateCurve(null);
    }
    byId('resultsSection').classList.toggle('error', !result);
    compact.firstElementChild.textContent = result ? byId('resultMainLabel').textContent : message.textContent;
    compact.lastElementChild.textContent = result
        ? byId('resultSignalLuminance').textContent + ' ' + byId('resultUnit').textContent : '';
    copy.disabled = !result;
    syncReset();
}

function restore() {
    enlarged.close();
    const params = new URLSearchParams(location.hash.slice(1));
    for (const input of inputs) input.value = input.defaultValue;
    mode = ['signal', 'peak'].includes(params.get('mode')) ? params.get('mode') : 'luminance';
    for (const [name, input] of Object.entries({ peak, black, target, surround: ambient, lux, reflectivity })) {
        if (params.has(name)) input.value = params.get(name);
    }
    if (params.has('code')) {
        code.value = params.get('code');
        syncPercent();
    } else {
        percent.value = params.get('signal') ?? percent.defaultValue;
        syncCode();
    }
    const room = [...preset.options].find(option => Number(option.value) === ambient.valueAsNumber);
    preset.value = params.has('lux') ? 'lux' : room && !params.has('custom') ? room.value : 'custom';
    // Older shared calculations omitted the flag for BT.2100.
    const legacy = params.has('mode') && !params.has('extended');
    gammaMode.value = legacy || params.get('extended') === '0' ? 'bt2100' : 'extended';
    showCodes.checked = params.has('codes') ? params.get('codes') === '1' : params.has('code');
    if (codeEntry && !percent.value) showCodes.checked = true;
    logarithmic = params.get('scale') !== 'linear';
    syncScale();
    byId('advanced').open = mode !== 'luminance' || percent.valueAsNumber !== 75 ||
        black.valueAsNumber !== 0 || gammaMode.value !== 'extended' || showCodes.checked;
    byId('analysis').open = params.has('curve') ? params.get('curve') === '1' : wide.matches || params.has('scale');
    byId('metrics').open = params.get('details') === '1' || params.get('max') === '1';
    byId('comparison').open = params.get('compare') === '1';
    byId('guide').open = false;
    peakIndex = Number(params.get('solution')) || 0;
    update(false);
}

byId('mode').addEventListener('change', event => {
    if (result) {
        if (mode === 'luminance') target.value = result.luminance;
        if (mode === 'peak') peak.value = result.model.peak;
        if (mode === 'signal') {
            percent.value = 100 * result.signal;
            syncCode();
        }
    }
    mode = event.target.value;
    peakIndex = 0;
    update();
});

function addSteps(input) {
    function step(direction) {
        const next = steppedValue(input, direction);
        if (next === null) return;
        input.value = next;
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function button(direction) {
        const control = document.createElement('button');
        control.type = 'button';
        control.textContent = direction > 0 ? '+' : '−';
        control.setAttribute('aria-label', (direction > 0 ? 'Increase ' : 'Decrease ') + input.labels[0].textContent);
        return control;
    }
    let group = input.closest('.number');
    if (!group) {
        const field = input.parentElement;
        group = document.createElement('div');
        group.className = 'number';
        field.before(group);
        group.append(field, button(-1), button(1));
    }
    const [decrease, increase] = group.querySelectorAll('button');
    steppers.set(input, [decrease, increase]);
    decrease.addEventListener('click', () => step(-1));
    increase.addEventListener('click', () => step(1));
    input.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        step(event.key === 'ArrowUp' ? 1 : -1);
    });
}

for (const input of inputs) {
    if (input !== percent) input.inputMode = input === code ? 'numeric' : 'decimal';
    addSteps(input);
    input.addEventListener('input', () => {
        if (input === code) syncPercent();
        if (input === percent) syncCode();
        peakIndex = 0;
        update();
    });
}
for (const button of shortcuts) {
    button.addEventListener('click', () => {
        code.value = button.dataset.code;
        code.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
byId('applyNearest').addEventListener('click', () => {
    code.dispatchEvent(new Event('input', { bubbles: true }));
});
for (const button of scales) {
    button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        logarithmic = button.dataset.scale === 'log';
        syncScale();
        syncReset();
        if (result) {
            updateCurve({ ...result, logarithmic, showCodes: showCodes.checked }, true);
            replaceHash(stateHash());
        }
    });
}
showCodes.addEventListener('change', () => {
    // Let the visible percentage field take over if the code was invalid.
    if (!showCodes.checked && codeEntry && percent.value === '') syncCode();
    update();
});
choices.addEventListener('change', () => {
    peakIndex = choices.selectedIndex;
    update();
});
gammaMode.addEventListener('change', () => update());
preset.addEventListener('change', () => {
    if (Number.isFinite(Number(preset.value))) ambient.value = preset.value;
    peakIndex = 0;
    update();
});
byId('reset').addEventListener('click', () => {
    replaceHash('');
    restore();
});
let statusTimer;
copy.addEventListener('click', async () => {
    const url = replaceHash(stateHash());
    try {
        await navigator.clipboard.writeText(url);
        byId('shareStatus').textContent = 'Link copied';
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => { byId('shareStatus').textContent = ''; }, 2500);
    } catch {
        const field = byId('shareUrl');
        field.value = url;
        fallback.showModal();
        field.select();
    }
});
window.addEventListener('hashchange', restore);
restore();
document.documentElement.removeAttribute('data-restoring');
