import type { InputFrame } from '../game/types';

export type Action = 'jump' | 'slide' | 'dash';

/**
 * Estado de input independente do DOM (testável). Cada ação pode ser mantida por várias
 * fontes ao mesmo tempo (teclas, dedos, gamepad): conta-se quantas a seguram.
 * As transições "premido" acumulam até um passo de simulação as consumir — assim um toque
 * rápido nunca se perde, mesmo a 240 Hz com simulação a 120 Hz, ou vice-versa.
 */
export class InputState {
  private holders: Record<Action, Set<string>> = { jump: new Set(), slide: new Set(), dash: new Set() };
  private pressed: Record<Action, boolean> = { jump: false, slide: false, dash: false };

  press(action: Action, source: string): void {
    const h = this.holders[action];
    if (!h.has(source)) {
      if (h.size === 0) this.pressed[action] = true;
      h.add(source);
    }
  }

  release(action: Action, source: string): void {
    this.holders[action].delete(source);
  }

  /** Liberta tudo o que uma fonte segura (ex.: dedo levantado ou cancelado). */
  releaseSource(source: string): void {
    for (const a of ['jump', 'slide', 'dash'] as Action[]) this.holders[a].delete(source);
  }

  held(action: Action): boolean {
    return this.holders[action].size > 0;
  }

  /** Preenche o frame do próximo passo e consome as transições pendentes. */
  takeFrame(out: InputFrame): InputFrame {
    out.jumpPressed = this.pressed.jump;
    out.slidePressed = this.pressed.slide;
    out.dashPressed = this.pressed.dash;
    out.jumpHeld = this.held('jump');
    out.slideHeld = this.held('slide');
    this.pressed.jump = this.pressed.slide = this.pressed.dash = false;
    return out;
  }

  clear(): void {
    for (const a of ['jump', 'slide', 'dash'] as Action[]) {
      this.holders[a].clear();
      this.pressed[a] = false;
    }
  }
}

const KEYMAP: Record<string, Action> = {
  Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', KeyZ: 'jump',
  ArrowDown: 'slide', KeyS: 'slide', ControlLeft: 'slide',
  ShiftLeft: 'dash', ShiftRight: 'dash', ArrowRight: 'dash', KeyD: 'dash', KeyX: 'dash',
};

interface TouchTrack {
  startX: number;
  startY: number;
  startT: number;
  zone: 'jump' | 'right' | 'button';
  gestured: boolean;
}

export interface InputCallbacks {
  onPause: () => void;
  /** Qualquer interação (para desbloquear o áudio no iOS). */
  onUserGesture: () => void;
}

/**
 * Liga teclado, toque e gamepad ao InputState.
 * Toque: metade esquerda = saltar (segurar = mais alto); botões SLIDE e DASH à direita;
 * gestos na metade direita: deslizar para baixo = slide, para a direita = dash, para cima = saltar.
 */
export class InputManager {
  readonly state = new InputState();
  enabled = false;
  private tracks = new Map<number, TouchTrack>();
  private padPrev: boolean[] = [];

