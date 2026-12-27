import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
    page.on('pageerror', error => { throw error; });
    await page.goto('/');
    await expect(page.locator('#peakNits')).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('203.15');
});

test('the default view only asks for peak and room', async ({ page, isMobile }) => {
    await expect(page.locator('main input:visible, main select:visible')).toHaveCount(2);
    await expect(page.locator('#peakNits')).toBeVisible();
    await expect(page.locator('#preset')).toBeVisible();
    await expect(page.locator('#curve')).toBeVisible({ visible: !isMobile });
    await expect(page.locator('[data-scale="log"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#optionSummary')).toHaveText('75% HLG · Extended');
    await expect(page.locator('#extendedGammaComparisonImage')).toBeHidden();
    await expect(page.locator('#guide h3').first()).toBeHidden();
    await expect(page.locator('#messageArea')).toBeEmpty();
    await page.locator('#peakNits').fill('600');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('137.29');
    await page.locator('#preset').selectOption('10');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('141.40');
    await page.locator('#preset').selectOption('custom');
    await page.locator('#ambientNits').fill('5.5');
    await expect(page).toHaveURL(/surround=5.5/);
    await page.reload();
    await expect(page.locator('#ambientNits')).toHaveValue('5.5');
    await expect(page.locator('#preset')).toHaveValue('custom');
    await page.locator('#preset').selectOption('5');
    await expect(page.locator('#ambientNits')).toBeHidden();
});

test('new calculations use extended gamma and shared links retain their model', async ({ page }) => {
    const gamma = page.locator('#gammaMode');
    const result = page.locator('#resultSignalLuminance');
    await expect(gamma).toHaveValue('extended');
    await page.locator('#peakNits').fill('400');
    await expect(result).toHaveText('99.95');
    await expect(page).toHaveURL(/extended=1/);
    await page.reload();
    await expect(result).toHaveText('99.95');
    await expect(gamma).toBeHidden();

    await page.goto('/#mode=luminance&peak=400&signal=75&surround=5');
    await expect(gamma).toHaveValue('bt2100');
    await expect(result).toHaveText('101.46');
    await page.locator('#peakNits').fill('2000');
    await expect(page).toHaveURL(/extended=0/);
    await page.reload();
    await expect(result).toHaveText('343.50');
    await gamma.selectOption('extended');
    await expect(result).toHaveText('340.42');
    await gamma.selectOption('bt2100');
    await page.locator('#reset').click();
    await expect(gamma).toHaveValue('extended');
    await expect(gamma).toBeHidden();
    await expect(page).toHaveURL('/');
});

test('code entry, signal precision, validation and reset', async ({ page }) => {
    const code = page.locator('#codeValue');
    const signal = page.locator('#hlgSignalLevel');
    const result = page.locator('#resultSignalLuminance');
    await page.locator('#advanced summary').click();
    await expect(code).toBeHidden();
    await page.locator('#showCodes').check();
    await expect(code).toHaveValue('721');
    await code.fill('940');
    await expect(signal).toHaveValue('100');
    await expect(result).toHaveText('1000.00');
    await code.fill('1019');
    await expect(result).toHaveText('1810.88');
    await code.fill('4');
    await expect(result).toHaveText('0.00');
    await code.fill('4.5');
    await expect(page.locator('#messageArea')).toContainText('whole');
    await expect(page.locator('#copyLink')).toBeDisabled();
    await expect(page.locator('#plot path')).toHaveCount(0);
    await signal.fill('1.5');
    await expect(result).toHaveText('0.0112221');
    await expect(code).toHaveValue('77');
    await expect(page.locator('#codeLabel')).toHaveText('Nearest code');
    await expect(page.locator('#codeHelp')).toContainText('between codes');
    await signal.fill('109.018265');
    await expect(signal).toHaveAttribute('aria-invalid', 'true');
    await code.fill('721');
    await page.locator('#peakNits').fill('1000.5');
    await page.locator('#peakNits').press('ArrowUp');
    await expect(page.locator('#peakNits')).toHaveValue('1001.5');
    await page.locator('#reset').click();
    await expect(page.locator('#showCodes')).not.toBeChecked();
    await expect(code).toBeHidden();
    await expect(result).toHaveText('203.15');
    await expect(page).toHaveURL('/');
});

