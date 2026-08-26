# HLG Reference EOTF Luminance Calculator

A static web calculator for the rendered luminance of an achromatic Hybrid Log-Gamma (HLG) signal under the ITU reference display model.

The calculator applies:

- the HLG inverse OETF and reference EOTF from **ITU-R BT.2100-3**;
- peak-luminance and surround-luminance system-gamma adaptation from **ITU-R BT.2100-3** and **ITU-R BT.2390-12**;
- the nominal 75% HLG HDR Reference White level described by **ITU-R BT.2408-9**;
- the 109% narrow-range extended signal used by **EBU R 167** and **EBU R 103**.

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

Enter it directly in cd/m², or estimate it from room illuminance and diffuse surround reflectivity:

```text
L_S = illuminance × reflectivity / π
```

That conversion assumes an approximately uniform Lambertian surround. A direct luminance measurement is preferable when available.

### HLG signal level

The default is 75%, the nominal HLG signal for HDR Reference White. Other values are evaluated as arbitrary HLG signal levels and should not automatically be interpreted as paper white.

### Black level (`L_B`)

The default is 0 cd/m², matching the idealized reference calculation. For a real display, enter the measured minimum visible luminance in the relevant viewing conditions. PLUGE-based adjustment is preferable to a generic display-type estimate.

The QD-OLED ambient-black estimate is experimental and off by default. Its coefficient is not part of the ITU or EBU HLG model and varies with the display and lighting conditions.

## Reference checks

At `L_W = 1000 cd/m²`, `L_S = 5 cd/m²`, `L_B = 0`, and a 75% HLG signal, the calculator returns approximately:

```text
203.152146 cd/m²
```

For the 109% narrow-range signal under the same conditions, it returns approximately:

```text
1810.881648 cd/m²
```

These values match the EBU R 167 reference calculation.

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
- [EBU HLG Display Adaptation Calculator source](https://github.com/ebu/r167)
