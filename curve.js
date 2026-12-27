import { nearestCode, signalFromCode } from './calculator.js';
import { formatNumber } from './numbers.js';

function element(name, attributes, content) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (content !== undefined) node.textContent = content;
    return node;
}

const min = signalFromCode(4);
const max = signalFromCode(1019);
const help = 'Tap or drag across the curve, or use the arrow keys to inspect codes.';

function axis(limit, logarithmic) {
    if (logarithmic) {
        const top = Math.ceil(Math.log10(limit));
        // Log zero is undefined. Show the floor explicitly on both axis and caption.
        const ticks = Array.from({ length: 5 }, (_, i) => 10 ** (top - 8 + i * 2));
        return { ticks, fraction: n => Math.max(0, 1 + (Math.log10(n) - top) / 8) };
    }
    const magnitude = 10 ** Math.floor(Math.log10(limit / 4));
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * magnitude * 4 >= limit) * magnitude;
    return { ticks: [0, step, 2 * step, 3 * step, 4 * step], fraction: n => n / (step * 4) };
}

function tickLabel(n) {
    if (n > 0 && (n < 0.001 || n >= 1e5)) return n.toExponential(0).replace('+', '');
    return String(Number(n.toPrecision(4)));
}

export function createCurve(useCode) {
    const container = document.getElementById('curve');
    const plot = document.getElementById('plot');
    const actions = document.querySelector('.probe-actions');
    const graphHelp = document.getElementById('graphHelp');
    const signalLabel = document.getElementById('probeSignal');
    const nitsLabel = document.getElementById('probeNits');
    const cursor = element('g', {});
    let data;
    let selectedCode = null;
    let left, width, bottom, x, y;

    function select(code) {
        if (!data) return;
        selectedCode = code === null ? null : Math.max(4, Math.min(code, 1019));
        const signal = selectedCode === null ? data.signal : signalFromCode(selectedCode);
        const luminance = data.model.luminance(signal);
        const px = x(signal);
        const py = y(luminance);
        cursor.replaceChildren(
            element('path', { d: 'M' + left + ' ' + py + 'H' + px + 'V' + bottom,
                fill: 'none', stroke: '#bc5716', 'stroke-dasharray': '4 3' }),
            element('circle', { cx: px, cy: py, r: 6, fill: '#ce631d', stroke: 'white', 'stroke-width': 2 })
        );
        const approximate = Math.abs(signalFromCode(nearestCode(signal)) - signal) > 1e-12;
        signalLabel.textContent = Number((signal * 100).toPrecision(6)) + '% · ' +
            (approximate ? 'nearest ' : '') + 'code ' + nearestCode(signal);
        nitsLabel.textContent = formatNumber(luminance, 2) + ' cd/m²';
        actions.hidden = selectedCode === null;
        container.setAttribute('aria-valuenow', nearestCode(signal));
        container.setAttribute('aria-valuetext', signalLabel.textContent + ', ' + nitsLabel.textContent);
    }

    function draw() {
        plot.replaceChildren();
        const available = container.clientWidth;
        if (!available || !data) return;
        left = 44;
        width = available - left - 11;
        bottom = container.clientHeight - 24;
        const top = 14;
        const { model, logarithmic } = data;
        const { ticks, fraction } = axis(model.luminance(max), logarithmic);
        if (!ticks.every(Number.isFinite) || !(ticks[1] > 0)) throw new RangeError();
        x = s => left + (s - min) / (max - min) * width;
        y = n => bottom - fraction(n) * (bottom - top);
        const line = (x1, y1, x2, y2, stroke = '#d8e3e6') =>
            element('line', { x1, y1, x2, y2, stroke });
        const label = (x, y, text, anchor) => element('text', { x, y, 'text-anchor': anchor }, text);
        const fragment = document.createDocumentFragment();
        fragment.append(element('rect', {
            x: x(1), y: top, width: x(max) - x(1), height: bottom - top, fill: '#fef3df'
        }));
        for (const tick of ticks) {
            fragment.append(line(left, y(tick), x(max), y(tick)),
                label(left - 6, y(tick) + 4, tickLabel(tick), 'end'));
        }
        for (const s of [0, 0.25, 0.5, 0.75, 1]) {
            const grid = line(x(s), top, x(s), bottom);
            if (s === 0.75) {
                grid.setAttribute('stroke', '#5a9994');
                grid.setAttribute('stroke-dasharray', '4 4');
            }
            fragment.append(grid, label(x(s), bottom + 18, s * 100, 'middle'));
        }

        // Include every 10-bit code and the exact continuous input in the plot.
        const samples = Array.from({ length: 1016 }, (_, i) => signalFromCode(i + 4));
        samples.push(data.signal);
        samples.sort((a, b) => a - b);
        const path = samples.map(s => x(s).toFixed(2) + ' ' + y(model.luminance(s)).toFixed(2)).join(' L');
        const curve = 'M' + path;
        fragment.append(
            element('path', { d: curve + ' V' + bottom + ' H' + left + ' Z', fill: '#008274', opacity: 0.09 }),
            element('path', { d: curve, stroke: '#00796d', 'stroke-width': 2.6, fill: 'none', 'stroke-linejoin': 'round' }),
            cursor
        );
        plot.append(fragment);
        graphHelp.textContent = help + ' Shading marks headroom above 100%.' +
            (logarithmic ? ' Values below ' + tickLabel(ticks[0]) + ' cd/m² sit on the baseline.' : '');
        select(selectedCode);
    }

    function update(next) {
        selectedCode = null;
        data = next;
        try {
            draw();
        } catch (error) {
            if (!(error instanceof RangeError)) throw error;
            data = null;
        }
        if (!data) {
            plot.replaceChildren();
            signalLabel.textContent = nitsLabel.textContent = '—';
            actions.hidden = true;
            graphHelp.textContent = next ? 'Curve outside the plottable range.' : 'Enter valid settings to see the curve.';
            container.removeAttribute('aria-valuetext');
        }
        container.setAttribute('aria-disabled', String(!data));
        container.tabIndex = data ? 0 : -1;
    }

    function inspect(event) {
        const offset = event.clientX - container.getBoundingClientRect().left - left;
        select(Math.round(4 + 1015 * offset / width));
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
    new ResizeObserver(draw).observe(container);
    return update;
}
