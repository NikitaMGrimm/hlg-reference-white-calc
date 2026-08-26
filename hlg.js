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

    function inverseHlgOetf(ePrime) {
        if (ePrime <= (1.0 / Math.sqrt(3.0))) {
            return (ePrime ** 2) / 3.0;
        }

        return (Math.exp((ePrime - C_HLG) / A_HLG) + B_HLG) / 12.0;
    }

    function calculateBaseSystemGamma(peakNits, forceExtended = false) {
        if (!forceExtended && peakNits >= 400.0 && peakNits <= 2000.0) {
            return GAMMA_REF_BASE_HLG
                + 0.42 * Math.log10(peakNits / LW_REF_NITS_GAMMA);
        }

        return GAMMA_REF_BASE_HLG
            * Math.pow(KAPPA_HLG, Math.log2(peakNits / LW_REF_NITS_GAMMA));
    }

    function calculateSurroundGammaFactor(surroundNits) {
        return Math.pow(
            MU_HLG,
            Math.log2(surroundNits / L_AMB_REF_NITS_GAMMA)
        );
    }

    function calculateBlackLevelLift(blackNits, peakNits, systemGamma) {
        if (blackNits <= 0.0) {
            return 0.0;
        }

        return Math.sqrt(
            3.0 * Math.pow(blackNits / peakNits, 1.0 / systemGamma)
        );
    }

    function applyBlackLevelLift(ePrime, beta) {
        if (beta <= 0.0) {
            return ePrime;
        }

        return Math.max(0.0, (1.0 - beta) * ePrime + beta);
    }

    return Object.freeze({
        A_HLG,
        B_HLG,
        C_HLG,
        HLG_EXTENDED_RANGE_SIGNAL,
        calculateBaseSystemGamma,
        calculateBlackLevelLift,
        calculateSurroundGammaFactor,
        applyBlackLevelLift,
        inverseHlgOetf
    });
}));
