const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'traderz_e2e_'));
app.setPath('userData', tempUserData);

// Prevent main.js from quitting before we finish our E2E assertions if we want,
// actually we can require main.js and hook BrowserWindow creation!
const originalMainPath = path.join(__dirname, '..', 'src', 'main', 'main.js');

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForSelector(wc, selector, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await wc.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    if (found) return true;
    await delay(50);
  }
  throw new Error(`Timed out waiting for selector: ${selector}`);
}

require(originalMainPath);

app.whenReady().then(async () => {
  try {
    // Wait for mainWindow created by main.js
    let win = null;
    for (let i = 0; i < 60; i += 1) {
      const wins = BrowserWindow.getAllWindows();
      if (wins.length > 0) {
        win = wins[0];
        break;
      }
      await delay(50);
    }
    assert.ok(win, 'Main BrowserWindow should be created');

    const wc = win.webContents;
    if (wc.isLoading()) {
      await new Promise((resolve) => wc.once('did-finish-load', resolve));
    }

    // 1. Verify Login Screen renders in Light Mode
    await waitForSelector(wc, '#authForm');
    const loginCheck = await wc.executeJavaScript(`({
      theme: document.documentElement.getAttribute('data-theme'),
      hasUsername: Boolean(document.querySelector('#authUsername')),
      hasPassword: Boolean(document.querySelector('#authPassword')),
      hasChartJs: typeof window.Chart === 'function',
      hasApi: Boolean(window.api && window.api.auth && window.api.strategies && window.api.trades)
    })`);
    assert.strictEqual(loginCheck.theme, 'light', 'Login screen must default to Light Mode');
    assert.strictEqual(loginCheck.hasUsername, true);
    assert.strictEqual(loginCheck.hasPassword, true);
    assert.strictEqual(loginCheck.hasChartJs, true, 'Local Chart.js must be loaded offline');
    assert.strictEqual(loginCheck.hasApi, true, 'Secure preload API must be exposed');
    console.log('E2E PASS: 1. Login screen Light Mode, Chart.js & preload API verified');

    // 2. Register an account via the UI
    await wc.executeJavaScript(`document.querySelector('#tabCreateAccount').click()`);
    await waitForSelector(wc, '#authConfirmPassword');
    await wc.executeJavaScript(`
      document.querySelector('#authUsername').value = 'E2ETrader';
      document.querySelector('#authPassword').value = 'pass1234';
      document.querySelector('#authConfirmPassword').value = 'pass1234';
      document.querySelector('#authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    `);

    await waitForSelector(wc, '#createStrategyBtn');
    console.log('E2E PASS: 2. Registration & Dashboard navigation verified');

    // 3. Toggle Dark Mode and verify persistence across reload
    await wc.executeJavaScript(`document.querySelector('#headerThemeBtn').click()`);
    await delay(150);
    const darkTheme = await wc.executeJavaScript(`document.documentElement.getAttribute('data-theme')`);
    assert.strictEqual(darkTheme, 'dark');
    await wc.reload();
    await waitForSelector(wc, '#createStrategyBtn');
    const restoredTheme = await wc.executeJavaScript(`document.documentElement.getAttribute('data-theme')`);
    assert.strictEqual(restoredTheme, 'dark', 'Dark mode preference must persist across reload');
    console.log('E2E PASS: 3. Dark mode toggle & persistence across reload verified');

    // 4. Create Strategy via UI modal (+ Add Asset, + Add Timeframe, + Add R:R, + Add Rule)
    await wc.executeJavaScript(`document.querySelector('#createStrategyBtn').click()`);
    await waitForSelector(wc, '#stratNameInput');

    await wc.executeJavaScript(`
      document.querySelector('#stratNameInput').value = 'E2E Breakout';
      document.querySelector('#stratNameInput').dispatchEvent(new Event('input'));
      document.querySelector('#stratMarketSelect').value = '2';
      document.querySelector('#stratMarketSelect').dispatchEvent(new Event('change'));
      document.querySelector('#addAssetBtn').click();
    `);
    await waitForSelector(wc, '#subSimpleInput');
    await wc.executeJavaScript(`
      document.querySelector('#subSimpleInput').value = 'EURUSD';
      document.querySelector('#subSimpleInput').closest('.modal-dialog').querySelector('.modal-footer .btn-primary').click();
    `);
    await delay(250);

    await wc.executeJavaScript(`document.querySelector('#addTimeframeBtn').click()`);
    await waitForSelector(wc, '#subSimpleInput');
    await wc.executeJavaScript(`
      document.querySelector('#subSimpleInput').value = 'M15';
      document.querySelector('#subSimpleInput').closest('.modal-dialog').querySelector('.modal-footer .btn-primary').click();
    `);
    await delay(250);

    // Add R:R 1:2 and 1:3
    await wc.executeJavaScript(`document.querySelector('#openAddRrBtn').click()`);
    await waitForSelector(wc, '#rrRightInput');
    await wc.executeJavaScript(`
      document.querySelector('#rrRightInput').value = '2';
      document.querySelector('#rrRightInput').closest('.modal-dialog').querySelector('.modal-footer .btn-primary').click();
    `);
    await delay(150);

    await wc.executeJavaScript(`document.querySelector('#openAddRrBtn').click()`);
    await waitForSelector(wc, '#rrRightInput');
    await wc.executeJavaScript(`
      document.querySelector('#rrRightInput').value = '3';
      document.querySelector('#rrRightInput').closest('.modal-dialog').querySelector('.modal-footer .btn-primary').click();
    `);
    await delay(150);

    // Add Rule
    await wc.executeJavaScript(`document.querySelector('#addRuleRowBtn').click()`);
    await waitForSelector(wc, '.rule-name-input');
    await wc.executeJavaScript(`
      const rInp = document.querySelector('.rule-name-input');
      rInp.value = 'Session Open';
      rInp.dispatchEvent(new Event('input'));
    `);

    // Save Strategy
    await wc.executeJavaScript(`
      document.querySelector('.modal-dialog.modal-lg .modal-footer .btn-primary').click();
    `);
    await waitForSelector(wc, '.strategy-card');
    const cardText = await wc.executeJavaScript(`document.querySelector('.strategy-card').textContent`);
    assert.ok(cardText.includes('E2E Breakout') && cardText.includes('EURUSD') && cardText.includes('M15'));
    console.log('E2E PASS: 4. Strategy creation with Asset, Timeframe, R:R, and Rule modals verified');

    // 5. Open Strategy Dashboard, log a trade, verify Tile & Grid views, and verify Charts view
    await wc.executeJavaScript(`document.querySelector('.strategy-card').click()`);
    await waitForSelector(wc, '#logTradeBtn');
    await wc.executeJavaScript(`document.querySelector('#logTradeBtn').click()`);
    await waitForSelector(wc, '#tradeAssetSelect');

    await wc.executeJavaScript(`
      document.querySelectorAll('.rr-result-select').forEach((sel) => {
        sel.value = 'Win';
        sel.dispatchEvent(new Event('change'));
      });
      document.querySelector('#tradeNotesInput').value = 'E2E trade note';
      document.querySelector('#tradeNotesInput').dispatchEvent(new Event('input'));
      document.querySelector('.modal-dialog.modal-lg .modal-footer .btn-primary').click();
    `);

    await waitForSelector(wc, '.trade-tile');
    await wc.executeJavaScript(`document.querySelector('[data-layout="grid"]').click()`);
    await waitForSelector(wc, '.trade-grid-card');

    // Switch to Charts workspace and verify Chart.js canvases & multi-ratio toggles
    await wc.executeJavaScript(`document.querySelector('#wsChartsBtn').click()`);
    await waitForSelector(wc, '#equityCurveCanvas');
    await delay(200);
    const chartCheck = await wc.executeJavaScript(`({
      hasEquity: Boolean(document.querySelector('#equityCurveCanvas')),
      hasRrPie: Boolean(document.querySelector('#rrComparisonCanvas')),
      hasRuleBar: Boolean(document.querySelector('#rulePerfCanvas')),
      hasWeekday: Boolean(document.querySelector('#weekdayCanvas')),
      ddButtons: document.querySelectorAll('.dd-rr-btn').length,
      ruleButtons: document.querySelectorAll('.rule-rr-btn').length,
      dirButtons: document.querySelectorAll('.dir-rr-btn').length,
      weekdayButtons: document.querySelectorAll('.weekday-rr-btn').length,
      bothDirSections: document.body.innerText.includes('R:R Target 1:2') && document.body.innerText.includes('R:R Target 1:3')
    })`);
    assert.strictEqual(chartCheck.hasEquity, true);
    assert.strictEqual(chartCheck.hasRrPie, true);
    assert.strictEqual(chartCheck.hasRuleBar, true);
    assert.strictEqual(chartCheck.hasWeekday, true);
    assert.strictEqual(chartCheck.ddButtons, 3); // All Ratios + 1:2 + 1:3
    assert.strictEqual(chartCheck.ruleButtons, 3);
    assert.strictEqual(chartCheck.dirButtons, 3);
    assert.strictEqual(chartCheck.weekdayButtons, 3);
    assert.strictEqual(chartCheck.bothDirSections, true);

    // Toggle individual ratio (e.g. 1:3) on Direction Breakdown and Drawdown
    await wc.executeJavaScript(`
      document.querySelectorAll('.dir-rr-btn')[2].click();
      document.querySelectorAll('.dd-rr-btn')[2].click();
    `);
    await delay(100);
    const toggledSingleDir = await wc.executeJavaScript(
      `document.querySelectorAll('.dir-rr-btn')[2].classList.contains('active')`
    );
    assert.strictEqual(toggledSingleDir, true);
    console.log('E2E PASS: 5. Trade logging, Tile/Grid views, and multi-ratio Chart.js analytics verified');

    // 6. Verify Notes (including image input & attachment via clipboard/API), Settings, and Storage
    await wc.executeJavaScript(`document.querySelector('[data-route="notes"]').click()`);
    await waitForSelector(wc, '#newNoteBtn');
    await wc.executeJavaScript(`document.querySelector('#newNoteBtn').click()`);
    await waitForSelector(wc, '#uploadNoteImageBtn');
    const noteImgVerify = await wc.executeJavaScript(`(async () => {
      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const created = await window.api.notes.create({
        title: 'E2E Note With Image',
        description: 'Chart observation',
        image: { dataUrl: tinyPng, originalName: 'note.png' }
      });
      return { hasImg: Boolean(created.imagePath), hasUploadBtn: Boolean(document.querySelector('#uploadNoteImageBtn')) };
    })()`);
    assert.strictEqual(noteImgVerify.hasImg, true);
    assert.strictEqual(noteImgVerify.hasUploadBtn, true);
    await wc.executeJavaScript(`document.querySelector('[data-route="notes"]').click()`);
    await waitForSelector(wc, '.note-item-btn');
    await delay(100);
    const noteListHasImageBadge = await wc.executeJavaScript(
      `document.querySelector('.note-item-btn').innerText.includes('Image')`
    );
    assert.strictEqual(noteListHasImageBadge, true);
    await wc.executeJavaScript(`document.querySelector('[data-route="settings"]').click()`);
    await waitForSelector(wc, '#createBackupBtn');
    await delay(150);

    assert.strictEqual(fs.existsSync(path.join(tempUserData, 'journal.db')), true);
    assert.strictEqual(fs.existsSync(path.join(tempUserData, 'screenshots')), true);
    assert.strictEqual(fs.existsSync(path.join(tempUserData, 'backups')), true);
    assert.strictEqual(fs.existsSync(path.join(tempUserData, 'logs')), true);
    console.log('E2E PASS: 6. Notes, Settings, and userData directory structure verified');

    console.log('\nALL ELECTRON E2E VERIFICATION CHECKS PASSED.');
    app.exit(0);
  } catch (err) {
    console.error('E2E FAILURE:', err);
    app.exit(1);
  } finally {
    try {
      fs.rmSync(tempUserData, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup lock on Windows while exiting
    }
  }
});
