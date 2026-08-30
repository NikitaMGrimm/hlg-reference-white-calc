import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { calculateBaseSystemGamma } from '../hlg.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = path.join(root, 'extended_gamma_formula_comparison.svg');

const WIDTH = 1120;
const HEIGHT = 760;
const margin = { top: 72, right: 42, bottom: 112, left: 86 };
const plotWidth = WIDTH - margin.left - margin.right;
const plotHeight = HEIGHT - margin.top - margin.bottom;
const minPeak = 100;
const maxPeak = 10000;
const minGamma = 0.8;
const maxGamma = 1.8;
const decimalPlaces = 4;

function x(peak) {
    return margin.left + (Math.log10(peak) - Math.log10(minPeak))
        / (Math.log10(maxPeak) - Math.log10(minPeak)) * plotWidth;
}

function y(gamma) {
    return margin.top + (maxGamma - gamma) / (maxGamma - minGamma) * plotHeight;
}

function format(value) {
    return Number(value.toFixed(decimalPlaces));
}

function samples(from, to, forceExtended, count = 180) {
    return Array.from({ length: count }, (_, index) => {
        const progress = index / (count - 1);
        const peak = from * (to / from) ** progress;
        return [x(peak), y(calculateBaseSystemGamma(peak, forceExtended))];
    });
}

function pathFrom(points) {
    return points.map(([pointX, pointY], index) => `${index === 0 ? 'M' : 'L'} ${format(pointX)} ${format(pointY)}`).join(' ');
}

function circle(peak, gamma, classes) {
    return `<circle class="${classes}" cx="${format(x(peak))}" cy="${format(y(gamma))}" r="5.5"/>`;
}

function text(pointX, pointY, value, attributes = '') {
    return `<text x="${format(pointX)}" y="${format(pointY)}" ${attributes}>${value}</text>`;
}

