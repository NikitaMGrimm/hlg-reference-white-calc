const {
    HLG_EXTENDED_RANGE_SIGNAL,
    applyBlackLevelLift,
    calculateBaseSystemGamma,
    calculateBlackLevelLift,
    calculateSurroundGammaFactor,
    inverseHlgOetf
} = globalThis.HLGMath;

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

const blackLevelInputGroupDiv = document.getElementById('blackLevelInputGroup');
const blackLevelNitsInput = document.getElementById('blackLevelNits');
const approximateQDOLEDBlackCheckbox = document.getElementById('approximateQDOLEDBlack');
const blackLevelLiftResultRow = document.getElementById('blackLevelLiftResultRow');
const resultBlackLiftValue = document.getElementById('resultBlackLiftValue');
const forceExtendedGammaCheckbox = document.getElementById('forceExtendedGamma');
const extendedGammaComparisonImage = document.getElementById('extendedGammaComparisonImage');
const showExtendedRangeLuminanceCheckbox = document.getElementById('showExtendedRangeLuminance');
const luminanceAt109Row = document.getElementById('luminanceAt109Row');
const resultLuminanceAt109Td = document.getElementById('resultLuminanceAt109');

const resultHLGSignalUsedTd = document.getElementById('resultHLGSignalUsed');
const resultLAmbTd = document.getElementById('resultLAmb');
const resultGammaOffsetTd = document.getElementById('resultGammaOffset');
const resultDisplayBaseGammaTd = document.getElementById('resultDisplayBaseGamma');
const resultEffectiveGammaTd = document.getElementById('resultEffectiveGamma');
const resultPaperWhiteTd = document.getElementById('resultPaperWhite');

let previousManualBlackLevelNits = blackLevelNitsInput.value;

const allInputs = [
    roomLuxInput, reflectivityInput, ambientNitsInput,
    peakNitsInput, hlgSignalLevelInput, blackLevelNitsInput,
    forceExtendedGammaCheckbox, showExtendedRangeLuminanceCheckbox,
    approximateQDOLEDBlackCheckbox
];

function openTab(evt, tabName) {
    let i, tabcontent, tablinks;
    tabcontent = document.getElementsByClassName("tab-content");
    for (i = 0; i < tabcontent.length; i++) {
        tabcontent[i].classList.add("hidden");
    }
    tablinks = document.getElementsByClassName("tab-button");
    for (i = 0; i < tablinks.length; i++) {
        tablinks[i].classList.remove("active");
    }
    document.getElementById(tabName).classList.remove("hidden");
    evt.currentTarget.classList.add("active");
    calculatePaperWhite();
}

function toggleEnvInputType() {
     if (envLuxRadio.checked) {
        luxInputsDiv.classList.remove('hidden');
        luxReflectivityInputDiv.classList.remove('hidden');
        nitsInputDiv.classList.add('hidden');
        approximateQDOLEDBlackCheckbox.disabled = false;
    } else {
        nitsInputDiv.classList.remove('hidden');
        luxInputsDiv.classList.add('hidden');
        luxReflectivityInputDiv.classList.add('hidden');
        approximateQDOLEDBlackCheckbox.disabled = true;
        if (approximateQDOLEDBlackCheckbox.checked) {
            approximateQDOLEDBlackCheckbox.checked = false;
            blackLevelNitsInput.disabled = false;
            blackLevelNitsInput.value = previousManualBlackLevelNits;
        }
    }
    calculatePaperWhite();
}
envLuxRadio.addEventListener('change', toggleEnvInputType);
envNitsRadio.addEventListener('change', toggleEnvInputType);

if (forceExtendedGammaCheckbox && extendedGammaComparisonImage) {
    forceExtendedGammaCheckbox.addEventListener('change', function() {
        extendedGammaComparisonImage.style.display = this.checked ? 'block' : 'none';
    });
}
if (showExtendedRangeLuminanceCheckbox && luminanceAt109Row) {
    showExtendedRangeLuminanceCheckbox.addEventListener('change', function() {
        luminanceAt109Row.classList.toggle('hidden', !this.checked);
        calculatePaperWhite();
    });
}

