import test from 'node:test';
import assert from 'node:assert/strict';
import { displayModel, matchesCode, nearestCode, signalFromCode, solvePeaks, solveSignal } from '../calculator.js';

test('all 10-bit codes round trip, with integer and range checks', () => {
    for (let code = 4; code <= 1019; code++) {
        assert.equal(nearestCode(signalFromCode(code)), code);
    }
    for (const bad of [3, 64.5, 1020, '721', NaN]) {
        assert.throws(() => signalFromCode(bad), RangeError);
    }
    assert.equal(signalFromCode(721), 0.75);
    assert.equal(signalFromCode(940), 1);
});

test('a rounded percentage conversion matches the code without snapping near-black signals', () => {
    for (let code = 4; code <= 1019; code++) {
        const percent = 100 * (code - 64) / 876;
        assert.ok(matchesCode(percent / 100, code));
    }
    assert.equal(matchesCode(1e-14, 64), false);
    assert.equal(matchesCode(0.7, 677), false);
});

test('inverse signal recovers every unclipped code including both endpoints', () => {
    for (const args of [[1000, 5, 0], [400, 0.5, 0.01], [2500, 25, 0.2], [600, 10, 0.1, true]]) {
        const display = displayModel(...args);
        for (let code = 4; code <= 1019; code++) {
            const s = signalFromCode(code);
            const target = display.luminance(s);
            const recovered = solveSignal(target, display);
            if (target === 0) {
                assert.equal(display.luminance(recovered), 0);
            } else {
                assert.ok(Math.abs(s - recovered) < 1e-12);
                assert.equal(nearestCode(recovered), code);
            }
        }
    }
});

test('signal inversion respects unreachable black, headroom and target domain', () => {
    const display = displayModel(1000, 5, 10);
    for (const target of [0, -1, 2000, Infinity, NaN]) {
        assert.throws(() => solveSignal(target, display), RangeError);
    }
    assert.ok(Math.abs(solveSignal(10, display)) < 1e-14);
});

test('peak inversion handles jumps without reporting spurious solutions', () => {
    assert.throws(() => solvePeaks(100.5, 0.75, 5, 0), /No matching peak/);
    const roots = solvePeaks(342, 0.75, 5, 0);
    assert.equal(roots.length, 2);
    assert.ok(roots[0] < 2000 && roots[1] > 2000);
    for (const root of roots) {
        assert.ok(Math.abs(displayModel(root, 5, 0).luminance(0.75) - 342) < 1e-10);
    }
    assert.equal(solvePeaks(100.5, 0.75, 5, 0, true).length, 1);
    assert.throws(() => solvePeaks(0, 0, 5, 0), RangeError);
    assert.throws(() => solvePeaks(0.01, 0, 5, 0.01), RangeError);
});

test('peak inversion recomputes gamma and black lift for each candidate', () => {
    for (const peak of [100, 399.999, 400, 1000, 2000, 2000.01, 10000]) {
        for (const signal of [0.05, 0.5, 0.75, 1.09]) {
            const target = displayModel(peak, 15, 0.005).luminance(signal);
            const roots = solvePeaks(target, signal, 15, 0.005);
            assert.ok(roots.some(root => Math.abs(root - peak) < 1e-5), String(peak));
        }
    }
});

test('a target at a stationary point gives one peak, with two just below it', () => {
    const model = displayModel(700, 5, 0, true);
    // d log(L) / d log(peak) = 1 + log2(1.111) × gamma × log(scene).
    const scene = Math.exp(-1 / (Math.log2(1.111) * model.gamma.effectiveGamma));
    const signal = Math.sqrt(3 * scene);
    const target = model.luminance(signal);
    const roots = solvePeaks(target, signal, 5, 0, true);
    assert.equal(roots.length, 1);
    assert.ok(Math.abs(roots[0] - 700) < 0.001);
    assert.equal(solvePeaks(target * 0.999999, signal, 5, 0, true).length, 2);
    assert.throws(() => solvePeaks(target * 1.000001, signal, 5, 0, true), /No matching/);
});

test('the strict logarithmic gamma can make an entire interval match', () => {
    const signal = Math.sqrt(3 * 10 ** (-1 / 0.42));
    const target = displayModel(1000, 5, 0).luminance(signal);
    assert.throws(() => solvePeaks(target, signal, 5, 0), /throughout a peak interval/);
});
