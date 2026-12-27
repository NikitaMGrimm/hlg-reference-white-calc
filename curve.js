import { matchesCode, nearestCode, signalFromCode } from './calculator.js';
import { compactNumber, formatNumber } from './numbers.js';

// Shared by the generated chart and its live peak marker (400 × 372 viewBox).
export const gammaAxes = {
    left: 46, right: 374,
    x: peak => 46 + 164 * (Math.log10(peak) - 2),
    deltaY: delta => 318 - delta / 0.012 * 78
};

function element(name, attributes, content) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    return node;
}

const min = signalFromCode(4);
const max = signalFromCode(1019);

function axis(limit, logarithmic) {
    if (logarithmic) {
        const top = Math.ceil(Math.log10(limit));
        // Log zero is undefined. Label the bottom tick as a floor.
        const ticks = Array.from({ length: 9 }, (_, i) => 10 ** (top - 8 + i));
        return { ticks, fraction: n => Math.max(0, 1 + (Math.log10(n) - top) / 8) };
    }
    const magnitude = 10 ** Math.floor(Math.log10(limit / 4));
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * magnitude * 4 >= limit) * magnitude;
    return { ticks: [0, step, 2 * step, 3 * step, 4 * step], fraction: n => n / (step * 4) };
}

function tickLabel(n) {
    if (n > 0 && (n < 0.0001 || n >= 1e5)) return Number(n.toPrecision(3)).toExponential().replace('+', '');
    return n >= 1000 ? n.toLocaleString('en-US') : String(Number(n.toPrecision(4)));
}

