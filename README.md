# HLG Reference EOTF Luminance Calculator

A static web calculator for the rendered luminance of an achromatic Hybrid Log-Gamma (HLG) signal under the ITU reference display model.

The calculator uses the HLG inverse OETF and reference EOTF from **ITU-R BT.2100-3**, the 75% HDR Reference White level from **ITU-R BT.2408-9** and the 10-bit narrow-range video limits from **EBU R 167** and **EBU R 103**.

## Scope

Calculates the rendered luminance of a selected achromatic HLG signal for a specified display peak, surround luminance, and black level. The model is intended for HLG reference-display calculations and monitor-mode checks.

It does **not** define a universal paper-white value for PQ/HDR10 games, Windows SDR-content brightness, UI sliders, or application-specific tone mappers. Matching one luminance value does not reproduce HLG system-gamma adaptation.

## Using the calculator

Set **Display peak** and **Room** to calculate reference white at 75% HLG. One nit equals one cd/m². Choose **Custom nits** or **From lux** in the room menu to enter your own measurements.

Open **Mode & options** to change the calculation, signal, black level or gamma model. The signal presets include reference white (75%) and the highest video level (≈109%). Use the − and + buttons beside a number for fine adjustments. Tap a value marked ≈ to edit it at full precision. **Input guide** explains what to measure.

| Mode | Inputs | Result |
| --- | --- | --- |
| Luminance | Display peak and a percentage or 10-bit code | Rendered luminance in cd/m² |
| HLG signal | Display peak and target luminance | Signal percentage and optional nearest code with its actual luminance |
| Display peak | Signal and target luminance | Matching nominal peaks from 100 to 10,000 cd/m² |

Turn on **Show 10-bit codes** to enter a code or see the nearest one for your result. A code is a whole number representing a signal level. For example, code 721 equals 75% HLG. When a percentage falls between codes, the calculator keeps your exact percentage until you choose **Use code** or enter a code. The normalized signal is `(code − 64) / 876`.

At zero luminance, several sub-black codes can clip to the same output. The signal solver returns the upper clipping threshold.

The peak solver recalculates gamma and black lift for each candidate. The search requires a positive target and a nonzero signal. If several peaks match, choose one to inspect its curve.

**Signal curve** opens beside the calculator on wide screens. On a phone, tap the heading to open it. The default **Log** scale expands the shadows and places zero and values below the plotted range on the baseline. Switch to **Linear** for evenly spaced luminance steps. Switching scales keeps your selected point.

Tap or drag across the graph to preview a signal. Arrow keys move one code, Shift with an arrow moves ten, and Home and End reach the limits. **Use signal** loads the point in luminance mode.

**Calculation details** shows the signal with extra precision, together with the black lift, gamma values and output at the maximum video code.

**Copy link** saves the settings, gamma model, plot scale and selected solution in the URL fragment. Earlier links retain their original gamma model. Links without a scale use **Log**. **Reset** restores the defaults. Presets use the surround luminances in ITU-R BT.2408-9 Table 5 and leave your display settings intact.

The calculator and charts follow the device theme by default. Choose **Light theme** or **Dark theme** in the footer to override it on this device. The theme stays local when you share a calculation.

## Gamma

