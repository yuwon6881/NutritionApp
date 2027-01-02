import {debugScreenshot} from './helpers/screenshots';
import {test,expect,type Page} from '@playwright/test';
import {signIn} from './signIn';
import {waitSettled} from './helpers/boundary-support';

const headers={Origin:process.env.NUTRITION_TEST_URL??'http://127.0.0.1:5088','X-Nutrition-Request':'1'};

async function verifyReviewLayout(page:Page, schedule:string) {
  for (const [width, theme] of [[360,'light'],[768,'dark'],[1440,'dark']] as const) {
    await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.dataset.theme=value;},theme);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
      const create=page.getByRole('button',{name:'Save profile',exact:true});
      await expect(create).toBeEnabled();
      // The step slides in, and boxes measured one after another would each catch it at a different place.
      await waitSettled(page);
      const label=await create.evaluate(button=>{
        const range=document.createRange();
        range.selectNodeContents(button);
        const text=range.getBoundingClientRect();
        const bounds=button.getBoundingClientRect();
        return {lines:range.getClientRects().length,textWidth:text.width,width:bounds.width,
          fits:text.left>=bounds.left && text.right<=bounds.right,height:bounds.height};
      });
      await debugScreenshot(page.locator('.step-actions').last(),{path:`artifacts/coach-controls-${schedule}-${theme}-${width}.png`});
      expect(label.lines,JSON.stringify(label)).toBe(1);
      expect(label.fits).toBeTruthy();
      expect(label.height).toBeGreaterThanOrEqual(44);
      if (width<640) {
        for (const chip of await page.locator('.macro-review-chip').all()) {
          const head=(await chip.locator('.macro-chip-head').boundingBox())!;
          const percent=(await chip.locator('.macro-chip-pct').boundingBox())!;
          const meta=(await chip.locator('.macro-chip-meta').boundingBox())!;
          expect(Math.abs(head.y+head.height/2-percent.y-percent.height/2)).toBeLessThan(2);
          expect(percent.x).toBeGreaterThanOrEqual(head.x+head.width);
          expect(Math.abs(percent.x+percent.width-meta.x-meta.width)).toBeLessThan(2);
          expect((await chip.boundingBox())!.height).toBeLessThan(85);
        }
        for (const chip of await page.locator('.weekly-day-chip').all()) {
          const day=(await chip.locator('.weekly-day-name').boundingBox())!;
          const value=(await chip.locator('.weekly-day-val').boundingBox())!;
          const bounds=(await chip.boundingBox())!;
          const badge=chip.locator('.weekly-chip-badge');
          // Every day's calories end on one edge; a higher day says by how much just before them.
          expect(value.x).toBeGreaterThan(day.x+day.width);
          expect(Math.abs(bounds.x+bounds.width-value.x-value.width)).toBeLessThan(1);
          if (await badge.count()) {
            const boost=(await badge.boundingBox())!;
            expect(boost.x).toBeGreaterThan(day.x+day.width);
            expect(value.x-boost.x-boost.width).toBeGreaterThanOrEqual(7);
          }
        }
      }
      await debugScreenshot(page.locator('.macro-summary-section'),{path:`artifacts/coach-macros-${schedule}-${theme}-${width}.png`});
      await debugScreenshot(page.locator('.weekly-review-summary'),{path:`artifacts/coach-schedule-${schedule}-${theme}-${width}.png`});
  }
}

