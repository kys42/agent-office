// Run against the static build mounted at its project path, or against the deployed Pages URL.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
const base = new URL(process.argv[2] || 'http://127.0.0.1:4797/agent-branch-office/');
const engine = process.env.SHOWCASE_WEBKIT ? webkit : chromium;
const browser = await engine.launch(process.env.SHOWCASE_CHROME ? { channel: 'chrome' } : {});
try {
  for (const lang of ['en', 'ko']) {
    const p = await browser.newPage({ viewport: { width: 1360, height: 910 } });
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('response', (r) => {
      if (r.status() >= 400) problems.push(r.status() + ' ' + r.url());
    });
    p.on('request', (r) => {
      if (new URL(r.url()).pathname.includes('/api/'))
        problems.push('Unexpected collector request ' + r.url());
    });
    const url = new URL(lang === 'ko' ? 'ko/' : './', base);
    await p.goto(url.href + '#desk-2');
    assert.equal(await p.locator('#desk-choose-2').getAttribute('aria-selected'), 'true');
    assert.equal(await p.locator('.native-desk iframe').count(), 0);
    for (const width of [320, 390, 768, 1360]) {
      await p.setViewportSize({ width, height: 910 });
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        lang + ' overflow at ' + width,
      );
    }
    const seats = p.locator('.branch-seat');
    assert.equal(await seats.count(), 14);
    await seats.nth(6).click();
    assert.equal(await p.locator('[data-pet-branch]').innerText(), 'feat/search');
    assert.equal(await seats.nth(6).getAttribute('aria-pressed'), 'true');
    await seats.nth(3).click();
    assert.match(await p.locator('[data-pet-status]').innerText(), /2/);
    const motion = p.locator('[data-motion]');
    await motion.click();
    assert.equal(await motion.getAttribute('aria-pressed'), 'true');
    await motion.click();
    for (const file of [
      'branch-office-' + lang + '.png',
      'overtime-' + lang + '.png',
      'shift-' + lang + '.mp4',
    ]) {
      const asset = await p.request.head(new URL('assets/press/' + file, base).href);
      assert.equal(asset.status(), 200, file);
    }
    assert.equal((await p.request.head(new URL('press/', base).href)).status(), 200);
    for (const group of await p.locator('[data-tabs]').all()) {
      const tabs = group.getByRole('tab');
      await tabs.first().focus();
      await p.keyboard.press('End');
      assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
      assert.equal(await group.getByRole('tabpanel').count(), 1);
      await group
        .getByRole('tabpanel')
        .locator('img')
        .first()
        .evaluate((im) => im.decode());
      await p.keyboard.press('Home');
    }
    await p.locator('#desk-choose-2').click();
    const machine = p.locator('[data-workstation]');
    await machine.locator('.desk-icons [data-program="files"]').click();
    await machine.locator('.finder-items [data-program="notes"]').click();
    const note = machine.locator('.note-writing textarea');
    await note.fill('Check empty results.');
    await machine.locator('.notes-app input[type=checkbox]').last().check();
    assert.equal(await machine.locator('[data-task-count]').innerText(), '3 / 3');
    await p.locator('#desk-2 [data-open-chat]').click();
    await machine.locator('.context-reply input').fill('Check empty results next.');
    await machine.locator('.context-reply button').click();
    assert.ok(
      (await machine.locator('.context-log p').last().innerText()).includes(
        'Check empty results next.',
      ),
    );
    await machine.locator('[data-hide-chat]').click();
    await p.locator('#desk-choose-1').click();
    assert.equal(await note.inputValue(), 'Check empty results.');
    const buddy = p.locator('#chat-0 [data-buddy]');
    await buddy.click();
    assert.equal(await p.locator('#chat-0 .native-popup').isVisible(), false);
    await buddy.click();
    assert.equal(await p.locator('#chat-0 .native-popup').isVisible(), true);
    for (const i of [0, 1, 2, 3]) {
      await p.locator('#desk-choose-' + i).click();
      await p.locator('#desk-' + i + ' [data-play-dock]').click();
      const frame = p.frameLocator('.native-desk iframe');
      const selector = [
        '.desk-row.desk-floor:not(.is-tiny)',
        '.desk-row:not(.desk-floor):not(.is-tiny)',
        '.desk-row.is-tiny',
        '.desk-pet',
      ][i];
      await frame.locator(selector).first().waitFor();
      if (i === 2) {
        await note.fill('Editing with the live tiny dock.');
        assert.equal(await note.inputValue(), 'Editing with the live tiny dock.');
      }
      if (i === 0) {
        const flag = frame.locator('.zone-flag-cloth').first();
        await flag.focus();
        const project = await flag.evaluate((el) => el.closest('.row-zone').dataset.projectKey);
        const zone = frame.locator('.row-zone[data-project-key=' + JSON.stringify(project) + ']');
        const before = await zone.evaluate((el) => el.style.left);
        await flag.press('End');
        await frame
          .locator('body')
          .evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          );
        assert.notEqual(await zone.evaluate((el) => el.style.left), before, 'project flag moved');
        await zone.locator('.zone-flag-cloth').press('Home');
        await frame.locator('[data-session-id="demo:0"]').first().click();
        await frame.locator('aside.inspector').waitFor();
      }
      await p.locator('#playground .cinema-head button').click();
      await p.waitForFunction(() => !document.querySelector('.native-desk iframe'));
    }
    await p.locator('#chat-choose-1').click();
    await p.locator('#chat-1 .enlarge').click();
    await p.locator('#image-view img').evaluate((im) => im.decode());
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#image-view').isVisible(), false);
    const film = p.locator('[data-film]');
    assert.equal(
      (await p.request.head(new URL(await film.getAttribute('href'), url).href)).status(),
      200,
    );
    await film.click();
    if (process.env.SHOWCASE_CHROME || process.env.SHOWCASE_WEBKIT)
      await p.waitForFunction(() => document.querySelector('video').currentTime > 0.1);
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => document.querySelector('video').paused);
    assert.deepEqual(problems, []);
    console.log(
      lang,
      'passed modes, project movement, conversation, tabs, zoom, video and responsive widths',
    );
    await p.close();
  }
} finally {
  await browser.close();
}
