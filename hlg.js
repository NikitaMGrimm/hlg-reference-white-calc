(function (root, factory) {
    const api = factory();

    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.HLGMath = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const A_HLG = 0.17883277;
    const B_HLG = 1.0 - 4.0 * A_HLG;
    const C_HLG = 0.5 - A_HLG * Math.log(4.0 * A_HLG);
    const LW_REF_NITS_GAMMA = 1000.0;
    const GAMMA_REF_BASE_HLG = 1.2;
    const KAPPA_HLG = 1.111;
    const L_AMB_REF_NITS_GAMMA = 5.0;
    const MU_HLG = 0.98;
    const HLG_EXTENDED_RANGE_SIGNAL = (1019.0 - 64.0) / (940.0 - 64.0);

    function requireFinite(name, value) {
        if (!Number.isFinite(value)) {
            throw new RangeError(`${name} must be a finite number.`);
        }
    }

    function requirePositive(name, value) {
        requireFinite(name, value);
        if (value <= 0.0) {
            throw new RangeError(`${name} must be greater than zero.`);
        }
    }

    function inverseHlgOetf(ePrime) {
        requireFinite('HLG signal', ePrime);
        if (ePrime < 0.0) {
            throw new RangeError('HLG signal must be non-negative.');
        }

        if (ePrime <= 0.5) {
            return (ePrime ** 2) / 3.0;
        }

        return (Math.exp((ePrime - C_HLG) / A_HLG) + B_HLG) / 12.0;
    }

    function calculateSurroundLuminance(roomLux, reflectivity) {
        requireFinite('Room illuminance', roomLux);
        requireFinite('Surround reflectivity', reflectivity);

        if (roomLux < 0.0) {
            throw new RangeError('Room illuminance must be non-negative.');
        }
        if (reflectivity < 0.0 || reflectivity > 1.0) {
            throw new RangeError('Surround reflectivity must be between 0 and 1.');
        }

        return (roomLux * reflectivity) / Math.PI;
    }

    function calculateBaseSystemGamma(peakNits, forceExtended = false) {
        requirePositive('Nominal peak luminance', peakNits);

        if (!forceExtended && peakNits >= 400.0 && peakNits <= 2000.0) {
            return GAMMA_REF_BASE_HLG
                + 0.42 * Math.log10(peakNits / LW_REF_NITS_GAMMA);
        }

        return GAMMA_REF_BASE_HLG
            * Math.pow(KAPPA_HLG, Math.log2(peakNits / LW_REF_NITS_GAMMA));
    }

    function calculateSurroundGammaFactor(surroundNits) {
        requirePositive('Surround luminance', surroundNits);

        return Math.pow(
            MU_HLG,
            Math.log2(surroundNits / L_AMB_REF_NITS_GAMMA)
        );
    }

    function calculateSystemGamma(peakNits, surroundNits, forceExtended = false) {
        const baseGamma = calculateBaseSystemGamma(peakNits, forceExtended);
        const surroundFactor = calculateSurroundGammaFactor(surroundNits);
        const effectiveGamma = baseGamma * surroundFactor;

        requirePositive('Effective system gamma', effectiveGamma);

        return Object.freeze({
            baseGamma,
            surroundFactor,
            effectiveGamma
        });
    }

    function calculateBlackLevelLift(blackNits, peakNits, systemGamma) {
        requireFinite('Black level luminance', blackNits);
        requirePositive('Nominal peak luminance', peakNits);
        requirePositive('System gamma', systemGamma);

        if (blackNits < 0.0) {
            throw new RangeError('Black level luminance must be non-negative.');
        }
        if (blackNits === 0.0) {
            return 0.0;
        }
        if (blackNits >= peakNits) {
            throw new RangeError(
                'Black level luminance must be lower than nominal peak luminance.'
            );
        }

        const beta = Math.sqrt(
            3.0 * Math.pow(blackNits / peakNits, 1.0 / systemGamma)
        );

        if (!Number.isFinite(beta) || beta > 0.5) {
            throw new RangeError(
                'Black level is too high for the HLG low-light black-lift branch.'
            );
        }

        return beta;
    }

    function applyBlackLevelLift(ePrime, beta) {
        requireFinite('HLG signal', ePrime);
        requireFinite('Black-level lift', beta);

        if (ePrime < 0.0) {
            throw new RangeError('HLG signal must be non-negative.');
        }
        if (beta < 0.0 || beta >= 1.0) {
            throw new RangeError('Black-level lift must be in the range [0, 1).');
        }

        return Math.max(0.0, (1.0 - beta) * ePrime + beta);
    }

    function calculateSignalLuminance(ePrime, peakNits, systemGamma, beta = 0.0) {
        requirePositive('Nominal peak luminance', peakNits);
        requirePositive('System gamma', systemGamma);

        const liftedSignal = applyBlackLevelLift(ePrime, beta);
        const sceneLinearSignal = inverseHlgOetf(liftedSignal);
        const luminance = peakNits * Math.pow(sceneLinearSignal, systemGamma);

        if (!Number.isFinite(luminance) || luminance < 0.0) {
            throw new RangeError('Calculated luminance is outside the supported domain.');
        }

        return luminance;
    }

    return Object.freeze({
        A_HLG,
        B_HLG,
        C_HLG,
        HLG_EXTENDED_RANGE_SIGNAL,
        applyBlackLevelLift,
        calculateBaseSystemGamma,
        calculateBlackLevelLift,
        calculateSignalLuminance,
        calculateSurroundGammaFactor,
        calculateSurroundLuminance,
        calculateSystemGamma,
        inverseHlgOetf
    });
}));
