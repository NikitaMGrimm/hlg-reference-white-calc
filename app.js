const {
    HLG_EXTENDED_RANGE_SIGNAL,
    calculateBlackLevelLift,
    calculateSignalLuminance,
    calculateSurroundLuminance,
    calculateSystemGamma
} = globalThis.HLGMath;

const QD_OLED_BLACK_RAISE_PER_LUX = 0.002;
const MIN_EXPERIMENTAL_BLACK_NITS = 0.0001;
const RESULT_PLACEHOLDER = '—';

const envLuxRadio = document.getElementById('envLux');
const envNitsRadio = document.getElementById('envNits');
const luxInputsDiv = document.getElementById('luxInputs');
const luxReflectivityInputDiv = document.getElementById('luxReflectivityInput');
const nitsInputDiv = document.getElementById('nitsInput');
const resultsSection = document.getElementById('resultsSection');
const messageArea = document.getElementById('messageArea');
const roomLuxInput = document.getElementById('roomLux');
const reflectivityInput = document.getElementById('reflectivity');
const ambientNitsInput = document.getElementById('ambientNits');
const peakNitsInput = document.getElementById('peakNits');
const hlgSignalLevelInput = document.getElementById('hlgSignalLevel');
const blackLevelNitsInput = document.getElementById('blackLevelNits');
const approximateQDOLEDBlackCheckbox = document.getElementById('approximateQDOLEDBlack');
const forceExtendedGammaCheckbox = document.getElementById('forceExtendedGamma');
const extendedGammaComparisonImage = document.getElementById('extendedGammaComparisonImage');
const showExtendedRangeLuminanceCheckbox = document.getElementById('showExtendedRangeLuminance');
const luminanceAt109Row = document.getElementById('luminanceAt109Row');
const resultSignalLabel = document.getElementById('resultSignalLabel');
const resultMainLabel = document.getElementById('resultMainLabel');
const resultHLGSignalUsedTd = document.getElementById('resultHLGSignalUsed');
const resultSurroundLuminanceTd = document.getElementById('resultSurroundLuminance');
const resultBlackLiftValue = document.getElementById('resultBlackLiftValue');
const resultGammaOffsetTd = document.getElementById('resultGammaOffset');
const resultDisplayBaseGammaTd = document.getElementById('resultDisplayBaseGamma');
const resultEffectiveGammaTd = document.getElementById('resultEffectiveGamma');
const resultLuminanceAt109Td = document.getElementById('resultLuminanceAt109');
const resultSignalLuminanceTd = document.getElementById('resultSignalLuminance');

const numericInputs = [
    roomLuxInput,
    reflectivityInput,
    ambientNitsInput,
    peakNitsInput,
    hlgSignalLevelInput,
    blackLevelNitsInput
];

let previousManualBlackLevelNits = blackLevelNitsInput.value;

function addMessage(text, type = 'error') {
    const messageDiv = document.createElement('div');
    messageDiv.classList.add('message', type);
    messageDiv.setAttribute('role', type === 'error' ? 'alert' : 'status');
    messageDiv.textContent = text;
    messageArea.appendChild(messageDiv);
}

function clearMessagesAndHighlights() {
    messageArea.replaceChildren();
    numericInputs.forEach((input) => {
        input.classList.remove('input-error', 'input-warning');
        input.setAttribute('aria-invalid', 'false');
    });
}

function clearResults() {
    [
        resultHLGSignalUsedTd,
        resultSurroundLuminanceTd,
        resultBlackLiftValue,
        resultGammaOffsetTd,
        resultDisplayBaseGammaTd,
        resultEffectiveGammaTd,
        resultLuminanceAt109Td,
        resultSignalLuminanceTd
    ].forEach((element) => {
        element.textContent = RESULT_PLACEHOLDER;
    });

    resultSignalLabel.textContent = 'Evaluated HLG Signal';
    resultMainLabel.textContent = 'HDR Reference White Luminance (75% HLG)';
    luminanceAt109Row.classList.add('hidden');
    resultsSection.classList.add('hidden');
}

function reportInputError(input, message) {
    input.classList.add('input-error');
    input.setAttribute('aria-invalid', 'true');
    addMessage(message);
}

