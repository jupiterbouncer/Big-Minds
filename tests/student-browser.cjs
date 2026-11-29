/* Static student UI regression. Firebase persistence has a separate emulator suite. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { startSite, browserContext } = require('./local-fixture.cjs');

const exercises = [
  ['programming', '#wpName', 'Nuri', '#wpPreviewName', 'Nuri'],
  ['graphic-design', '#posterHeadline', 'School club', '#posterOutHead', 'School club'],
  ['financial-literacy', '#wbAllowance', '20000', '#wbFoodPct', '9,000'],
  ['public-speaking', '#spHook', 'Test the microphone', '#spPreviewText', 'Test the microphone'],
  ['entrepreneurship', '#vpName', 'Library club', '#vpPitchOut', 'Library club']
];

async function checkVideoPlayer(page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 48;
    const draw = canvas.getContext('2d');
    const stream = canvas.captureStream(10);
    const recorder = new MediaRecorder(stream, {mimeType: 'video/webm;codecs=vp8'});
    const chunks = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    const stopped = new Promise(resolve => recorder.onstop = resolve);
    recorder.start();
    for (const colour of ['red', 'blue', 'green', 'black']) {
      draw.fillStyle = colour;
      draw.fillRect(0, 0, canvas.width, canvas.height);
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(track => track.stop());
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  let requests = 0;
  const fallbackWebm = Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAOGEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEnTbuMU6uEHFO7a1OsggNw7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDBEiYhAj0AAAAAAABZUrmvMrgEAAAAAAABD14EBc8WIwwVhY4NWeMScgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QE95DV4JSwgUC6gTCagQJVsIhVt4ECVbiBAhJUw2f6c3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS4xLjEwMHNz1WPAi2PFiMMFYWODVnjEZ8igRaOHRU5DT0RFUkSHk0xhdmM2MS4zLjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAwMDAwMAAfQ7Z1QcTngQCjw4EAAIBQAwCdASpAADAAAEcIhYWIhYSIAgICdaoD+AIHCNVnmY830gD+/uu8v/wF/+Av/wF//4C//9yAeyAeyAfv3ACjooEAUwBRAgAFEKwAGAzQyaJ8u5AUEvmZxYD+TuAkg3wLQACjooEApwAxAgAFEKwAGAAaTe/0ADa6xHMfAP5S/yRsQG+BaACjnYEA+gAxAgAFEKwAGAAaTe/0ADa6xHMfAP5OiIAAo6KBAU0AMQIABRCsABgAGk3v9AA2usRzHwD+Uv8kbEBvgWgAo6KBAaEAMQIABRCsABgAGk3v9AA2usRzHwD+h8a1qfBvgWgAo6GBAfQAMQIABRCsABgAGk3v9AA2usRzHwD+TuAkg3wLQACjnoECRwAxAgAFEKwAGAAaTe/0ADa6xHMfAP5S/xWAIKOigQKbADECAAUQrAAYABpN7/QANrrEcx8A/lL/JGxAb4FoAKOhgQLuADECAAUQrAAYABpN7/QANrrEcx8A/k7gJIN8C0AAo6KBA0EAMQIABRCsABgAGk3v9AA2usRzHwD+Uv8kbEBvgWgAo52BA5UAMQIABRCsABgAGk3v9AA2usRzHwD+ToiAABxTu2uRu4+zgQC3iveBAfGCAabwgQM=',
    'base64'
  );
  const clipBuffer = bytes.length >= 250 ? Buffer.from(bytes) : fallbackWebm;
  await page.route('**/content/test-video.webm', route => {
    requests++;
    return route.fulfill({contentType:'video/webm', body:clipBuffer});
  });
  await page.route('**/content/test-missing.webm', route => route.fulfill({status:404,body:''}));
  await page.evaluate(() => {
    const app = window.mentorshipModuleApp;
    app.currentModule.watch.videos = [
      {id:'test-playable',title:'Player test',description:'Synthetic clip',duration:'1 second',type:'local',url:'content/test-video.webm'},
      {id:'test-missing',title:'Missing file test',description:'Synthetic missing clip',duration:'',type:'local',url:'content/test-missing.webm'}
    ];
    app.navigateToStage('watch');
  });
  assert.equal(requests, 0, 'no video bytes requested before playback');
  const player = page.locator('[data-local-video="test-playable"]');
  assert.equal(await player.getAttribute('preload'), 'none');
  await player.evaluate(async video => { video.muted = true; await video.play(); });
  assert.ok(requests > 0 && await player.evaluate(video => video.videoWidth > 0));
  await page.locator('[data-local-video="test-missing"]').evaluate(video => video.play().catch(() => {}));
  await page.locator('[data-video-error="test-missing"]').waitFor();
}

