import type { InputFrame } from '../game/types';

const KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  crouch: ['KeyC', 'ControlLeft'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  reload: ['KeyR'],
  grenade: ['KeyG', 'KeyQ'],
};

export interface InputHandlers {
  onPause(): void;
  onGesture(): void;
}

/**
 * Teclado + rato (pointer lock) e comandos táteis: joystick à esquerda, arrastar à direita para
 * olhar, botões de disparo (também arrastável para olhar enquanto dispara), mira, recarregar,
 * saltar, agachar, granada e trocar de arma. Empurrar o joystick até ao fim corre (sprint).
 */
export class InputManager {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private mouseFire = false;
  private mouseAds = false;
  private firePressed = false;
  private lookDX = 0;
  private lookDY = 0;
  private wheel = 0;
  private weaponKey = -1;
  enabled = false;
  /** Mira em modo alternar (toque) vs segurar (rato). */
  private touchAds = false;
  private touchCrouch = false;
  private touchFire = false;
  private touchJump = false;
  private touchReload = false;
  private touchNade = false;
  private touchSwap = false;
  private stickId = -1;
  private stickX0 = 0;
  private stickY0 = 0;
  private stickX = 0;
  private stickY = 0;
  private lookId = -1;
  private lookX = 0;
  private lookY = 0;
  private fireId = -1;
  private fireX = 0;
  private fireY = 0;
  touchMode = false;
  private lockFailed = false;
  private dragging = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly touchLayer: HTMLElement, private readonly h: InputHandlers) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') { if (this.enabled) this.h.onPause(); return; }
      if (!this.enabled) return;
      if (/^Digit[1-4]$/.test(e.code)) this.weaponKey = Number(e.code.slice(5)) - 1;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'ControlLeft') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());

    canvas.addEventListener('mousedown', (e) => {
      this.h.onGesture();
      if (!this.enabled || this.touchMode) return;
      if (document.pointerLockElement !== canvas && !this.lockFailed) { this.lock(); return; }
      if (e.button === 0) { this.mouseFire = true; this.firePressed = true; }
      if (e.button === 2) this.mouseAds = true;
      this.dragging = true;
    });
    // Sem pointer lock (ex.: página embutida que o bloqueia): olhar arrastando o rato
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
    window.addEventListener('mouseup', (e) => {
      this.dragging = false;
      if (e.button === 0) this.mouseFire = false;
      if (e.button === 2) this.mouseAds = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || this.touchMode) return;
      if (document.pointerLockElement !== canvas && !(this.lockFailed && this.dragging)) return;
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      this.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      // Sair do pointer lock (Esc do browser) pausa a partida
      if (document.pointerLockElement === canvas) this.lockFailed = false;
      else if (this.enabled && !this.touchMode) this.h.onPause();
    });

    this.bindTouch();
  }

  lock(): void {
    if (this.touchMode) return;
    try {
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => { this.lockFailed = true; });
    } catch { this.lockFailed = true; }
  }

  unlock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.releaseAll();
  }

  private releaseAll(): void {
    this.keys.clear();
    this.pressed.clear();
    this.mouseFire = this.mouseAds = false;
    this.touchFire = false;
    this.stickId = this.lookId = this.fireId = -1;
    this.stickX = this.stickY = 0;
    this.updateStickVisual();
    document.querySelectorAll('.tbtn.on').forEach((b) => b.classList.remove('on'));
  }

  private bindTouch(): void {
    const layer = this.touchLayer;
    const stickZone = layer.querySelector<HTMLElement>('#stick-zone')!;
    const lookZone = layer.querySelector<HTMLElement>('#look-zone')!;
    stickZone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.stickId !== -1) return;
      this.h.onGesture();
      this.stickId = e.pointerId;
      stickZone.setPointerCapture(e.pointerId);
      this.stickX0 = e.clientX;
      this.stickY0 = e.clientY;
      this.stickX = this.stickY = 0;
      this.updateStickVisual(e.clientX, e.clientY);
      e.preventDefault();
    });
    stickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickId) return;
      const r = 52;
      let dx = (e.clientX - this.stickX0) / r, dy = (e.clientY - this.stickY0) / r;
      const l = Math.hypot(dx, dy);
      if (l > 1.25) {
        // O centro segue o dedo (joystick flutuante)
        this.stickX0 = e.clientX - (dx / l) * r * 1.25;
        this.stickY0 = e.clientY - (dy / l) * r * 1.25;
        dx = (dx / l) * 1.25; dy = (dy / l) * 1.25;
      }
      this.stickX = dx;
      this.stickY = dy;
      this.updateStickVisual();
    });
    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = -1;
      this.stickX = this.stickY = 0;
      this.updateStickVisual();
    };
    stickZone.addEventListener('pointerup', endStick);
    stickZone.addEventListener('pointercancel', endStick);

    lookZone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.lookId !== -1) return;
      this.h.onGesture();
      this.lookId = e.pointerId;
      lookZone.setPointerCapture(e.pointerId);
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      e.preventDefault();
    });
    lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      this.lookDX += (e.clientX - this.lookX) * 1.6;
      this.lookDY += (e.clientY - this.lookY) * 1.6;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookId) this.lookId = -1; };
    lookZone.addEventListener('pointerup', endLook);
    lookZone.addEventListener('pointercancel', endLook);

    // Botão de disparo: segurar dispara, arrastar olha
    const fire = layer.querySelector<HTMLElement>('#t-fire')!;
    fire.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this.h.onGesture();
      this.fireId = e.pointerId;
      fire.setPointerCapture(e.pointerId);
      this.fireX = e.clientX; this.fireY = e.clientY;
      this.touchFire = true;
      this.firePressed = true;
      fire.classList.add('on');
      e.preventDefault();
      e.stopPropagation();
    });
    fire.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.fireId) return;
      this.lookDX += (e.clientX - this.fireX) * 1.6;
      this.lookDY += (e.clientY - this.fireY) * 1.6;
      this.fireX = e.clientX; this.fireY = e.clientY;
    });
    const endFire = (e: PointerEvent) => {
      if (e.pointerId !== this.fireId) return;
      this.fireId = -1;
      this.touchFire = false;
      fire.classList.remove('on');
    };
    fire.addEventListener('pointerup', endFire);
    fire.addEventListener('pointercancel', endFire);

    const tap = (id: string, fn: (el: HTMLElement) => void) => {
      const el = layer.querySelector<HTMLElement>(id)!;
      el.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        this.h.onGesture();
        fn(el);
        e.preventDefault();
        e.stopPropagation();
      });
    };
    tap('#t-ads', (el) => { this.touchAds = !this.touchAds; el.classList.toggle('on', this.touchAds); });
    tap('#t-crouch', (el) => { this.touchCrouch = !this.touchCrouch; el.classList.toggle('on', this.touchCrouch); });
    tap('#t-jump', () => (this.touchJump = true));
    tap('#t-reload', () => (this.touchReload = true));
    tap('#t-nade', () => (this.touchNade = true));
    tap('#t-swap', () => (this.touchSwap = true));
  }

  private updateStickVisual(x?: number, y?: number): void {
    const base = this.touchLayer.querySelector<HTMLElement>('#stick');
    const knob = this.touchLayer.querySelector<HTMLElement>('#stick-knob');
    if (!base || !knob) return;
    if (this.stickId === -1) { base.classList.remove('active'); knob.style.transform = ''; return; }
    base.classList.add('active');
    if (x !== undefined && y !== undefined) {
      base.style.left = `${x}px`;
      base.style.top = `${y}px`;
    } else {
      base.style.left = `${this.stickX0}px`;
      base.style.top = `${this.stickY0}px`;
    }
    const l = Math.min(1, Math.hypot(this.stickX, this.stickY));
    const a = Math.atan2(this.stickY, this.stickX);
    knob.style.transform = `translate(${Math.cos(a) * l * 46}px, ${Math.sin(a) * l * 46}px)`;
  }

  /** Movimento acumulado do olhar (píxeis) desde a última chamada. */
  takeLook(): { dx: number; dy: number } {
    const r = { dx: this.lookDX, dy: this.lookDY };
    this.lookDX = this.lookDY = 0;
    return r;
  }

  /** Reinicia os toggles táteis (nova partida). */
  resetToggles(): void {
    this.touchAds = this.touchCrouch = false;
    this.touchLayer.querySelectorAll('.tbtn.on').forEach((b) => b.classList.remove('on'));
  }

  /** Preenche o input de um passo; os "pressed" só valem no primeiro passo do frame. */
  frame(out: InputFrame, first: boolean): InputFrame {
    const k = (list: string[]) => list.some((c) => this.keys.has(c));
    const p = (list: string[]) => list.some((c) => this.pressed.has(c));
    let mx = (k(KEYS.right) ? 1 : 0) - (k(KEYS.left) ? 1 : 0);
    let mz = (k(KEYS.forward) ? 1 : 0) - (k(KEYS.back) ? 1 : 0);
    let sprint = k(KEYS.sprint);
    if (this.stickId !== -1) {
      const l = Math.hypot(this.stickX, this.stickY);
      const dz = l < 0.12 ? 0 : Math.min(1, (l - 0.12) / 0.75) / l;
      mx = this.stickX * dz;
      mz = -this.stickY * dz;
      sprint = l > 1.05 && -this.stickY > 0.8 * l;
    }
    out.moveX = mx;
    out.moveZ = mz;
    out.sprint = sprint;
    out.crouch = k(KEYS.crouch) || this.touchCrouch;
    out.fire = this.mouseFire || this.touchFire;
    out.ads = this.mouseAds || this.touchAds;
    // Segurar espaço também salta ao aterrar
    out.jump = (first && (p(KEYS.jump) || this.touchJump)) || k(KEYS.jump);
    out.firePressed = first && this.firePressed;
    out.reload = first && (p(KEYS.reload) || this.touchReload);
    out.grenade = first && (p(KEYS.grenade) || this.touchNade);
    out.weapon = first ? this.weaponKey : -1;
    out.cycle = first ? Math.sign(this.wheel) + (this.touchSwap ? 1 : 0) : 0;
    if (first) {
      this.pressed.clear();
      this.firePressed = false;
      this.touchJump = this.touchReload = this.touchNade = this.touchSwap = false;
      this.weaponKey = -1;
      this.wheel = 0;
    }
    return out;
  }
}
