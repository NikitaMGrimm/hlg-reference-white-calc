import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    applyBlackLevelLift,
    calculateBaseSystemGamma,
    calculateBlackLevelLift,
    calculateSignalLuminance,
    calculateSurroundGammaFactor,
    calculateSurroundLuminance,
    calculateSystemGamma,
    inverseHlgOetf
} from '../hlg.js';

// Independent literals from BT.2100-3, BT.2390-12, EBU R 167, and EBU R 103.
// Deliberately do not import implementation constants into this oracle.
const ORACLE_A = 0.17883277;
const ORACLE_B = 1 - 4 * ORACLE_A;
const ORACLE_C = 0.5 - ORACLE_A * Math.log(4 * ORACLE_A);
const ORACLE_REFERENCE_GAMMA = 1.2;
const ORACLE_PEAK_FACTOR = 1.111;
const ORACLE_SURROUND_FACTOR = 0.98;
const ORACLE_REFERENCE_PEAK = 1000;
const ORACLE_REFERENCE_SURROUND = 5;
const TOTAL_RANGE_MIN = (4 - 64) / (940 - 64);
const TOTAL_RANGE_MAX = (1019 - 64) / (940 - 64);
const MASTER_SEED = 0x5eedc0de;

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const floatBuffer = new ArrayBuffer(8);
const floatView = new DataView(floatBuffer);

class SeededRandom {
    constructor(seed) {
        this.seed = seed >>> 0;
        this.state = this.seed || 0x6d2b79f5;
    }

    nextUint32() {
        let value = this.state;
        value ^= value << 13;
        value ^= value >>> 17;
        value ^= value << 5;
        this.state = value >>> 0;
        return this.state;
    }

    unit() {
        return this.nextUint32() / 0x1_0000_0000;
    }

    between(minimum, maximum) {
        return minimum + (maximum - minimum) * this.unit();
    }

    logUniform(minimum, maximum) {
        return Math.exp(this.between(Math.log(minimum), Math.log(maximum)));
    }

    boolean() {
        return (this.nextUint32() & 1) === 1;
    }
}

function nextUp(value) {
    if (Number.isNaN(value) || value === Infinity) {
        return value;
    }
    if (value === 0) {
        return Number.MIN_VALUE;
    }

    floatView.setFloat64(0, value, false);
    const bits = floatView.getBigUint64(0, false);
    floatView.setBigUint64(0, value > 0 ? bits + 1n : bits - 1n, false);
    return floatView.getFloat64(0, false);
}

function nextDown(value) {
    if (Number.isNaN(value) || value === -Infinity) {
        return value;
    }
    if (value === 0) {
        return -Number.MIN_VALUE;
    }

    floatView.setFloat64(0, value, false);
    const bits = floatView.getBigUint64(0, false);
    floatView.setBigUint64(0, value > 0 ? bits - 1n : bits + 1n, false);
    return floatView.getFloat64(0, false);
}

function oracleInverseHlgOetf(signal) {
    if (signal <= 0.5) {
        return signal ** 2 / 3;
    }
    return (Math.exp((signal - ORACLE_C) / ORACLE_A) + ORACLE_B) / 12;
}

function stableOracleInverseHlgOetf(signal) {
    if (signal <= 0.5) {
        return signal ** 2 / 3;
    }
    return Math.exp((signal - ORACLE_C) / ORACLE_A - Math.log(12))
        + ORACLE_B / 12;
}

function oracleBaseGamma(peakNits, forceExtended) {
    if (!forceExtended && peakNits >= 400 && peakNits <= 2000) {
        return ORACLE_REFERENCE_GAMMA
            + 0.42 * Math.log10(peakNits / ORACLE_REFERENCE_PEAK);
    }
    return ORACLE_REFERENCE_GAMMA
        * ORACLE_PEAK_FACTOR ** Math.log2(peakNits / ORACLE_REFERENCE_PEAK);
}

function stableOracleBaseGamma(peakNits) {
    const peakStops = Math.log2(peakNits) - Math.log2(ORACLE_REFERENCE_PEAK);
    return ORACLE_REFERENCE_GAMMA
        * Math.exp(Math.log(ORACLE_PEAK_FACTOR) * peakStops);
}

function oracleSurroundFactor(surroundNits) {
    return ORACLE_SURROUND_FACTOR
        ** Math.log2(surroundNits / ORACLE_REFERENCE_SURROUND);
}

function stableOracleSurroundFactor(surroundNits) {
    const surroundStops = Math.log2(surroundNits)
        - Math.log2(ORACLE_REFERENCE_SURROUND);
    return Math.exp(Math.log(ORACLE_SURROUND_FACTOR) * surroundStops);
}

function oracleBeta(blackNits, peakNits, systemGamma) {
    if (blackNits === 0) {
        return 0;
    }
    return Math.sqrt(3 * (blackNits / peakNits) ** (1 / systemGamma));
}

function stableOracleBeta(blackNits, peakNits, systemGamma) {
    if (blackNits === 0) {
        return 0;
    }
    return Math.exp(0.5 * (
        Math.log(3)
        + (Math.log(blackNits) - Math.log(peakNits)) / systemGamma
    ));
}