test('the inverse signal distinguishes continuous results and nearest codes', async ({ page }) => {
    await page.locator('#advanced summary').click();
    await page.locator('#mode').selectOption('signal');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('75');
    const target = page.locator('#targetNits');
    await expect(target.locator('..')).toHaveAttribute('data-compact', '≈203.152');
    await target.click();
    expect(Number(await target.inputValue())).toBeCloseTo(203.152145937545, 9);
    await expect(target).toHaveCSS('opacity', '1');
    await page.locator('#targetNits').fill('100');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('62.96');
    await expect(page.locator('#optionSummary')).toContainText('100 nits target');
    await expect(page.locator('#resultHLGSignalUsed')).toHaveText('62.962032%');
    await expect(page.locator('#resultContext')).toBeEmpty();
    await page.locator('#showCodes').check();
    await expect(page.locator('#resultContext')).toContainText('Nearest code 616');
    await expect(page.locator('#resultCode')).toHaveText('616');
    await page.locator('#mode').selectOption('luminance');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('100.00');
    await page.locator('#mode').selectOption('signal');
    await page.locator('#targetNits').fill('2000');
    await expect(page.locator('#messageArea')).toContainText('outside');
    await page.locator('#targetNits').fill('0');
    await expect(page.locator('#resultMainLabel')).toContainText('clipping');
});

test('inverse peak lists both answers and respects discontinuities', async ({ page }) => {
    await page.locator('#advanced summary').click();
    await page.locator('#gammaMode').selectOption('bt2100');
    await page.locator('#mode').selectOption('peak');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('1000.00');
    await page.locator('#targetNits').fill('342');
    const choices = page.getByLabel('Matching display peaks');
    await expect(choices.locator('option')).toHaveCount(2);
    await choices.selectOption('1');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('2012.68');
    await expect(page).toHaveURL(/solution=1/);
    await page.reload();
    await expect(page.locator('#resultSignalLuminance')).toHaveText('2012.68');
    await page.locator('#targetNits').fill('100.5');
    await expect(page.locator('#messageArea')).toContainText('No matching peak');
    await expect(page.locator('#mode')).toHaveValue('peak');
    await page.locator('#gammaMode').selectOption('extended');
    await expect(page.locator('#messageArea')).not.toContainText('No matching peak');
    await page.locator('#comparison summary').click();
    await expect(page.locator('#extendedNits')).toHaveText('100.50 nits');
});

