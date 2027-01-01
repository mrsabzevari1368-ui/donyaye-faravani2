const { chromium } = require('playwright');
const path = require('path');
const { PNG } = require('pngjs');
const root = path.resolve(__dirname, '..');

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader']
  });
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('https://donyae-faravani-api.onrender.com/**', route =>
    route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Browser test: offline API' }) })
  );

  try {
    await page.goto('file://' + path.join(root, 'app/src/main/assets/index.html'), { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const opened = await page.evaluate(() => {
      if (typeof window.enterGuestMode !== 'function' || typeof window.show !== 'function') throw new Error('توابع ورود مهمان یا نمایش صفحه بارگذاری نشدند.');
      window.enterGuestMode();
      window.show('monopoly');
      return {
        pageActive: document.querySelector('#monopoly')?.classList.contains('active'),
        stageExists: !!document.querySelector('#monopoly .board-stage'),
        boardExists: !!document.querySelector('#monopoly #board'),
        threeLoaded: !!window.THREE,
        renderFunction: typeof window.renderMonopoly3D
      };
    });
    await page.waitForTimeout(1200);
    let cameraConvergenceError = null;
    try {
      await page.waitForFunction(() => {
        const camera = window.__faravana3DStatus?.camera;
        return camera && camera.distance >= 11.3 && camera.distance <= 12.5 &&
          camera.elevationDegrees >= 69 && camera.elevationDegrees <= 71;
      }, null, { timeout: 10000 });
    } catch (error) {
      cameraConvergenceError = error.message;
    }

    const result = await page.evaluate(() => {
      const stage = document.querySelector('#monopoly .board-stage');
      const canvas = document.querySelector('#monopoly #board3dCanvas');
      const gl = canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl'));
      return {
        pageActive: document.querySelector('#monopoly')?.classList.contains('active'),
        stageExists: !!stage,
        stageWidth: stage?.clientWidth || 0,
        stageHeight: stage?.clientHeight || 0,
        active: !!stage?.classList.contains('monopoly-3d-active'),
        canvas: !!canvas,
        canvasWidth: canvas?.width || 0,
        canvasHeight: canvas?.height || 0,
        webgl: !!gl,
        status: window.__faravana3DStatus || null,
        camera: window.__faravana3DStatus?.camera || null
      };
    });

    result.cameraConvergenceError = cameraConvergenceError;

    const gameplay = await page.evaluate(async () => {
      if (typeof window.newGame !== 'function' || typeof window.buyProperty !== 'function') {
        throw new Error('Game purchase handlers are not available.');
      }
      window.newGame();
      const game = window.g();
      const propertyIndex = Object.keys(prices).map(Number).find(index => Number(prices[index]) > 0 && Number(prices[index]) <= game.cash);
      if (propertyIndex < 0) throw new Error('No affordable purchasable property exists for the gameplay test.');
      game.turn = 'me';
      game.cash = Number(prices[propertyIndex]) + 1000000;
      game.pos = propertyIndex;
      window.renderGame();
      window.buyProperty(propertyIndex);
      await new Promise(resolve => setTimeout(resolve, 500));
      const purchase = {
        index: propertyIndex,
        name: names[propertyIndex],
        owner: window.g().owned[propertyIndex],
        selectedProperty: window.__faravana3DStatus?.selectedProperty,
        structures: window.__faravana3DStatus?.city?.propertyStructures || 0,
        detailText: document.querySelector('#mw-selected-property')?.textContent || ''
      };
      window.newGame();
      window.g().turn = 'me';
      const startPosition = window.g().pos;
      const rollButton = document.querySelector('#rollBtn');
      if (!rollButton || rollButton.disabled) throw new Error('Dice button is not enabled at the start of the player turn.');
      const originalRandom = Math.random;
      Math.random = () => 0.5; // deterministic double-four; keep the player turn stable
      try {
        rollButton.click();
        await new Promise(resolve => setTimeout(resolve, 1000));
      } finally {
        Math.random = originalRandom;
      }
      const turnAfterRoll = window.g().turn;
      // Simulate Android pausing the WebView after the player's move but before
      // the opponent timer fires. Re-rendering must resume the persisted bot turn.
      window.g().turn = 'bot';
      window.renderGame();
      await new Promise(resolve => setTimeout(resolve, 1100));
      const recoveredTurn = window.g().turn;
      return {
        purchase,
        startPosition,
        movedPosition: window.g().pos,
        turnAfterRoll,
        recoveredTurn,
        rollButtonDisabled: document.querySelector('#rollBtn')?.disabled,
        lastRoll: window.g().lastRoll || null,
        dice: window.__faravana3DStatus?.dice || null
      };
    });
    if (gameplay.purchase.owner !== 'me' || gameplay.purchase.selectedProperty !== gameplay.purchase.index ||
        gameplay.purchase.structures < 1 || !gameplay.purchase.detailText.includes(gameplay.purchase.name) ||
        !Array.isArray(gameplay.lastRoll) || gameplay.lastRoll.length !== 2 ||
        gameplay.movedPosition === gameplay.startPosition || gameplay.recoveredTurn !== 'me' ||
        gameplay.rollButtonDisabled) {
      throw new Error('REAL APP GAMEPLAY TEST FAILED: ' + JSON.stringify(gameplay));
    }
    result.gameplay = gameplay;


    await page.screenshot({ path: path.join(root, 'monopoly3d-smoke.png'), fullPage: true });
    let distinctPixelSamples = 0;
    if (result.canvas) {
      const shot = await page.locator('#monopoly #board3dCanvas').screenshot();
      const png = PNG.sync.read(shot);
      const samples = [];
      for (const y of [0.2, 0.4, 0.6, 0.8]) {
        for (const x of [0.2, 0.4, 0.6, 0.8]) {
          const i = (Math.floor(png.height * y) * png.width + Math.floor(png.width * x)) * 4;
          samples.push([png.data[i], png.data[i + 1], png.data[i + 2]].join(','));
        }
      }
      distinctPixelSamples = new Set(samples).size;
    }
    result.distinctPixelSamples = distinctPixelSamples;

    const fallback = await page.evaluate(async () => {
      const canvas = document.querySelector('#monopoly #board3dCanvas');
      const board = document.querySelector('#monopoly #board');
      const stage = document.querySelector('#monopoly .board-stage');
      if (!canvas || !board || !stage) throw new Error('Cannot verify WebGL fallback without the 3D board.');
      const game = window.g();
      game.turn = 'me';
      game.pendingBuy = null;
      const startPosition = game.pos;
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
      await new Promise(resolve => setTimeout(resolve, 80));
      const boardVisible = getComputedStyle(board).display !== 'none' &&
        !stage.classList.contains('monopoly-3d-active');
      const rollButton = document.querySelector('#rollBtn');
      if (!rollButton || rollButton.disabled) throw new Error('2D fallback did not restore an enabled dice button.');
      rollButton.click();
      await new Promise(resolve => setTimeout(resolve, 850));
      return {
        boardVisible,
        state: window.__faravana3DStatus?.state,
        startPosition,
        movedPosition: window.g().pos,
        rollButtonDisabled: document.querySelector('#rollBtn')?.disabled
      };
    });
    if (!fallback.boardVisible || fallback.state !== 'fallback-2d' ||
        fallback.startPosition === fallback.movedPosition) {
      throw new Error('INTERACTIVE 2D FALLBACK TEST FAILED: ' + JSON.stringify(fallback));
    }
    result.fallback = fallback;

    if (!opened.pageActive || !opened.stageExists || !opened.boardExists || !opened.threeLoaded ||
        !result.pageActive || !result.stageExists || !result.active || !result.canvas ||
        !result.webgl || result.canvasWidth < 100 || result.canvasHeight < 100 ||
        result.stageWidth < 100 || result.stageHeight < 150 || result.distinctPixelSamples < 3 ||
        !result.camera || result.camera.distance < 11.3 || result.camera.distance > 12.5 ||
        result.camera.elevationDegrees < 69 || result.camera.elevationDegrees > 71 ||
        !result.camera.playerReady || !result.camera.botReady) {
      throw new Error('REAL APP 3D BOARD TEST FAILED: ' + JSON.stringify({ opened, result }));
    }
    if (pageErrors.length) throw new Error('Browser JavaScript errors: ' + pageErrors.join(' | '));
    console.log('REAL_APP_MONOPOLY_3D_PASS ' + JSON.stringify({ opened, result }));
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
