import {
    HLG_EXTENDED_RANGE_SIGNAL,
    HLG_TOTAL_RANGE_MIN_SIGNAL,
    calculateBlackLevelLift,
    calculateSignalLuminance,
    calculateSurroundLuminance,
    calculateSystemGamma
} from './hlg.js';

const PLACEHOLDER = '—';
const byId = (id) => document.getElementById(id);

const NUMBER_CONTROL_STYLES = `
.number-control{display:flex;align-items:stretch;width:100%;min-width:0}
.number-stepper{display:flex;flex:0 0 22px;flex-direction:column;min-height:0;margin-right:-1px}
.number-step{flex:1 1 50%;min-height:0;margin:0;padding:0;border:1px solid var(--line,#84919a);border-radius:0;background:var(--paper,#f5f5f5);color:var(--muted,#5f6b73);cursor:pointer;font:700 10px/1 Arial,sans-serif}
.number-step:first-child{border-radius:2px 0 0 0}
.number-step:last-child{border-top:0;border-radius:0 0 0 2px}
.number-step:hover:not(:disabled){background:var(--canvas,#e7e9ea);color:var(--ink,#26333d)}
.number-step:focus-visible{position:relative;z-index:1;outline:2px dotted currentColor;outline-offset:1px}
.number-step:disabled{cursor:not-allowed;opacity:.42}
.number-step-icon{display:block;width:8px;height:14px;margin:auto;fill:currentColor;pointer-events:none}
.number-step[data-number-step=down] .number-step-icon{transform:rotate(180deg)}
.number-control>input[type=number]{flex:1 1 auto;min-width:0;width:auto}
.number-control>input[type=number]{-moz-appearance:textfield}
.number-control>input[type=number]::-webkit-inner-spin-button,
.number-control>input[type=number]::-webkit-outer-spin-button{margin:0;-webkit-appearance:none}
.parenthetical{display:inline-block!important;white-space:nowrap}
`;

function ensureCalculatorEnhancementStyles() {
    if (document.querySelector('style[data-calculator-enhancements]')) {
        return;
    }

    const style = document.createElement('style');
    style.dataset.calculatorEnhancements = '';
    style.textContent = NUMBER_CONTROL_STYLES;
    document.head.append(style);
}

function getInputLabel(input) {
    const label = input.id
        ? [...document.querySelectorAll('label')].find((candidate) => candidate.htmlFor === input.id)
        : input.closest('label');
    const labelCopy = label?.cloneNode(true);
    labelCopy?.querySelectorAll('.tooltip-container, .tooltip-text').forEach((tooltip) => tooltip.remove());
    const text = labelCopy?.textContent?.replace(/\s+/g, ' ').trim();
    return text || 'value';
}

function updateNumberControlState(input = null) {
    const controls = input
        ? [input.closest('.number-control')]
        : [...document.querySelectorAll('.number-control')];

    controls.forEach((control) => {
        if (!control) {
            return;
        }

        const numberInput = control.querySelector('input[type="number"]');
        if (!numberInput) {
            return;
        }

        const value = numberInput.value === '' ? NaN : numberInput.valueAsNumber;
        const min = numberInput.min === '' ? -Infinity : Number(numberInput.min);
        const max = numberInput.max === '' ? Infinity : Number(numberInput.max);
        const stepButtons = control.querySelectorAll('.number-step');

        stepButtons.forEach((button) => {
            const direction = button.dataset.numberStep === 'up' ? 1 : -1;
            const atBoundary = Number.isFinite(value) && (
                (direction < 0 && value <= min) ||
                (direction > 0 && value >= max)
            );
            button.disabled = numberInput.disabled || atBoundary;
        });
    });
}

function initializeNumberControls() {
    ensureCalculatorEnhancementStyles();

    document.querySelectorAll('input[type="number"]').forEach((input) => {
        if (input.closest('.number-control')) {
            return;
        }

        const control = document.createElement('span');
        control.className = 'number-control';
        input.parentNode.insertBefore(control, input);
        control.append(input);

        const stepper = document.createElement('span');
        stepper.className = 'number-stepper';
        stepper.setAttribute('aria-label', `${getInputLabel(input)} controls`);

        const makeStepButton = (direction, action) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'number-step';
            button.dataset.numberStep = direction;
            button.setAttribute('aria-label', `${action} ${getInputLabel(input)}`);

            const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            icon.classList.add('number-step-icon');
            icon.setAttribute('viewBox', '0 0 8 14');
            icon.setAttribute('aria-hidden', 'true');
            icon.setAttribute('focusable', 'false');

            const iconShape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            iconShape.setAttribute('d', 'M1 9 4 5 7 9Z');
            icon.append(iconShape);
            button.append(icon);
            button.addEventListener('click', () => {
                if (input.disabled) {
                    return;
                }

                try {
                    if (input.step === 'any') {
                        const delta = Number(input.dataset.stepDelta);
                        const current = input.valueAsNumber;
                        if (!Number.isFinite(delta) || delta <= 0 || !Number.isFinite(current)) {
                            return;
                        }

                        const min = input.min === '' ? -Infinity : Number(input.min);
                        const max = input.max === '' ? Infinity : Number(input.max);
                        const signedDelta = direction === 'up' ? delta : -delta;
                        const stepped = Number((current + signedDelta).toPrecision(15));
                        input.value = Math.min(max, Math.max(min, stepped)).toString();
                    } else if (direction === 'up') {
                        input.stepUp();
                    } else {
                        input.stepDown();
                    }
                } catch {
                    return;
                }

                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
            });
            return button;
        };

        stepper.append(
            makeStepButton('up', 'Increase'),
            makeStepButton('down', 'Decrease')
        );
        control.prepend(stepper);

        input.addEventListener('input', () => updateNumberControlState(input));
        input.addEventListener('change', () => updateNumberControlState(input));
        updateNumberControlState(input);
    });
}