test('presets, lux, black lift and display choices round trip in shared links', async ({ page, isMobile }) => {
    await page.locator('#preset').selectOption('0.5');
    await expect(page.locator('#ambientNits')).toHaveValue('0.5');
    await expect(page.locator('#ambientNits')).toHaveJSProperty('validationMessage', '');
    await page.locator('#preset').selectOption('lux');
    await expect(page.locator('#resultSignalLuminance')).toHaveText('202.72');
    await page.locator('#reflectivity').fill('0');
    await expect(page.locator('#copyLink')).toBeDisabled();
    await page.locator('#roomLux').fill('28.5');
    await page.locator('#reflectivity').fill('0.715');
    await page.locator('#advanced summary').click();
    await page.locator('#showCodes').check();
    await page.locator('#codeValue').fill('60');
    await page.locator('#blackLevelNits').fill('0.005');
    if (isMobile) await page.locator('#analysis summary').click();
    await page.locator('#metrics summary').click();
    await page.locator('[data-scale="linear"]').click();
    const before = await page.locator('#resultSignalLuminance').textContent();
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.locator('#copyLink').click();
    const url = await page.locator('#shareUrl').inputValue();
    await page.getByRole('button', { name: 'Done' }).click();
    expect(url).toContain('code=60');
    expect(url).toContain('scale=linear');
    await page.goto('/');
    await page.goto(url);
    await expect(page.locator('#preset')).toHaveValue('lux');
    await expect(page.locator('#roomLux')).toHaveValue('28.5');
    await expect(page.locator('#reflectivity')).toHaveValue('0.715');
    await expect(page.locator('#resultSignalLuminance')).toHaveText(before);
    await expect(page.locator('#luminanceAt109Row')).toBeVisible();
    await expect(page.locator('#gammaMode')).toHaveValue('extended');
    await expect(page.locator('#codeValue')).toBeVisible();
    await expect(page.locator('[data-scale="linear"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#preset').selectOption('10');
    await expect(page.locator('#roomLux')).toBeHidden();
    await expect(page.locator('#ambientNits')).toHaveValue('10');
    await page.locator('#reset').click();
    await expect(page.locator('[data-scale="log"]')).toHaveAttribute('aria-pressed', 'true');
});

test('curve probing works by touch, pointer and keyboard without silently editing the signal', async ({ page, isMobile }) => {
    if (isMobile) await page.locator('#analysis summary').click();
    const chart = page.locator('#curve');
    await expect(page.locator('#probeSignal')).toHaveText('75% HLG');
    const line = chart.locator('path.eotf');
    const original = await line.getAttribute('d');
    await page.locator('[data-scale="linear"]').click();
    await expect(line).not.toHaveAttribute('d', original);
    if (isMobile) await chart.tap();
    else await chart.click();
    await expect(page.locator('#probeSignal')).not.toHaveText('75% HLG');
    await expect(page.locator('#codeValue')).toHaveValue('721');
    await chart.press('Home');
    await expect(chart).toHaveAttribute('aria-valuenow', '4');
    await chart.press('End');
    await expect(page.locator('#probeNits')).toHaveText('1810.88 nits');
    await page.locator('[data-scale="log"]').click();
    await expect(chart).toHaveAttribute('aria-valuenow', '1019');
    await expect(line).toHaveAttribute('d', original);
    await chart.press('ArrowLeft');
    await page.locator('#usePoint').click();
    await expect(page.locator('#codeValue')).toHaveValue('1018');
    await expect(page.locator('#probeSignal')).not.toContainText('code');
    await page.locator('#advanced summary').click();
    await page.locator('#showCodes').check();
    await expect(page.locator('#probeSignal')).toContainText('code 1018');
});

test('rapid signal edits keep the plotted point and comparison in sync', async ({ page }) => {
    await page.goto('/#curve=1&compare=1&signal=70');
    const graph = page.locator('#plot .eotf');
    await expect(graph).toBeVisible();
    const original = await graph.getAttribute('d');
    const readings = await page.locator('#hlgSignalLevel').evaluate(input => {
        return ['75', '0', '1.5', '100', '70'].map(value => {
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            return ['resultSignalLuminance', 'probeNits', 'extendedNits'].map(id =>
                document.getElementById(id).textContent);
        });
    });
    expect(readings).toEqual(['203.15', '0.00', '0.0112221', '1000.00', '150.30'].map(value =>
        [value, value + ' nits', value + ' nits']));
    await expect(graph).toHaveAttribute('d', original);
    await page.locator('#analysis summary').click();
    await page.locator('#peakNits').fill('600');
    await page.locator('#analysis summary').click();
    await expect(graph).not.toHaveAttribute('d', original);
    await expect(page.locator('#probeNits')).toHaveText('103.88 nits');
    await expect(page.locator('#extendedNits')).toHaveText('103.88 nits');
});

test('signal shortcuts and inline steps work without showing codes', async ({ page }) => {
    await page.locator('#advanced summary').click();
    const peak = page.locator('#peakNits');
    const up = page.getByRole('button', { name: 'Increase Display peak' });
    await expect(up).toBeVisible();
    for (const [code, percent] of [[64, '0'], [502, '50'], [721, '75'], [940, '100'], [1019, '109.01826484018265']]) {
        const preset = page.locator('[data-code="' + code + '"]');
        await preset.click();
        await expect(preset).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#hlgSignalLevel')).toHaveValue(percent);
    }
    await expect(page.locator('#resultSignalLuminance')).toHaveText('1810.88');
    await expect(page.getByRole('button', { name: 'Increase HLG signal' })).toBeDisabled();
    await up.click();
    await expect(peak).toHaveValue('1001');
    await expect(page).toHaveURL(/peak=1001/);
    await page.reload();
    await expect(page.locator('#codeValue')).toBeHidden();
    await page.goto('/#mode=luminance&peak=1000&steps=1&max=1&extended=1');
    await expect(up).toBeVisible();
    await expect(page.locator('#resultLuminanceAt109')).toBeVisible();
    await expect(page.locator('#resultLuminanceAt109')).toHaveText('1810.88 nits');
});

test('showing codes preserves a percentage until the nearest code is applied', async ({ page }) => {
    await page.locator('#advanced summary').click();
    await page.locator('#hlgSignalLevel').fill('70');
    const result = page.locator('#resultSignalLuminance');
    await expect(result).toHaveText('150.30');
    await page.locator('#showCodes').check();
    await expect(page.locator('#codeValue')).toHaveValue('677');
    await expect(result).toHaveText('150.30');
    await expect(page).toHaveURL(/codes=1/);
    await page.reload();
    await expect(page.locator('#applyNearest')).toContainText('Use code 677');
    await page.locator('#applyNearest').click();
    await expect(result).not.toHaveText('150.30');
    await expect(page.locator('#applyNearest')).toBeHidden();
    await expect(page).toHaveURL(/code=677/);
    await page.locator('#advanced summary').click();
    await expect(page.locator('#optionSummary')).toContainText('69.98');
});

test('the guide and inline comparison are optional and follow the current calculation', async ({ page }) => {
    await page.locator('#guide summary').click();
    await expect(page.locator('#guide')).toContainText('reference white');
    await page.locator('#comparison summary').click();
    const image = page.locator('#extendedGammaComparisonImage');
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate(img => img instanceof HTMLImageElement
        ? img.naturalWidth : img.querySelector('.difference').getTotalLength())).toBeGreaterThan(0);
    await expect(page.locator('#standardNits')).toHaveText('203.15 nits');
    await page.locator('#peakNits').fill('600');
    await expect(page.locator('#extendedNits')).toHaveText('137.29 nits');
    await expect(page.locator('#standardNits')).toHaveText('137.95 nits');
    await expect(page.locator('#difference')).toHaveText('Extended is 0.66 nits dimmer.');
    await expect(page.locator('#comparison .peak-key')).toHaveText('600 nits · Δγ 0.0036');
    await expect(page).toHaveURL(/compare=1/);
    await page.reload();
    await expect(image).toBeVisible();
    await page.locator('#peakNits').clear();
    await expect(page.locator('#standardNits')).toHaveText('—');
    await page.locator('#reset').click();
    await expect(image).toBeHidden();
    await expect(page.locator('#guide h3').first()).toBeHidden();
});

