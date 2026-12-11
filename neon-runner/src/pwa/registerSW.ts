/**
 * Regista o service worker (só no build de produção e em contextos seguros).
 * Em iframes com sandbox ou browsers sem suporte, falha em silêncio: o jogo funciona na mesma.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  try {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    if (window.self !== window.top) return; // embebido (ex.: visualizador de artefactos): sem PWA
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => undefined);
    });
  } catch {
    /* sem suporte */
  }
}
