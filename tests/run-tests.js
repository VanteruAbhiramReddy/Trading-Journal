const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

const logger = require('../src/main/logger');
const { initDatabase, closeDatabase, getDb, checkIntegrity } = require('../src/main/db');
const backup = require('../src/main/backup');
const auth = require('../src/main/auth');
const strategyService = require('../src/main/services/strategyService');
const tradeService = require('../src/main/services/tradeService');
const analyticsService = require('../src/main/services/analyticsService');
const notesService = require('../src/main/services/notesService');
const exportService = require('../src/main/services/exportService');
const importService = require('../src/main/services/importService');
const {
  initScreenshotStorage,
  resolveUserScreenshotPath
} = require('../src/main/services/screenshotService');

// Minimal valid 1x1 PNG buffer
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Minimal valid JPEG SOI + header bytes
const TINY_JPG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9
]).toString('base64');

async function runTests() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'traderz_test_'));
  const dbPath = path.join(tempRoot, 'journal.db');
  const screenshotsDir = path.join(tempRoot, 'screenshots');
  const backupsDir = path.join(tempRoot, 'backups');
  const logsDir = path.join(tempRoot, 'logs');

  let passed = 0;
  function test(name, fn) {
    return Promise.resolve()
      .then(fn)
      .then(() => {
        passed += 1;
        console.log(`PASS: ${name}`);
      })
      .catch((err) => {
        console.error(`FAIL: ${name}`);
        console.error(err);
        throw err;
      });
  }

  try {
    logger.initLogger(logsDir);
    initScreenshotStorage(screenshotsDir);
    backup.initBackupSystem(backupsDir);
    const db = initDatabase(dbPath);

    await test('1. SQLite PRAGMAs (foreign_keys, WAL) & 7 core markets seeded', () => {
      const fk = db.pragma('foreign_keys', { simple: true });
      const jm = db.pragma('journal_mode', { simple: true });
      assert.strictEqual(fk, 1);
      assert.strictEqual(String(jm).toLowerCase(), 'wal');
      const markets = strategyService.getMarkets();
      assert.strictEqual(markets.length, 7);
      assert.deepStrictEqual(
        markets.map((m) => m.name),
        [
          'Equities / Stock',
          'Forex',
          'Commodities',
          'Derivatives',
          'Bond / Debt',
          'Money Market',
          'Cryptocurrency'
        ]
      );
    });

    let userA = null;
    let userB = null;

    await test('2. Authentication: register 2 users, verify scrypt hashing, login/logout, duplicates', () => {
      assert.throws(() => auth.registerUser({ username: '', password: 'abc', confirmPassword: 'abc' }));
      assert.throws(() =>
        auth.registerUser({ username: 'alice', password: 'secret', confirmPassword: 'mismatch' })
      );

      userA = auth.registerUser({ username: 'Alice', password: 'password123', confirmPassword: 'password123' });
      assert.strictEqual(userA.username, 'Alice');
      assert.strictEqual(userA.theme, 'light');

      assert.throws(() =>
        auth.registerUser({ username: 'alice', password: 'password123', confirmPassword: 'password123' })
      );

      auth.logoutUser();
      assert.strictEqual(auth.getCurrentUser(), null);

      userB = auth.registerUser({ username: 'Bob', password: 'bobpassword', confirmPassword: 'bobpassword' });
      assert.notStrictEqual(userA.id, userB.id);

      const rawA = db.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').get(userA.id);
      const rawB = db.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').get(userB.id);
      assert.notStrictEqual(rawA.password_hash, 'password123');
      assert.notStrictEqual(rawA.password_salt, rawB.password_salt);

      assert.throws(() => auth.loginUser({ username: 'Alice', password: 'wrong' }));
      const loggedA = auth.loginUser({ username: 'ALICE', password: 'password123' });
      assert.strictEqual(loggedA.id, userA.id);

      auth.updateUserTheme('dark');
      assert.strictEqual(auth.getCurrentUser().theme, 'dark');
      auth.updateUserTheme('light');
    });

    let eurAsset = null;
    let btcAsset = null;
    let m15Tf = null;
    let h1Tf = null;
    let stratA1 = null;
    let stratA2 = null;

    await test('3. Assets & Timeframes: duplicate prevention & independence from markets', () => {
      eurAsset = strategyService.createAsset('EURUSD');
      btcAsset = strategyService.createAsset('BTCUSDT');
      assert.throws(() => strategyService.createAsset('eurusd'));
      assert.throws(() => strategyService.createAsset('   '));

      m15Tf = strategyService.createTimeframe('M15');
      h1Tf = strategyService.createTimeframe('H1');
      assert.throws(() => strategyService.createTimeframe('m15'));

      const markets = strategyService.getMarkets();
      const forexMarket = markets.find((m) => m.code === 'forex');
      const cryptoMarket = markets.find((m) => m.code === 'cryptocurrency');

      stratA1 = strategyService.createStrategy(userA.id, {
        name: 'Breakout Strategy',
        description: 'London open breakout',
        marketId: forexMarket.id,
        assetIds: [eurAsset.id, btcAsset.id],
        timeframeIds: [m15Tf.id, h1Tf.id],
        rrTargets: [{ rewardMultiplier: 2 }, { rewardMultiplier: 3 }],
        rules: [{ ruleName: 'Liquidity Sweep' }, { ruleName: 'HTF Alignment' }]
      });

      // Same asset reused in a completely different market category!
      stratA2 = strategyService.createStrategy(userA.id, {
        name: 'Crypto Trend',
        description: '',
        marketId: cryptoMarket.id,
        assetIds: [btcAsset.id],
        timeframeIds: [h1Tf.id],
        rrTargets: [{ rewardMultiplier: 4 }],
        rules: []
      });

      assert.strictEqual(stratA1.rrTargets.length, 2);
      assert.strictEqual(stratA1.rules.length, 2);
      assert.strictEqual(stratA2.assets[0].name, 'BTCUSDT');
    });

    await test('4. User isolation: User B cannot access User A strategies, trades, or notes', () => {
      assert.strictEqual(strategyService.listStrategiesForUser(userB.id).length, 0);
      assert.throws(() => strategyService.getStrategyDetail(userB.id, stratA1.id));
      assert.throws(() =>
        strategyService.updateStrategy(userB.id, stratA1.id, {
          name: 'Hacked',
          marketId: 1,
          assetIds: [eurAsset.id],
          timeframeIds: [m15Tf.id],
          rrTargets: [{ rewardMultiplier: 2 }],
          rules: []
        })
      );
      assert.throws(() => strategyService.deleteStrategy(userB.id, stratA1.id));
    });

    let t1, t2, t3, t4, t5;

    await test('5. Trade Logging: all 3 phases, Trade IDs, weekday override, screenshots & rules', () => {
      const rr2 = stratA1.rrTargets.find((r) => r.rewardMultiplier === 2).id;
      const rr3 = stratA1.rrTargets.find((r) => r.rewardMultiplier === 3).id;
      const ruleSweep = stratA1.rules.find((r) => r.ruleName === 'Liquidity Sweep').id;
      const ruleHtf = stratA1.rules.find((r) => r.ruleName === 'HTF Alignment').id;

      // Missing chartVisibility on backtest must fail
      assert.throws(() =>
        tradeService.createTrade(userA.id, {
          strategyId: stratA1.id,
          phase: 'backtest',
          tradeDate: '2026-12-01',
          timeHour: 9,
          timeMinute: 30,
          timePeriod: 'AM',
          tradeDay: 'Tuesday',
          assetId: eurAsset.id,
          timeframeId: m15Tf.id,
          direction: 'Long',
          rrResults: [
            { strategyRrId: rr2, result: 'Win' },
            { strategyRrId: rr3, result: 'Loss' }
          ],
          ruleResults: [
            { strategyRuleId: ruleSweep, evaluation: 'Yes' },
            { strategyRuleId: ruleHtf, evaluation: 'Yes' }
          ]
        })
      );

      // T-0001: Backtest, Unseen, Long, 1:2 Win (+2R), 1:3 Loss (-1R), Sweep=Yes, HTF=Yes
      t1 = tradeService.createTrade(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        chartVisibility: 'unseen',
        tradeDate: '2026-12-01',
        timeHour: 9,
        timeMinute: 30,
        timePeriod: 'AM',
        tradeDay: 'Tuesday',
        assetId: eurAsset.id,
        timeframeId: m15Tf.id,
        direction: 'Long',
        rrResults: [
          { strategyRrId: rr2, result: 'Win' },
          { strategyRrId: rr3, result: 'Loss' }
        ],
        ruleResults: [
          { strategyRuleId: ruleSweep, evaluation: 'Yes' },
          { strategyRuleId: ruleHtf, evaluation: 'Yes' }
        ],
        personalNotes: 'Clean London sweep',
        screenshot: { base64: TINY_PNG_BASE64, originalName: 'chart.png' }
      });
      assert.strictEqual(t1.tradeCode, 'T-0001');
      assert.strictEqual(t1.screenshotPath, `u${userA.id}/T-0001.png`);
      assert.strictEqual(fs.existsSync(resolveUserScreenshotPath(t1.screenshotPath)), true);

      // T-0002: Backtest, Seen, Short, 1:2 Loss (-1R), 1:3 Loss (-1R), Sweep=No, HTF=Yes
      t2 = tradeService.createTrade(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        chartVisibility: 'seen',
        tradeDate: '2026-12-02',
        timeHour: 2,
        timeMinute: 15,
        timePeriod: 'PM',
        tradeDay: 'Wednesday',
        assetId: eurAsset.id,
        timeframeId: h1Tf.id,
        direction: 'Short',
        rrResults: [
          { strategyRrId: rr2, result: 'Loss' },
          { strategyRrId: rr3, result: 'Loss' }
        ],
        ruleResults: [
          { strategyRuleId: ruleSweep, evaluation: 'No' },
          { strategyRuleId: ruleHtf, evaluation: 'Yes' }
        ]
      });
      assert.strictEqual(t2.tradeCode, 'T-0002');
      assert.strictEqual(t2.tradeTime, '14:15');
      assert.strictEqual(t2.tradeTimeDisplay, '02:15 PM');

      // T-0003: Backtest, Unseen, Long, 1:3 Win (+3R) -> cascades 1:2 to Win (+2R)
      // Also verify tradeDay is inferred from tradeDate (2026-12-03 = Thursday)
      t3 = tradeService.createTrade(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        chartVisibility: 'unseen',
        tradeDate: '2026-12-03',
        timeHour: 10,
        timeMinute: 0,
        timePeriod: 'AM',
        tradeDay: 'Sunday',
        assetId: btcAsset.id,
        timeframeId: m15Tf.id,
        direction: 'Long',
        rrResults: [
          { strategyRrId: rr2, result: 'Loss' },
          { strategyRrId: rr3, result: 'Win' }
        ],
        ruleResults: [
          { strategyRuleId: ruleSweep, evaluation: 'Yes' },
          { strategyRuleId: ruleHtf, evaluation: 'No' }
        ]
      });
      assert.strictEqual(t3.tradeDay, 'Thursday');
      assert.strictEqual(t3.rrResults.find((r) => r.rewardMultiplier === 2).result, 'Win');

      // T-0004: Backtest, Unseen, Short, 1:2 Pending, 1:3 Pending
      t4 = tradeService.createTrade(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        chartVisibility: 'unseen',
        tradeDate: '2026-12-04',
        timeHour: 11,
        timeMinute: 45,
        timePeriod: 'AM',
        tradeDay: 'Friday',
        assetId: eurAsset.id,
        timeframeId: m15Tf.id,
        direction: 'Short',
        rrResults: [
          { strategyRrId: rr2, result: 'Pending' },
          { strategyRrId: rr3, result: 'Pending' }
        ],
        ruleResults: [
          { strategyRuleId: ruleSweep, evaluation: 'Yes' },
          { strategyRuleId: ruleHtf, evaluation: 'Yes' }
        ]
      });

      // T-0005: Live trade (chartVisibility must be null)
      t5 = tradeService.createTrade(userA.id, {
        strategyId: stratA1.id,
        phase: 'live',
        tradeDate: '2026-12-05',
        timeHour: 8,
        timeMinute: 5,
        timePeriod: 'AM',
        tradeDay: 'Saturday',
        assetId: eurAsset.id,
        timeframeId: m15Tf.id,
        direction: 'Long',
        rrResults: [
          { strategyRrId: rr2, result: 'Win' },
          { strategyRrId: rr3, result: 'Win' }
        ],
        ruleResults: [
          { strategyRuleId: ruleSweep, evaluation: 'Yes' },
          { strategyRuleId: ruleHtf, evaluation: 'Yes' }
        ]
      });
      assert.strictEqual(t5.chartVisibility, null);
    });

    await test('6. Screenshot replacement & orphan cleanup', () => {
      const oldDiskPath = resolveUserScreenshotPath(t1.screenshotPath);
      const updated = tradeService.updateTrade(userA.id, t1.id, {
        strategyId: t1.strategyId,
        phase: t1.phase,
        chartVisibility: t1.chartVisibility,
        tradeDate: t1.tradeDate,
        tradeTime: t1.tradeTime,
        tradeDay: t1.tradeDay,
        assetId: t1.assetId,
        timeframeId: t1.timeframeId,
        direction: t1.direction,
        rrResults: t1.rrResults.map((r) => ({ strategyRrId: r.strategyRrId, result: r.result })),
        ruleResults: t1.ruleResults.map((ru) => ({
          strategyRuleId: ru.strategyRuleId,
          evaluation: ru.evaluation
        })),
        personalNotes: t1.personalNotes,
        screenshotAction: 'replace',
        screenshot: { base64: TINY_JPG_BASE64, originalName: 'new.jpg' }
      });
      assert.strictEqual(updated.screenshotPath, `u${userA.id}/T-0001.jpg`);
      assert.strictEqual(fs.existsSync(oldDiskPath), false);
      assert.strictEqual(fs.existsSync(resolveUserScreenshotPath(updated.screenshotPath)), true);
      t1 = updated;
    });

    await test('7. Analytics math verification against manually calculated datasets', () => {
      const rr2Id = stratA1.rrTargets.find((r) => r.rewardMultiplier === 2).id;
      const rr3Id = stratA1.rrTargets.find((r) => r.rewardMultiplier === 3).id;

      // Backtest 1:2: T1 (+2R), T2 (-1R), T3 (+2R cascaded), T4 (Pending excluded)
      // Completed = 3, Wins = 2, Losses = 1, WinRate = 66.67%, NetR = 3R, Expectancy = 1R
      // Equity curve: [2, 1, 3], Peak = 2 -> 1 (DD=1), MaxDD = 1R, MaxLosingStreak = 1
      const an2 = analyticsService.getStrategyAnalytics(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        selectedRrId: rr2Id
      });
      assert.strictEqual(an2.kpis.totalTrades, 4);
      assert.strictEqual(an2.kpis.completedTrades, 3);
      assert.strictEqual(an2.kpis.pending, 1);
      assert.strictEqual(an2.kpis.wins, 2);
      assert.strictEqual(an2.kpis.losses, 1);
      assert.strictEqual(an2.kpis.winRate, 66.67);
      assert.strictEqual(an2.kpis.netR, 3);
      assert.strictEqual(an2.kpis.expectancy, 1);
      assert.strictEqual(an2.kpis.maxDrawdown, 1);
      assert.strictEqual(an2.kpis.maxLosingStreak, 1);
      assert.strictEqual(an2.weekdayBreakdown.length, 7);

      // Verify perTargetBreakdowns contains independent stats for both 1:2 and 1:3
      assert.strictEqual(an2.perTargetBreakdowns.length, 2);
      const ptb2 = an2.perTargetBreakdowns.find((p) => p.rewardMultiplier === 2);
      const ptb3 = an2.perTargetBreakdowns.find((p) => p.rewardMultiplier === 3);
      assert.strictEqual(ptb2.kpis.netR, 3);
      assert.strictEqual(ptb3.kpis.netR, 1);
      assert.strictEqual(ptb2.directionBreakdown.Long.wins, 2);
      assert.strictEqual(ptb3.directionBreakdown.Long.wins, 1);
      assert.strictEqual(ptb2.weekdayBreakdown.length, 7);
      assert.strictEqual(ptb3.weekdayBreakdown.length, 7);

      // Rule performance for Liquidity Sweep on 1:2:
      // Yes completed: T1 (Win), T3 (Win) => 100% (n=2); T4 is Pending so excluded!
      // No completed: T2 (Loss) => 0% (n=1)
      const sweepPerf = an2.rulePerformance.find((r) => r.ruleName === 'Liquidity Sweep');
      assert.strictEqual(sweepPerf.yesCompleted, 2);
      assert.strictEqual(sweepPerf.yesSuccessPct, 100);
      assert.strictEqual(sweepPerf.noCompleted, 1);
      assert.strictEqual(sweepPerf.noSuccessPct, 0);

      // Backtest 1:3: T1 (-1R), T2 (-1R), T3 (+3R), T4 (Pending)
      // NetR = +1R, Equity: [-1, -2, +1], Peak starts 0 -> MaxDD = 2R, MaxLosingStreak = 2
      const an3 = analyticsService.getStrategyAnalytics(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        selectedRrId: rr3Id
      });
      assert.strictEqual(an3.kpis.netR, 1);
      assert.strictEqual(an3.kpis.maxDrawdown, 2);
      assert.strictEqual(an3.kpis.maxLosingStreak, 2);

      // Backtest Unseen Only filter: T1 (+2R), T3 (+2R), T4 (Pending) on 1:2 -> NetR = +4R, WinRate = 100%
      const anUnseen = analyticsService.getStrategyAnalytics(userA.id, {
        strategyId: stratA1.id,
        phase: 'backtest',
        chartVisibility: 'unseen',
        selectedRrId: rr2Id
      });
      assert.strictEqual(anUnseen.kpis.totalTrades, 3);
      assert.strictEqual(anUnseen.kpis.completedTrades, 2);
      assert.strictEqual(anUnseen.kpis.netR, 4);
      assert.strictEqual(anUnseen.kpis.winRate, 100);

      // Phase = 'all' with Unseen Only filter: must keep Live trade T5 (+2R) unaffected!
      const anAllUnseen = analyticsService.getStrategyAnalytics(userA.id, {
        strategyId: stratA1.id,
        phase: 'all',
        chartVisibility: 'unseen',
        selectedRrId: rr2Id
      });
      assert.strictEqual(anAllUnseen.kpis.totalTrades, 4); // T1, T3, T4 (unseen backtest) + T5 (live)
      assert.strictEqual(anAllUnseen.kpis.netR, 6);
      assert.ok(Array.isArray(anAllUnseen.phaseBreakdown));
      assert.strictEqual(anAllUnseen.phaseBreakdown.find((p) => p.phase === 'live').totalTrades, 1);

      // Forward Test has 0 trades (zero-trade state)
      const anForward = analyticsService.getStrategyAnalytics(userA.id, {
        strategyId: stratA1.id,
        phase: 'forward_test',
        selectedRrId: rr2Id
      });
      assert.strictEqual(anForward.kpis.totalTrades, 0);
      assert.strictEqual(anForward.kpis.completedTrades, 0);
    });

    await test('8. Historical rule & R:R preservation on strategy edit', () => {
      const rr2 = stratA1.rrTargets.find((r) => r.rewardMultiplier === 2);
      const ruleSweep = stratA1.rules.find((r) => r.ruleName === 'Liquidity Sweep');

      // Remove 1:2 target and rename Liquidity Sweep while keeping historical trade records intact
      const edited = strategyService.updateStrategy(userA.id, stratA1.id, {
        name: stratA1.name,
        description: stratA1.description,
        marketId: stratA1.marketId,
        assetIds: [eurAsset.id, btcAsset.id],
        timeframeIds: [m15Tf.id, h1Tf.id],
        rrTargets: [{ rewardMultiplier: 3 }, { rewardMultiplier: 5 }],
        rules: [{ id: ruleSweep.id, ruleName: 'Modified Sweep Rule' }]
      });

      assert.strictEqual(edited.rrTargets.length, 2);
      assert.ok(edited.allRrTargets.some((r) => r.rewardMultiplier === 2 && !r.isActive));
      // Old rule archived, new rule created
      assert.ok(edited.allRules.some((r) => r.ruleName === 'Liquidity Sweep' && !r.isActive));
      assert.ok(edited.rules.some((r) => r.ruleName === 'Modified Sweep Rule' && r.isActive));

      // Historical trade T-0001 still retains its original 1:2 Win & Liquidity Sweep=Yes evaluation
      const t1After = tradeService.getTradeById(userA.id, t1.id);
      assert.ok(t1After.rrResults.some((r) => r.rewardMultiplier === 2 && r.result === 'Win'));
      assert.ok(t1After.ruleResults.some((ru) => ru.ruleName === 'Liquidity Sweep' && ru.evaluation === 'Yes'));
    });

    await test('9. Notes CRUD, image attachment/replacement/cleanup & isolation', () => {
      const note = notesService.createNote(userA.id, {
        title: 'Session Review',
        description: 'Wait for London open sweep before entry.',
        image: { base64: TINY_PNG_BASE64, originalName: 'session.png' }
      });
      assert.strictEqual(notesService.listNotes(userA.id, 'London').length, 1);
      assert.strictEqual(notesService.listNotes(userB.id).length, 0);
      assert.throws(() => notesService.getNote(userB.id, note.id));
      assert.strictEqual(note.imagePath, `u${userA.id}/note_${note.id}.png`);
      assert.strictEqual(fs.existsSync(resolveUserScreenshotPath(note.imagePath)), true);

      // Replace note image with JPG and confirm old PNG is cleaned up
      const oldNoteDisk = resolveUserScreenshotPath(note.imagePath);
      const updatedNote = notesService.updateNote(userA.id, note.id, {
        title: note.title,
        description: note.description,
        imageAction: 'replace',
        image: { base64: TINY_JPG_BASE64, originalName: 'updated.jpg' }
      });
      assert.strictEqual(updatedNote.imagePath, `u${userA.id}/note_${note.id}.jpg`);
      assert.strictEqual(fs.existsSync(oldNoteDisk), false);
      assert.strictEqual(fs.existsSync(resolveUserScreenshotPath(updatedNote.imagePath)), true);
    });

    await test('10. Export ZIP security & Import ID remapping, collision handling & malformed rejection', async () => {
      const zipPath = path.join(tempRoot, 'TradingJournal_Export.zip');
      const expSummary = exportService.exportUserDataToZip(userA.id, zipPath);
      assert.strictEqual(expSummary.strategyCount, 2);
      assert.strictEqual(expSummary.tradeCount, 5);
      assert.strictEqual(expSummary.noteCount, 1);
      assert.strictEqual(expSummary.screenshotCount, 2);

      const zip = new AdmZip(zipPath);
      const entryNames = zip.getEntries().map((e) => e.entryName);
      assert.ok(entryNames.includes('data.json'));
      assert.ok(entryNames.includes('strategies.csv'));
      assert.ok(entryNames.includes('trades.csv'));
      assert.ok(entryNames.includes('notes.csv'));
      assert.ok(entryNames.includes('screenshots/T-0001.jpg'));
      assert.ok(entryNames.some((n) => n.startsWith('screenshots/note_') && n.endsWith('.jpg')));

      const exportedText = zip.getEntry('data.json').getData().toString('utf8');
      assert.strictEqual(exportedText.includes('password_hash'), false);
      assert.strictEqual(exportedText.includes('password_salt'), false);
      assert.strictEqual(exportedText.includes('Bob'), false);

      // Import into User B (clean account) and verify note image is restored for User B
      const impB = await importService.importFromFile(userB.id, zipPath);
      assert.strictEqual(impB.importedStrategies, 2);
      assert.strictEqual(impB.importedTrades, 5);
      assert.strictEqual(impB.importedNotes, 1);
      const userBNotes = notesService.listNotes(userB.id);
      assert.strictEqual(userBNotes.length, 1);
      assert.ok(userBNotes[0].imagePath && userBNotes[0].imageExists);

      // Import again into User A -> collision renaming "(Imported)" + fresh IDs + remapped screenshot
      const impA = await importService.importFromFile(userA.id, zipPath);
      assert.strictEqual(impA.renamedStrategies.length, 2);
      assert.ok(impA.renamedStrategies.some((r) => r.importedAs === 'Breakout Strategy (Imported)'));

      const userATrades = tradeService.listTrades(userA.id, { sortOrder: 'asc' });
      const reimportedT1 = userATrades.find((t) => t.tradeCode === 'T-0006');
      assert.ok(reimportedT1, 'Re-imported trade should receive new Trade ID T-0006');
      assert.strictEqual(reimportedT1.screenshotPath, `u${userA.id}/T-0006.jpg`);
      assert.strictEqual(reimportedT1.screenshotExists, true);

      // Malformed ZIP / path traversal rejection
      const badZipPath = path.join(tempRoot, 'malicious.zip');
      const badZip = new AdmZip();
      badZip.addFile('data.json', Buffer.from(exportedText, 'utf8'));
      badZip.addFile('../evil.txt', Buffer.from('bad', 'utf8'));
      badZip.writeZip(badZipPath);
      await assert.rejects(() => importService.importFromFile(userA.id, badZipPath));
    });

    await test('11. Backup, Integrity Check & Restore Recovery', async () => {
      const created = await backup.createBackup('test');
      assert.strictEqual(fs.existsSync(created.path), true);
      assert.strictEqual(backup.verifyBackupFile(created.path).ok, true);

      // Create an extra note after backup, then restore from backup and verify rollback
      const extraNote = notesService.createNote(userA.id, { title: 'Post-Backup Note', description: 'temp' });
      assert.strictEqual(notesService.listNotes(userA.id, 'Post-Backup').length, 1);

      backup.restoreFromBackup(created.filename);
      assert.strictEqual(notesService.listNotes(userA.id, 'Post-Backup').length, 0);
      assert.strictEqual(checkIntegrity(getDb()).ok, true);
      assert.ok(extraNote.id > 0);

      // Rename & Delete backup
      const renamed = backup.renameBackup(created.filename, 'Clean_Named_Backup');
      assert.strictEqual(renamed.filename, 'Clean_Named_Backup.db');
      assert.ok(backup.listBackups().some((b) => b.filename === 'Clean_Named_Backup.db'));
      backup.deleteBackup('Clean_Named_Backup.db');
      assert.strictEqual(
        backup.listBackups().some((b) => b.filename === 'Clean_Named_Backup.db'),
        false
      );
    });

    console.log(`\nALL ${passed} ACCEPTANCE TEST SUITES PASSED.`);
  } finally {
    closeDatabase();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