function oracleLift(signal, beta) {
    return Math.max(0, (1 - beta) * signal + beta);
}

function oracleLuminance(signal, peakNits, systemGamma, beta) {
    const lifted = oracleLift(signal, beta);
    return peakNits * oracleInverseHlgOetf(lifted) ** systemGamma;
}

function serialize(value) {
    return JSON.stringify(value, (_key, item) => {
        if (typeof item === 'bigint') {
            return `${item}n`;
        }
        if (typeof item === 'symbol') {
            return item.toString();
        }
        if (typeof item === 'number' && !Number.isFinite(item)) {
            return String(item);
        }
        if (Object.is(item, -0)) {
            return '-0';
        }
        return item;
    });
}

function diagnostic(seed, index, tuple) {
    return `seed=0x${seed.toString(16)}, case=${index}, tuple=${serialize(tuple)}`;
}

function randomFiniteDouble(random) {
    while (true) {
        const bits = (BigInt(random.nextUint32()) << 32n)
            | BigInt(random.nextUint32());
        floatView.setBigUint64(0, bits, false);
        const value = floatView.getFloat64(0, false);
        if (Number.isFinite(value)) {
            return value;
        }
    }
}

function positiveFinite(value) {
    const positive = Math.abs(value);
    return positive === 0 ? Number.MIN_VALUE : positive;
}

function assertClose(actual, expected, context, {
    relative = 3e-13,
    absolute = 1e-14
} = {}) {
    const difference = Math.abs(actual - expected);
    const tolerance = absolute + relative * Math.abs(expected);
    assert.ok(
        difference <= tolerance,
        `${context}: expected ${actual} to match ${expected}; difference=${difference}, tolerance=${tolerance}`
    );
}

function assertNondecreasing(lower, upper, context) {
    const tolerance = 2e-13 * Math.max(1, Math.abs(lower), Math.abs(upper));
    assert.ok(lower <= upper + tolerance, `${context}: ${lower} > ${upper}`);
}

function operationalTuple(random) {
    const peakNits = random.logUniform(100, 10000);
    const surroundNits = random.logUniform(0.01, 500);
    const forceExtended = random.boolean();
    const signal = random.between(TOTAL_RANGE_MIN, TOTAL_RANGE_MAX);
    const baseGamma = oracleBaseGamma(peakNits, forceExtended);
    const surroundFactor = oracleSurroundFactor(surroundNits);
    const systemGamma = baseGamma * surroundFactor;

    let beta = 0;
    let blackNits = 0;
    if (random.unit() >= 0.2) {
        beta = random.logUniform(1e-5, 0.49);
        blackNits = peakNits * (beta ** 2 / 3) ** systemGamma;
    }

    return {
        peakNits,
        surroundNits,
        forceExtended,
        signal,
        baseGamma,
        surroundFactor,
        systemGamma,
        beta,
        blackNits
    };
}

test('20,000 operational tuples agree with the independent standards oracle', () => {
    const seed = MASTER_SEED;
    const random = new SeededRandom(seed);

    for (let index = 0; index < 20_000; index += 1) {
        const tuple = operationalTuple(random);
        const context = diagnostic(seed, index, tuple);
        const gamma = calculateSystemGamma(
            tuple.peakNits,
            tuple.surroundNits,
            tuple.forceExtended
        );

        assertClose(gamma.baseGamma, tuple.baseGamma, `${context}, base gamma`);
        assertClose(
            gamma.surroundFactor,
            tuple.surroundFactor,
            `${context}, surround factor`
        );
        assertClose(
            gamma.effectiveGamma,
            tuple.systemGamma,
            `${context}, effective gamma`
        );

        const beta = calculateBlackLevelLift(
            tuple.blackNits,
            tuple.peakNits,
            gamma.effectiveGamma
        );
        assertClose(beta, tuple.beta, `${context}, beta`, {
            relative: 2e-12,
            absolute: 2e-15
        });

        const actual = calculateSignalLuminance(
            tuple.signal,
            tuple.peakNits,
            gamma.effectiveGamma,
            beta
        );
        const expected = oracleLuminance(
            tuple.signal,
            tuple.peakNits,
            tuple.systemGamma,
            tuple.beta
        );
        assert.ok(Number.isFinite(actual) && actual >= 0, `${context}, finite luminance`);
        assertClose(actual, expected, `${context}, luminance`, {
            relative: 3e-11,
            absolute: 2e-12
        });

        if (tuple.signal >= 0 && tuple.signal <= 1) {
            assert.ok(
                actual + 2e-10 >= tuple.blackNits,
                `${context}, nominal signal fell below black`
            );
            assert.ok(
                actual <= tuple.peakNits * (1 + 1e-7),
                `${context}, nominal signal exceeded peak beyond constant precision`
            );
        } else if (tuple.signal > 1) {
            assert.ok(actual > tuple.peakNits, `${context}, super-white did not exceed peak`);
        }
    }
});

