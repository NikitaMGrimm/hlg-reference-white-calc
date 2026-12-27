// The same limits apply to typed measurements and to both kinds of stepper.
export function numberBounds(input) {
    return {
        min: input.min === '' ? -Infinity : Number(input.min),
        max: input.max === '' ? Infinity : Number(input.max),
        exclusiveMin: input.dataset.exclusiveMin !== undefined
    };
}

export function parseMeasurement(raw) {
    const value = Number(raw);
    // Number("1e-500") becomes 0, which would silently disable black lift.
    if (value === 0 && /[1-9]/.test(raw.split(/[eE]/, 1)[0])) {
        return NaN;
    }
    return raw.trim() === '' ? NaN : value;
}

export function steppedValue(input, direction) {
    const { min, max, exclusiveMin } = numberBounds(input);
    const delta = Number(input.dataset.stepDelta);
    const current = input.valueAsNumber;
    if (!Number.isFinite(current)) {
        return Number(input.defaultValue);
    }

    // Drop addition noise from decimal increments before enforcing the endpoints.
    const sum = current + direction * delta;
    if (sum === current) {
        return null;
    }
    const stepped = Number(sum.toPrecision(15));
    // Match the rounded sum to the full-precision signal limits on the way back.
    let next = stepped;
    if (stepped <= Number(min.toPrecision(15))) {
        next = min;
    } else if (stepped >= Number(max.toPrecision(15))) {
        next = max;
    }
    if ((exclusiveMin && next === min) || direction * (next - current) <= 0) {
        return null;
    }
    return next;
}

export function formatNumber(value, fixedDigits) {
    const magnitude = Math.abs(value);
    // Preserve at least three significant digits for near-black readings.
    if (magnitude > 0 && (magnitude < 10 ** (2 - fixedDigits) || magnitude >= 1e9)) {
        return Number(value.toPrecision(6)).toString();
    }
    return value.toFixed(fixedDigits);
}

// Keep small nonzero values distinguishable without trailing zeros in headings.
export function compactNumber(value, digits = 2) {
    return String(Number(Math.abs(value) < 10 ** -digits ? value.toPrecision(3) : value.toFixed(digits)));
}
