import './ui/styles.css';
import { GameEngine } from './core/GameEngine';
import { registerServiceWorker } from './pwa/registerSW';

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function showFatal(msg: string): void {
  const el = document.getElementById('fatal');
  const m = document.getElementById('fatal-msg');
  document.getElementById('loading')?.remove();
  if (m) m.textContent = msg;
  if (el) el.hidden = false;
  document.getElementById('btn-reload')?.addEventListener('click', () => location.reload());
}

function boot(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  if (!webglAvailable()) {
    showFatal('Este browser não suporta WebGL. Experimenta o Chrome, Safari, Firefox ou Edge atualizados.');
    return;
  }
  try {
    const engine = new GameEngine(canvas);
    engine.start();
    // Acesso para depuração e testes E2E
    (window as unknown as { __neon: GameEngine }).__neon = engine;
  } catch (err) {
    console.error(err);
    showFatal('Não foi possível iniciar os gráficos neste dispositivo.');
  }
}

boot();
registerServiceWorker();
