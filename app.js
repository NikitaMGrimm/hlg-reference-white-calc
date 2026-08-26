import {
    HLG_EXTENDED_RANGE_SIGNAL,
    calculateBlackLevelLift,
    calculateSignalLuminance,
    calculateSurroundLuminance,
    calculateSystemGamma
} from './hlg.js';

const QD_OLED_BLACK_RAISE_PER_LUX = 0.002;
const MIN_EXPERIMENTAL_BLACK_NITS = 0.0001;
const PLACEHOLDER = '—';
const byId = (id) => document.getElementById(id);

const ui = {
    envLux: byId('envLux'),
    envNits: byId('envNits'),
    luxInputs: byId('luxInputs'),
    reflectivityGroup: byId('luxReflectivityInput'),
    nitsInput: byId('nitsInput'),
    roomLux: byId('roomLux'),
    reflectivity: byId('reflectivity'),
    ambientNits: byId('ambientNits'),
    peakNits: byId('peakNits'),
    signalLevel: byId('hlgSignalLevel'),
    blackNits: byId('blackLevelNits'),
    approximateQdOledBlack: byId('approximateQDOLEDBlack'),
    forceExtendedGamma: byId('forceExtendedGamma'),
    gammaComparison: byId('extendedGammaComparisonImage'),
    showExtendedRange: byId('showExtendedRangeLuminance'),
    extendedRangeRow: byId('luminanceAt109Row'),
    messages: byId('messageArea'),
    results: byId('resultsSection'),
    resultSignalLabel: byId('resultSignalLabel'),
    resultMainLabel: byId('resultMainLabel'),
    resultSignal: byId('resultHLGSignalUsed'),
    resultSurround: byId('resultSurroundLuminance'),
    resultBeta: byId('resultBlackLiftValue'),
    resultGammaOffset: byId('resultGammaOffset'),
    resultBaseGamma: byId('resultDisplayBaseGamma'),
    resultGamma: byId('resultEffectiveGamma'),
    resultExtended: byId('resultLuminanceAt109'),
    resultLuminance: byId('resultSignalLuminance')
};

const numericInputs = [
    ui.roomLux,
    ui.reflectivity,
    ui.ambientNits,
    ui.peakNits,
    ui.signalLevel,
    ui.blackNits
];

const resultCells = [
    ui.resultSignal,
    ui.resultSurround,
    ui.resultBeta,
    ui.resultGammaOffset,
    ui.resultBaseGamma,
    ui.resultGamma,
    ui.resultExtended,
    ui.resultLuminance
];

let previousManualBlackNits = ui.blackNits.value;

function addMessage(text, type = 'error') {
    const message = document.createElement('div');
    message.className = `message ${type}`;
    message.setAttribute('role', type === 'error' ? 'alert' : 'status');
    message.textContent = text;
    ui.messages.append(message);
}

function resetOutput() {
    ui.messages.replaceChildren();
    numericInputs.forEach((input) => {
        input.classList.remove('input-error', 'input-warning');
        input.setAttribute('aria-invalid', 'false');
    });
    resultCells.forEach((cell) => {
        cell.textContent = PLACEHOLDER;
    });

    ui.resultSignalLabel.textContent = 'Evaluated HLG Signal';
    ui.resultMainLabel.textContent = 'HDR Reference White Luminance (75% HLG)';
    ui.extendedRangeRow.hidden = true;
    ui.results.hidden = true;
}

function failInput(input, message) {
    input.classList.add('input-error');
    input.setAttribute('aria-invalid', 'true');
    addMessage(message);
    return null;
}

function readNumber(input, label, { min = -Infinity, max = Infinity, exclusiveMin = false } = {}) {
    const raw = input.value.trim();
    const value = Number(raw);

    if (raw === '' || !Number.isFinite(value)) {
        return failInput(input, `${label} must be a finite number.`);
    }
    if ((exclusiveMin && value <= min) || (!exclusiveMin && value < min)) {
        const relation = exclusiveMin ? 'greater than' : 'at least';
        return failInput(input, `${label} must be ${relation} ${min}.`);
    }
    if (value > max) {
        return failInput(input, `${label} must not exceed ${max}.`);
    }

    return value;
}