function wrapTrailingParentheticals() {
    const targets = document.querySelectorAll(
        'label, th, td, dd, legend, span, p.page-info, p.scope-note, p.info, p.lede, p.intro'
    );

    targets.forEach((target) => {
        if (
            target.classList.contains('parenthetical') ||
            target.closest('.tooltip-container, .tooltip-text, .number-control, button, script, style') ||
            target.querySelector('.parenthetical')
        ) {
            return;
        }

        const textNodes = [];
        const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        let visibleText = '';

        while (node) {
            const excluded = node.parentElement?.closest(
                '.tooltip-container, .tooltip-text, button, script, style'
            );
            if (!excluded) {
                const start = visibleText.length;
                visibleText += node.nodeValue;
                textNodes.push({ node, start, end: visibleText.length });
            }
            node = walker.nextNode();
        }

        const match = visibleText.match(/(\([^()\r\n]*\))\s*$/);
        if (!match) {
            return;
        }

        const startIndex = match.index;
        const endIndex = startIndex + match[1].length;
        const startPoint = textNodes.find(({ start, end }) => startIndex >= start && startIndex < end);
        const endPoint = textNodes.find(({ start, end }) => endIndex > start && endIndex <= end);
        if (!startPoint || !endPoint) {
            return;
        }

        const range = document.createRange();
        range.setStart(startPoint.node, startIndex - startPoint.start);
        range.setEnd(endPoint.node, endIndex - endPoint.start);

        const wrapper = document.createElement('span');
        wrapper.className = 'parenthetical';
        try {
            range.surroundContents(wrapper);
        } catch {
            // Leave unusual nested markup untouched rather than changing its structure.
        }
    });
}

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
    resultSurroundFactor: byId('resultSurroundGammaFactor'),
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
    ui.resultSurroundFactor,
    ui.resultBaseGamma,
    ui.resultGamma,
    ui.resultExtended,
    ui.resultLuminance
];
const resultMirrors = [...document.querySelectorAll('[data-result-mirror]')];
const stableResultsLayout = ui.results.hasAttribute('data-stable-layout');

function warningSummary(count) {
    return `${count} warning${count === 1 ? '' : 's'} — check highlighted field${count === 1 ? '' : 's'}`;
}

function addMessage(text, type = 'error') {
    const existingMessage = ui.messages.querySelector('.message');
    if (existingMessage) {
        const messages = JSON.parse(existingMessage.dataset.messages);
        messages.push(text);
        const combinedText = messages.join(' · ');
        existingMessage.dataset.messages = JSON.stringify(messages);
        existingMessage.textContent = type === 'warning'
            ? warningSummary(messages.length)
            : combinedText;
        existingMessage.title = combinedText;
        existingMessage.setAttribute('aria-label', combinedText);
        if (type === 'error') {
            existingMessage.className = 'message error';
            existingMessage.setAttribute('role', 'alert');
        }
        return;
    }

    const message = document.createElement('div');
    message.className = `message ${type}`;
    message.setAttribute('role', type === 'error' ? 'alert' : 'status');
    message.dataset.messages = JSON.stringify([text]);
    message.textContent = type === 'warning' ? warningSummary(1) : text;
    message.title = text;
    message.setAttribute('aria-label', text);
    ui.messages.append(message);
}

function resetOutput() {
    ui.messages.replaceChildren();
    numericInputs.forEach((input) => {
        input.classList.remove('input-error', 'input-warning');
        input.setAttribute('aria-invalid', 'false');
        const inputGroup = input.closest('.input-group');
        if (inputGroup) {
            inputGroup.classList.remove('has-error', 'has-warning');
            delete inputGroup.dataset.validationMessage;
        }
        if (input.dataset.warningMessage) {
            delete input.dataset.warningMessage;
            input.removeAttribute('title');
        }
    });
    resultCells.forEach((cell) => {
        cell.textContent = PLACEHOLDER;
    });
    resultMirrors.forEach((mirror) => {
        mirror.textContent = PLACEHOLDER;
    });

    ui.resultSignalLabel.textContent = 'Evaluated HLG Signal';
    ui.resultMainLabel.textContent = 'HDR Reference White Luminance (75% HLG)';
    wrapTrailingParentheticals();
    ui.extendedRangeRow.hidden = !stableResultsLayout;
    ui.results.hidden = !stableResultsLayout;
}