The site defaults to **Extended**. It uses the [BT.2390-12 §6.2 extended formula](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BT.2390-12-2025-PDF-E.pdf#page=30) at every peak so that reference white changes continuously as you adjust the display peak.

For reference monitor checks, select **Mode & options → Gamma → BT.2100**. [BT.2100-3 Table 5, Note 5f](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.2100-3-202502-I!!PDF-E.pdf#page=9) uses the logarithmic formula from 400 through 2,000 cd/m² and the extended formula outside that interval. Both modes apply the [EBU R 167 Annex 3](https://tech.ebu.ch/files/live/sites/tech/files/shared/r/r167.pdf#page=9) surround factor. At the 1,000 cd/m² reference peak both give the same result.

**Compare gamma curves** shows both outputs for the same signal, display peak, surround and black level. The upper plot shows base gamma across display peaks. The lower plot magnifies the difference in base gamma (Δγ, Extended minus BT.2100). The dashed line marks your display peak when it lies within the chart. Select **Enlarge chart** to inspect the plots, then **Zoom in** for a closer look.

The BT.2100 formula changes can leave gaps or produce two matching peaks. For example, with 75% HLG, a 5 cd/m² surround and zero black, a 342 cd/m² target gives peaks near 1,988.50 and 2,012.68 cd/m² in BT.2100 mode. The solver searches each interval independently.

## Inputs

### Nominal HLG peak luminance (`L_W`)

Use the measured luminance produced by a nominal 100% HLG signal in the exact display mode and measurement window being modeled.

Do not automatically substitute:

- an advertised HDR peak;
- EDID or CTA maximum-luminance metadata;
- the Windows HDR Calibration maximum;
- a PQ/HDR10 review measurement.

Those values are only suitable when independently verified to equal the display's nominal 100% HLG output. For an EBU R 167 extended mode such as `1000ext`, enter the nominal `L_W` of 1000 cd/m², not the brighter 109% output.

### Surround luminance (`L_S`)

The calculator starts with the reference surround of 5 cd/m². Enter a measured luminance directly or estimate it from room illuminance and diffuse surround reflectivity.

```text
L_S = illuminance × reflectivity / π
```

That conversion assumes an approximately uniform Lambertian surround. The example of 25 lux and 0.6 reflectivity gives 15/π ≈ 4.775 cd/m², so it yields 202.72 cd/m² at the default display and signal settings. A direct luminance measurement is preferable when available. The gamma adjustment uses a logarithm and requires a positive surround luminance.

### HLG signal level

The default is 75%, the nominal HLG signal for HDR Reference White. Other values are evaluated as arbitrary HLG signal levels and should not automatically be interpreted as paper white.

The browser accepts the complete EBU R 103 10-bit total video range, normalized against narrow-range black (code 64) and nominal white (code 940). Use these percentages to evaluate the endpoints.

```text
minimum (%) = 100 × (4 − 64) / (940 − 64) ≈ -6.8493150684931505
maximum (%) = 100 × (1019 − 64) / (940 − 64) ≈ 109.01826484018265
```

BT.2100 requires sub-black values to reach the black-lift stage for PLUGE alignment. Signals above 100% are super-white headroom. **Calculation details** includes the output at code 1019. It uses the full ratio, conventionally called 109%.

### Black level (`L_B`)

The default is 0 cd/m², matching the idealized reference calculation. For a real display, enter the measured minimum visible luminance in the relevant viewing conditions. PLUGE-based adjustment is preferable to a generic display-type estimate.

The published low-light black-lift expression assumes `β ≤ 0.5`, equivalently `L_B / L_W ≤ (1/12)^γ`. Inputs outside that branch are rejected rather than evaluated with an expression that would no longer reproduce the requested black level.

## Reference checks

At `L_W = 1000 cd/m²`, `L_S = 5 cd/m²` and `L_B = 0`, the results match [EBU R 167 Annex 4](https://tech.ebu.ch/files/live/sites/tech/files/shared/r/r167.pdf#page=10).

| Signal | 10-bit code | Luminance (cd/m²) |
| --- | ---: | ---: |
| HDR Reference White (75%) | 721 | 203.152146 |
| Total-range maximum (≈109.018%) | 1019 | 1810.881648 |

BT.2100 specifies the coefficient `a = 0.17883277` to finite precision. With that coefficient the unrounded 100% result is about 1000.000032 cd/m². The page displays 1000.00 cd/m².

## Development

The source works on any static HTTP server. For deployment, use Node.js 24 to build the optimized site.

```bash
npm ci
npm run check
npm run build
```

Serve the contents of `dist/`. The page includes the styles, calculator and gamma chart in one response. Keep the standalone SVG alongside it so the chart can also open in a separate tab. There are no runtime dependencies.

`npm run check` verifies syntax, the generated chart, numerical results and page defaults. After changing the chart generator, run `node scripts/generate-gamma-comparison-svg.js` to refresh the standalone SVG.

The browser suite builds the site and tests both versions in desktop Chromium and mobile WebKit. It starts temporary loopback servers using Python 3. CI also installs the browser system libraries on its own runner.

```bash
npx playwright install --only-shell chromium webkit
npm run test:browser
```

## Primary references

- [ITU-R BT.2100](https://www.itu.int/rec/R-REC-BT.2100)
- [ITU-R BT.2390](https://www.itu.int/pub/R-REP-BT.2390)
- [ITU-R BT.2408](https://www.itu.int/pub/R-REP-BT.2408)
- [EBU R 167 v1.1](https://tech.ebu.ch/files/live/sites/tech/files/shared/r/r167.pdf)
- [EBU R 103 v3.0](https://tech.ebu.ch/files/live/sites/tech/files/shared/r/r103v3_0.pdf)
- [EBU HLG Display Adaptation Calculator source](https://github.com/ebu/r167)