test('12,000 inverse-OETF cases are monotonic, continuous, and match the oracle', () => {
    const seed = MASTER_SEED ^ 0x11111111;
    const random = new SeededRandom(seed);

    for (let index = 0; index < 12_000; index += 1) {
        const first = random.between(0, TOTAL_RANGE_MAX);
        const second = random.between(0, TOTAL_RANGE_MAX);
        const lowerSignal = Math.min(first, second);
        const upperSignal = Math.max(first, second);
        const tuple = { lowerSignal, upperSignal };
        const context = diagnostic(seed, index, tuple);
        const lower = inverseHlgOetf(lowerSignal);
        const upper = inverseHlgOetf(upperSignal);

        assertNondecreasing(lower, upper, context);
        assertClose(lower, oracleInverseHlgOetf(lowerSignal), `${context}, lower`);
        assertClose(upper, oracleInverseHlgOetf(upperSignal), `${context}, upper`);
    }

    const exactNeighbors = [nextDown(0.5), 0.5, nextUp(0.5)];
    for (const signal of exactNeighbors) {
        assertClose(
            inverseHlgOetf(signal),
            oracleInverseHlgOetf(signal),
            `inverse-OETF exact neighbor ${signal}`,
            { relative: 2e-15, absolute: 2e-17 }
        );
    }
    const epsilon = 1e-10;
    assert.ok(Math.abs(inverseHlgOetf(0.5) - inverseHlgOetf(0.5 - epsilon)) < 4e-11);
    assert.ok(Math.abs(inverseHlgOetf(0.5 + epsilon) - inverseHlgOetf(0.5)) < 4e-11);
});

test('12,000 lifted EOTF cases preserve monotonicity, clamps, switches, and bounds', () => {
    const seed = MASTER_SEED ^ 0x22222222;
    const random = new SeededRandom(seed);

    for (let index = 0; index < 12_000; index += 1) {
        const peakNits = random.logUniform(100, 10000);
        const systemGamma = random.between(0.75, 2.25);
        const beta = random.between(0, 0.5);
        const first = random.between(TOTAL_RANGE_MIN, TOTAL_RANGE_MAX);
        const second = random.between(TOTAL_RANGE_MIN, TOTAL_RANGE_MAX);
        const lowerSignal = Math.min(first, second);
        const upperSignal = Math.max(first, second);
        const tuple = { peakNits, systemGamma, beta, lowerSignal, upperSignal };
        const context = diagnostic(seed, index, tuple);
        const lower = calculateSignalLuminance(lowerSignal, peakNits, systemGamma, beta);
        const upper = calculateSignalLuminance(upperSignal, peakNits, systemGamma, beta);

        assertNondecreasing(lower, upper, context);
        assertClose(
            lower,
            oracleLuminance(lowerSignal, peakNits, systemGamma, beta),
            `${context}, lower`,
            { relative: 2e-11, absolute: 2e-12 }
        );
        assertClose(
            upper,
            oracleLuminance(upperSignal, peakNits, systemGamma, beta),
            `${context}, upper`,
            { relative: 2e-11, absolute: 2e-12 }
        );

        if (index < 1000 && beta > 0 && beta < 0.5) {
            const zeroThreshold = -beta / (1 - beta);
            const branchSwitch = (0.5 - beta) / (1 - beta);
            const zeroNeighbors = [
                nextDown(zeroThreshold),
                zeroThreshold,
                nextUp(zeroThreshold)
            ].map((signal) => calculateSignalLuminance(
                signal,
                peakNits,
                systemGamma,
                beta
            ));
            assertNondecreasing(zeroNeighbors[0], zeroNeighbors[1], `${context}, zero clamp left`);
            assertNondecreasing(zeroNeighbors[1], zeroNeighbors[2], `${context}, zero clamp right`);

            const switchNeighbors = [
                nextDown(branchSwitch),
                branchSwitch,
                nextUp(branchSwitch)
            ].map((signal) => calculateSignalLuminance(
                signal,
                peakNits,
                systemGamma,
                beta
            ));
            assertNondecreasing(switchNeighbors[0], switchNeighbors[1], `${context}, branch left`);
            assertNondecreasing(switchNeighbors[1], switchNeighbors[2], `${context}, branch right`);
            assert.ok(
                Math.abs(switchNeighbors[2] - switchNeighbors[0])
                    <= 2e-12 * Math.max(1, switchNeighbors[1]),
                `${context}, inverse-OETF branch is not continuous`
            );
        }
    }
});

