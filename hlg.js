export const HLG_A = 0.17883277;
export const HLG_B = 1 - 4 * HLG_A;
export const HLG_C = 0.5 - HLG_A * Math.log(4 * HLG_A);
export const HLG_TOTAL_RANGE_MIN_SIGNAL = (4 - 64) / (940 - 64);
export const HLG_EXTENDED_RANGE_SIGNAL = (1019 - 64) / (940 - 64);

const REFERENCE_PEAK_NITS = 1000;
const REFERENCE_SURROUND_NITS = 5;
const REFERENCE_SYSTEM_GAMMA = 1.2;
const PEAK_GAMMA_FACTOR = 1.111;
const SURROUND_GAMMA_FACTOR = 0.98;
const LOG_12 = Math.log(12);
const LOG_3 = Math.log(3);
const LOG_HALF = Math.log(0.5);
const MIN_NORMAL = 2 ** -1022;
const MAX_BLACK_BOUNDARY_LOG_TOLERANCE = 1e-12;
const BLACK_BOUNDARY_ERROR_FACTOR = 8;

function assertFinite(name, value) {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

function assertPositive(name, value) {
    assertFinite(name, value);
    if (value <= 0) {
        throw new RangeError(`${name} must be greater than zero.`);
    }
}

export function inverseHlgOetf(signal) {
    assertFinite('HLG signal', signal);
    if (signal < 0) {
        throw new RangeError('HLG signal must be non-negative.');
    }

    if (signal <= 0.5) {
        return signal ** 2 / 3;
    }

    return Math.exp((signal - HLG_C) / HLG_A - LOG_12) + HLG_B / 12;
}

export function calculateSurroundLuminance(roomLux, reflectivity) {
    assertFinite('Room illuminance', roomLux);
    assertFinite('Surround reflectivity', reflectivity);

    if (roomLux < 0) {
        throw new RangeError('Room illuminance must be non-negative.');
    }
    if (reflectivity < 0 || reflectivity > 1) {
        throw new RangeError('Surround reflectivity must be between 0 and 1.');
    }

    return roomLux * reflectivity / Math.PI;
}

export function calculateBaseSystemGamma(peakNits, forceExtended = false) {
    assertPositive('Nominal peak luminance', peakNits);

    let baseGamma;
    if (!forceExtended && peakNits >= 400 && peakNits <= 2000) {
        baseGamma = REFERENCE_SYSTEM_GAMMA
            + 0.42 * Math.log10(peakNits / REFERENCE_PEAK_NITS);
    } else {
        const peakStops = Math.log2(peakNits) - Math.log2(REFERENCE_PEAK_NITS);
        baseGamma = REFERENCE_SYSTEM_GAMMA
            * Math.exp(Math.log(PEAK_GAMMA_FACTOR) * peakStops);
    }

    assertPositive('Base system gamma', baseGamma);
    return baseGamma;
}

export function calculateSurroundGammaFactor(surroundNits) {
    assertPositive('Surround luminance', surroundNits);
    // EBU R 167 Annex 3 applies the BT.2390-derived multiplicative surround model.
    const surroundStops = Math.log2(surroundNits) - Math.log2(REFERENCE_SURROUND_NITS);
    const surroundFactor = Math.exp(
        Math.log(SURROUND_GAMMA_FACTOR) * surroundStops
    );

    assertPositive('Surround gamma factor', surroundFactor);
    return surroundFactor;
}

export function calculateSystemGamma(peakNits, surroundNits, forceExtended = false) {
    const baseGamma = calculateBaseSystemGamma(peakNits, forceExtended);
    const surroundFactor = calculateSurroundGammaFactor(surroundNits);
    const effectiveGamma = baseGamma * surroundFactor;

    assertPositive('Effective system gamma', effectiveGamma);
    return { baseGamma, surroundFactor, effectiveGamma };
}

export function calculateBlackLevelLift(blackNits, peakNits, systemGamma) {
    assertFinite('Black level luminance', blackNits);
    assertPositive('Nominal peak luminance', peakNits);
    assertPositive('System gamma', systemGamma);

    if (blackNits < 0) {
        throw new RangeError('Black level luminance must be non-negative.');
    }
    if (blackNits === 0) {
        return 0;
    }
    if (blackNits >= peakNits) {
        throw new RangeError('Black level luminance must be lower than nominal peak luminance.');
    }

    // Subtracting nearly equal logarithms can lose the black/peak separation
    // before a small gamma amplifies it. Use log1p for nearby values and keep
    // log differences for wider ratios that might otherwise underflow.
    let logBlackToPeak;
    let logErrorScale;
    if (blackNits >= peakNits / 2) {
        logBlackToPeak = Math.log1p((blackNits - peakNits) / peakNits);
        logErrorScale = Math.abs(logBlackToPeak);
    } else {
        const logBlack = Math.log(blackNits);
        const logPeak = Math.log(peakNits);
        logBlackToPeak = logBlack - logPeak;
        logErrorScale = Math.abs(logBlack) + Math.abs(logPeak);
    }

    const logBeta = 0.5 * (LOG_3 + logBlackToPeak / systemGamma);
    if (logBeta > LOG_HALF) {
        // At the exact beta=0.5 branch boundary, independent rounding in the
        // logarithms and arithmetic can leave logBeta a few ulps too high.
        // Scale the allowance with those operands, but cap it so extreme gamma
        // values cannot turn this numeric accommodation into a wider domain.
        const errorScale = 1
            + Math.abs(LOG_3)
            + Math.abs(logBeta)
            + logErrorScale / systemGamma;
        const logTolerance = Math.min(
            MAX_BLACK_BOUNDARY_LOG_TOLERANCE,
            BLACK_BOUNDARY_ERROR_FACTOR * Number.EPSILON * errorScale
        );

        if (logBeta - LOG_HALF <= logTolerance) {
            return 0.5;
        }
        throw new RangeError('Black level is too high for the HLG low-light black-lift branch.');
    }

    const beta = Math.exp(logBeta);
    if (!Number.isFinite(beta) || beta === 0) {
        throw new RangeError('Black-level lift is outside the representable numeric domain.');
    }

    return Math.min(beta, 0.5);
}

export function applyBlackLevelLift(signal, beta) {
    assertFinite('HLG signal', signal);
    assertFinite('Black-level lift', beta);

    if (beta < 0 || beta > 0.5) {
        throw new RangeError('Black-level lift must be in the range [0, 0.5].');
    }

    return Math.max(0, (1 - beta) * signal + beta);
}

export function calculateSignalLuminance(signal, peakNits, systemGamma, beta = 0) {
    assertPositive('Nominal peak luminance', peakNits);
    assertPositive('System gamma', systemGamma);

    const liftedSignal = applyBlackLevelLift(signal, beta);
    if (liftedSignal === 0) {
        return 0;
    }

    const sceneLinearSignal = inverseHlgOetf(liftedSignal);
    const relative = sceneLinearSignal ** systemGamma;
    let luminance;

    // Keep the direct calculation at normal magnitudes. Either intermediate
    // can lose precision or overflow even when the final cd/m² value fits.
    if (sceneLinearSignal < MIN_NORMAL) {
        const logScene = 2 * Math.log(liftedSignal) - LOG_3;
        luminance = Math.exp(Math.log(peakNits) + systemGamma * logScene);
    } else if (!Number.isFinite(sceneLinearSignal)) {
        // At exponential overflow the additive b/12 term is negligible.
        // Multiply by gamma first so a very small gamma can offset a large signal.
        const logRelative = (liftedSignal - HLG_C) * systemGamma / HLG_A
            - systemGamma * LOG_12;
        luminance = Math.exp(Math.log(peakNits) + logRelative);
    } else if (relative < MIN_NORMAL || !Number.isFinite(relative)) {
        luminance = Math.exp(Math.log(peakNits) + systemGamma * Math.log(sceneLinearSignal));
    } else {
        luminance = peakNits * relative;
    }

    if (!Number.isFinite(luminance) || luminance <= 0) {
        throw new RangeError('Calculated luminance is outside the supported domain.');
    }

    return luminance;
}
