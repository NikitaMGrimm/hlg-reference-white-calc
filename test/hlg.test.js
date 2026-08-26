const test = require('node:test');
const assert = require('node:assert/strict');

const {
    A_HLG,
    B_HLG,
    C_HLG,
    HLG_EXTENDED_RANGE_SIGNAL,
    calculateBaseSystemGamma,
    calculateBlackLevelLift,
    calculateSignalLuminance,
    calculateSurroundGammaFactor,
    calculateSurroundLuminance,
    calculateSystemGamma,
    inverseHlgOetf
} = require('../hlg.js');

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
        Math.exp((ePrime - C_HLG) / A_HLG) + B_HLG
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

test('black-level lift rejects values outside its low-light branch', () => {
    assert.throws(
        () => calculateBlackLevelLift(100, 1000, 1.2),
        /low-light black-lift branch/
    );
});

test('reference condition reproduces 203 nit HDR Reference White', () => {
    assertApproximatelyEqual(
        calculateReferenceLuminance(1000, 5, 0.75),
        203.15214593754538,
        1e-9
    );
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
        [4000, 582]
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

test('109 percent narrow-range signal uses the EBU code-value ratio', () => {
    assertApproximatelyEqual(
        HLG_EXTENDED_RANGE_SIGNAL,
        (1019 - 64) / (940 - 64)
    );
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
