import test from 'node:test';
import assert from 'node:assert/strict';

import {
    HLG_A,
    HLG_B,
    HLG_C,
    HLG_EXTENDED_RANGE_SIGNAL,
    HLG_TOTAL_RANGE_MIN_SIGNAL,
    applyBlackLevelLift,
    calculateBaseSystemGamma,
    calculateBlackLevelLift,
    calculateSignalLuminance,
    calculateSurroundGammaFactor,
    calculateSurroundLuminance,
    calculateSystemGamma,
    inverseHlgOetf
} from '../hlg.js';

function assertApproximatelyEqual(actual, expected, tolerance = 1e-12) {
    const difference = Math.abs(actual - expected);
    assert.ok(
        difference <= tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
}

function calculateReferenceLuminance(peakNits, surroundNits, signal) {
    const { effectiveGamma } = calculateSystemGamma(peakNits, surroundNits);
    return calculateSignalLuminance(signal, peakNits, effectiveGamma);
}

test('inverse HLG OETF uses the square branch through E prime 0.5', () => {
    assertApproximatelyEqual(inverseHlgOetf(0.0), 0.0);
    assertApproximatelyEqual(inverseHlgOetf(0.5), 1.0 / 12.0);
});

test('inverse HLG OETF uses the logarithmic branch above E prime 0.5', () => {
    const ePrime = 0.55;
    const expected = (
        Math.exp((ePrime - HLG_C) / HLG_A) + HLG_B
    ) / 12.0;

    assertApproximatelyEqual(inverseHlgOetf(ePrime), expected);
});

test('inverse HLG OETF remains continuous at E prime 0.5', () => {
    const epsilon = 1e-9;
    const below = inverseHlgOetf(0.5 - epsilon);
    const atBreakpoint = inverseHlgOetf(0.5);
    const above = inverseHlgOetf(0.5 + epsilon);

    assert.ok(Math.abs(atBreakpoint - below) < 1e-9);
    assert.ok(Math.abs(above - atBreakpoint) < 1e-9);
});

test('calculation functions reject non-finite and zero-domain inputs', () => {
    assert.throws(() => inverseHlgOetf(Infinity), RangeError);
    assert.throws(() => calculateBaseSystemGamma(0), RangeError);
    assert.throws(() => calculateSurroundGammaFactor(0), RangeError);
});

test('black-level lift preserves the requested black and nominal peak', () => {
    const peakNits = 1000;
    const blackNits = 0.005;
    const { effectiveGamma } = calculateSystemGamma(peakNits, 5);
    const beta = calculateBlackLevelLift(blackNits, peakNits, effectiveGamma);

    assertApproximatelyEqual(
        calculateSignalLuminance(0, peakNits, effectiveGamma, beta),
        blackNits,
        1e-12
    );
    assertApproximatelyEqual(
        calculateSignalLuminance(1, peakNits, effectiveGamma, beta),
        peakNits,
        1e-4
    );
});

test('reference EOTF retains sub-black signals through the black-lift clamp', () => {
    const peakNits = 1000;
    const blackNits = 0.005;
    const { effectiveGamma } = calculateSystemGamma(peakNits, 5);
    const beta = calculateBlackLevelLift(blackNits, peakNits, effectiveGamma);
    const zeroThreshold = -beta / (1 - beta);

    assertApproximatelyEqual(
        calculateSignalLuminance(zeroThreshold, peakNits, effectiveGamma, beta),
        0
    );
    assertApproximatelyEqual(
        calculateSignalLuminance(zeroThreshold - 0.01, peakNits, effectiveGamma, beta),
        0
    );

    const subBlack = calculateSignalLuminance(
        zeroThreshold / 2,
        peakNits,
        effectiveGamma,
        beta
    );
    assert.ok(subBlack > 0 && subBlack < blackNits);
});

test('black-level lift rejects values outside its low-light branch', () => {
    assert.throws(
        () => calculateBlackLevelLift(100, 1000, 1.2),
        /low-light black-lift branch/
    );
});

test('black-level lift accepts beta 0.5 exactly and rejects larger direct lifts', () => {
    const peakNits = 1000;
    const systemGamma = 1.2;
    const branchMaximumBlack = peakNits * (1 / 12) ** systemGamma;

    assertApproximatelyEqual(
        calculateBlackLevelLift(branchMaximumBlack, peakNits, systemGamma),
        0.5
    );

    const roundingPeak = 686.7584059345592;
    const roundingGamma = 1.8023154569789768;
    const roundingBoundaryBlack = roundingPeak * (1 / 12) ** roundingGamma;
    assert.equal(
        calculateBlackLevelLift(roundingBoundaryBlack, roundingPeak, roundingGamma),
        0.5
    );

    const materiallyHighBlack = branchMaximumBlack * Math.exp(2 * systemGamma * 1e-9);
    assert.throws(
        () => calculateBlackLevelLift(materiallyHighBlack, peakNits, systemGamma),
        /low-light black-lift branch/
    );
    assertApproximatelyEqual(applyBlackLevelLift(-1, 0.5), 0);
    assert.throws(() => applyBlackLevelLift(0, 0.5000000000000001), RangeError);
});

test('black-level lift rejects a cancellation-hidden invalid tiny-gamma input', () => {
    assert.throws(
        () => calculateBlackLevelLift(
            6.539082960226318e296,
            6.5390829602263186e296,
            4.5750949127732913e-14
        ),
        /low-light black-lift branch/
    );
});

test('reference conditions reproduce both EBU R 167 Annex 4 luminances', () => {
    assertApproximatelyEqual(
        calculateReferenceLuminance(1000, 5, 0.75),
        203.15214593754538,
        1e-9
    );
    assertApproximatelyEqual(
        calculateReferenceLuminance(1000, 5, HLG_EXTENDED_RANGE_SIGNAL),
        1810.881648,
        5e-7
    );
});

test('nonzero black matches independently calculated 10-bit reference points', () => {
    // BT.2100 Table 5 and EBU R 167 Annex 3 evaluated with 60-digit decimal
    // arithmetic. Each row gives peak, surround, black, forced gamma, code, cd/m².
    const vectors = [
        [500, 15, 0.25, false, 23, 4.394065539995186e-7],
        [1000, 5, 0.005, false, 60, 0.0013427702073121309],
        [400, 0.5, 0.01, false, 502, 26.536000487905756],
        [1000, 5, 0.005, false, 721, 206.50494822826954],
        [10000, 25, 0.0001, false, 997, 17784.466243198327],
        [600, 0.5, 0.001, true, 1019, 1075.7689517672795]
    ];
    for (const [peak, surround, black, forced, code, expected] of vectors) {
        const { effectiveGamma } = calculateSystemGamma(peak, surround, forced);
        const beta = calculateBlackLevelLift(black, peak, effectiveGamma);
        const actual = calculateSignalLuminance((code - 64) / 876, peak, effectiveGamma, beta);
        assertApproximatelyEqual(actual, expected, 2e-12 * expected);
    }
});

test('EBU R 167 nominal modes round to the published table values', () => {
    const modes = [
        [500, 120],
        [600, 138],
        [1000, 203],
        [2000, 343],
        [3000, 456],
        [4000, 559],
        [5000, 653],
        [10000, 1043]
    ];

    for (const [peakNits, expectedRoundedNits] of modes) {
        const actual = calculateReferenceLuminance(peakNits, 5, 0.75);
        assert.equal(
            Math.round(actual),
            expectedRoundedNits,
            `${peakNits} cd/m2 nominal mode`
        );
    }
});

test('EBU R 167 extended modes round to the published 109 percent values', () => {
    const modes = [
        [500, 851],
        [600, 1038],
        [1000, 1811],
        [2000, 3856],
        [3000, 6051],
        [4000, 8325],
        [5000, 10672]
    ];

    for (const [peakNits, expectedRoundedNits] of modes) {
        const actual = calculateReferenceLuminance(
            peakNits,
            5,
            HLG_EXTENDED_RANGE_SIGNAL
        );
        assert.equal(
            Math.round(actual),
            expectedRoundedNits,
            `${peakNits}ext mode`
        );
    }
});

test('EBU R 167 non-reference surround modes match the 10 nit table', () => {
    const modes = [
        [500, 124],
        [600, 142],
        [1000, 210],
        [2000, 356],
        [3000, 474],
        [4000, 582],
        [5000, 681]
    ];

    for (const [peakNits, expectedRoundedNits] of modes) {
        const actual = calculateReferenceLuminance(peakNits, 10, 0.75);
        assert.equal(
            Math.round(actual),
            expectedRoundedNits,
            `${peakNits} cd/m2 mode at 10 cd/m2 surround`
        );
    }
});

test('10-bit total-range endpoints match the independent EBU code-value values', () => {
    assertApproximatelyEqual(
        HLG_TOTAL_RANGE_MIN_SIGNAL,
        -0.0684931506849315
    );
    assertApproximatelyEqual(
        HLG_EXTENDED_RANGE_SIGNAL,
        1.0901826484018264
    );
});

test('log-domain calculations remain finite when positive ratios would underflow', () => {
    assert.ok(Number.isFinite(calculateBaseSystemGamma(Number.MIN_VALUE, true)));
    assert.ok(calculateBaseSystemGamma(Number.MIN_VALUE, true) > 0);
    assert.ok(Number.isFinite(calculateSurroundGammaFactor(Number.MIN_VALUE)));
    assert.ok(calculateSurroundGammaFactor(Number.MIN_VALUE) > 0);

    const beta = calculateBlackLevelLift(Number.MIN_VALUE, 1e100, 100);
    assert.ok(Number.isFinite(beta));
    assert.ok(beta > 0 && beta <= 0.5);
});

test('positive black survives underflow in either intermediate EOTF step', () => {
    for (const [peak, gamma, black] of [
        [100, calculateBaseSystemGamma(100), 1e-300],
        [1000, 1.2, Number.MIN_VALUE],
        [1e100, 100, 1e-290]
    ]) {
        const beta = calculateBlackLevelLift(black, peak, gamma);
        const rendered = calculateSignalLuminance(0, peak, gamma, beta);
        assertApproximatelyEqual(rendered / black, 1, 1e-12);
    }
});

test('extreme intermediate values do not determine the final luminance range', () => {
    // At gamma 1/2 the square branch reduces to peak × signal / sqrt(3).
    for (const signal of [1e-160, 1e-200]) {
        const rendered = calculateSignalLuminance(signal, 3, 0.5);
        assertApproximatelyEqual(rendered / signal, Math.sqrt(3), 1e-12);
    }

    // Scale before exponentiation in the reference calculation.
    const expected = Math.exp((128 - HLG_C) / HLG_A + Math.log(1e-100)) / 12;
    assertApproximatelyEqual(calculateSignalLuminance(128, 1e-100, 1) / expected, 1, 1e-12);
    const scene = inverseHlgOetf(1.09);
    const halfPower = 1e-100 * scene ** 750;
    assertApproximatelyEqual(
        calculateSignalLuminance(1.09, 1e-200, 1500) / halfPower ** 2,
        1,
        1e-12
    );
});

test('only a clamped or zero signal renders as zero', () => {
    assert.equal(calculateSignalLuminance(0, 1000, 1.2), 0);
    assert.equal(calculateSignalLuminance(-0.02, 1000, 1.2, 0.01), 0);
    assert.throws(() => calculateSignalLuminance(1e-200, 1000, 1.2), RangeError);
});

test('inverse OETF avoids premature exponential overflow', () => {
    assert.ok(Number.isFinite(inverseHlgOetf(127.7)));
});

test('lux and reflectivity conversion follows the Lambertian estimate', () => {
    assertApproximatelyEqual(
        calculateSurroundLuminance(25, 0.6),
        15 / Math.PI
    );
    assertApproximatelyEqual(
        calculateSurroundLuminance(130, 0.6),
        78 / Math.PI
    );
});

test('strict gamma mode switches formulas at the published boundaries', () => {
    const strictAt400 = calculateBaseSystemGamma(400, false);
    const extendedAt400 = calculateBaseSystemGamma(400, true);
    const strictAt2000 = calculateBaseSystemGamma(2000, false);
    const extendedAt2000 = calculateBaseSystemGamma(2000, true);

    assert.notEqual(strictAt400, extendedAt400);
    assert.notEqual(strictAt2000, extendedAt2000);
    assertApproximatelyEqual(
        calculateBaseSystemGamma(399.999, false),
        calculateBaseSystemGamma(399.999, true)
    );
    assertApproximatelyEqual(
        calculateBaseSystemGamma(2000.001, false),
        calculateBaseSystemGamma(2000.001, true)
    );
});