if (approximateQDOLEDBlackCheckbox) {
    approximateQDOLEDBlackCheckbox.addEventListener('change', function() {
        if (this.checked) {
            if (!blackLevelNitsInput.disabled) {
                previousManualBlackLevelNits = blackLevelNitsInput.value;
            }
        } else {
            blackLevelNitsInput.disabled = false;
            blackLevelNitsInput.value = previousManualBlackLevelNits;
        }
        calculatePaperWhite();
    });
}


function addMessage(text, type = 'error') {
    const messageDiv = document.createElement('div');
    messageDiv.classList.add('message', type);
    messageDiv.textContent = text;
    messageArea.appendChild(messageDiv);
}

function clearMessagesAndHighlights() {
    messageArea.innerHTML = '';
    allInputs.forEach(input => {
        if (input) {
            input.classList.remove('input-error', 'input-warning');
        }
    });
}

function calculatePaperWhite() {
    clearMessagesAndHighlights();
    resultsSection.classList.add('hidden');

    if (!approximateQDOLEDBlackCheckbox.disabled && approximateQDOLEDBlackCheckbox.checked) {
        blackLevelNitsInput.disabled = true;
        const roomLuxForQDLb = parseFloat(roomLuxInput.value);
        if (!isNaN(roomLuxForQDLb) && roomLuxForQDLb >= 0) {
            const qdOledBlack = roomLuxForQDLb * (2.2 - 0.2) / 1000.0;
            blackLevelNitsInput.value = Math.max(0.0001, qdOledBlack).toFixed(7);
        } else {
            blackLevelNitsInput.value = "";
        }
    } else if (!approximateQDOLEDBlackCheckbox.disabled && !approximateQDOLEDBlackCheckbox.checked) {
         blackLevelNitsInput.disabled = false;
    }


    let lAmbNits;
    const peakNits = parseFloat(peakNitsInput.value);
    const hlgSignalPercent = parseFloat(hlgSignalLevelInput.value);
    let isValid = true;

    if (isNaN(peakNits) || peakNits <= 0) {
        addMessage("Display Peak Luminance must be a positive number.");
        peakNitsInput.classList.add('input-error');
        isValid = false;
    }
    if (isNaN(hlgSignalPercent) || hlgSignalPercent < 1 || hlgSignalPercent > 100) {
        addMessage("HLG Signal Level for Paper White must be between 1 and 100.");
        hlgSignalLevelInput.classList.add('input-error');
        isValid = false;
    }

    const hlgSignalEPrimePaperWhite = hlgSignalPercent / 100.0;

    if (envLuxRadio.checked) {
        const roomLux = parseFloat(roomLuxInput.value);
        const reflectivity = parseFloat(reflectivityInput.value);
        if (isNaN(roomLux) || roomLux < 0) {
            addMessage("Room Lux must be a non-negative number.");
            roomLuxInput.classList.add('input-error');
            isValid = false;
        }
        if (isNaN(reflectivity) || reflectivity < 0 || reflectivity > 1.0) {
            addMessage("Reflectivity must be between 0.0 and 1.0.");
            reflectivityInput.classList.add('input-error');
            isValid = false;
        }
        if (isValid) {
            lAmbNits = (roomLux === 0 && reflectivity === 0) ? 0.00001 : (roomLux * reflectivity) / Math.PI;
            if (lAmbNits <=0) lAmbNits = 0.00001;
            resultLAmbTd.textContent = `${lAmbNits.toFixed(3)} cd/m²`;

            if (reflectivity < 0.01 && reflectivity >= 0) {
                addMessage("Warning: Surround Reflectivity is very low (< 0.01), potentially affecting calculations.", "warning");
                reflectivityInput.classList.add('input-warning');
            }
            if (roomLux < 2 && roomLux >= 0) {
                addMessage("Warning: Room Illuminance is very low (< 2 Lux), potentially affecting calculations.", "warning");
                roomLuxInput.classList.add('input-warning');
            }
        }
    } else {
        lAmbNits = parseFloat(ambientNitsInput.value);
        if (isNaN(lAmbNits) || lAmbNits <= 0) {
             addMessage("Ambient Nits must be a positive number.");
             ambientNitsInput.classList.add('input-error');
             isValid = false;
        }
        if (isValid) {
            resultLAmbTd.textContent = `${lAmbNits.toFixed(2)} cd/m² (Directly Entered)`;
            if (lAmbNits < 0.2 && lAmbNits > 0) {
                 addMessage("Warning: Ambient Surround Luminance is very low (< 0.2 nits), potentially affecting calculations.", "warning");
                 ambientNitsInput.classList.add('input-warning');
            }
        }
    }
    if (isValid && lAmbNits <= 0) lAmbNits = 0.00001;

    if (!isValid) {
        resultPaperWhiteTd.textContent = "Error";
        if (resultsSection.classList.contains('hidden')) resultsSection.classList.remove('hidden');
        resultDisplayBaseGammaTd.textContent = "---";
        resultGammaOffsetTd.textContent = "---";
        resultEffectiveGammaTd.textContent = "---";
        resultBlackLiftValue.textContent = "---";
        resultLuminanceAt109Td.textContent = "---";
        return;
    }

    let gammaDisplayBase;
    const forceExtended = forceExtendedGammaCheckbox.checked;

    gammaDisplayBase = calculateBaseSystemGamma(peakNits, forceExtended);

    const muFactor = calculateSurroundGammaFactor(lAmbNits);
    const gammaEffective = gammaDisplayBase * muFactor;

    let beta = 0;
    const lBNits = parseFloat(blackLevelNitsInput.value);

    if (isNaN(lBNits) || lBNits < 0) {
        addMessage("Black Level Luminance (L_B) must be a non-negative number.");
        blackLevelNitsInput.classList.add('input-error');
        isValid = false;
    } else if (lBNits > peakNits) {
         addMessage("Black Level Luminance (L_B) cannot be greater than Display Peak Luminance.");
         blackLevelNitsInput.classList.add('input-error');
         isValid = false;
    } else {
        if (lBNits > 0 && peakNits > 0 && gammaEffective !== 0 && isFinite(gammaEffective)) {
            beta = calculateBlackLevelLift(lBNits, peakNits, gammaEffective);
            if (isNaN(beta) || !isFinite(beta)) beta = 0;
        } else {
            beta = 0;
        }
         if (lBNits >= 0.3 && peakNits > 0) {
            addMessage("Warning: Black Level Luminance (L_B) is quite high (>= 0.3 cd/m²). This will significantly lift blacks.", "warning");
            blackLevelNitsInput.classList.add('input-warning');
        }
    }
    resultBlackLiftValue.textContent = beta.toFixed(6);

    if (!isValid) {
        resultPaperWhiteTd.textContent = "Error";
        resultDisplayBaseGammaTd.textContent = gammaDisplayBase.toFixed(4);
        resultGammaOffsetTd.textContent = (gammaEffective - gammaDisplayBase).toFixed(4);
        resultEffectiveGammaTd.textContent = gammaEffective.toFixed(4);
        resultLuminanceAt109Td.textContent = "Error";
        resultsSection.classList.remove('hidden');
        return;
    }

    const ePrimeForPaperWhite = applyBlackLevelLift(
        hlgSignalEPrimePaperWhite,
        beta
    );
    const EsPaperWhite = inverseHlgOetf(ePrimeForPaperWhite);
    const paperWhiteLum = peakNits * Math.pow(EsPaperWhite, gammaEffective);

    resultHLGSignalUsedTd.textContent = `${hlgSignalPercent.toFixed(0)} %`;
    const surroundOffsetComponentDisplay = gammaEffective - gammaDisplayBase;
    resultGammaOffsetTd.textContent = surroundOffsetComponentDisplay.toFixed(4);
    resultDisplayBaseGammaTd.textContent = gammaDisplayBase.toFixed(4);
    resultEffectiveGammaTd.textContent = gammaEffective.toFixed(4);
    resultPaperWhiteTd.textContent = `${paperWhiteLum.toFixed(2)} cd/m²`;

    if (showExtendedRangeLuminanceCheckbox.checked) {
        const ePrimeFor109 = applyBlackLevelLift(
            HLG_EXTENDED_RANGE_SIGNAL,
            beta
        );
        const Es109 = inverseHlgOetf(ePrimeFor109);
        const luminance109 = peakNits * Math.pow(Es109, gammaEffective);
        resultLuminanceAt109Td.textContent = `${luminance109.toFixed(2)} cd/m²`;
        luminanceAt109Row.classList.remove('hidden');
    } else {
        luminanceAt109Row.classList.add('hidden');
    }

    resultsSection.classList.remove('hidden');

    if (peakNits < 400 && !forceExtended) {
        addMessage("Warning: Display Peak Luminance is below 400 cd/m². The ITU-R BT.2100-3 Note 5f uses the 'extended' gamma formula for this range. Results are using this extended formula.", "warning");
         if(!peakNitsInput.classList.contains('input-warning')) peakNitsInput.classList.add('input-warning');
    } else if (peakNits > 2000 && !forceExtended) {
         addMessage("Warning: Display Peak Luminance is above 2000 cd/m². The ITU-R BT.2100-3 Note 5f uses the 'extended' gamma formula for this range. Results are using this extended formula.", "warning");
         if(!peakNitsInput.classList.contains('input-warning')) peakNitsInput.classList.add('input-warning');
    }

    if (paperWhiteLum < 80 && isValid) {
        addMessage(`Warning: Calculated Paper White (${paperWhiteLum.toFixed(1)} cd/m²) is below the typical sRGB diffuse white of ~80 cd/m². Consider if HDR viewing is optimal.`, "warning");
        if(!peakNitsInput.classList.contains('input-warning') && !peakNitsInput.classList.contains('input-error')) peakNitsInput.classList.add('input-warning');
    }
    if (hlgSignalPercent !== 75) {
        addMessage("Warning: HLG Paper White Signal Level is not 75%. The ITU-R BT.2408-7 recommendation is 75% for diffuse white in HLG.", "warning");
        hlgSignalLevelInput.classList.add('input-warning');
    }
}