function formatPercent(value) {
    return Number(value.toFixed(3)).toString();
}

function syncEnvironmentMode() {
    const useLux = ui.envLux.checked;
    ui.luxInputs.hidden = !useLux;
    ui.reflectivityGroup.hidden = !useLux;
    ui.nitsInput.hidden = useLux;
    ui.approximateQdOledBlack.disabled = !useLux;

    if (!useLux && ui.approximateQdOledBlack.checked) {
        ui.approximateQdOledBlack.checked = false;
        ui.blackNits.value = previousManualBlackNits;
    }

    ui.blackNits.disabled = ui.approximateQdOledBlack.checked;
}

function estimateQdOledBlack(roomLux) {
    return Math.max(
        MIN_EXPERIMENTAL_BLACK_NITS,
        roomLux * QD_OLED_BLACK_RAISE_PER_LUX
    );
}

function readSurround() {
    if (!ui.envLux.checked) {
        const surroundNits = readNumber(
            ui.ambientNits,
            'Ambient surround luminance',
            { min: 0, exclusiveMin: true }
        );
        return surroundNits === null
            ? null
            : { surroundNits, description: `${surroundNits.toFixed(3)} cd/m² (direct input)` };
    }

    const roomLux = readNumber(
        ui.roomLux,
        'Room illuminance',
        { min: 0, exclusiveMin: true }
    );
    const reflectivity = readNumber(
        ui.reflectivity,
        'Surround reflectivity',
        { min: 0, max: 1, exclusiveMin: true }
    );

    if (roomLux === null || reflectivity === null) {
        return null;
    }

    if (ui.approximateQdOledBlack.checked) {
        ui.blackNits.value = estimateQdOledBlack(roomLux).toFixed(7);
    }

    const surroundNits = calculateSurroundLuminance(roomLux, reflectivity);
    return {
        surroundNits,
        roomLux,
        reflectivity,
        description: `${surroundNits.toFixed(3)} cd/m²`
    };
}

function readInputs() {
    const peakNits = readNumber(
        ui.peakNits,
        'Nominal peak luminance',
        { min: 0, exclusiveMin: true }
    );
    const signalPercent = readNumber(
        ui.signalLevel,
        'HLG signal level',
        { min: 0, max: 100 }
    );
    const surround = readSurround();
    const blackNits = readNumber(
        ui.blackNits,
        'Black level luminance',
        { min: 0 }
    );

    if (peakNits === null || signalPercent === null || surround === null || blackNits === null) {
        return null;
    }
    if (blackNits >= peakNits) {
        return failInput(
            ui.blackNits,
            'Black level luminance must be lower than nominal peak luminance.'
        );
    }

    return {
        peakNits,
        signalPercent,
        blackNits,
        forceExtended: ui.forceExtendedGamma.checked,
        showExtendedRange: ui.showExtendedRange.checked,
        ...surround
    };
}

function calculate(inputs) {
    const gamma = calculateSystemGamma(
        inputs.peakNits,
        inputs.surroundNits,
        inputs.forceExtended
    );
    const beta = calculateBlackLevelLift(
        inputs.blackNits,
        inputs.peakNits,
        gamma.effectiveGamma
    );
    const luminance = calculateSignalLuminance(
        inputs.signalPercent / 100,
        inputs.peakNits,
        gamma.effectiveGamma,
        beta
    );
    const extendedLuminance = inputs.showExtendedRange
        ? calculateSignalLuminance(
            HLG_EXTENDED_RANGE_SIGNAL,
            inputs.peakNits,
            gamma.effectiveGamma,
            beta
        )
        : null;

    return { gamma, beta, luminance, extendedLuminance };
}