test('15,000 strict and extended gamma samples obey only their valid segment properties', () => {
    const seed = MASTER_SEED ^ 0x33333333;
    const random = new SeededRandom(seed);
    const segments = [
        [100, nextDown(400)],
        [400, 2000],
        [nextUp(2000), 10000]
    ];

    for (let index = 0; index < 15_000; index += 1) {
        const [minimum, maximum] = segments[index % segments.length];
        const first = random.logUniform(minimum, maximum);
        const second = random.logUniform(minimum, maximum);
        const lowerPeak = Math.min(first, second);
        const upperPeak = Math.max(first, second);
        const tuple = { lowerPeak, upperPeak, segment: index % segments.length };
        const context = diagnostic(seed, index, tuple);
        const lowerStrict = calculateBaseSystemGamma(lowerPeak, false);
        const upperStrict = calculateBaseSystemGamma(upperPeak, false);
        const lowerExtended = calculateBaseSystemGamma(lowerPeak, true);
        const upperExtended = calculateBaseSystemGamma(upperPeak, true);

        assert.ok(lowerStrict <= upperStrict, `${context}, strict segment monotonicity`);
        assert.ok(lowerExtended <= upperExtended, `${context}, extended monotonicity`);
        assertClose(lowerStrict, oracleBaseGamma(lowerPeak, false), `${context}, lower strict`);
        assertClose(upperStrict, oracleBaseGamma(upperPeak, false), `${context}, upper strict`);
        assertClose(lowerExtended, oracleBaseGamma(lowerPeak, true), `${context}, lower extended`);
        assertClose(upperExtended, oracleBaseGamma(upperPeak, true), `${context}, upper extended`);
    }

    const below400 = calculateBaseSystemGamma(nextDown(400), false);
    const at400 = calculateBaseSystemGamma(400, false);
    const above400 = calculateBaseSystemGamma(nextUp(400), false);
    assert.ok(below400 > at400, 'strict gamma must jump downward on entry at 400');
    assert.ok(at400 <= above400, 'strict gamma must increase within the middle segment at 400');

    const below2000 = calculateBaseSystemGamma(nextDown(2000), false);
    const at2000 = calculateBaseSystemGamma(2000, false);
    const above2000 = calculateBaseSystemGamma(nextUp(2000), false);
    assert.ok(below2000 <= at2000, 'strict gamma must increase through 2000 from the left');
    assert.ok(at2000 < above2000, 'strict gamma must jump upward after 2000');

    for (const boundary of [400, 2000]) {
        const values = [nextDown(boundary), boundary, nextUp(boundary)]
            .map((peak) => calculateBaseSystemGamma(peak, true));
        assert.ok(values[0] <= values[1] && values[1] <= values[2]);
        assert.ok(Math.abs(values[2] - values[0]) < 2e-15);
    }
    assertClose(calculateBaseSystemGamma(1000, false), 1.2, 'strict gamma reference');
    assertClose(calculateBaseSystemGamma(1000, true), 1.2, 'extended gamma reference');
});

test('12,000 surround-factor samples are finite, decreasing, and oracle-equivalent', () => {
    const seed = MASTER_SEED ^ 0x44444444;
    const random = new SeededRandom(seed);

    for (let index = 0; index < 12_000; index += 1) {
        const first = random.logUniform(0.01, 500);
        const second = random.logUniform(0.01, 500);
        const lowerSurround = Math.min(first, second);
        const upperSurround = Math.max(first, second);
        const tuple = { lowerSurround, upperSurround };
        const context = diagnostic(seed, index, tuple);
        const lower = calculateSurroundGammaFactor(lowerSurround);
        const upper = calculateSurroundGammaFactor(upperSurround);

        assert.ok(Number.isFinite(lower) && Number.isFinite(upper), context);
        assert.ok(lower >= upper, `${context}, surround factor did not decrease`);
        assertClose(lower, oracleSurroundFactor(lowerSurround), `${context}, lower`);
        assertClose(upper, oracleSurroundFactor(upperSurround), `${context}, upper`);
    }
    assert.equal(calculateSurroundGammaFactor(5), 1);
});

test('10,000 black-lift cases preserve beta and black/peak endpoints within the supported branch', () => {
    const seed = MASTER_SEED ^ 0x55555555;
    const random = new SeededRandom(seed);

    for (let index = 0; index < 10_000; index += 1) {
        const peakNits = random.logUniform(100, 10000);
        const systemGamma = random.between(0.6, 2.5);
        const targetBeta = random.logUniform(1e-6, 0.49);
        const blackNits = peakNits * (targetBeta ** 2 / 3) ** systemGamma;
        const tuple = { peakNits, systemGamma, targetBeta, blackNits };
        const context = diagnostic(seed, index, tuple);
        const beta = calculateBlackLevelLift(blackNits, peakNits, systemGamma);

        assert.ok(beta > 0 && beta < 0.5, `${context}, beta bounds`);
        assertClose(beta, targetBeta, `${context}, beta`, {
            relative: 3e-12,
            absolute: 3e-15
        });
        assertClose(
            beta,
            oracleBeta(blackNits, peakNits, systemGamma),
            `${context}, oracle beta`,
            { relative: 2e-13, absolute: 2e-15 }
        );

        const blackEndpoint = calculateSignalLuminance(0, peakNits, systemGamma, beta);
        const peakEndpoint = calculateSignalLuminance(1, peakNits, systemGamma, beta);
        assertClose(blackEndpoint, blackNits, `${context}, black endpoint`, {
            relative: 3e-11,
            absolute: 1e-14
        });
        assertClose(
            peakEndpoint,
            oracleLuminance(1, peakNits, systemGamma, beta),
            `${context}, peak endpoint`,
            { relative: 2e-13, absolute: 2e-12 }
        );
        assert.ok(
            Math.abs(peakEndpoint / peakNits - 1) < 8e-8,
            `${context}, published-constant peak precision`
        );
    }

    const branchPeak = 1000;
    const branchGamma = 1.2;
    const branchBlack = branchPeak * (1 / 12) ** branchGamma;
    assertClose(
        calculateBlackLevelLift(branchBlack, branchPeak, branchGamma),
        0.5,
        'beta branch endpoint',
        { relative: 2e-15, absolute: 2e-16 }
    );
    assert.equal(
        calculateBlackLevelLift(nextUp(branchBlack), branchPeak, branchGamma),
        0.5
    );
    const materiallyHighBlack = branchBlack * Math.exp(2 * branchGamma * 1e-9);
    assert.throws(
        () => calculateBlackLevelLift(materiallyHighBlack, branchPeak, branchGamma),
        /low-light black-lift branch/
    );
    assert.equal(applyBlackLevelLift(-1, 0.5), 0);
    assert.throws(() => applyBlackLevelLift(0, nextUp(0.5)), RangeError);
});