allInputs.forEach(input => {
    if (input) {
        input.addEventListener('input', calculatePaperWhite);
        input.addEventListener('change', calculatePaperWhite);
    }
});

document.addEventListener('DOMContentLoaded', () => {
    previousManualBlackLevelNits = blackLevelNitsInput.value;
    const activeTabButton = document.querySelector('.tab-button.active');
    if (activeTabButton) {
        activeTabButton.click();
    }
    toggleEnvInputType();
    if (forceExtendedGammaCheckbox && extendedGammaComparisonImage) {
         extendedGammaComparisonImage.style.display = forceExtendedGammaCheckbox.checked ? 'block' : 'none';
    }
    if (showExtendedRangeLuminanceCheckbox && luminanceAt109Row) {
        luminanceAt109Row.classList.toggle('hidden', !showExtendedRangeLuminanceCheckbox.checked);
    }

    blackLevelLiftResultRow.classList.remove('hidden');

    const tooltipContainers = document.querySelectorAll('.tooltip-container');
    tooltipContainers.forEach(container => {
        const tooltipText = container.querySelector('.tooltip-text');
        if (!tooltipText) return;

        let clickTimerId = null;
        let isClickActive = false;
        let isMouseOver = false;

        container.addEventListener('mouseenter', () => {
            isMouseOver = true;
            tooltipText.classList.add('show');
        });

        container.addEventListener('mouseleave', () => {
            isMouseOver = false;
            if (!isClickActive) {
                tooltipText.classList.remove('show');
            }
        });

        container.addEventListener('click', (event) => {
            event.stopPropagation();

            clearTimeout(clickTimerId);

            isClickActive = true; 
            tooltipText.classList.add('show'); 

            clickTimerId = setTimeout(() => {
                isClickActive = false; 
                if (!isMouseOver) { 
                    tooltipText.classList.remove('show'); 
                }
                clickTimerId = null;
            }, 2000);
        });
    });

    calculatePaperWhite();
});