test.describe('Coach unit selection', () => {
  test('unit system preset and inline toggles switch seamlessly across responsive widths and themes', async ({page, context}) => {
    await context.clearCookies();
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.clear();
      indexedDB.deleteDatabase('nutrition-local');
    });
    await signIn(page, 'coach-units-tester');
    await expect(page.getByRole('heading', {name: 'Set up profile'})).toBeVisible();

    // Verify big unit card is NOT rendered
    await expect(page.locator('.coach-unit-bar')).toHaveCount(0);

    // Verify responsiveness across widths and themes with zero horizontal scroll
    for (const width of [390, 768, 1440]) {
      for (const theme of ['light', 'dark']) {
        await page.setViewportSize({width, height: 900});
        await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
      }
    }

    await page.setViewportSize({width: 1440, height: 900});

    const heightToggle = page.getByRole('group', {name: 'Height unit'});
    const weightToggle = page.getByRole('group', {name: 'Weight unit'});
    await expect(heightToggle).toBeVisible();
    await expect(weightToggle).toBeVisible();

    // In metric mode: verify height input and date of birth input are aligned horizontally
    const dobInput = page.getByRole('button', {name: 'Choose date of birth'});
    const heightInput = page.getByLabel('Height (cm)');
    const dobBox = await dobInput.boundingBox();
    const heightBox = await heightInput.boundingBox();
    expect(Math.abs(dobBox!.y - heightBox!.y)).toBeLessThanOrEqual(2);

    // Switch Height to ft
    await heightToggle.getByRole('button', {name: /^ft/}).click();
    await expect(page.getByLabel('Height (feet)')).toBeVisible();
    await expect(page.getByLabel('Height (inches)')).toBeVisible();

    // Verify feet input is still in the exact same row aligned with Date of birth
    const feetInput = page.getByLabel('Height (feet)');
    const feetBox = await feetInput.boundingBox();
    expect(Math.abs(dobBox!.y - feetBox!.y)).toBeLessThanOrEqual(2);

    // Verify Starting weight is in the second row, aligned with Sex
    const weightInput = page.getByLabel(/Starting weight/);
    const sexInput = page.getByRole('button', {name: 'Choose sex'});
    const weightBox = await weightInput.boundingBox();
    const sexBox = await sexInput.boundingBox();
    expect(Math.abs(weightBox!.y - sexBox!.y)).toBeLessThanOrEqual(2);

    // Switch Weight to lb
    await weightToggle.getByRole('button', {name: /^lb/}).click();
    await expect(page.getByLabel('Starting weight (lb)')).toBeVisible();

    // Capture imperial state screenshots
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await debugScreenshot(page,{path: 'artifacts/coach-imperial-dark-1440.png', fullPage: false});

    // Switch back to Metric and capture desktop screenshots for review
    await heightToggle.getByRole('button', {name: /^cm/}).click();
    await weightToggle.getByRole('button', {name: /^kg/}).click();
    await expect(page.getByLabel('Height (cm)')).toBeVisible();
    await expect(page.getByLabel('Starting weight (kg)')).toBeVisible();

    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await debugScreenshot(page,{path: 'artifacts/coach-enhanced-dark-1440.png', fullPage: false});
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await debugScreenshot(page,{path: 'artifacts/coach-enhanced-light-1440.png', fullPage: false});
  });

  test('slider drag, default weight goal, macro preset grid, and enhanced review summary', async ({page, context}) => {
    await context.clearCookies();
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.clear();
      indexedDB.deleteDatabase('nutrition-local');
    });
    await signIn(page, 'coach-flow-tester');
    await page.setViewportSize({width: 1440, height: 900});
    await expect(page.getByRole('heading', {name: 'Set up profile'})).toBeVisible();

    // Fill Step 1: Body
    await page.getByLabel('Date of birth', {exact: true}).fill('1996-03-14');
    await page.getByLabel('Height (cm)').fill('175');
    await page.getByLabel('Starting weight (kg)').fill('80');
    await page.getByLabel('Sex', {exact: true}).selectOption('male');
    await page.getByRole('button', {name: /^Next: Activity/}).click();

    // Fill Step 2: Activity
    await page.getByRole('radio', {name: /^None or relaxed activity\b/}).check();
    await page.getByRole('button', {name: /^Next: Goal/}).click();

    // Step 3: Goal
    await page.getByRole('radio', {name: 'Fat loss', exact: true}).check();
    await page.getByRole('button', {name: /^Next: Details/}).click();

    // Verify the circular target-weight slider is present and supports mouse hold-and-drag
    const slider = page.getByRole('slider', {name: 'Target weight (kg)' });
    await expect(slider).toBeVisible();
    // The step slides in and grows to its height, so a press before it settles can miss the dial.
    await page.locator('.step-content').evaluate(step => Promise.all(step.getAnimations().map(animation => animation.finished.catch(() => undefined))).then(() => undefined));
    const initialRate = await slider.getAttribute('aria-valuenow');
    const box = await slider.boundingBox();
    expect(box).toBeTruthy();

    // Drag from the current-weight endpoint toward the top of the arc.
    await page.mouse.move(box!.x + box!.width * 0.27, box!.y + box!.height * 0.96);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.18, {steps: 5});
    await page.mouse.up();
    const draggedWeight = await slider.getAttribute('aria-valuenow');
    expect(draggedWeight).not.toBe(initialRate);

    // Verify goal tracking defaults to 'weight' and does NOT have 'open' / 'Ongoing phase'
    const phaseModeSelect = page.getByLabel('Track my goal by', {exact: true});
    await expect(phaseModeSelect).toHaveValue('weight');
    const options = await phaseModeSelect.locator('option').allInnerTexts();
    expect(options).toContain('Target weight');
    expect(options).toContain('Duration');
    expect(options).not.toContain('Ongoing phase');

    // Move the dial to approximately 72 kg; the current 80 kg is the default.
    await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height * 0.18);
    const selectedWeight=Number(await slider.getAttribute('aria-valuenow'));
    expect(selectedWeight).toBeGreaterThan(70);
    expect(selectedWeight).toBeLessThan(73);

    // Capture Step 3 screenshot
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await debugScreenshot(page,{path: 'artifacts/coach-step3-goal-dark.png', fullPage: false});

    // The recommended macros and week fit, so a first plan goes from Pace to Review. Each is a line there to change.
    await page.getByRole('button', {name: /^Next: Pace/}).click();
    const paceSlider=page.getByRole('slider', {name: 'Weekly weight change' });
    await expect(paceSlider).toBeVisible();
    await expect(page.locator('.plan-step-count')).toHaveText('5 of 6');
    await page.getByRole('button', {name: /^Next: Review/}).click();
    const rows = page.locator('.macro-review-summary .plan-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Coach default');
    await expect(rows.nth(1)).toContainText('Same every day');
    await page.getByRole('button', {name: 'Change macros', exact: true}).click();

    // Verify macro preset card grid
    const presetGrid = page.locator('.macro-preset-grid');
    await expect(presetGrid).toBeVisible();
    const cards = presetGrid.locator('.macro-preset-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(7);

    const customCard = cards.filter({hasText: /^Custom/});
    const customPreviewBefore = await customCard.locator('.macro-preset-stats').innerText();
    const defaultPreview = await cards.filter({hasText: /^Coach default/}).locator('.macro-preset-stats').innerText();
    expect(customPreviewBefore).not.toBe(defaultPreview);

    // Select "High protein" preset card
    const highProteinCard = cards.filter({hasText: 'High protein'});
    await highProteinCard.click();
    await expect(highProteinCard).toHaveClass(/selected/);
    await expect(highProteinCard).toHaveAttribute('aria-pressed', 'true');
    await expect(highProteinCard).toHaveAccessibleDescription(/Protein \d+%, \d+ g; Carbs \d+%, \d+ g; Fat \d+%, \d+ g$/);
    expect(await customCard.locator('.macro-preset-stats').innerText()).toBe(customPreviewBefore);

    // Capture Step 4 screenshot
    await debugScreenshot(page,{path: 'artifacts/coach-step4-macros-dark.png', fullPage: false});

    await page.getByRole('button', {name: /^Next: Review/}).click();
    await expect(rows.nth(0)).toContainText('High protein');
    await page.getByRole('button', {name: 'Change weekly split', exact: true}).click();
    await page.getByRole('button', {name: 'Higher on weekends', exact: true}).click();
    await page.getByRole('button', {name: /^Next: Review/}).click();
    await expect(rows.nth(1)).toContainText('Higher on weekends');
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({width, height: 900});
      await waitSettled(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
      for (const row of await rows.all()) {
        expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        const name = (await row.locator('dt').boundingBox())!, value = (await row.locator('.plan-row-value').boundingBox())!;
        expect(value.x).toBeGreaterThanOrEqual(name.x + name.width);
        expect(value.width).toBeGreaterThan(90);
      }
    }

    // The plan starts with both answers, and editing it walks every step.
    await page.getByRole('button', {name: 'Create estimate', exact: true}).click();
    await page.getByRole('button', {name: 'Accept this plan', exact: true}).click({timeout: 30000});
    await expect(page.getByText('Plan active.', {exact: true})).toBeVisible();
    await page.getByRole('button', {name: 'Edit plan', exact: true}).click();
    for (const step of ['Activity', 'Goal', 'Details', 'Pace', 'Macros', 'Distribution', 'Review'])
      await page.getByRole('button', {name: `Next: ${step}`, exact: true}).click();

    // Review summary checks
    const reviewSummary = page.locator('.macro-review-summary');
    await expect(reviewSummary).toBeVisible();

    // Key metrics tiles
    const metricTiles = reviewSummary.locator('.summary-metric-tile');
    await expect(metricTiles).toHaveCount(4);
    await expect(metricTiles.nth(0)).toContainText('Fat loss');
    await expect(metricTiles.nth(1)).toContainText(`${selectedWeight} kg`);

    // Macro breakdown bar and chips
    await expect(reviewSummary.locator('.macro-summary-bar')).toBeVisible();
    const macroChips = reviewSummary.locator('.macro-review-chip');
    await expect(macroChips).toHaveCount(3);

    // Daily calorie schedule chips
    const dayChips = reviewSummary.locator('.weekly-day-chip');
    await expect(dayChips).toHaveCount(7);

    await expect(reviewSummary.locator('.weekly-chip-badge')).toHaveCount(2);
    await verifyReviewLayout(page,'weekend');
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.getByRole('button',{name:'Even every day',exact:true}).click();
    await page.getByRole('button',{name:/^Next: Review/}).click();
    await expect(reviewSummary.locator('.weekly-chip-badge')).toHaveCount(0);
    await verifyReviewLayout(page,'balanced');

    // Capture Step 7 review screenshots in both dark and light themes
    await debugScreenshot(page,{path: 'artifacts/coach-step7-review-dark.png', fullPage: false});
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await debugScreenshot(page,{path: 'artifacts/coach-step7-review-light.png', fullPage: false});
  });
});
