import { calculateSurroundLuminance, HLG_EXTENDED_RANGE_SIGNAL } from './hlg.js';
import { displayModel, nearestCode, signalFromCode, solvePeaks, solveSignal } from './calculator.js';
import { formatNumber, numberBounds, parseMeasurement, steppedValue } from './numbers.js';
import { createCurve } from './curve.js';

const byId = id => document.getElementById(id);
const peak = byId('peakNits');
const black = byId('blackLevelNits');
const percent = byId('hlgSignalLevel');
const code = byId('codeValue');
const target = byId('targetNits');
const ambient = byId('ambientNits');
const lux = byId('roomLux');
const reflectivity = byId('reflectivity');
const envLux = byId('envLux');
const envNits = byId('envNits');
const preset = byId('preset');
const extended = byId('forceExtendedGamma');
const showMax = byId('showExtendedRangeLuminance');
const choices = byId('peakChoices');
const message = byId('messageArea');
const copy = byId('copyLink');
const inputs = [...document.querySelectorAll('input[type=number]')];
const nits = n => formatNumber(n, 2) + ' cd/m²';
const signalText = s => Number((100 * s).toPrecision(8)) + '%';
let mode = 'luminance';
let codeEntry = false;
let logarithmic = false;
let peakIndex = 0;
let result = null;
const updateCurve = createCurve((value, solvedPeak) => {
    mode = 'luminance';
    peak.value = solvedPeak;
    setCode(value);
    update();
    byId('resultsSection').scrollIntoView({ block: 'nearest' });
});

function addStepper(input) {
    const group = document.createElement('div');
    group.className = 'number-control';
    input.before(group);
    const label = input.labels[0].firstChild.textContent.trim();
    function step(direction) {
        const next = steppedValue(input, direction);
        if (next === null) return;
        input.value = next;
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function button(direction) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'step';
        element.textContent = direction > 0 ? '+' : '−';
        element.setAttribute('aria-label', (direction > 0 ? 'Increase ' : 'Decrease ') + label);
        element.addEventListener('click', () => step(direction));
        return element;
    }
    group.append(button(-1), input, button(1));
    input.addEventListener('keydown', event => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            step(event.key === 'ArrowUp' ? 1 : -1);
        }
    });
}

function fail(input, text) {
    input.setCustomValidity(text);
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', 'messageArea');
    throw new RangeError(text);
}

function read(input) {
    const label = input.labels[0].firstChild.textContent.trim();
    const value = parseMeasurement(input.value);
    const { min, max, exclusiveMin } = numberBounds(input);
    if (!Number.isFinite(value)) fail(input, 'Enter a finite value for ' + label.toLowerCase() + '.');
    if (value < min || (exclusiveMin && value === min)) {
        fail(input, label + ' must be ' + (exclusiveMin ? 'greater than ' : 'at least ') + min + '.');
    }
    if (value > max) fail(input, label + ' must not exceed ' + max + '.');
    if (input === code && !Number.isInteger(value)) fail(code, 'Enter a whole 10-bit code from 4 to 1019.');
    return value;
}

function syncPercent() {
    codeEntry = true;
    const value = code.valueAsNumber;
    percent.value = Number.isInteger(value) && value >= 4 && value <= 1019
        ? 100 * (value - 64) / 876 : '';
}

function setCode(value) {
    code.value = value;
    syncPercent();
}

function setPercent(value) {
    codeEntry = false;
    percent.value = value;
    syncCode();
}

function syncCode() {
    const value = parseMeasurement(percent.value);
    code.value = Number.isFinite(value) && value >= Number(percent.min) && value <= Number(percent.max)
        ? nearestCode(value / 100) : '';
}

function syncLayout() {
    for (const button of document.querySelectorAll('[data-mode]')) {
        button.setAttribute('aria-pressed', button.dataset.mode === mode);
    }
    for (const button of document.querySelectorAll('[data-scale]')) {
        button.setAttribute('aria-pressed', button.dataset.scale === (logarithmic ? 'log' : 'linear'));
    }
    byId('peakGroup').hidden = mode === 'peak';
    byId('targetGroup').hidden = mode === 'luminance';
    byId('signalGroup').hidden = mode === 'signal';
    byId('peakHelp').textContent = mode === 'peak'
        ? 'Searches 100–10,000 cd/m². Gamma changes can give multiple peaks or skip a target.'
        : 'Use the measured peak at 100% HLG in this display mode.';
    byId('nitsInput').hidden = envLux.checked;
    byId('luxInputs').hidden = !envLux.checked;
    const match = [...preset.options].find(option => Number(option.value) === ambient.valueAsNumber);
    preset.value = envNits.checked && match ? match.value : 'custom';
    byId('extendedGammaComparisonImage').hidden = !extended.checked;
    byId('luminanceAt109Row').hidden = !showMax.checked;
    for (const button of document.querySelectorAll('[data-code]')) {
        button.setAttribute('aria-pressed', percent.valueAsNumber === 100 * (Number(button.dataset.code) - 64) / 876);
    }
    for (const input of inputs) {
        input.setCustomValidity('');
        input.setAttribute('aria-invalid', 'false');
        input.removeAttribute('aria-describedby');
        input.parentElement.firstChild.disabled = steppedValue(input, -1) === null;
        input.parentElement.lastChild.disabled = steppedValue(input, 1) === null;
    }
    byId('codeHint').textContent = '4–1019';
    byId('quantization').hidden = true;
    document.querySelector('.fallback').hidden = true;
    choices.replaceChildren();
    choices.hidden = true;
    message.textContent = '';
}

