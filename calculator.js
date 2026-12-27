import {
    HLG_A, HLG_B, HLG_C, HLG_EXTENDED_RANGE_SIGNAL, HLG_TOTAL_RANGE_MIN_SIGNAL,
    calculateBlackLevelLift, calculateSignalLuminance, calculateSystemGamma
} from './hlg.js';

export function signalFromCode(code) {
    if (!Number.isInteger(code) || code < 4 || code > 1019) {
        throw new RangeError('Enter a whole number from 4 to 1019.');
    }
    return (code - 64) / 876;
}

export function nearestCode(signal) {
    return Math.round(64 + 876 * signal);
}

// Allow rounding from percentage conversion without treating dim signals as zero.
export function matchesCode(signal, code) {
    return Math.abs(signalFromCode(code) - signal) <= 8 * Number.EPSILON * Math.abs(signal);
}

export function displayModel(peak, surround, black, forceExtended) {
    const gamma = calculateSystemGamma(peak, surround, forceExtended);
    const beta = calculateBlackLevelLift(black, peak, gamma.effectiveGamma);
    return {
        peak, gamma, beta,
        luminance: signal => calculateSignalLuminance(signal, peak, gamma.effectiveGamma, beta)
    };
}

// Invert the achromatic OOTF, apply the forward HLG OETF, then undo black lift.
// For a clipped zero, use the highest signal on the zero plateau.
export function solveSignal(target, model) {
    if (!Number.isFinite(target) || target < 0) {
        throw new RangeError('Target luminance must be 0 or greater.');
    }
    const { peak, gamma, beta } = model;
    const logScene = (Math.log(target) - Math.log(peak)) / gamma.effectiveGamma;
    const lifted = logScene <= -Math.log(12)
        ? Math.exp((Math.log(3) + logScene) / 2)
        : HLG_A * (logScene + Math.log(12 - HLG_B * Math.exp(-logScene))) + HLG_C;
    const signal = (lifted - beta) / (1 - beta);
    const min = HLG_TOTAL_RANGE_MIN_SIGNAL;
    const max = HLG_EXTENDED_RANGE_SIGNAL;
    if (signal < min - 1e-14 || signal > max + 1e-14) {
        throw new RangeError('Target is outside the HLG range for this display. Try a different peak or target.');
    }
    if (target === 0) {
        // Rounding at the clamp can otherwise leave a positive residual.
        return model.luminance(signal) === 0 ? signal : signal * (1 + Number.EPSILON);
    }
    const bounded = Math.min(max, Math.max(min, signal));
    const rendered = model.luminance(bounded);
    if (Math.abs(rendered - target) > 1e-8 * target) {
        throw new RangeError('Target is too close to the display black clamp to calculate a signal.');
    }
    return bounded;
}

// Search each continuous interval independently. A jump can skip a target or
// give two distinct solutions. These are the adjacent doubles at the jumps.
const strictRanges = [[100, 400 - 2 ** -44], [400, 2000], [2000 + 2 ** -42, 10000]];

function bisect(left, right, valueAt, isLeft) {
    for (let i = 0; i < 60; i++) {
        const mid = (left + right) / 2;
        if (mid === left || mid === right) break;
        if (isLeft(valueAt(mid))) left = mid;
        else right = mid;
    }
    return [left, right];
}

// Dim signals may turn around within a gamma branch. Refine sampled extrema
// so two nearby solutions on opposite sides can be bracketed separately.
function turningPoint(low, high, valueAt, sign) {
    for (let i = 0; i < 65; i++) {
        const step = (high - low) / 3;
        if (sign * valueAt(low + step) < sign * valueAt(high - step)) low += step;
        else high -= step;
    }
    return (low + high) / 2;
}

export function solvePeaks(target, signal, surround, black, forceExtended = false) {
    if (!Number.isFinite(target) || target <= 0 || signal === 0) {
        throw new RangeError('Enter a target above 0 and a nonzero HLG signal to solve for display peak.');
    }
    const roots = [];
    function residual(peak) {
        try {
            return displayModel(peak, surround, black, forceExtended).luminance(signal) - target;
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            return NaN; // e.g. black lift outside its valid branch at this peak
        }
    }
    function consider(peak) {
        if (Math.abs(residual(peak)) <= target * 1e-10 &&
            !roots.some(other => Math.abs(peak - other) < peak * 1e-8)) {
            roots.push(peak);
        }
    }

    for (const [low, high] of forceExtended ? [[100, 10000]] : strictRanges) {
        const samples = [];
        for (let i = 0; i <= 256; i++) {
            const x = i === 256 ? high : low * (high / low) ** (i / 256);
            const y = residual(x);
            const prev = samples.at(-1);
            if (prev && Number.isFinite(prev.y) !== Number.isFinite(y)) {
                const [a, b] = bisect(prev.x, x, residual, v => Number.isFinite(v) === Number.isFinite(prev.y));
                const edge = Number.isFinite(y) ? b : a;
                samples.push({ x: edge, y: residual(edge) });
            }
            samples.push({ x, y });
        }

        const points = [];
        for (let i = 0; i < samples.length; i++) {
            const point = samples[i];
            const before = samples[i - 1];
            const after = samples[i + 1];
            if (before && after && Math.sign(point.y - before.y) * Math.sign(after.y - point.y) < 0) {
                const x = turningPoint(before.x, after.x, residual, Math.sign(point.y - before.y));
                // A tangent touches zero without changing sign. Round-off here
                // can also turn a single tangent into two apparent crossings.
                const y = residual(x);
                points.push({ x, y: Math.abs(y) < target * 1e-13 ? 0 : y });
            } else {
                points.push(point);
            }
        }
        if (points.every(point => Math.abs(point.y) < target * 1e-13)) {
            throw new RangeError('This signal hits the target throughout a peak interval. Try a different signal.');
        }
        for (const [i, { x, y }] of points.entries()) {
            if (!Number.isFinite(y)) continue;
            const prev = points[i - 1];
            if (y === 0 || !Number.isFinite(prev?.y) || !Number.isFinite(points[i + 1]?.y)) {
                consider(x);
            }
            if (prev && Number.isFinite(prev.y) && Math.sign(prev.y) * Math.sign(y) < 0) {
                const [a, b] = bisect(prev.x, x, residual, v => Math.sign(v) === Math.sign(prev.y));
                consider(Math.abs(residual(a)) < Math.abs(residual(b)) ? a : b);
            }
        }
    }
    if (!roots.length) {
        throw new RangeError('No matching peak between 100 and 10,000 nits. Check the target, black level, and gamma model.');
    }
    return roots.sort((a, b) => a - b);
}