function readFiniteNumber(input, label, options = {}) {
    const rawValue = input.value.trim();
    const value = Number(rawValue);

    if (rawValue === '' || !Number.isFinite(value)) {
        reportInputError(input, `${label} must be a finite number.`);
        return null;
    }

    if (options.greaterThan !== undefined && value <= options.greaterThan) {
        reportInputError(
            input,
            `${label} must be greater than ${options.greaterThan}.`
        );
        return null;
    }

    if (options.minimum !== undefined && value < options.minimum) {
        reportInputError(
            input,
            `${label} must be at least ${options.minimum}.`
        );
        return null;
    }

    if (options.maximum !== undefined && value > options.maximum) {
        reportInputError(
            input,
            `${label} must not exceed ${options.maximum}.`
        );
        return null;
    }

    return value;
}

function formatSignalPercent(value) {
    return Number(value.toFixed(3)).toString();
}

function setEnvironmentInputVisibility() {
    const useLuxInputs = envLuxRadio.checked;

    luxInputsDiv.classList.toggle('hidden', !useLuxInputs);
    luxReflectivityInputDiv.classList.toggle('hidden', !useLuxInputs);
    nitsInputDiv.classList.toggle('hidden', useLuxInputs);
    approximateQDOLEDBlackCheckbox.disabled = !useLuxInputs;

    if (!useLuxInputs && approximateQDOLEDBlackCheckbox.checked) {
        approximateQDOLEDBlackCheckbox.checked = false;
        blackLevelNitsInput.value = previousManualBlackLevelNits;
    }

    blackLevelNitsInput.disabled = approximateQDOLEDBlackCheckbox.checked;
}

function updateExperimentalBlackLevel(roomLux) {
    if (!approximateQDOLEDBlackCheckbox.checked) {
        return;
    }

    const estimatedBlack = Math.max(
        MIN_EXPERIMENTAL_BLACK_NITS,
        roomLux * QD_OLED_BLACK_RAISE_PER_LUX
    );
    blackLevelNitsInput.value = estimatedBlack.toFixed(7);
}

