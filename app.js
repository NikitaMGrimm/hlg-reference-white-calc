import { calculateSurroundLuminance, HLG_EXTENDED_RANGE_SIGNAL } from './hlg.js';
import { displayModel, matchesCode, nearestCode, signalFromCode, solvePeaks, solveSignal } from './calculator.js';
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
const preset = byId('preset');
const gammaMode = byId('gammaMode');
const showMax = byId('showExtendedRangeLuminance');
const showCodes = byId('showCodes');
const showSteps = byId('showSteps');
const shortcuts = document.querySelectorAll('[data-code]');
const choices = byId('peakChoices');
const message = byId('messageArea');
const copy = byId('copyLink');
const inputs = [...document.querySelectorAll('input[type=number]')];
const nits = n => formatNumber(n, 2) + ' nits';
let mode = 'luminance';
let codeEntry = false;
let logarithmic = false;
let peakIndex = 0;
let result = null;
const updateCurve = createCurve((value, solvedPeak) => {
    mode = 'luminance';
    peak.value = solvedPeak;
    code.value = value;
    syncPercent();
    update();
    byId('resultsSection').scrollIntoView({ block: 'nearest' });
});

function read(input) {
    const label = input.labels[0].textContent;
    const value = parseMeasurement(input.value);
    const { min, max, exclusiveMin } = numberBounds(input);
    let error;
    if (!Number.isFinite(value)) error = 'Enter a number for ' + label.toLowerCase() + '.';
    else if (input === code && (!Number.isInteger(value) || value < min || value > max)) {
        error = 'Enter a whole code from 4 to 1019.';
    } else if (value < min || (exclusiveMin && value === min)) {
        error = label + ' must be ' + (exclusiveMin ? 'above ' : 'at least ') + min + '.';
    } else if (value > max) error = label + ' must not exceed ' + max + '.';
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

function syncLayout() {
    byId('mode').value = mode;
    byId('peakGroup').hidden = mode === 'peak';
    byId('targetGroup').hidden = mode === 'luminance';
    byId('signalGroup').hidden = mode === 'signal';
    byId('codeGroup').hidden = !showCodes.checked;
    byId('codeHelp').textContent = 'Enter a whole number from 4 to 1019.';
    byId('applyNearest').hidden = true;
    for (const button of shortcuts) {
        const presetPercent = 100 * (Number(button.dataset.code) - 64) / 876;
        button.setAttribute('aria-pressed', percent.valueAsNumber === presetPercent);
    }
    byId('nitsInput').hidden = preset.value !== 'custom';
    byId('luxInputs').hidden = preset.value !== 'lux';
    byId('luminanceAt109Row').hidden = !showMax.checked;
    for (const button of document.querySelectorAll('[data-scale]')) {
        button.setAttribute('aria-pressed', button.dataset.scale === (logarithmic ? 'log' : 'linear'));
    }
    for (const input of inputs) {
        input.setCustomValidity('');
        input.setAttribute('aria-invalid', 'false');
        if (input === code) input.setAttribute('aria-describedby', 'codeHelp');
        else input.removeAttribute('aria-describedby');
        const controls = input.closest('.number');
        controls.firstElementChild.disabled = steppedValue(input, -1) === null;
        controls.lastElementChild.disabled = steppedValue(input, 1) === null;
        // Keep the exact number for editing, calculations and shared links.
        const field = input.parentElement;
        if (input.value.length > 9 && Number.isFinite(input.valueAsNumber)) {
            field.dataset.compact = '≈' + Number(input.valueAsNumber.toPrecision(6));
        } else {
            delete field.dataset.compact;
        }
    }
    byId('codeLabel').textContent = '10-bit code';
    document.querySelector('.fallback').hidden = true;
    choices.replaceChildren();
    choices.hidden = true;
    message.textContent = '';
}

function calculate() {
    const surround = preset.value === 'lux' ? calculateSurroundLuminance(read(lux), read(reflectivity)) : read(ambient);
    if (surround === 0) throw new RangeError('Room light is too low to calculate.');
    const blackNits = read(black);
    const desired = mode === 'luminance' ? null : read(target);
    let signal;
    if (mode !== 'signal') {
        signal = codeEntry ? signalFromCode(read(code)) : read(percent) / 100;
        if (signal === 0 && percent.valueAsNumber !== 0) throw new RangeError('Signal too small to represent.');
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

// Hold the peak and signal fixed, even when either is the solved value.
function compareGamma({ model, signal, surround }, signalValue) {
    const peakValue = formatNumber(model.peak, 2).replace(/\.00$/, '');
    byId('comparisonContext').textContent = signalValue + '% HLG · ' + peakValue + ' nits peak';
    for (const name of ['extended', 'standard']) {
        try {
            const display = displayModel(model.peak, surround, black.valueAsNumber, name === 'extended');
            byId(name + 'Base').textContent = formatNumber(display.gamma.baseGamma, 4);
            byId(name + 'Nits').textContent = optionalNits(display, signal);
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            byId(name + 'Base').textContent = '—';
            byId(name + 'Nits').textContent = 'Out of range';
        }
    }
}

function showResult({ signal, model, peaks, surround, luminance }) {
    const nearest = nearestCode(signal);
    const exactCode = matchesCode(signal, nearest);
    const nearestLuminance = optionalNits(model, signalFromCode(nearest));
    const signalValue = Number((100 * signal).toPrecision(8));
    const reading = mode === 'signal' ? String(signalValue) : formatNumber(mode === 'peak' ? model.peak : luminance, 2);
    byId('resultMainLabel').textContent = mode === 'signal' ? 'HLG signal' : mode === 'peak' ? 'Display peak'
        : signal === 0.75 ? 'Reference white' : 'Luminance at ' + signalValue + '% HLG';
    const output = byId('resultSignalLuminance');
    output.textContent = reading;
    output.parentElement.style.setProperty('--characters', reading.length);
    byId('resultUnit').textContent = mode === 'signal' ? '%' : 'nits';
    byId('resultContext').textContent = mode === 'signal' && showCodes.checked
        ? (exactCode ? 'Code ' : 'Nearest code ') + nearest + ' · ' + nearestLuminance : '';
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
    const gammaLabel = gammaMode.selectedOptions[0].textContent;
    byId('optionSummary').textContent = signalValue + '% HLG · ' + gammaLabel;
    if (!exactCode) {
        byId('codeLabel').textContent = 'Nearest code';
        byId('codeHelp').textContent = 'Using ' + signalValue + '% HLG, which falls between codes.';
        byId('applyNearest').hidden = false;
        byId('applyNearest').textContent = 'Use code ' + nearest + ' (' + Number((signalFromCode(nearest) * 100).toPrecision(6)) + '%)';
    } else {
        byId('codeHelp').textContent = 'Code ' + nearest + ' represents ' + signalValue + '% HLG.';
    }
    if (mode === 'signal' && luminance === 0) message.textContent = 'Upper clipping threshold';
    byId('codeOutput').hidden = !showCodes.checked;
    byId('codeOutputLabel').textContent = exactCode ? 'Code' : 'Nearest code';
    byId('resultHLGSignalUsed').textContent = signalValue + '%';
    byId('resultCode').textContent = nearest;
    byId('resultCodeNits').textContent = nearestLuminance;
    byId('resultPeak').textContent = nits(model.peak);
    byId('resultBlack').textContent = nits(black.valueAsNumber);
    byId('resultGammaMode').textContent = gammaLabel;
    byId('resultSurroundLuminance').textContent = formatNumber(surround, 3) + ' nits';
    byId('resultBlackLiftValue').textContent = formatNumber(model.beta, 6);
    byId('resultDisplayBaseGamma').textContent = formatNumber(model.gamma.baseGamma, 4);
    byId('resultSurroundGammaFactor').textContent = '×' + formatNumber(model.gamma.surroundFactor, 6);
    byId('resultEffectiveGamma').textContent = formatNumber(model.gamma.effectiveGamma, 4);
    byId('resultLuminanceAt109').textContent = showMax.checked ? optionalNits(model, HLG_EXTENDED_RANGE_SIGNAL) : '';
    compareGamma({ model, signal, surround }, signalValue);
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
    if (showSteps.checked) params.set('steps', '1');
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
        byId('resultMainLabel').textContent = 'Check inputs';
        byId('resultSignalLuminance').textContent = '—';
        byId('resultContext').textContent = '';
        byId('optionSummary').textContent = '';
        byId('comparisonContext').textContent = 'Check inputs to compare outputs.';
        message.textContent = error.message;
        if (error.message.startsWith('Black')) markInvalid(black, error.message);
        byId('codeOutput').hidden = true;
        document.querySelectorAll('dd, #comparison td').forEach(cell => { cell.textContent = '—'; });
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
    showMax.checked = params.get('max') === '1';
    showCodes.checked = params.has('codes') ? params.get('codes') === '1' : params.has('code');
    if (codeEntry && !percent.value) showCodes.checked = true;
    showSteps.checked = params.get('steps') === '1';
    logarithmic = params.get('scale') === 'log';
    byId('advanced').open = mode !== 'luminance' || percent.valueAsNumber !== 75 ||
        black.valueAsNumber !== 0 || gammaMode.value !== 'extended' || showMax.checked ||
        showCodes.checked || showSteps.checked;
    byId('analysis').open = logarithmic;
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
        control.addEventListener('click', () => step(direction));
        return control;
    }
    const field = input.parentElement;
    const group = document.createElement('div');
    group.className = 'number';
    field.before(group);
    group.append(button(-1), field, button(1));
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
for (const button of document.querySelectorAll('[data-scale]')) {
    button.addEventListener('click', () => {
        logarithmic = button.dataset.scale === 'log';
        update();
    });
}
showCodes.addEventListener('change', () => {
    // Let the visible percentage field take over if the code was invalid.
    if (!showCodes.checked && codeEntry && percent.value === '') syncCode();
    update();
});
for (const input of [gammaMode, showMax, showSteps]) {
    input.addEventListener('change', () => update());
}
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
        document.querySelector('.fallback').hidden = false;
        const field = byId('shareUrl');
        field.value = url;
        field.focus();
        field.select();
    }
});
window.addEventListener('hashchange', restore);
restore();