export function buildSvg() {
    const extended = samples(minPeak, maxPeak, true);
    // Separate paths preserve BT.2100's two discontinuities instead of drawing
    // a fictitious interpolation between the one-sided values.
    const strictLow = samples(minPeak, 400, true);
    const strictMiddle = samples(400, 2000, false);
    const strictHigh = samples(2000, maxPeak, true);
    const gamma400Strict = calculateBaseSystemGamma(400, false);
    const gamma400Extended = calculateBaseSystemGamma(400, true);
    const gamma2000Strict = calculateBaseSystemGamma(2000, false);
    const gamma2000Extended = calculateBaseSystemGamma(2000, true);
    const xTicks = [100, 200, 400, 1000, 2000, 4000, 10000];
    const yTicks = [0.8, 1.0, 1.2, 1.4, 1.6, 1.8];

    const xGrid = xTicks.map((peak) => `<line class="grid" x1="${format(x(peak))}" y1="${margin.top}" x2="${format(x(peak))}" y2="${HEIGHT - margin.bottom}"/>`).join('\n    ');
    const yGrid = yTicks.map((gamma) => `<line class="grid" x1="${margin.left}" y1="${format(y(gamma))}" x2="${WIDTH - margin.right}" y2="${format(y(gamma))}"/>`).join('\n    ');
    const xLabels = xTicks.map((peak) => text(x(peak), HEIGHT - margin.bottom + 28, peak.toLocaleString('en-US'), 'class="tick-label" text-anchor="middle"')).join('\n    ');
    const yLabels = yTicks.map((gamma) => text(margin.left - 12, y(gamma) + 5, gamma.toFixed(1), 'class="tick-label" text-anchor="end"')).join('\n    ');

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="chart-title chart-description">
  <title id="chart-title">HLG base gamma: BT.2100 strict piecewise versus forced extended formula</title>
  <desc id="chart-description">Logarithmic nominal HLG peak luminance from 100 to 10,000 cd per square metre versus dimensionless base gamma. The blue strict curve uses the extended formula below 400 and above 2,000 cd per square metre and the standard formula inclusively between them. Open and filled circles show the two one-sided values at each discontinuity. The orange dashed curve uses the extended formula at all peaks.</desc>
  <style>
    .background { fill: #fff; }
    .grid { stroke: #d6dde1; stroke-width: 1; }
    .axis { stroke: #26333d; stroke-width: 1.5; }
    .boundary { stroke: #6e9fc7; stroke-width: 1.5; stroke-dasharray: 5 5; }
    .strict { fill: none; stroke: #1f77b4; stroke-width: 3.5; stroke-linecap: round; stroke-linejoin: round; }
    .extended { fill: none; stroke: #d65f00; stroke-width: 3.5; stroke-dasharray: 11 7; stroke-linecap: round; }
    .open-marker { fill: #fff; stroke: #1f77b4; stroke-width: 3; }
    .filled-marker { fill: #1f77b4; stroke: #1f77b4; stroke-width: 2; }
    text { fill: #26333d; font-family: Arial, sans-serif; }
    .title { font-size: 25px; font-weight: 700; }
    .axis-label { font-size: 18px; font-weight: 600; }
    .tick-label { font-size: 15px; }
    .annotation { font-size: 14px; font-weight: 600; }
    .legend-label { font-size: 16px; }
  </style>
  <rect class="background" width="100%" height="100%"/>
  ${xGrid}
  ${yGrid}
  <line class="boundary" x1="${format(x(400))}" y1="${margin.top}" x2="${format(x(400))}" y2="${HEIGHT - margin.bottom}"/>
  <line class="boundary" x1="${format(x(2000))}" y1="${margin.top}" x2="${format(x(2000))}" y2="${HEIGHT - margin.bottom}"/>
  <path class="extended" d="${pathFrom(extended)}"/>
  <path class="strict strict-segment" d="${pathFrom(strictLow)}"/>
  <path class="strict strict-segment" d="${pathFrom(strictMiddle)}"/>
  <path class="strict strict-segment" d="${pathFrom(strictHigh)}"/>
  ${circle(400, gamma400Extended, 'open-marker')}
  ${circle(400, gamma400Strict, 'filled-marker')}
  ${circle(2000, gamma2000Strict, 'filled-marker')}
  ${circle(2000, gamma2000Extended, 'open-marker')}
  <line class="axis" x1="${margin.left}" y1="${HEIGHT - margin.bottom}" x2="${WIDTH - margin.right}" y2="${HEIGHT - margin.bottom}"/>
  <line class="axis" x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${HEIGHT - margin.bottom}"/>
  ${xLabels}
  ${yLabels}
  ${text(WIDTH / 2, 35, 'HLG base gamma: strict BT.2100 versus forced extended formula', 'class="title" text-anchor="middle"')}
  <text x="${WIDTH / 2}" y="${HEIGHT - 28}" class="axis-label" text-anchor="middle">Nominal HLG peak luminance L<tspan baseline-shift="sub" font-size="13">W</tspan> (cd/m², logarithmic scale)</text>
  ${text(25, HEIGHT / 2, 'Base gamma γ (dimensionless)', 'class="axis-label" text-anchor="middle" transform="rotate(-90 25 ' + HEIGHT / 2 + ')"')}
  ${text(x(400), margin.top + 22, '400', 'class="annotation" text-anchor="middle"')}
  ${text(x(2000), margin.top + 22, '2,000', 'class="annotation" text-anchor="middle"')}
  ${text((x(400) + x(2000)) / 2, margin.top + 44, 'strict standard-formula range (inclusive)', 'class="annotation" text-anchor="middle"')}
  <g transform="translate(110 180)">
    <rect x="-12" y="-25" width="350" height="70" rx="4" fill="#fff" stroke="#aeb7bd"/>
    <path class="strict" d="M 4 0 L 47 0"/>
    ${text(60, 6, 'Strict BT.2100 piecewise base gamma', 'class="legend-label"')}
    <path class="extended" d="M 4 27 L 47 27"/>
    ${text(60, 33, 'Forced extended formula at all peaks', 'class="legend-label"')}
  </g>
</svg>
`;
}

function main() {
    const expected = buildSvg();
    if (process.argv.includes('--check')) {
        if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, 'utf8') !== expected) {
            throw new Error('extended_gamma_formula_comparison.svg is out of date. Run node scripts/generate-gamma-comparison-svg.js.');
        }
        return;
    }
    fs.writeFileSync(outputPath, expected);
}

main();
