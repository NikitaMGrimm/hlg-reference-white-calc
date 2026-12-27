import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { calculateBaseSystemGamma } from '../hlg.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = path.join(root, 'extended_gamma_formula_comparison.svg');

const left = 46;
const right = 374;
const x = peak => left + (Math.log10(peak) - 2) / 2 * (right - left);
const y = gamma => 188 - (gamma - 0.8) * 144;
const deltaY = delta => 318 - delta / 0.012 * 78;
const format = value => Number(value.toFixed(4));

function pathData(from, to, ordinate) {
    // Include both boundaries exactly so each side of a jump can be drawn separately.
    const count = 180;
    return Array.from({ length: count }, (_, i) => {
        const peak = i === count - 1 ? to : from * (to / from) ** (i / (count - 1));
        return (i ? 'L ' : 'M ') + format(x(peak)) + ' ' + format(ordinate(peak));
    }).join(' ');
}

function horizontal(ticks, ordinate, decimals) {
    return ticks.map(tick => {
        const pos = format(ordinate(tick));
        const label = tick === 0 ? '0' : tick.toFixed(decimals);
        return `<path class="grid" d="M${left} ${pos}H${right}"/>
  <text x="39" y="${pos + 5}" text-anchor="end">${label}</text>`;
    }).join('\n  ');
}

export function buildSvg() {
    const extended = peak => calculateBaseSystemGamma(peak, true);
    const standard = peak => calculateBaseSystemGamma(peak, false);
    const difference = peak => deltaY(extended(peak) - standard(peak));
    const vertical = [100, 400, 1000, 2000, 10000].map(peak => {
        const pos = format(x(peak));
        return `<path class="grid" d="M${pos} 44V188 M${pos} 240V318"/>
  <text x="${pos}" y="340" text-anchor="middle">${peak.toLocaleString('en-US')}</text>`;
    }).join('\n  ');
    const markers = [400, 2000].map(peak =>
        `<circle class="open-marker" cx="${format(x(peak))}" cy="${deltaY(0)}" r="3.5"/>
  <circle class="filled-marker" cx="${format(x(peak))}" cy="${format(difference(peak))}" r="3.5"/>`
    ).join('\n  ');

    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="930" viewBox="0 0 400 372" role="img" aria-labelledby="chart-title chart-description">
  <title id="chart-title">HLG base gamma and the difference between Extended and BT.2100</title>
  <desc id="chart-description">Both plots use a logarithmic scale for display peak from 100 to 10,000 nits. The curves almost coincide. The lower plot magnifies the difference, Extended minus BT.2100, which is zero outside 400 to 2,000 nits. Filled endpoints show the difference at the limits. Open endpoints show the values just outside them.</desc>
  <style>
    :root { --ink: #171818; --muted: #565957; --paper: #fcfcfa; --grid: #cecfc9; --blue: #153fc4; --amber: #b94a05 }
    @media (prefers-color-scheme: dark) {
      :root { --ink: #f3f3ef; --muted: #bfc2bd; --paper: #111212; --grid: #414342; --blue: #92aeff; --amber: #ffaf73 }
    }
    text { fill: var(--muted); font: 14px "Helvetica Neue", Arial, sans-serif }
    .heading { fill: var(--ink); font-size: 15px; font-weight: bold }
    path { fill: none; stroke-width: 2.4 }
    .grid { stroke: var(--grid); stroke-width: 1 }
    .extended { stroke: var(--blue) }
    .strict { stroke: var(--amber); stroke-dasharray: 6 5 }
    .difference { stroke: var(--ink); stroke-width: 2 }
    .open-marker { fill: var(--paper); stroke: var(--ink); stroke-width: 1.6 }
    .filled-marker { fill: var(--ink) }
  </style>
  <rect width="400" height="372" fill="var(--paper)"/>
  <text x="0" y="18" class="heading">Base gamma</text>
  <path class="extended key" d="M144 13h25"/>
  <text x="176" y="18">Extended</text>
  <path class="strict" d="M267 13h25"/>
  <text x="300" y="18">BT.2100</text>
  ${vertical}
  ${horizontal([0.8, 1, 1.2, 1.4, 1.6, 1.8], y, 1)}
  <path class="extended" d="${pathData(100, 10000, peak => y(extended(peak)))}"/>
  <path class="strict strict-segment" d="${pathData(100, 400, peak => y(extended(peak)))}"/>
  <path class="strict strict-segment" d="${pathData(400, 2000, peak => y(standard(peak)))}"/>
  <path class="strict strict-segment" d="${pathData(2000, 10000, peak => y(extended(peak)))}"/>
  <text x="0" y="218" class="heading">Difference (Extended − BT.2100)</text>
  ${horizontal([0, 0.006, 0.012], deltaY, 3)}
  <path class="difference" d="M${left} 318H${format(x(400))} ${pathData(400, 2000, difference)} M${format(x(2000))} 318H${right}"/>
  ${markers}
  <text x="210" y="366" text-anchor="middle">Display peak (nits, log scale)</text>
</svg>
`;
}

const expected = buildSvg();
if (process.argv.includes('--check')) {
    if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, 'utf8') !== expected) {
        throw new Error('extended_gamma_formula_comparison.svg is out of date. Run node scripts/generate-gamma-comparison-svg.js.');
    }
} else {
    fs.writeFileSync(outputPath, expected);
}