test('10,000 exact beta-boundary cases tolerate floating-point rounding only', () => {
    const seed = MASTER_SEED ^ 0x5a5a5a5a;
    const random = new SeededRandom(seed);

    const regressionPeak = 686.7584059345592;
    const regressionGamma = 1.8023154569789768;
    const regressionBlack = regressionPeak * (1 / 12) ** regressionGamma;
    assert.equal(
        calculateBlackLevelLift(regressionBlack, regressionPeak, regressionGamma),
        0.5
    );
    assert.throws(
        () => calculateBlackLevelLift(
            nextDown(Number.MAX_VALUE),
            Number.MAX_VALUE,
            Number.MIN_VALUE
        ),
        RangeError,
        'the capped tolerance must reject a clearly invalid lift at extreme gamma'
    );
    assert.throws(
        () => calculateBlackLevelLift(
            6.539082960226318e296,
            6.5390829602263186e296,
            4.5750949127732913e-14
        ),
        /low-light black-lift branch/,
        'near-equal logs must not hide a genuinely invalid tiny-gamma lift'
    );

    for (let index = 0; index < 10_000; index += 1) {
        const peakNits = random.logUniform(1e-250, 1e250);
        const systemGamma = random.between(0.6, 2.5);
        const blackNits = peakNits * (1 / 12) ** systemGamma;
        const tuple = { peakNits, systemGamma, blackNits };
        const context = diagnostic(seed, index, tuple);
        const beta = calculateBlackLevelLift(blackNits, peakNits, systemGamma);

        assert.ok(beta <= 0.5, `${context}, beta exceeded branch boundary`);
        assertClose(beta, 0.5, `${context}, exact boundary`, {
            relative: 2e-12,
            absolute: 2e-15
        });

        const materiallyHighBlack = blackNits * Math.exp(2 * systemGamma * 1e-9);
        assert.throws(
            () => calculateBlackLevelLift(
                materiallyHighBlack,
                peakNits,
                systemGamma
            ),
            /low-light black-lift branch/,
            `${context}, materially high black level was accepted`
        );
    }
});

test('10,000 Lambertian conversions obey units, linearity, bounds, and monotonicity', () => {
    const seed = MASTER_SEED ^ 0x66666666;
    const random = new SeededRandom(seed);

    for (let index = 0; index < 10_000; index += 1) {
        const roomLux = random.between(0, 1_000_000);
        const reflectivity = random.unit();
        const higherLux = roomLux + random.between(0, 1_000_000);
        const higherReflectivity = reflectivity + random.unit() * (1 - reflectivity);
        const tuple = { roomLux, reflectivity, higherLux, higherReflectivity };
        const context = diagnostic(seed, index, tuple);
        const actual = calculateSurroundLuminance(roomLux, reflectivity);
        const expected = roomLux * reflectivity / Math.PI;

        assertClose(actual, expected, context, { relative: 2e-15, absolute: 2e-15 });
        assert.ok(actual >= 0 && actual <= roomLux / Math.PI, `${context}, bounds`);
        assertNondecreasing(
            actual,
            calculateSurroundLuminance(higherLux, reflectivity),
            `${context}, lux monotonicity`
        );
        assertNondecreasing(
            actual,
            calculateSurroundLuminance(roomLux, higherReflectivity),
            `${context}, reflectivity monotonicity`
        );
    }
});