export function createCurve(useCode) {
    const container = document.getElementById('curve');
    const section = container.closest('details');
    const plot = document.getElementById('plot');
    const actions = document.querySelector('.probe-actions');
    const signalLabel = document.getElementById('probeSignal');
    const nitsLabel = document.getElementById('probeNits');
    const cursor = element('g', {});
    const guide = element('path', { fill: 'none', stroke: 'var(--ink)', 'stroke-dasharray': '4 3' });
    const dot = element('circle', { r: 6, fill: 'var(--ink)', stroke: 'var(--paper)', 'stroke-width': 2 });
    cursor.append(guide, dot);
    const linePath = element('path', { class: 'eotf', stroke: 'var(--accent)', 'stroke-width': 2.5, fill: 'none' });
    let data;
    let drawn;
    let points;
    let selectedCode = null;
    const top = 17;
    let left, width, bottom, x, y;

    function select(code) {
        if (!data) return;
        selectedCode = code === null ? null : Math.max(4, Math.min(code, 1019));
        const signal = selectedCode === null ? data.signal : signalFromCode(selectedCode);
        const luminance = data.model.luminance(signal);
        const px = x(signal);
        const py = y(luminance);
        guide.setAttribute('d', 'M' + left + ' ' + py + 'H' + px + 'M' + px + ' ' + top + 'V' + bottom);
        dot.setAttribute('cx', px);
        dot.setAttribute('cy', py);
        const nearest = nearestCode(signal);
        let label = compactNumber(signal * 100) + '% HLG';
        if (data.showCodes) {
            label += (matchesCode(signal, nearest) ? ' · code ' : ' · nearest code ') + nearest;
        }
        signalLabel.textContent = label;
        nitsLabel.textContent = formatNumber(luminance, 2) + ' nits';
        actions.hidden = selectedCode === null;
        container.setAttribute('aria-valuenow', nearest);
        container.setAttribute('aria-valuetext', signalLabel.textContent + ', ' + nitsLabel.textContent);
    }

    function point(signal) {
        return x(signal).toFixed(2) + ' ' + y(data.model.luminance(signal)).toFixed(2);
    }

    function drawAxes(available, height) {
        left = 50;
        width = available - left - 11;
        bottom = height - 26;
        const { model, logarithmic } = data;
        const { ticks, fraction } = axis(model.luminance(max), logarithmic);
        if (!ticks.every(Number.isFinite) || !(ticks[1] > 0)) throw new RangeError();
        x = s => left + (s - min) / (max - min) * width;
        y = n => bottom - fraction(n) * (bottom - top);
        const line = (x1, y1, x2, y2) =>
            element('line', { x1, y1, x2, y2, stroke: 'var(--rule)' });
        const label = (x, y, text, anchor) => element('text', { x, y, 'text-anchor': anchor }, text);
        const fragment = document.createDocumentFragment();
        fragment.append(element('rect', {
            x: x(1), y: top, width: x(max) - x(1), height: bottom - top, fill: 'var(--field)'
        }));
        for (const tick of ticks) {
            const floor = logarithmic && tick === ticks[0] ? '≤' : '';
            fragment.append(line(left, y(tick), x(max), y(tick)),
                label(left - 6, y(tick) + 4, floor + tickLabel(tick), 'end'));
        }
        for (const s of [0, 0.25, 0.5, 0.75, 1]) {
            fragment.append(line(x(s), top, x(s), bottom), label(x(s), bottom + 20, s * 100, 'middle'));
        }

        // The transfer curve depends on the display, not the signal being inspected.
        points = Array.from({ length: 1016 }, (_, i) => point(signalFromCode(i + 4)));
        plot.replaceChildren(fragment, linePath, cursor);
    }

    function draw() {
        if (!data || !section.open) return;
        const available = container.clientWidth;
        const height = container.clientHeight;
        if (!available || !height) return;
        const { model, logarithmic, signal } = data;
        const resized = !drawn || available !== drawn.available || height !== drawn.height;
        if (!resized && drawn.data === data) return;
        const previous = drawn?.data.model;
        const redraw = resized || logarithmic !== drawn.data.logarithmic ||
            model.peak !== previous.peak || model.beta !== previous.beta ||
            model.gamma.effectiveGamma !== previous.gamma.effectiveGamma;
        if (redraw) drawAxes(available, height);
        if (redraw || signal !== drawn.data.signal) {
            // Insert a continuous input between its two adjacent 10-bit samples.
            const nearest = nearestCode(signal);
            const sample = signalFromCode(nearest);
            let path = points;
            if (signal !== sample) {
                path = points.slice();
                path.splice(nearest - 4 + (signal > sample ? 1 : 0), 0, point(signal));
            }
            linePath.setAttribute('d', 'M' + path.join(' L'));
        }
        select(selectedCode);
        drawn = { data, available, height };
    }

    function render() {
        const hasResult = Boolean(data);
        try {
            draw();
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            data = null;
        }
        if (!data) {
            drawn = null;
            plot.replaceChildren();
            signalLabel.textContent = hasResult ? 'Curve is out of range' : '—';
            nitsLabel.textContent = '';
            actions.hidden = true;
            container.removeAttribute('aria-valuetext');
        }
        container.setAttribute('aria-disabled', String(!data));
        container.tabIndex = data ? 0 : -1;
    }

    function inspect(event) {
        const offset = event.clientX - container.getBoundingClientRect().left - left;
        const code = Math.round(4 + 1015 * offset / width);
        if (code !== selectedCode) select(code);
    }
    container.addEventListener('pointerdown', event => {
        if (!data || !event.isPrimary || event.button !== 0) return;
        container.setPointerCapture(event.pointerId);
        inspect(event);
    });
    container.addEventListener('pointermove', event => {
        if (container.hasPointerCapture(event.pointerId)) inspect(event);
    });
    container.addEventListener('keydown', event => {
        if (!data) return;
        const code = selectedCode ?? nearestCode(data.signal);
        const step = event.shiftKey ? 10 : 1;
        const keys = { ArrowRight: code + step, ArrowUp: code + step, ArrowLeft: code - step,
            ArrowDown: code - step, Home: 4, End: 1019, Escape: null };
        if (Object.hasOwn(keys, event.key)) {
            event.preventDefault();
            select(keys[event.key]);
        }
    });
    document.getElementById('clearPoint').addEventListener('click', () => select(null));
    document.getElementById('usePoint').addEventListener('click', () => useCode(selectedCode, data.model.peak));
    section.addEventListener('toggle', render);
    new ResizeObserver(render).observe(container);
    return (next, keepSelection = false) => {
        if (!keepSelection) selectedCode = null;
        data = next;
        render();
    };
}