function calculate() {
    const surround = envLux.checked ? calculateSurroundLuminance(read(lux), read(reflectivity)) : read(ambient);
    if (surround === 0) fail(lux, 'The estimated surround luminance is too small to represent.');
    const blackNits = read(black);
    const desired = mode === 'luminance' ? null : read(target);
    let signal;
    if (mode !== 'signal') {
        signal = codeEntry ? signalFromCode(read(code)) : read(percent) / 100;
        if (signal === 0 && percent.valueAsNumber !== 0) fail(percent, 'Signal too small to represent.');
    }
    let peaks;
    if (mode === 'peak') {
        peaks = solvePeaks(desired, signal, surround, blackNits, extended.checked);
        if (!peaks[peakIndex]) peakIndex = 0;
    } else {
        peaks = [read(peak)];
        peakIndex = 0;
    }
    const model = displayModel(peaks[peakIndex], surround, blackNits, extended.checked);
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

function showResult({ signal, model, peaks, surround, luminance }) {
    const nearest = nearestCode(signal);
    const exactCode = Math.abs(signalFromCode(nearest) - signal) < 1e-12;
    const nearestLuminance = optionalNits(model, signalFromCode(nearest));
    const signalInfo = signalText(signal) + ' HLG · ' + (exactCode ? 'Code ' : 'Nearest code ') + nearest;
    const label = mode === 'signal' ? 'Required HLG signal' : mode === 'peak' ? 'Required nominal peak'
        : signal === 0.75 ? 'HDR reference white' : 'Rendered luminance';
    byId('resultMainLabel').textContent = label;
    byId('resultSignalLuminance').textContent = mode === 'signal'
        ? Number((100 * signal).toPrecision(8)) : formatNumber(mode === 'peak' ? model.peak : luminance, 2);
    byId('resultUnit').textContent = mode === 'signal' ? '% HLG' : 'cd/m²';
    byId('resultContext').textContent = mode === 'signal'
        ? 'Nearest code ' + nearest + ' renders ' + nearestLuminance
        : signalInfo + (mode === 'peak' ? ' · ' + nits(luminance) : '');
    if (peaks.length > 1) {
        choices.hidden = false;
        peaks.forEach((value, index) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = nits(value);
            button.setAttribute('aria-pressed', index === peakIndex);
            button.addEventListener('click', () => { peakIndex = index; update(); });
            choices.append(button);
        });
    }
    if (!exactCode && mode !== 'signal') {
        byId('codeHint').textContent = 'nearest';
        byId('quantization').hidden = false;
        byId('quantization').textContent = 'Using the exact percentage. Code ' + nearest + ' renders ' + nearestLuminance + '.';
    }
    const notes = [];
    if (peaks.length > 1) notes.push('Multiple peaks match. Select one to inspect its curve.');
    if (mode === 'signal' && luminance === 0) notes.push('Several signals reach zero. Showing the upper clipping threshold.');
    if (signal < 0) notes.push('Sub-black signal for PLUGE alignment.');
    if (signal > 1) notes.push('Super-white output requires display headroom.');
    if (!extended.checked && (model.peak < 400 || model.peak > 2000)) notes.push('Extended gamma applies at this peak.');
    if (envLux.checked && (lux.valueAsNumber < 2 || reflectivity.valueAsNumber < 0.01)) {
        notes.push('At low illuminance or reflectivity the estimate is sensitive to measurement error.');
    }
    message.textContent = notes.join(' ');
    byId('resultHLGSignalUsed').textContent = signalText(signal);
    byId('resultCode').textContent = nearest;
    byId('resultCodeNits').textContent = nearestLuminance;
    byId('resultPeak').textContent = nits(model.peak);
    byId('resultSurroundLuminance').textContent = formatNumber(surround, 3) + ' cd/m²';
    byId('resultBlackLiftValue').textContent = formatNumber(model.beta, 6);
    byId('resultDisplayBaseGamma').textContent = formatNumber(model.gamma.baseGamma, 4);
    byId('resultSurroundGammaFactor').textContent = '×' + formatNumber(model.gamma.surroundFactor, 6);
    byId('resultEffectiveGamma').textContent = formatNumber(model.gamma.effectiveGamma, 4);
    byId('resultLuminanceAt109').textContent = showMax.checked ? optionalNits(model, HLG_EXTENDED_RANGE_SIGNAL) : '—';
    updateCurve({ signal, model, logarithmic });
}