test('narrow screens retain the entire output and controls', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(page.locator('#analysis summary')).toBeInViewport({ ratio: 1 });
    const peak = page.locator('#peakNits');
    const top = (await peak.boundingBox()).y;
    await peak.clear();
    await expect(page.locator('#messageArea')).not.toBeEmpty();
    expect((await peak.boundingBox()).y).toBeCloseTo(top);
    await peak.fill('1000');
    await page.locator('#advanced summary').click();
    for (const value of ['0.04', '0.1', '-6.8493150684931505', '109.01826484018265']) {
        await page.locator('#hlgSignalLevel').fill(value);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await page.locator('.reading').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect((await peak.boundingBox()).y).toBeCloseTo(top);
        await expect(page.locator('#copyLink')).toBeEnabled();
    }
});

// Let native details, scroll anchoring and the graph's ResizeObserver settle.
async function measurePosition(locator) {
    return locator.evaluate(async element => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
    });
}

async function expectStable(locator, action) {
    const before = await measurePosition(locator);
    await action();
    const after = await measurePosition(locator);
    for (const key of ['x', 'y', 'width', 'height']) {
        expect(Math.abs(after[key] - before[key]), locator + ' changed ' + key).toBeLessThanOrEqual(1);
    }
}

test('mode, code and room controls stay under the pointer', async ({ page, isMobile }) => {
    const press = locator => isMobile ? locator.tap() : locator.click();
    const room = page.locator('#preset');
    for (const preset of ['lux', 'custom', '5']) {
        await expectStable(room, () => room.selectOption(preset));
    }
    const options = page.locator('#advanced summary');
    await expectStable(options, () => press(options));
    const mode = page.locator('#mode');
    const codes = page.locator('#showCodes');
    const primary = page.locator('#primaryFields');
    for (const name of ['signal', 'peak', 'luminance']) {
        await mode.scrollIntoViewIfNeeded();
        await expectStable(primary, () => expectStable(mode, () => mode.selectOption(name)));
        await codes.scrollIntoViewIfNeeded();
        await expectStable(codes, () => press(codes));
    }
    const peak = page.getByRole('button', { name: 'Increase Display peak' });
    await peak.scrollIntoViewIfNeeded();
    await expectStable(peak, () => press(peak));
});

test('closing a scrolled section preserves the tap position and releases unused space', async ({ page, isMobile }) => {
    const press = locator => isMobile ? locator.tap() : locator.click();
    await page.setViewportSize({ width: isMobile ? 393 : 1280, height: 560 });
    await page.goto('/#curve=0');
    const originalHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    for (const id of ['advanced', 'analysis', 'metrics', 'comparison', 'guide']) {
        const heading = page.locator('#' + id + ' summary');
        await heading.scrollIntoViewIfNeeded();
        await expectStable(heading, () => press(heading));
        await heading.evaluate(el => el.scrollIntoView({ block: 'start' }));
        expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
        await expectStable(heading, () => press(heading));
        await page.evaluate(() => scrollTo(0, 0));
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(originalHeight);
    }
});