function renderResults(inputs, output) {
    const signalLabel = formatPercent(inputs.signalPercent);
    const isReferenceWhite = Math.abs(inputs.signalPercent - 75) < 1e-9;

    ui.resultSignalLabel.textContent = isReferenceWhite
        ? 'Nominal HDR Reference White Signal'
        : 'Evaluated HLG Signal';
    ui.resultMainLabel.textContent = isReferenceWhite
        ? 'HDR Reference White Luminance (75% HLG)'
        : `Rendered Luminance at ${signalLabel}% HLG`;
    ui.resultSignal.textContent = `${signalLabel}%`;
    ui.resultSurround.textContent = inputs.description;
    ui.resultBeta.textContent = output.beta.toFixed(6);
    ui.resultBaseGamma.textContent = output.gamma.baseGamma.toFixed(4);
    ui.resultGammaOffset.textContent = (
        output.gamma.effectiveGamma - output.gamma.baseGamma
    ).toFixed(4);
    ui.resultGamma.textContent = output.gamma.effectiveGamma.toFixed(4);
    ui.resultLuminance.textContent = `${output.luminance.toFixed(2)} cd/m²`;

    if (output.extendedLuminance !== null) {
        ui.resultExtended.textContent = `${output.extendedLuminance.toFixed(2)} cd/m²`;
        ui.extendedRangeRow.hidden = false;
    }

    ui.results.hidden = false;
    renderWarnings(inputs, isReferenceWhite);
}

function warn(input, message) {
    input.classList.add('input-warning');
    addMessage(message, 'warning');
}

function renderWarnings(inputs, isReferenceWhite) {
    if (!inputs.forceExtended && inputs.peakNits < 400) {
        warn(ui.peakNits, 'Peak luminance is below 400 cd/m²; the BT.2100 extended-range gamma formula is in use.');
    } else if (!inputs.forceExtended && inputs.peakNits > 2000) {
        warn(ui.peakNits, 'Peak luminance is above 2000 cd/m²; the BT.2100 extended-range gamma formula is in use.');
    }

    if (!isReferenceWhite) {
        warn(ui.signalLevel, '75% HLG is the nominal BT.2408 HDR Reference White signal; the selected signal is being evaluated instead.');
    }

    if (ui.approximateQdOledBlack.checked) {
        warn(ui.blackNits, 'The QD-OLED ambient-black estimate is experimental and is not part of the ITU/EBU HLG model.');
    }

    if (inputs.roomLux !== undefined && inputs.roomLux < 2) {
        warn(ui.roomLux, 'Very low room illuminance makes the surround result sensitive to measurement error.');
    }
    if (inputs.reflectivity !== undefined && inputs.reflectivity < 0.01) {
        warn(ui.reflectivity, 'Very low surround reflectivity makes the luminance estimate sensitive to measurement error.');
    }
}

function update() {
    resetOutput();
    const inputs = readInputs();
    if (!inputs) {
        return;
    }

    try {
        renderResults(inputs, calculate(inputs));
    } catch (error) {
        addMessage(error instanceof Error ? error.message : String(error));
    }
}

function selectTab(button) {
    document.querySelectorAll('[data-tab-target]').forEach((tab) => {
        const selected = tab === button;
        tab.classList.toggle('active', selected);
        tab.setAttribute('aria-pressed', String(selected));
        byId(tab.dataset.tabTarget).hidden = !selected;
    });
}

function initialize() {
    document.querySelectorAll('[data-tab-target]').forEach((button) => {
        button.addEventListener('click', () => selectTab(button));
    });

    ui.envLux.addEventListener('change', () => {
        syncEnvironmentMode();
        update();
    });
    ui.envNits.addEventListener('change', () => {
        syncEnvironmentMode();
        update();
    });
    numericInputs.forEach((input) => input.addEventListener('input', update));

    ui.forceExtendedGamma.addEventListener('change', () => {
        ui.gammaComparison.hidden = !ui.forceExtendedGamma.checked;
        update();
    });
    ui.showExtendedRange.addEventListener('change', update);
    ui.approximateQdOledBlack.addEventListener('change', () => {
        if (ui.approximateQdOledBlack.checked) {
            previousManualBlackNits = ui.blackNits.value;
        } else {
            ui.blackNits.value = previousManualBlackNits;
        }
        syncEnvironmentMode();
        update();
    });

    syncEnvironmentMode();
    update();
}

initialize();
