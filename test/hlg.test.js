const test = require('node:test');
const assert = require('node:assert/strict');

const {
    A_HLG,
    B_HLG,
    C_HLG,
    inverseHlgOetf
} = require('../hlg.js');

function assertApproximatelyEqual(actual, expected, tolerance = 1e-12) {
    const difference = Math.abs(actual - expected);
    assert.ok(
        difference <= tolerance,
        `expected ${actual} to be within ${tolerance} of ${expected}`
    );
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
    const {
        calculateBaseSystemGamma,
        calculateSurroundGammaFactor
    } = require('../hlg.js');

    assert.throws(() => inverseHlgOetf(Infinity), RangeError);
    assert.throws(() => calculateBaseSystemGamma(0), RangeError);
    assert.throws(() => calculateSurroundGammaFactor(0), RangeError);
});

test('black-level lift preserves the requested black and nominal peak', () => {
    const {
        calculateBlackLevelLift,
        calculateSignalLuminance,
        calculateSystemGamma
    } = require('../hlg.js');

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
    const { calculateBlackLevelLift } = require('../hlg.js');

    assert.throws(
        () => calculateBlackLevelLift(100, 1000, 1.2),
        /low-light black-lift branch/
    );
});
