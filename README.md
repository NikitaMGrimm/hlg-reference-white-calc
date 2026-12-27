# HLG Reference EOTF Luminance Calculator

A static web calculator for the rendered luminance of an achromatic Hybrid Log-Gamma (HLG) signal under the ITU reference display model.

The calculator applies:

- the HLG inverse OETF and reference EOTF from **ITU-R BT.2100-3**;
- peak-luminance system-gamma adaptation from **ITU-R BT.2100-3** and the multiplicative surround factor prescribed by **EBU R 167 Annex 3**, based on the alternative model in **ITU-R BT.2390-12**;
- the nominal 75% HLG HDR Reference White level described by **ITU-R BT.2408-9**;
- the 10-bit narrow-range total video signal limits used by **EBU R 167** and **EBU R 103**.

## Scope

Calculates the rendered luminance of a selected achromatic HLG signal for a specified display peak, surround luminance, and black level. The model is intended for HLG reference-display calculations and monitor-mode checks.

It does **not** define a universal paper-white value for PQ/HDR10 games, Windows SDR-content brightness, UI sliders, or application-specific tone mappers. Matching one luminance value does not reproduce HLG system-gamma adaptation.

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

BT.2100 requires sub-black values to reach the black-lift stage for PLUGE alignment. Signals above 100% are super-white headroom. The optional code 1019 result uses the full ratio, conventionally called 109%.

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

The site has no runtime dependencies and can be served directly by GitHub Pages.

Run syntax checks and the regression suite with:

```bash
npm run check
```

## Primary references

- [ITU-R BT.2100](https://www.itu.int/rec/R-REC-BT.2100)
- [ITU-R BT.2390](https://www.itu.int/pub/R-REP-BT.2390)
- [ITU-R BT.2408](https://www.itu.int/pub/R-REP-BT.2408)
- [EBU R 167 v1.1](https://tech.ebu.ch/files/live/sites/tech/files/shared/r/r167.pdf)
- [EBU R 103 v3.0](https://tech.ebu.ch/files/live/sites/tech/files/shared/r/r103v3_0.pdf)
- [EBU HLG Display Adaptation Calculator source](https://github.com/ebu/r167)