function calculateAndRenderResults() {
    clearMessagesAndHighlights();
    clearResults();

    const peakNits = readFiniteNumber(
        peakNitsInput,
        'Nominal peak luminance',
        { greaterThan: 0 }
    );
    const hlgSignalPercent = readFiniteNumber(
        hlgSignalLevelInput,
        'HLG signal level',
        { minimum: 0, maximum: 100 }
    );

    let surroundNits = null;
    let surroundDescription = '';
    let roomLux = null;
    let reflectivity = null;

    if (envLuxRadio.checked) {
        roomLux = readFiniteNumber(
            roomLuxInput,
            'Room illuminance',
            { greaterThan: 0 }
        );
        reflectivity = readFiniteNumber(
            reflectivityInput,
            'Surround reflectivity',
            { greaterThan: 0, maximum: 1 }
        );

        if (roomLux !== null && reflectivity !== null) {
            surroundNits = calculateSurroundLuminance(roomLux, reflectivity);
            surroundDescription = `${surroundNits.toFixed(3)} cd/m²`;
            updateExperimentalBlackLevel(roomLux);
        }
    } else {
        surroundNits = readFiniteNumber(
            ambientNitsInput,
            'Ambient surround luminance',
            { greaterThan: 0 }
        );
        if (surroundNits !== null) {
            surroundDescription = `${surroundNits.toFixed(3)} cd/m² (direct input)`;
        }
    }

    const blackNits = readFiniteNumber(
        blackLevelNitsInput,
        'Black level luminance',
        { minimum: 0 }
    );

    if (
        peakNits === null
        || hlgSignalPercent === null
        || surroundNits === null
        || blackNits === null
    ) {
        return;
    }

    if (blackNits >= peakNits) {
        reportInputError(
            blackLevelNitsInput,
            'Black level luminance must be lower than nominal peak luminance.'
        );
        return;
    }

    const forceExtended = forceExtendedGammaCheckbox.checked;
    let gamma;
    let beta;

    try {
        gamma = calculateSystemGamma(peakNits, surroundNits, forceExtended);
        beta = calculateBlackLevelLift(
            blackNits,
            peakNits,
            gamma.effectiveGamma
        );
    } catch (error) {
        reportInputError(blackLevelNitsInput, error.message);
        return;
    }

    const signal = hlgSignalPercent / 100.0;
    const signalLuminance = calculateSignalLuminance(
        signal,
        peakNits,
        gamma.effectiveGamma,
        beta
    );

    const signalPercentLabel = formatSignalPercent(hlgSignalPercent);
    const isReferenceWhiteSignal = Math.abs(hlgSignalPercent - 75.0) < 1e-9;

    resultSignalLabel.textContent = isReferenceWhiteSignal
        ? 'Nominal HDR Reference White Signal'
        : 'Evaluated HLG Signal';
    resultMainLabel.textContent = isReferenceWhiteSignal
        ? 'HDR Reference White Luminance (75% HLG)'
        : `Rendered Luminance at ${signalPercentLabel}% HLG`;
    resultHLGSignalUsedTd.textContent = `${signalPercentLabel}%`;
    resultSurroundLuminanceTd.textContent = surroundDescription;
    resultBlackLiftValue.textContent = beta.toFixed(6);
    resultDisplayBaseGammaTd.textContent = gamma.baseGamma.toFixed(4);
    resultGammaOffsetTd.textContent = (
        gamma.effectiveGamma - gamma.baseGamma
    ).toFixed(4);
    resultEffectiveGammaTd.textContent = gamma.effectiveGamma.toFixed(4);
    resultSignalLuminanceTd.textContent = `${signalLuminance.toFixed(2)} cd/m²`;

    if (showExtendedRangeLuminanceCheckbox.checked) {
        const luminance109 = calculateSignalLuminance(
            HLG_EXTENDED_RANGE_SIGNAL,
            peakNits,
            gamma.effectiveGamma,
            beta
        );
        resultLuminanceAt109Td.textContent = `${luminance109.toFixed(2)} cd/m²`;
        luminanceAt109Row.classList.remove('hidden');
    }

    resultsSection.classList.remove('hidden');

    if (peakNits < 400 && !forceExtended) {
        addMessage(
            'Peak luminance is below 400 cd/m², so the BT.2100 extended-range gamma formula is being used.',
            'warning'
        );
        peakNitsInput.classList.add('input-warning');
    } else if (peakNits > 2000 && !forceExtended) {
        addMessage(
            'Peak luminance is above 2000 cd/m², so the BT.2100 extended-range gamma formula is being used.',
            'warning'
        );
        peakNitsInput.classList.add('input-warning');
    }

    if (!isReferenceWhiteSignal) {
        addMessage(
            '75% HLG is the nominal BT.2408 HDR Reference White signal; the custom signal level is being evaluated instead.',
            'warning'
        );
        hlgSignalLevelInput.classList.add('input-warning');
    }

    if (approximateQDOLEDBlackCheckbox.checked) {
        addMessage(
            'The QD-OLED ambient-black estimate is experimental and is not part of the ITU/EBU HLG model.',
            'warning'
        );
        blackLevelNitsInput.classList.add('input-warning');
    }

    if (envLuxRadio.checked && roomLux < 2.0) {
        addMessage(
            'Very low room illuminance makes the surround adaptation result sensitive to measurement error.',
            'warning'
        );
        roomLuxInput.classList.add('input-warning');
    }

    if (envLuxRadio.checked && reflectivity < 0.01) {
        addMessage(
            'Very low surround reflectivity makes the luminance estimate sensitive to measurement error.',
            'warning'
        );
        reflectivityInput.classList.add('input-warning');
    }
}

function openTab(button) {
    const targetId = button.dataset.tabTarget;

    document.querySelectorAll('.tab-content').forEach((content) => {
        const isActive = content.id === targetId;
        content.classList.toggle('hidden', !isActive);
        content.setAttribute('aria-hidden', String(!isActive));
    });
    document.querySelectorAll('.tab-button').forEach((tabButton) => {
        const isActive = tabButton === button;
        tabButton.classList.toggle('active', isActive);
        tabButton.setAttribute('aria-selected', String(isActive));
        tabButton.tabIndex = isActive ? 0 : -1;
    });
}