test('total-range endpoints and exact neighboring values remain accepted end to end', () => {
    const peakNits = 1000;
    const systemGamma = 1.2;
    const blackNits = 0.005;
    const beta = calculateBlackLevelLift(blackNits, peakNits, systemGamma);
    const signals = [
        TOTAL_RANGE_MIN,
        nextUp(TOTAL_RANGE_MIN),
        nextDown(0),
        -0,
        nextUp(0),
        nextDown(0.5),
        0.5,
        nextUp(0.5),
        nextDown(1),
        1,
        nextUp(1),
        nextDown(TOTAL_RANGE_MAX),
        TOTAL_RANGE_MAX
    ];

    let previous = -Infinity;
    for (const signal of signals) {
        const actual = calculateSignalLuminance(signal, peakNits, systemGamma, beta);
        assert.ok(Number.isFinite(actual) && actual >= 0, `signal=${signal}`);
        assertClose(
            actual,
            oracleLuminance(signal, peakNits, systemGamma, beta),
            `total-range signal=${signal}`,
            { relative: 2e-12, absolute: 2e-13 }
        );
        assertNondecreasing(previous, actual, `ordered total-range signal=${signal}`);
        previous = actual;
    }
});

test('subnormal and large finite inputs are either representable or rejected explicitly', () => {
    for (const peakNits of [Number.MIN_VALUE, nextUp(Number.MIN_VALUE), Number.MAX_VALUE]) {
        const actual = calculateBaseSystemGamma(peakNits, true);
        const expected = stableOracleBaseGamma(peakNits);
        assert.ok(Number.isFinite(actual) && actual > 0, `peak=${peakNits}`);
        assertClose(actual, expected, `extreme peak=${peakNits}`, {
            relative: 3e-13,
            absolute: Number.MIN_VALUE
        });
    }

    for (const surroundNits of [Number.MIN_VALUE, nextUp(Number.MIN_VALUE), Number.MAX_VALUE]) {
        const actual = calculateSurroundGammaFactor(surroundNits);
        const expected = stableOracleSurroundFactor(surroundNits);
        assert.ok(Number.isFinite(actual) && actual > 0, `surround=${surroundNits}`);
        assertClose(actual, expected, `extreme surround=${surroundNits}`, {
            relative: 3e-13,
            absolute: Number.MIN_VALUE
        });
    }

    const representableBeta = calculateBlackLevelLift(Number.MIN_VALUE, 1e100, 100);
    assert.ok(Number.isFinite(representableBeta) && representableBeta > 0);
    assertClose(
        representableBeta,
        stableOracleBeta(Number.MIN_VALUE, 1e100, 100),
        'log-domain black ratio',
        { relative: 3e-13, absolute: Number.MIN_VALUE }
    );
    assert.throws(
        () => calculateBlackLevelLift(Number.MIN_VALUE, Number.MAX_VALUE, 0.1),
        /too small to calculate black lift/
    );

    assert.equal(calculateSurroundLuminance(Number.MIN_VALUE, 1), 0);
    assert.ok(Number.isFinite(inverseHlgOetf(Number.MIN_VALUE)));
    assert.throws(
        () => calculateSignalLuminance(TOTAL_RANGE_MAX, Number.MAX_VALUE, 1.2),
        /outside the range this calculator can compute/
    );
});

test('10,000 arbitrary finite IEEE-754 tuples never leak NaN or unexpected infinity', () => {
    const seed = MASTER_SEED ^ 0x77777777;
    const random = new SeededRandom(seed);
    const inverseOverflowSignal = ORACLE_C + ORACLE_A * (
        Math.log(Number.MAX_VALUE) + Math.log(12)
    );

    for (let index = 0; index < 10_000; index += 1) {
        const rawSignal = randomFiniteDouble(random);
        const inverseSignal = positiveFinite(randomFiniteDouble(random));
        const peakNits = positiveFinite(randomFiniteDouble(random));
        const surroundNits = positiveFinite(randomFiniteDouble(random));
        const systemGamma = positiveFinite(randomFiniteDouble(random));
        const beta = random.unit() * 0.5;
        const reflectivity = random.unit();
        const blackNits = peakNits * random.unit();
        const forceExtended = random.boolean();
        const tuple = {
            rawSignal,
            inverseSignal,
            peakNits,
            surroundNits,
            systemGamma,
            beta,
            reflectivity,
            blackNits,
            forceExtended
        };
        const context = diagnostic(seed, index, tuple);

        const baseGamma = calculateBaseSystemGamma(peakNits, forceExtended);
        const surroundFactor = calculateSurroundGammaFactor(surroundNits);
        const gamma = calculateSystemGamma(peakNits, surroundNits, forceExtended);
        assert.ok(Number.isFinite(baseGamma) && baseGamma > 0, `${context}, base gamma`);
        assert.ok(
            Number.isFinite(surroundFactor) && surroundFactor > 0,
            `${context}, surround factor`
        );
        assert.ok(
            Number.isFinite(gamma.effectiveGamma) && gamma.effectiveGamma > 0,
            `${context}, effective gamma`
        );

        const lifted = applyBlackLevelLift(rawSignal, beta);
        assert.ok(Number.isFinite(lifted) && lifted >= 0, `${context}, lifted signal`);

        const inverse = inverseHlgOetf(inverseSignal);
        assert.ok(!Number.isNaN(inverse), `${context}, inverse returned NaN`);
        if (inverseSignal <= inverseOverflowSignal) {
            assert.ok(Number.isFinite(inverse), `${context}, premature inverse overflow`);
        } else {
            assert.equal(inverse, Infinity, `${context}, inverse overflow classification`);
        }

        const surround = calculateSurroundLuminance(peakNits, reflectivity);
        assert.ok(Number.isFinite(surround) && surround >= 0, `${context}, Lambertian result`);

        try {
            const calculatedBeta = calculateBlackLevelLift(
                blackNits,
                peakNits,
                systemGamma
            );
            assert.ok(
                Number.isFinite(calculatedBeta)
                    && calculatedBeta >= 0
                    && calculatedBeta <= 0.5,
                `${context}, accepted black lift`
            );
        } catch (error) {
            assert.ok(error instanceof RangeError, `${context}, unexpected black-lift error`);
        }

        try {
            const luminance = calculateSignalLuminance(
                rawSignal,
                peakNits,
                systemGamma,
                beta
            );
            assert.ok(
                Number.isFinite(luminance) && luminance >= 0,
                `${context}, accepted luminance`
            );
        } catch (error) {
            assert.ok(error instanceof RangeError, `${context}, unexpected luminance error`);
        }
    }
});