function stateHash() {
    const params = new URLSearchParams({ mode, black: black.value });
    if (mode !== 'peak') params.set('peak', peak.value);
    if (mode !== 'luminance') params.set('target', target.value);
    if (mode !== 'signal') params.set(codeEntry ? 'code' : 'signal', codeEntry ? code.value : percent.value);
    if (envLux.checked) {
        params.set('lux', lux.value);
        params.set('reflectivity', reflectivity.value);
    } else {
        params.set('surround', ambient.value);
    }
    if (peakIndex) params.set('solution', peakIndex);
    if (extended.checked) params.set('extended', '1');
    if (showMax.checked) params.set('max', '1');
    if (logarithmic) params.set('scale', 'log');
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

function update(writeAddress = true) {
    clearTimeout(addressTimer);
    syncLayout();
    try {
        result = calculate();
        showResult(result);
        if (writeAddress) addressTimer = setTimeout(() => replaceHash(stateHash()), 250);
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        result = null;
        byId('resultMainLabel').textContent = 'Check settings';
        byId('resultSignalLuminance').textContent = '—';
        byId('resultContext').textContent = '';
        message.textContent = error.message;
        if (error.message.startsWith('Black')) {
            black.setAttribute('aria-invalid', 'true');
            black.setCustomValidity(error.message);
            black.setAttribute('aria-describedby', 'messageArea');
        }
        document.querySelectorAll('dd').forEach(cell => { cell.textContent = '—'; });
        updateCurve(null);
    }
    byId('resultsSection').classList.toggle('error', !result);
    copy.disabled = !result;
}

function restore() {
    const params = new URLSearchParams(location.hash.slice(1));
    for (const input of inputs) input.value = input.defaultValue;
    mode = ['signal', 'peak'].includes(params.get('mode')) ? params.get('mode') : 'luminance';
    for (const [name, input] of Object.entries({ peak, black, target, surround: ambient, lux, reflectivity })) {
        if (params.has(name)) input.value = params.get(name);
    }
    if (params.has('code')) setCode(params.get('code'));
    else setPercent(params.get('signal') ?? percent.defaultValue);
    envLux.checked = params.has('lux');
    envNits.checked = !envLux.checked;
    extended.checked = params.get('extended') === '1';
    showMax.checked = params.get('max') === '1';
    byId('advanced').open = extended.checked || showMax.checked;
    logarithmic = params.get('scale') === 'log';
    peakIndex = Number(params.get('solution')) || 0;
    update(false);
}

function switchMode(next) {
    if (next === mode) return;
    if (result) {
        if (mode === 'luminance') target.value = result.luminance;
        if (mode === 'peak') peak.value = result.model.peak;
        if (mode === 'signal') {
            const s = result.signal;
            if (Math.abs(signalFromCode(nearestCode(s)) - s) < 1e-14) setCode(nearestCode(s));
            else setPercent(100 * s);
        }
    }
    mode = next;
    peakIndex = 0;
    update();
}

for (const input of inputs) {
    addStepper(input);
    input.addEventListener('input', () => {
        if (input === code) {
            syncPercent();
        } else if (input === percent) {
            codeEntry = false;
            syncCode();
        }
        peakIndex = 0;
        update();
    });
}
for (const button of document.querySelectorAll('[data-mode]')) {
    button.addEventListener('click', () => switchMode(button.dataset.mode));
}
for (const button of document.querySelectorAll('[data-code]')) {
    button.addEventListener('click', () => {
        setCode(Number(button.dataset.code));
        peakIndex = 0;
        update();
    });
}
for (const button of document.querySelectorAll('[data-scale]')) {
    button.addEventListener('click', () => {
        logarithmic = button.dataset.scale === 'log';
        update();
    });
}
for (const input of [envLux, envNits, extended, showMax]) {
    input.addEventListener('change', () => update());
}
preset.addEventListener('change', () => {
    if (preset.value === 'custom') {
        (envLux.checked ? lux : ambient).focus();
        return;
    }
    envNits.checked = true;
    ambient.value = preset.value;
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
        document.querySelector('.fallback').hidden = false;
        const field = byId('shareUrl');
        field.value = url;
        field.focus();
        field.select();
    }
});
window.addEventListener('hashchange', restore);
restore();
