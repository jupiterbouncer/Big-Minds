'use strict';

const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { chromium } = require('playwright');
const { account, browserContext, startSite, project, host } = require('./local-fixture.cjs');

async function run() {
  const browser = await chromium.launch({executablePath:process.env.BIG_MINDS_CHROMIUM});
  const site = await startSite();
  try {
    const context = await browserContext(browser, { width: 390, height: 844 });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(site.base + '/quiz.html');
    console.log('Loaded the Curiosity Quiz at 390 × 844');
    for (let index = 0; index < 6; index++) {
      await page.locator('#quizQuestionsContainer label').first().click();
      await page.locator(index === 5 ? '#submitStandaloneQuiz' : '#nextQuestionBtn').click();
    }
    await page.locator('#quizResultsPanel').waitFor({ state: 'visible' });
    console.log('Quiz submitted; checking Firebase Auth and private RTDB persistence');
    await page.waitForFunction(() => Boolean(window.FirebaseSync.auth.currentUser));
    const id = await page.evaluate(() => BigMindsSession.get().participantId);
    const token = await page.evaluate(() => FirebaseSync.auth.currentUser.getIdToken());
    const params = new URLSearchParams({ns: project + '-default-rtdb', auth: token});
    const ownRecord = async () => {
      const response = await fetch('http://' + host + ':9000/participantSessions/' + id + '.json?' + params, {signal: AbortSignal.timeout(5000)});
      return response.ok ? response.json() : {};
    };
    const waitForRecord = async predicate => {
      for (let i = 0; i < 100; i++) {
        if (predicate(await ownRecord())) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw Error('Timed out waiting for participant data in RTDB');
    };
    await waitForRecord(record => record?.quiz?.answers);
    assert.equal(Object.keys((await ownRecord()).quiz.answers).length, 6);
    console.log('PASS Curiosity Quiz and six answers stored on the owner record');

    await page.goto(site.base + '/progress.html');
    for (const [type, button] of [['pre', '#btnProgressPreSurvey'], ['post', '#btnProgressPostSurvey']]) {
      await page.locator(button).click();
      for (const grid of await page.locator('.emoji-rating-grid').all()) await grid.locator('[data-value="4"]').click();
      await page.locator('#survey-qualitative-input').fill('Fixture ' + type + ' reflection');
      await page.locator('#survey-submit-btn').click();
      await page.locator('#certificate-modal-overlay').waitFor({ state: 'hidden' });
      const record = await ownRecord();
      assert.equal(record[type + 'Survey'].score, 4);
      assert.equal(record[type + 'Survey'].qualitative, 'Fixture ' + type + ' reflection');
    }
    console.log('PASS pre/post surveys saved with five ratings, scores and reflections');

    await page.locator('#progressCertificateBtn').click();
    for (const [format, signature] of [['pdf', Buffer.from('%PDF')], ['png', Buffer.from([137,80,78,71])]]) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-certificate-export="' + format + '"]').click()]);
      const bytes = await readFile(await download.path());
      assert.ok(bytes.subarray(0, signature.length).equals(signature));
    }
    console.log('PASS certificate PDF and PNG downloads on phone viewport');

    await page.goto(site.base + '/explore.html');
    const onboarding = page.locator('#onboardingNameInput');
    if (await onboarding.isVisible()) {
      await onboarding.fill('Fixture Learner');
      await page.locator('#onboardingForm button[type=submit]').click();
    }
    const node = page.locator('.node-card').first();
    // The map can pan; its first node may be outside the narrow initial viewport.
    await node.dispatchEvent('click');
    await page.locator('#toggleExploredBtn').click();
    await waitForRecord(record => record?.pathwayProgress?.exploredNodes?.length > 0);
    assert.equal((await ownRecord()).pathwayProgress.exploredNodes.length, 1);
    console.log('PASS Pathway Explorer marks a distinct node and persists progress');

    const coordinator = await account(true);
    await page.goto(site.base + '/service-project.html');
    await page.locator('#admin-email-input').fill(coordinator.email);
    await page.locator('#admin-passkey-input').fill(coordinator.password);
    await page.locator('#admin-auth-form button[type=submit]').click();
    await page.locator('#admin-auth-overlay').waitFor({ state: 'hidden' });
    await page.locator('button[data-tab="tab-handover"]').click();
    await page.locator('#participant-search').fill(id);
    await page.getByRole('button', { name: 'Inspect', exact: true }).click();
    assert.ok((await page.locator('#modal-body').innerText()).includes('Fixture post reflection'));
    await page.locator('#btn-close-modal').click();
    await page.locator('#btn-admin-lock').click();
    await page.locator('#admin-auth-overlay').waitFor({ state: 'visible' });
    await page.waitForFunction(() => !window.planData && !Object.keys(window.activeParticipants || {}).length);
    assert.deepEqual(errors, []);
    console.log('PASS coordinator sign-in, participant search, inspection and session lock');
  } finally {
    await browser.close();
    site.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