  constructor(
    private readonly touchLayer: HTMLElement,
    buttons: { slide: HTMLElement; dash: HTMLElement },
    private readonly cb: InputCallbacks,
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.state.clear());
    touchLayer.addEventListener('pointerdown', this.onPointerDown);
    touchLayer.addEventListener('pointermove', this.onPointerMove);
    touchLayer.addEventListener('pointerup', this.onPointerUp);
    touchLayer.addEventListener('pointercancel', this.onPointerUp);
    touchLayer.addEventListener('contextmenu', (e) => e.preventDefault());
    this.bindButton(buttons.slide, 'slide');
    this.bindButton(buttons.dash, 'dash');
  }

  /** Troca os lados (salto à direita, botões e gestos à esquerda). */
  leftHanded = false;

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) {
      this.state.clear();
      this.tracks.clear();
    }
  }

  private bindButton(el: HTMLElement, action: Action): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cb.onUserGesture();
      if (!this.enabled) return;
      el.setPointerCapture?.(e.pointerId);
      el.classList.add('pressed');
      this.state.press(action, `btn${e.pointerId}`);
    });
    const up = (e: PointerEvent) => {
      el.classList.remove('pressed');
      this.state.releaseSource(`btn${e.pointerId}`);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat) this.cb.onPause();
      return;
    }
    const a = KEYMAP[e.code];
    if (!a) return;
    if (this.enabled) e.preventDefault();
    this.cb.onUserGesture();
    if (!this.enabled || e.repeat) return;
    this.state.press(a, `key:${e.code}`);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const a = KEYMAP[e.code];
    if (a) this.state.release(a, `key:${e.code}`);
  };

  private onPointerDown = (e: PointerEvent): void => {
    e.preventDefault();
    this.cb.onUserGesture();
    if (!this.enabled) return;
    this.touchLayer.setPointerCapture?.(e.pointerId);
    const rect = this.touchLayer.getBoundingClientRect();
    const onLeft = e.clientX - rect.left < rect.width * 0.5;
    // Modo canhoto: a zona de salto passa para a direita e os gestos para a esquerda
    const left = this.leftHanded ? !onLeft : onLeft;
    const t: TouchTrack = { startX: e.clientX, startY: e.clientY, startT: performance.now(), zone: left ? 'jump' : 'right', gestured: false };
    this.tracks.set(e.pointerId, t);
    // Rato / caneta: qualquer clique salta (jogar no desktop sem teclado)
    if (left || e.pointerType === 'mouse') {
      t.zone = 'jump';
      this.state.press('jump', `p${e.pointerId}`);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const t = this.tracks.get(e.pointerId);
    if (!t || t.zone !== 'right' || t.gestured || !this.enabled) return;
    const dx = e.clientX - t.startX;
    const dy = e.clientY - t.startY;
    const min = Math.max(28, Math.min(window.innerWidth, window.innerHeight) * 0.06);
    if (Math.hypot(dx, dy) < min) return;
    t.gestured = true;
    const id = `p${e.pointerId}`;
    if (Math.abs(dy) > Math.abs(dx)) this.state.press(dy > 0 ? 'slide' : 'jump', id);
    else if (dx > 0) this.state.press('dash', id);
  };

  private onPointerUp = (e: PointerEvent): void => {
    const t = this.tracks.get(e.pointerId);
    this.tracks.delete(e.pointerId);
    if (t && t.zone === 'right' && !t.gestured && this.enabled && performance.now() - t.startT < 250) {
      // Toque curto na metade direita fora dos botões: também salta (descoberta natural)
      this.state.press('jump', `tap${e.pointerId}`);
      this.state.releaseSource(`tap${e.pointerId}`);
    }
    this.state.releaseSource(`p${e.pointerId}`);
  };

  /** Lê o gamepad (chamado uma vez por frame). */
  pollGamepad(): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    if (!pad) return;
    const b = (i: number) => !!pad.buttons[i]?.pressed;
    const axisY = pad.axes[1] ?? 0;
    const now = [b(0) || b(12), b(1) || b(13) || axisY > 0.6, b(2) || b(5) || b(7), b(9)];
    const map: (Action | 'pause')[] = ['jump', 'slide', 'dash', 'pause'];
    now.forEach((down, i) => {
      const was = this.padPrev[i] ?? false;
      const a = map[i];
      if (down && !was) {
        this.cb.onUserGesture();
        if (a === 'pause') this.cb.onPause();
        else if (this.enabled) this.state.press(a, `pad${i}`);
      } else if (!down && was && a !== 'pause') {
        this.state.release(a, `pad${i}`);
      }
    });
    this.padPrev = now;
  }

  takeFrame(out: InputFrame): InputFrame {
    return this.state.takeFrame(out);
  }
}
