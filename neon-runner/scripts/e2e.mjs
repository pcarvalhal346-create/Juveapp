// Teste E2E de fumo: abre o build, joga, pausa, morre, reinicia. Falha se houver erros na consola.
// Uso: npm run build && npx vite preview --port 4173 & node scripts/e2e.mjs [url] [pasta-capturas]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const url = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 1, hasTouch: true });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

const state = () => page.evaluate(() => window.__neon.state);
const assert = (c, msg) => { if (!c) { console.error('FALHOU:', msg, errors); process.exit(1); } console.log('ok -', msg); };

await page.goto(url);
await page.waitForFunction(() => window.__neon && document.getElementById('loading') === null, null, { timeout: 20000 });
await page.waitForTimeout(1500);
assert(await state() === 'menu', 'arranca no menu (com demo a correr no fundo)');
const demoX = await page.evaluate(() => window.__neon.sim.player.x);
assert(demoX > 1, `a demo do menu avança sozinha (x=${demoX.toFixed(1)})`);
await page.screenshot({ path: `${out}/01-menu.png` });

await page.click('#btn-howto');
assert(await page.isVisible('#howto'), 'abre "Como jogar"');
await page.click('#btn-howto-back');
await page.click('#btn-settings');
await page.click('#set-quality button[data-v="low"]');
assert(await page.evaluate(() => window.__neon.save.settings.quality) === 'low', 'muda a qualidade nas definições');
await page.click('#set-quality button[data-v="auto"]');
await page.click('#btn-settings-back');
assert(await page.isVisible('#menu'), 'volta ao menu');

await page.click('#btn-play');
await page.waitForTimeout(300);
assert(await state() === 'playing', 'começa a partida');
// Toque à esquerda = saltar
await page.touchscreen.tap(150, 250);
await page.waitForTimeout(120);
const vy = await page.evaluate(() => window.__neon.sim.player.y);
assert(vy > 0.1, `toque na metade esquerda salta (y=${vy.toFixed(2)})`);
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/02-jogo.png` });

await page.click('#btn-pause');
assert(await state() === 'paused', 'pausa pelo botão');
const xPaused = await page.evaluate(() => window.__neon.sim.player.x);
await page.waitForTimeout(400);
assert(await page.evaluate(() => window.__neon.sim.player.x) === xPaused, 'a simulação fica parada em pausa');
await page.screenshot({ path: `${out}/03-pausa.png` });
await page.click('#btn-resume');
assert(await state() === 'countdown', 'continuar faz contagem decrescente');
await page.waitForTimeout(1500);
assert(await state() === 'playing', 'volta a jogar');

await page.keyboard.press('Escape');
assert(await state() === 'paused', 'Esc pausa');
await page.keyboard.press('Escape');
await page.waitForTimeout(1500);

// Sem input, o jogador acaba por cair ou chocar
await page.waitForFunction(() => window.__neon.state === 'gameover', null, { timeout: 30000 });
assert(await page.isVisible('#gameover'), 'mostra o ecrã de fim de partida');
const best = await page.evaluate(() => window.__neon.save.data.bestScore);
assert(best > 0, `guarda o recorde (${best})`);
await page.screenshot({ path: `${out}/04-gameover.png` });

await page.click('#btn-retry');
await page.waitForTimeout(300);
assert(await state() === 'playing', 'jogar de novo reinicia');
assert(await page.evaluate(() => window.__neon.sim.distance) < 15, 'a nova partida começa do zero');

// Dash pelo botão (um toque marca o dispositivo como tátil e mostra os botões)
await page.touchscreen.tap(150, 250);
await page.waitForTimeout(400);
const box = await page.locator('#btn-dash').boundingBox();
await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(50);
assert(await page.evaluate(() => window.__neon.sim.player.dashCooldown > 0), 'botão DASH faz dash e entra em cooldown');
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/05-dash.png` });

await page.click('#btn-pause');
await page.click('#btn-pause-menu');
assert(await state() === 'menu', 'menu principal a partir da pausa');