test('stable inverse OETF passes the former premature-overflow interval', () => {
    const formerOverflow = ORACLE_C + ORACLE_A * Math.log(Number.MAX_VALUE);
    const representableLimit = formerOverflow + ORACLE_A * Math.log(12);
    const probe = 127.7;

    assert.ok(probe > formerOverflow && probe < representableLimit);
    const actual = inverseHlgOetf(probe);
    const expected = stableOracleInverseHlgOetf(probe);
    assert.ok(Number.isFinite(actual));
    assertClose(actual, expected, 'premature-overflow probe', {
        relative: 2e-13,
        absolute: 0
    });
    assert.ok(Number.isFinite(inverseHlgOetf(nextDown(representableLimit))));
    assert.equal(inverseHlgOetf(representableLimit + 0.01), Infinity);
    assert.throws(
        () => calculateSignalLuminance(representableLimit + 0.01, 1000, 1.2),
        /outside the range this calculator can compute/
    );
});

test('invalid types, NaN, infinities, and invalid numeric domains are rejected', () => {
    const invalidNumbers = [
        undefined,
        null,
        '1',
        true,
        {},
        [],
        1n,
        Symbol('number'),
        NaN,
        Infinity,
        -Infinity
    ];

    for (const value of invalidNumbers) {
        const label = serialize(value);
        assert.throws(() => inverseHlgOetf(value), RangeError, `inverse ${label}`);
        assert.throws(() => calculateBaseSystemGamma(value), RangeError, `peak ${label}`);
        assert.throws(() => calculateSurroundGammaFactor(value), RangeError, `surround ${label}`);
        assert.throws(
            () => calculateSurroundLuminance(value, 0.5),
            RangeError,
            `lux ${label}`
        );
        assert.throws(
            () => calculateSurroundLuminance(1, value),
            RangeError,
            `reflectivity ${label}`
        );
        assert.throws(
            () => calculateBlackLevelLift(value, 1000, 1.2),
            RangeError,
            `black ${label}`
        );
        assert.throws(
            () => calculateBlackLevelLift(0.005, value, 1.2),
            RangeError,
            `black peak ${label}`
        );
        assert.throws(
            () => calculateBlackLevelLift(0.005, 1000, value),
            RangeError,
            `black gamma ${label}`
        );
        assert.throws(() => applyBlackLevelLift(value, 0), RangeError, `lift signal ${label}`);
        assert.throws(() => applyBlackLevelLift(0, value), RangeError, `lift beta ${label}`);
        assert.throws(
            () => calculateSignalLuminance(value, 1000, 1.2),
            RangeError,
            `luminance signal ${label}`
        );
    }

    assert.throws(() => inverseHlgOetf(-Number.MIN_VALUE), RangeError);
    assert.throws(() => calculateBaseSystemGamma(0), RangeError);
    assert.throws(() => calculateBaseSystemGamma(-1), RangeError);
    assert.throws(() => calculateSurroundGammaFactor(0), RangeError);
    assert.throws(() => calculateSurroundGammaFactor(-1), RangeError);
    assert.throws(() => calculateSurroundLuminance(-1, 0.5), RangeError);
    assert.throws(() => calculateSurroundLuminance(1, nextDown(0)), RangeError);
    assert.throws(() => calculateSurroundLuminance(1, nextUp(1)), RangeError);
    assert.throws(() => calculateBlackLevelLift(-1, 1000, 1.2), RangeError);
    assert.throws(() => calculateBlackLevelLift(1000, 1000, 1.2), RangeError);
    assert.throws(() => applyBlackLevelLift(0, nextDown(0)), RangeError);
    assert.throws(() => applyBlackLevelLift(0, nextUp(0.5)), RangeError);
});