function failInput(input, message) {
    input.classList.add('input-error');
    input.setAttribute('aria-invalid', 'true');
    const inputGroup = input.closest('.input-group');
    if (inputGroup) {
        inputGroup.classList.add('has-error');
        inputGroup.dataset.validationMessage = message;
    }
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
    return Object.is(value, -0) ? '0' : value.toString();
}

function formatNumber(value, fixedDigits) {
    const normalized = Object.is(value, -0) ? 0 : value;
    const magnitude = Math.abs(normalized);
    if (normalized !== 0 && (magnitude < 10 ** -fixedDigits || magnitude >= 1e9)) {
        return Number(normalized.toPrecision(6)).toString();
    }
    return normalized.toFixed(fixedDigits);
}

function syncEnvironmentMode() {
    const useLux = ui.envLux.checked;
    ui.luxInputs.hidden = !useLux;
    ui.reflectivityGroup.hidden = !useLux;
    ui.nitsInput.hidden = useLux;
    updateNumberControlState();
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
            : { surroundNits, description: `${formatNumber(surroundNits, 3)} cd/m²` };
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

    const surroundNits = calculateSurroundLuminance(roomLux, reflectivity);
    return {
        surroundNits,
        roomLux,
        reflectivity,
        description: `${formatNumber(surroundNits, 3)} cd/m²`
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
        {
            min: 100 * HLG_TOTAL_RANGE_MIN_SIGNAL,
            max: 100 * HLG_EXTENDED_RANGE_SIGNAL
        }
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
    const isReferenceWhite = inputs.signalPercent === 75;

    ui.resultSignalLabel.textContent = isReferenceWhite
        ? 'Nominal HDR Reference White Signal'
        : 'Evaluated HLG Signal';
    ui.resultMainLabel.textContent = isReferenceWhite
        ? 'HDR Reference White Luminance (75% HLG)'
        : `Rendered Luminance at ${signalLabel}% HLG`;
    ui.resultSignal.textContent = `${signalLabel}%`;
    ui.resultSurround.textContent = inputs.description;
    ui.resultBeta.textContent = formatNumber(output.beta, 6);
    ui.resultBaseGamma.textContent = formatNumber(output.gamma.baseGamma, 4);
    ui.resultSurroundFactor.textContent = `×${formatNumber(output.gamma.surroundFactor, 6)}`;
    ui.resultGamma.textContent = formatNumber(output.gamma.effectiveGamma, 4);
    ui.resultLuminance.textContent = `${formatNumber(output.luminance, 2)} cd/m²`;
    resultMirrors.forEach((mirror) => {
        mirror.textContent = formatNumber(output.luminance, 2);
    });
    wrapTrailingParentheticals();

    if (output.extendedLuminance !== null) {
        ui.resultExtended.textContent = `${formatNumber(output.extendedLuminance, 2)} cd/m²`;
        ui.extendedRangeRow.hidden = false;
    }

    ui.results.hidden = false;
    renderWarnings(inputs, isReferenceWhite);
}

function warn(input, message) {
    input.classList.add('input-warning');
    input.dataset.warningMessage = message;
    input.title = message;
    const inputGroup = input.closest('.input-group');
    if (inputGroup) {
        inputGroup.classList.add('has-warning');
        inputGroup.dataset.validationMessage = message;
    }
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
    if (inputs.signalPercent < 0) {
        warn(ui.signalLevel, 'The selected signal is sub-black headroom retained for PLUGE evaluation.');
    } else if (inputs.signalPercent > 100) {
        warn(ui.signalLevel, 'The selected signal is super-white headroom above the nominal 100% HLG range.');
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
        const message = error instanceof Error ? error.message : String(error);
        if (message.startsWith('Black level') || message.startsWith('Black-level lift')) {
            failInput(ui.blackNits, message);
        } else {
            addMessage(message);
        }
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

function initializeTooltipDismissal() {
    document.addEventListener('pointerdown', (event) => {
        const activeTooltip = document.activeElement?.closest('.tooltip-container');
        if (!activeTooltip || event.target.closest('.tooltip-container')) {
            return;
        }

        document.activeElement.blur();
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && document.activeElement?.closest('.tooltip-container')) {
            document.activeElement.blur();
        }
    });
}

function initialize() {
    initializeNumberControls();
    initializeTooltipDismissal();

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

    syncEnvironmentMode();
    update();
}

initialize();