async function checkResources(page, checkBytes) {
  const resources = await page.evaluate(() => window.mentorshipModuleApp.currentModule.learn.resources);
  const cards = page.locator('[data-resource-id]');
  assert.equal(await cards.count(), resources.length);
  for (const [index, resource] of resources.entries()) {
    const card = cards.nth(index);
    const download = card.locator('[data-resource-download]');
    if (resource.status !== 'ready' || !resource.url) {
      assert.equal(await download.count(), 0);
      continue;
    }
    assert.equal(await download.getAttribute('href'), resource.url);
    if (checkBytes) {
      const pending = page.waitForEvent('download');
      await download.click();
      const downloaded = await pending;
      const expected = path.join(__dirname, '..', resource.url);
      assert.ok((await fs.readFile(await downloaded.path())).equals(await fs.readFile(expected)));
    }
    const preview = card.locator('[data-resource-preview]');
    if (await preview.count()) {
      await preview.locator('summary').click();
      await preview.locator('iframe, img').waitFor();
      if (await preview.locator('img').count()) {
        await page.waitForFunction(id => document.querySelector('[data-resource-id="' + id + '"] img')?.naturalWidth > 0,
          await card.getAttribute('data-resource-id'));
      }
      await preview.locator('summary').click();
    }
  }
}

async function main() {
  const site = await startSite();
  let browser;
  try {
    browser = await chromium.launch(process.env.BIG_MINDS_CHROMIUM ? { executablePath: process.env.BIG_MINDS_CHROMIUM } : {});
    for (const [width,height] of [[390,844],[820,1180],[1440,900]]) {
      const context = await browserContext(browser, {width,height});
      await context.route('**/js/firebaseSync.js', route => route.fulfill({contentType:'application/javascript',body:''}));
      await context.addInitScript(() => {
        if (localStorage.getItem('bigminds_student_session')) return;
        localStorage.setItem('bigminds_student_session', JSON.stringify({
          participantId:'bm_part_static_fixture',displayName:'Explorer',selectedCurrency:'NGN',
          moduleProgress:{programming:{lastStage:'practise',completedStages:['discover'],
            practiceNote:'Previous challenge',quizAnswers:{'prog-kc-1':0},reflectionNote:'My earlier reflection',confidenceRating:3}}
        }));
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const errors = [];
      const contentRequests = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/content/')) contentRequests.push(request.url()); });
      const choose = async stage => {
        if (width < 768) await page.locator('#mobileStageSelect').selectOption(stage);
        else await page.locator('[data-stage-btn="' + stage + '"]').click();
        assert.equal(new URL(page.url()).searchParams.get('stage'), stage);
        await page.waitForFunction(stage => window.mentorshipModuleApp.currentStageId === stage, stage);
      };
      await page.goto(site.base + '/mentorship.html');
      assert.equal(await page.locator('.learn-area').count(), 5);
      assert.equal(contentRequests.length, 0);
      for (const [slug,input,value,output,expected] of exercises) {
        await page.goto(site.base + '/module.html?area=' + slug + '&stage=discover');
        await choose('watch');
        if (slug === 'entrepreneurship' && width === 390) {
          const player = page.locator('video[data-local-video="ent-vid-1"]');
          assert.equal(await player.getAttribute('preload'), 'none');
          assert.equal(await page.getByRole('link', {name:'Watch on YouTube'}).getAttribute('href'), 'https://youtu.be/l4k8ewwlKoU');
          await player.evaluate(async video => { video.muted = true; await video.play(); });
          await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.2);
          console.log('Entrepreneurship MP4 plays; duration in seconds:', await player.evaluate(video => video.duration));
        }
        await choose('learn');
        await checkResources(page, width === 390);
        await choose('practise');
        await page.locator(input).fill(value);
        assert.ok((await page.locator(output).textContent()).toLowerCase().includes(expected.toLowerCase()), slug + ' sandbox');
        if (slug === 'programming') assert.equal(await page.locator('#practiceNoteInput').inputValue(),'Previous challenge');
        await page.locator('#confirmPracticeBtn').click();
        await choose('reflect');
        if (slug === 'programming') {
          assert.equal(await page.locator('#reflectWrittenInput').inputValue(),'My earlier reflection');
          assert.ok(await page.locator('input[name="kc_prog-kc-1"][value="0"]').isChecked());
          await page.locator('#reflectWrittenInput').fill('A school club project');
          await page.locator('#moduleReflectForm button[type=submit]').click();
        }
        await choose('explore-further');
        await page.goBack();
        await page.waitForFunction(() => window.mentorshipModuleApp.currentStageId === 'reflect');
        await page.reload();
        await page.waitForFunction(() => window.mentorshipModuleApp.currentStageId === 'reflect');
        if (slug === 'programming') assert.equal(await page.locator('#reflectWrittenInput').inputValue(),'A school club project');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), slug + ' horizontal overflow');
      }
      if (width === 390) {
        await choose('learn');
        const download = page.locator('[data-resource-download]').first();
        await page.route(await download.getAttribute('href').then(src => new URL(src,page.url()).href),
          route => route.fulfill({status:404,body:''}));
        await download.click();
        await page.getByText('This file could not be opened.', {exact:false}).waitFor();
        await checkVideoPlayer(page);
      }
      await page.goto(site.base + '/progress.html');
      assert.match(await page.locator('.learn-area').first().textContent(), /3 of 6 stages complete/);
      assert.deepEqual(errors, []);
      console.log(width + 'x' + height + ' — five modules, all six stages, resource controls, sandbox edits, saved progress, back and reload passed.');
      await context.close();
    }
    console.log('Verified repository downloads byte-for-byte; synthetic WebM playback, no preload and missing media feedback passed.');
  } finally {
    await browser?.close();
    site.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
