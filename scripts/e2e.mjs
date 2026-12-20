// E2E: serve o build, abre no Chromium (PC e telemóvel), joga um pouco e tira capturas.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = new URL('../dist/', import.meta.url).pathname;
const out = process.env.SHOTS ?? 'shots';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' });
    res.end(await readFile(p));
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
let fail = false;
const check = (c, m) => { if (!c) { fail = true; console.error('FALHOU:', m); } else console.log('ok:', m); };

async function run(name, ctxOpts, touch) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__game?.state === 'menu', null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/${name}-menu.png` });
  if (touch) await page.tap('#btn-play'); else await page.click('#btn-play');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.__game.state === 'playing'), `${name}: começa a partida`);
  // Avança até à primeira vaga, roda a vista, dispara
  await page.evaluate(() => { const g = window.__game.game; g.phaseT = 0.1; });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const g = window.__game.game; g.player.yaw += 0.6; });
  if (touch) {
    const fire = await page.$('#t-fire');
    const b = await fire.boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  } else {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(600);
    await page.keyboard.up('KeyW');
  }
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const e = window.__game, g = e.game;
    return { state: e.state, wave: g.stats.wave, bots: g.bots.length, tri: e.renderer.worldMesh.triangles, hp: g.player.health, shots: g.stats.shots, x: g.player.body.x, z: g.player.body.z };
  });
  console.log(name, st);
  check(st.wave >= 1 && st.bots > 0, `${name}: vaga 1 com inimigos`);
  if (touch) check(st.shots > 0, `${name}: botão de disparo tátil dispara`);
  check(st.tri > 10000, `${name}: mundo desenhado (${st.tri} triângulos)`);
  await page.screenshot({ path: `${out}/${name}-play.png` });
  // Mira com a arma (ADS) e granada
  // Mira (ADS) pelo input real, para todas as armas
  for (const w of [0, 2]) {
    await page.evaluate((w) => { const e = window.__game; e.game.player.current = w; e.input.mouseAds = true; }, w);
    await page.waitForTimeout(700);
    const ads = await page.evaluate(() => window.__game.game.player.ads);
    check(ads === 1, `${name}: mira estável na arma ${w} (ads=${ads})`);
    await page.screenshot({ path: `${out}/${name}-ads${w}.png` });
  }
  await page.evaluate(() => { const e = window.__game; e.input.mouseAds = false; e.game.player.current = 0; });
  await page.waitForTimeout(400);
  // Olhar para um inimigo e capturar
  await page.evaluate(() => {
    const g = window.__game.game, p = g.player, b = g.bots.find((x) => x.alive);
    if (!b) return;
    // põe o inimigo à frente do jogador
    b.body.x = p.body.x - Math.sin(p.yaw) * 6; b.body.z = p.body.z - Math.cos(p.yaw) * 6; b.body.y = p.body.y;
    p.ads = 0; p.pitch = -0.05; window.__game.game.botsPassive = true;
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}-enemy.png` });
  if (touch) {
    // Assistência de mira: com o inimigo ligeiramente fora do centro, MIRA puxa a vista para ele
    const err = () => page.evaluate(() => {
      const g = window.__game.game, p = g.player, b = g.bots.find((x) => x.alive), e = g.eyePos();
      const ty = Math.atan2(-(b.body.x - e.x), -(b.body.z - e.z));
      return Math.abs(Math.atan2(Math.sin(ty - p.yaw), Math.cos(ty - p.yaw)));
    });
    await page.evaluate(() => {
      // Fixa o inimigo 9 m à frente, 0.12 rad para o lado, durante o teste
      const g = window.__game.game, p = g.player, b = g.bots.find((x) => x.alive);
      const a = p.yaw + 0.12, px = p.body.x - Math.sin(a) * 9, pz = p.body.z - Math.cos(a) * 9;
      const pin = () => { b.body.x = px; b.body.z = pz; b.body.y = p.body.y; b.body.vx = b.body.vz = 0; if (!window.__unpin) requestAnimationFrame(pin); };
      pin();
    });
    await page.waitForTimeout(400);
    const before = await err();
    await page.tap('#t-ads');
    await page.waitForTimeout(700);
    const after = await err();
    check(after < before * 0.5, `${name}: assistência de mira (${before.toFixed(3)} → ${after.toFixed(3)} rad)`);
    await page.tap('#t-ads');
    await page.evaluate(() => { window.__unpin = true; });
  }
  // Granada
  await page.evaluate(() => { const g = window.__game.game, p = g.player; g.explode(p.body.x - Math.sin(p.yaw) * 7, p.body.y + 0.5, p.body.z - Math.cos(p.yaw) * 7); });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${name}-explosion.png` });
  // Pausa e morte
  await page.evaluate(() => window.__game.pause());
  check(await page.evaluate(() => window.__game.state === 'paused'), `${name}: pausa`);
  await page.evaluate(() => { window.__game.resume(); window.__game.game.damagePlayer(999, 0, 0, 1); });
  await page.waitForFunction(() => window.__game.state === 'gameover', null, { timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${name}-gameover.png` });
  check(true, `${name}: fim de jogo`);
  await ctx.close();
}

import { mkdir } from 'node:fs/promises';
await mkdir(out, { recursive: true });
await run('pc', { viewport: { width: 1280, height: 720 } }, false);
await run('mobile', { ...devices['Pixel 7 landscape'] }, true);
await browser.close();
server.close();
if (errors.length) { console.error('Erros da página:\n' + errors.join('\n')); fail = true; }
process.exit(fail ? 1 : 0);