function handleTabKeydown(event) {
    const tabs = [...document.querySelectorAll('.tab-button')];
    const currentIndex = tabs.indexOf(event.currentTarget);
    let nextIndex = null;

    if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
        nextIndex = 0;
    } else if (event.key === 'End') {
        nextIndex = tabs.length - 1;
    }

    if (nextIndex === null) {
        return;
    }

    event.preventDefault();
    tabs[nextIndex].focus();
    openTab(tabs[nextIndex]);
}

function initializeTooltips() {
    document.querySelectorAll('.tooltip-container').forEach((container, index) => {
        const tooltipText = container.querySelector('.tooltip-text');
        if (!tooltipText) {
            return;
        }

        const tooltipId = `field-help-${index + 1}`;
        let clickTimerId = null;
        let isClickActive = false;
        let isMouseOver = false;

        container.tabIndex = 0;
        container.setAttribute('role', 'button');
        container.setAttribute('aria-label', 'Show field help');
        container.setAttribute('aria-controls', tooltipId);
        container.setAttribute('aria-expanded', 'false');
        tooltipText.id = tooltipId;
        tooltipText.setAttribute('role', 'tooltip');
        tooltipText.setAttribute('aria-hidden', 'true');

        const showTooltip = () => {
            tooltipText.classList.add('show');
            tooltipText.setAttribute('aria-hidden', 'false');
            container.setAttribute('aria-expanded', 'true');
        };

        const hideTooltip = () => {
            tooltipText.classList.remove('show');
            tooltipText.setAttribute('aria-hidden', 'true');
            container.setAttribute('aria-expanded', 'false');
        };

        const showTemporarily = () => {
            clearTimeout(clickTimerId);
            isClickActive = true;
            showTooltip();

            clickTimerId = setTimeout(() => {
                isClickActive = false;
                if (!isMouseOver && document.activeElement !== container) {
                    hideTooltip();
                }
                clickTimerId = null;
            }, 2000);
        };

        container.addEventListener('mouseenter', () => {
            isMouseOver = true;
            showTooltip();
        });

        container.addEventListener('mouseleave', () => {
            isMouseOver = false;
            if (!isClickActive && document.activeElement !== container) {
                hideTooltip();
            }
        });

        container.addEventListener('focus', showTooltip);
        container.addEventListener('blur', () => {
            isClickActive = false;
            clearTimeout(clickTimerId);
            hideTooltip();
        });

        container.addEventListener('click', (event) => {
            event.stopPropagation();
            showTemporarily();
        });

        container.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                showTemporarily();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                isClickActive = false;
                clearTimeout(clickTimerId);
                hideTooltip();
                container.blur();
            }
        });
    });
}

function initialize() {
    document.querySelectorAll('.tab-button').forEach((button) => {
        button.addEventListener('click', () => openTab(button));
        button.addEventListener('keydown', handleTabKeydown);
    });

    envLuxRadio.addEventListener('change', () => {
        setEnvironmentInputVisibility();
        calculateAndRenderResults();
    });
    envNitsRadio.addEventListener('change', () => {
        setEnvironmentInputVisibility();
        calculateAndRenderResults();
    });

    numericInputs.forEach((input) => {
        input.addEventListener('input', calculateAndRenderResults);
    });

    forceExtendedGammaCheckbox.addEventListener('change', () => {
        extendedGammaComparisonImage.style.display = forceExtendedGammaCheckbox.checked
            ? 'block'
            : 'none';
        calculateAndRenderResults();
    });
    showExtendedRangeLuminanceCheckbox.addEventListener(
        'change',
        calculateAndRenderResults
    );
    approximateQDOLEDBlackCheckbox.addEventListener('change', () => {
        if (approximateQDOLEDBlackCheckbox.checked) {
            previousManualBlackLevelNits = blackLevelNitsInput.value;
        } else {
            blackLevelNitsInput.value = previousManualBlackLevelNits;
        }
        setEnvironmentInputVisibility();
        calculateAndRenderResults();
    });

    previousManualBlackLevelNits = blackLevelNitsInput.value;
    setEnvironmentInputVisibility();
    initializeTooltips();
    calculateAndRenderResults();
}

document.addEventListener('DOMContentLoaded', initialize);