test('using a point keeps the curve in view in every calculation mode', async ({ page, isMobile }) => {
    const chart = page.locator('#curve');
    for (const mode of ['luminance', 'signal', 'peak']) {
        await page.goto('/#mode=' + mode + '&target=203&black=0.01&extended=1&curve=1&codes=1');
        await expect(page.locator('#mode')).toHaveValue(mode);
        await chart.evaluate(el => el.scrollIntoView({ block: 'start' }));
        await expectStable(chart, async () => {
            if (isMobile) await chart.tap();
            else await chart.click();
            await page.locator('#usePoint').click();
        });
        await expect(page.locator('#mode')).toHaveValue('luminance');
        await expect(page.locator('#usePoint')).toBeHidden();
    }
});

test('opening options after scrolling keeps the control in place and the answer visible', async ({ page }) => {
    const options = page.locator('#advanced summary');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expectStable(options, () => options.click());
    await page.locator('#gammaMode').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await expect(page.locator('#compactResult')).toBeInViewport();
    await page.locator('#hlgSignalLevel').fill('70');
    await expect(page.locator('#compactResult')).toContainText('150.30 nits');
    await page.evaluate(() => scrollTo(0, 0));
    await expect(page.locator('#compactResult')).toBeHidden();
    await expect(page.locator('#resultSignalLuminance')).toHaveText('150.30');
});

test('both charts follow the system and local theme without losing the current point', async ({ page, isMobile }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#curve=1&compare=1&peak=600');
    const chart = page.locator('#curve');
    const image = page.locator('#extendedGammaComparisonImage');
    const theme = page.locator('#theme');
    const dialog = page.locator('#enlarged');
    await chart.press('ArrowLeft');
    const selected = await chart.getAttribute('aria-valuenow');
    await image.scrollIntoViewIfNeeded();
    const light = [252, 252, 250];
    const dark = [17, 18, 18];

    // The source uses a standalone image. The build inlines the same SVG.
    async function checkPalette(background, img = image) {
        const color = 'rgb(' + background.join(', ') + ')';
        await expect(page.locator('html')).toHaveCSS('background-color', color);
        await expect(page.locator('path.eotf')).toHaveCSS('stroke',
            background === dark ? 'rgb(146, 174, 255)' : 'rgb(21, 63, 196)');
        await expect(chart).toHaveAttribute('aria-valuenow', selected);
        await expect.poll(() => img.evaluate(async element => {
            if (element instanceof SVGSVGElement) {
                return getComputedStyle(element.querySelector('rect')).fill.match(/\d+/g).map(Number);
            }
            await element.decode();
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.drawImage(element, 0, 0);
            return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
        })).toEqual(background);
    }

    await checkPalette(light);
    await page.emulateMedia({ colorScheme: 'dark' });
    await checkPalette(dark);
    await image.click();
    await expect(dialog).toBeVisible();
    const zoomImage = dialog.locator('.gamma-image');
    const box = await zoomImage.boundingBox();
    expect(box.x).toBeGreaterThan(0);
    expect(box.y).toBeGreaterThan(0);
    expect(box.x + box.width).toBeLessThan(page.viewportSize().width);
    expect(box.y + box.height).toBeLessThan(page.viewportSize().height);
    await checkPalette(dark, zoomImage);
    const zoom = dialog.locator('#zoom');
    await expectStable(zoom, () => zoom.click());
    await expect(zoom).toHaveText('Fit');
    expect((await zoomImage.boundingBox()).width).toBeGreaterThan(box.width * 1.5);
    const frame = dialog.locator('#zoomFrame');
    await expect(frame).toHaveJSProperty('scrollLeft', 0);
    await expect(frame).toHaveJSProperty('scrollTop', 0);
    await expect(frame).toHaveJSProperty('tabIndex', 0);
    if (isMobile) {
        await frame.press('ArrowRight');
        await expect.poll(() => frame.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    } else {
        expect(await frame.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        await frame.press('ArrowDown');
        await expect.poll(() => frame.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    }
    await expectStable(zoom, () => zoom.click());
    await expect(zoom).toHaveText('Zoom in');
    await page.emulateMedia({ colorScheme: 'light' });
    await checkPalette(light, zoomImage);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expectStable(theme, () => theme.selectOption('dark'));
    await checkPalette(dark);
    await image.click();
    await checkPalette(dark, zoomImage);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(theme).toHaveValue('dark');
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(17, 18, 18)');
    await theme.selectOption('system');
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(252, 252, 250)');
});
