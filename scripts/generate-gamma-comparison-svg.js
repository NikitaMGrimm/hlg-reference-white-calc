import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { calculateBaseSystemGamma } from '../hlg.js';
import { gammaAxes } from '../curve.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = path.join(root, 'extended_gamma_formula_comparison.svg');

const { left, right, x, deltaY } = gammaAxes;
const y = gamma => 188 - (gamma - 0.8) * 144;
const format = value => Number(value.toFixed(4));

function pathData(from, to, count, ordinate) {
    // Include both boundaries exactly so each side of a jump can be drawn separately.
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

// The page and the standalone file share the same geometry and inherit their
// respective palettes. Only the magnified difference needs dense sampling.
export function chartContents() {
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

    return `<style>
    .gamma-image text { fill: var(--muted); font: 14px "Helvetica Neue", Helvetica, Arial, sans-serif }
    .gamma-image .heading { fill: var(--ink); font-size: 15px; font-weight: 600 }
    .gamma-image path { fill: none; stroke-width: 2.4 }
    .gamma-image .grid { stroke: var(--rule); stroke-width: 1 }
    .gamma-image .extended { stroke: var(--accent) }
    .gamma-image .strict { stroke: var(--amber); stroke-dasharray: 6 5 }
    .gamma-image .difference { stroke: var(--ink); stroke-width: 2 }
    .gamma-image .open-marker { fill: var(--paper); stroke: var(--ink); stroke-width: 1.6 }
    .gamma-image .filled-marker { fill: var(--ink) }
  </style>
  <rect width="400" height="372" fill="var(--paper)"/>
  <text x="0" y="18" class="heading">Base gamma</text>
  <path class="extended key" d="M144 13h25"/>
  <text x="176" y="18">Extended</text>
  <path class="strict" d="M267 13h25"/>
  <text x="300" y="18">BT.2100</text>
  ${vertical}
  ${horizontal([0.8, 1, 1.2, 1.4, 1.6, 1.8], y, 1)}
  <path class="extended" d="${pathData(100, 10000, 41, peak => y(extended(peak)))}"/>
  <path class="strict strict-segment" d="${pathData(100, 400, 17, peak => y(extended(peak)))}"/>
  <path class="strict strict-segment" d="${pathData(400, 2000, 2, peak => y(standard(peak)))}"/>
  <path class="strict strict-segment" d="${pathData(2000, 10000, 17, peak => y(extended(peak)))}"/>
  <text x="0" y="218" class="heading">Difference (Extended − BT.2100)</text>
  ${horizontal([0, 0.006, 0.012], deltaY, 3)}
  <path class="difference" d="M${left} 318H${format(x(400))} ${pathData(400, 2000, 97, difference)} M${format(x(2000))} 318H${right}"/>
  ${markers}
  <text x="210" y="366" text-anchor="middle">Display peak (nits, log scale)</text>`;
}

export function buildSvg() {
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" class="gamma-image" viewBox="0 0 400 372" role="img" aria-labelledby="chart-title chart-description">
  <title id="chart-title">HLG base gamma comparison for Extended and BT.2100</title>
  <desc id="chart-description">Both plots use a logarithmic scale for display peak from 100 to 10,000 nits. The upper plot shows base gamma for Extended and BT.2100, which nearly overlap. The lower plot magnifies Extended minus BT.2100, which is zero at 1,000 nits and outside 400 to 2,000 nits. Filled dots mark the difference at 400 and 2,000 nits, and open dots mark zero just outside those limits.</desc>
  <style>
    :root { color-scheme: light dark; background: var(--paper) }
    :root { --ink: #171818; --muted: #60625f; --paper: #fcfcfa; --rule: #cecfc9; --accent: #153fc4; --amber: #b94a05 }
    @media (prefers-color-scheme: dark) {
      :root { --ink: #f3f3ef; --muted: #b6b9b6; --paper: #111212; --rule: #484b4a; --accent: #92aeff; --amber: #ffaf73 }
    }
  </style>
  ${chartContents()}
</svg>
`;
}

if (import.meta.main && process.argv.includes('--check')) {
    const expected = buildSvg();
    if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, 'utf8') !== expected) {
        throw new Error('extended_gamma_formula_comparison.svg is out of date. Run node scripts/generate-gamma-comparison-svg.js.');
    }
} else if (import.meta.main) {
    fs.writeFileSync(outputPath, buildSvg());
}
