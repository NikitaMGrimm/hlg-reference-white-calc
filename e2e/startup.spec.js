import { test, expect } from '@playwright/test';

test('the first view includes the reading, controls and summary', async ({ page, isMobile }, testInfo) => {
    if (testInfo.project.name.startsWith('source-')) {
        // A slow module fetch must not leave the default reading or buttons blank.
        await page.route('**/*.js', route => route.abort());
        await page.goto('/');
        await expect(page.locator('#resultSignalLuminance')).toHaveText('203.15');
        await expect(page.locator('#optionSummary')).toHaveText('75% HLG · Extended');
        await expect(page.locator('#peakGroup button')).toHaveCount(2);
        await expect(page.locator('#curve')).toBeVisible({ visible: !isMobile });
        return;
    }

    const requests = [];
    page.on('request', request => requests.push(request.resourceType()));
    await page.addInitScript(() => {
        window.firstReading = new Promise(resolve => {
            function sample() {
                const reading = document.querySelector('#resultSignalLuminance');
                if (!reading?.offsetHeight || getComputedStyle(reading).visibility !== 'visible') {
                    requestAnimationFrame(sample);
                    return;
                }
                resolve({
                    reading: reading.textContent,
                    summary: document.querySelector('#optionSummary')?.textContent,
                    controls: document.querySelectorAll('#peakGroup button').length,
                    curve: !!document.querySelector('#plot .eotf'),
                    comparison: !!document.querySelector('#comparison[open] .gamma-image .difference'),
                    output: document.querySelector('#extendedNits')?.textContent
                });
            }
            requestAnimationFrame(sample);
        });
    });

    await page.goto('/');
    expect(await page.evaluate(() => window.firstReading)).toEqual({
        reading: '203.15', summary: '75% HLG · Extended', controls: 2,
        curve: !isMobile, comparison: false, output: '203.15 nits'
    });
    // Refresh a saved calculation, including both plots, in a fresh document.
    await page.goto('/#mode=luminance&peak=600&extended=1&curve=1&compare=1');
    await page.reload();
    expect(await page.evaluate(() => window.firstReading)).toEqual({
        reading: '137.29', summary: '75% HLG · Extended', controls: 2,
        curve: true, comparison: true, output: '137.29 nits'
    });
    await page.locator('#comparison a').click();
    await expect(page.locator('#enlarged .gamma-image .difference')).toBeVisible();
    expect(requests).toEqual(['document', 'document']);
});