test('generated graph paths preserve logarithmic bounds and both strict discontinuities', () => {
    const svg = fs.readFileSync(
        path.join(projectRoot, 'extended_gamma_formula_comparison.svg'),
        'utf8'
    );
    const strictPaths = [...svg.matchAll(
        /<path class="strict strict-segment" d="([^"]+)"\/>/g
    )].map((match) => match[1]);
    const extendedPath = svg.match(/<path class="extended" d="([^"]+)"\/>/)[1];

    assert.equal(strictPaths.length, 3);

    function points(pathData) {
        return [...pathData.matchAll(/[ML] (-?[\d.]+) (-?[\d.]+)/g)]
            .map((match) => [Number(match[1]), Number(match[2])]);
    }

    function graphX(peakNits) {
        return 46 + (Math.log10(peakNits) - Math.log10(100))
            / (Math.log10(10000) - Math.log10(100)) * 328;
    }

    function graphY(gamma) {
        return 44 + (1.8 - gamma) / (1.8 - 0.8) * 144;
    }

    // Test the segments the browser draws as well as their endpoints. Fewer
    // vertices are safe on a straight line than on the magnified difference.
    function checkInterpolation(segment, low, high, ordinate) {
        assert.ok(segment.length >= 2);
        for (let i = 1; i < segment.length; i++) {
            const peak = low * (high / low) ** ((i - 0.5) / (segment.length - 1));
            const midpoint = (segment[i - 1][1] + segment[i][1]) / 2;
            assertClose(midpoint, ordinate(peak), 'interpolated y', { relative: 0, absolute: 0.015 });
        }
    }

    const pathPoints = strictPaths.map(points);
    const extendedPoints = points(extendedPath);
    // Verify the actual samples against the independent formula on each branch.
    const ranges = [[100, 400, true], [400, 2000, false], [2000, 10000, true], [100, 10000, true]];
    for (const [i, segment] of [...pathPoints, extendedPoints].entries()) {
        const [low, high, extended] = ranges[i];
        checkInterpolation(segment, low, high, peak => graphY(oracleBaseGamma(peak, extended)));
        for (const [index, [px, py]] of segment.entries()) {
            const peak = index === segment.length - 1 ? high : low * (high / low) ** (index / (segment.length - 1));
            assertClose(px, graphX(peak), 'sample x', { relative: 0, absolute: 5e-5 });
            assertClose(py, graphY(oracleBaseGamma(peak, extended)), 'sample y', { relative: 0, absolute: 5e-5 });
        }
        for (let index = 1; index < segment.length; index += 1) {
            assert.ok(segment[index - 1][0] < segment[index][0], 'graph x must increase');
            assert.ok(segment[index - 1][1] > segment[index][1], 'gamma graph y must decrease');
        }
    }

    const difference = svg.match(/<path class="difference" d="([^"]+)"\/>/)[1];
    assert.equal(difference.match(/M/g).length, 3, 'difference has three separate branches');
    const middle = points(difference);
    checkInterpolation(middle, 400, 2000, peak =>
        318 - (oracleBaseGamma(peak, true) - oracleBaseGamma(peak, false)) * 78 / 0.012);
    for (const [i, [px, py]] of middle.entries()) {
        const peak = 400 * 5 ** (i / (middle.length - 1));
        const delta = oracleBaseGamma(peak, true) - oracleBaseGamma(peak, false);
        assertClose(px, graphX(peak), 'difference x', { relative: 0, absolute: 5e-5 });
        assertClose(py, 318 - delta * 78 / 0.012, 'difference y', { relative: 0, absolute: 5e-5 });
    }

    const expectedEndpoints = [
        [100, oracleBaseGamma(100, true)],
        [400, oracleBaseGamma(400, true)],
        [400, oracleBaseGamma(400, false)],
        [2000, oracleBaseGamma(2000, false)],
        [2000, oracleBaseGamma(2000, true)],
        [10000, oracleBaseGamma(10000, true)]
    ];
    const actualEndpoints = [
        pathPoints[0][0],
        pathPoints[0].at(-1),
        pathPoints[1][0],
        pathPoints[1].at(-1),
        pathPoints[2][0],
        pathPoints[2].at(-1)
    ];

    for (let index = 0; index < expectedEndpoints.length; index += 1) {
        const [peakNits, gamma] = expectedEndpoints[index];
        const [pointX, pointY] = actualEndpoints[index];
        assertClose(pointX, graphX(peakNits), `graph endpoint x ${peakNits}`, {
            relative: 0,
            absolute: 5e-5
        });
        assertClose(pointY, graphY(gamma), `graph endpoint y ${peakNits}`, {
            relative: 0,
            absolute: 5e-5
        });
    }

    assert.notEqual(pathPoints[0].at(-1)[1], pathPoints[1][0][1]);
    assert.notEqual(pathPoints[1].at(-1)[1], pathPoints[2][0][1]);
    assertClose(extendedPoints[0][0], graphX(100), 'extended graph minimum x', {
        relative: 0,
        absolute: 5e-5
    });
    assertClose(extendedPoints.at(-1)[0], graphX(10000), 'extended graph maximum x', {
        relative: 0,
        absolute: 5e-5
    });
});