// ---- Meta-jogo: loja, missões, recordes, diário, revanche com fantasma, acessibilidade
await page.evaluate(() => { window.__neon.save.data.wallet = 1000; window.__neon.save.save(); });
await page.click('#btn-records');
assert(await page.isVisible('#records'), 'abre os recordes');
assert((await page.locator('#board li').count()) >= 1, 'recordes locais listam a partida jogada');
await page.click('#records-tabs button[data-v="all"]');
await page.waitForFunction(() => !document.getElementById('board').textContent.includes('A carregar'), null, { timeout: 30000 });
assert((await page.textContent('#board')).includes('indisponível'), 'fora do Claude, a tabela online diz que não está disponível');
await page.click('#btn-records-back');
await page.click('#btn-shop');
assert(await page.isVisible('#shop'), 'abre a loja');
await page.click('#shop-grid .item[data-id="suit-sunset"]');
assert(await page.evaluate(() => window.__neon.save.data.equipped.suit) === 'suit-sunset', 'compra e equipa um fato');
assert(await page.evaluate(() => window.__neon.save.data.wallet) === 750, 'a compra desconta da carteira (+50 da conquista da primeira compra)');
await page.click('#shop-tabs button[data-v="trail"]');
await page.click('#shop-grid .item[data-id="trail-magenta"]');
assert(await page.evaluate(() => window.__neon.save.data.owned.includes('trail-magenta')), 'compra um rasto');
await page.screenshot({ path: `${out}/08-loja.png` });
await page.click('#btn-shop-back');
await page.click('#btn-missions');
assert((await page.locator('#mission-list li').count()) === 3, 'mostra 3 missões');
await page.screenshot({ path: `${out}/09-missoes.png` });
await page.click('#btn-missions-back');
await page.click('#btn-settings');
await page.click('label:has(#set-lefty)');
assert(await page.evaluate(() => document.body.classList.contains('lefty') && window.__neon.input.leftHanded), 'modo canhoto troca os lados');
await page.click('label:has(#set-lefty)');
await page.click('label:has(#set-motion)');
assert(await page.evaluate(() => !window.__neon.renderer.cameraCtl.shakeEnabled), 'reduzir movimento desliga o tremor');
await page.click('label:has(#set-motion)');
await page.click('#btn-settings-back');

await page.click('#btn-daily');
await page.waitForTimeout(300);
assert(await state() === 'playing' && await page.isVisible('#hud-mode'), 'desafio diário começa com a etiqueta no HUD');
const dailySeed = await page.evaluate(() => window.__neon.sim.seed);
await page.waitForFunction(() => window.__neon.state === 'gameover', null, { timeout: 30000 });
assert((await page.textContent('#go-earned')).includes('créditos'), 'o fim mostra os créditos ganhos');
assert(await page.evaluate(() => window.__neon.save.data.daily.attempts) === 1, 'conta a tentativa do diário');
await page.click('#btn-rematch');
await page.waitForTimeout(500);
assert(await page.evaluate(() => window.__neon.sim.seed) === dailySeed, 'revanche repete a mesma semente');
assert(await page.evaluate(() => window.__neon.renderer.ghost.root.visible), 'revanche mostra o fantasma');
await page.screenshot({ path: `${out}/10-fantasma.png` });
await page.click('#btn-pause');
await page.click('#btn-pause-menu');

// Retrato: aviso para rodar
await page.touchscreen.tap(900, 8); // toque num sítio vazio: o dispositivo passa a "tátil"
await page.setViewportSize({ width: 412, height: 860 });
await page.waitForTimeout(400);
assert(await page.isVisible('#rotate'), 'em retrato no telemóvel aparece o aviso para rodar');
await page.screenshot({ path: `${out}/06-retrato.png` });
{ const r = await page.locator('#btn-rotate-ignore').boundingBox(); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); }
assert(await page.isVisible('#menu'), '"Jogar na vertical" fecha o aviso');
await page.screenshot({ path: `${out}/07-menu-retrato.png` });

const fps = await page.evaluate(() => window.__neon.quality.fps);
console.log('fps (software rendering, indicativo):', fps.toFixed(1));
assert(errors.length === 0, 'consola sem erros');
await browser.close();
console.log('E2E OK');
