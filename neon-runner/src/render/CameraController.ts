import * as THREE from 'three';

const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt));

/**
 * Câmara ortográfica lateral com ligeira inclinação (2.5D): vê-se a fachada e um pouco do
 * telhado e da lateral dos prédios. Segue o jogador com look-ahead, suaviza a vertical,
 * afasta-se com a velocidade e adapta o enquadramento ao aspeto do ecrã (paisagem/retrato).
 */
export class CameraController {
  readonly camera: THREE.OrthographicCamera;
  /** Direção da câmara (de onde olha). */
  private readonly offset = new THREE.Vector3(-7, 7.5, 50);
  private x = 0;
  private y = 3;
  private viewH = 12;
  private aspect = 16 / 9;
  private shakeAmt = 0;
  private shakeT = 0;
  private readonly target = new THREE.Vector3();

  constructor() {
    this.camera = new THREE.OrthographicCamera(-10, 10, 7, -7, 0.1, 400);
  }

  setAspect(aspect: number): void {
    this.aspect = aspect;
    this.applyFrustum();
  }

  get visibleWidth(): number {
    return this.viewH * this.aspect;
  }

  get visibleHeight(): number {
    return this.viewH;
  }

  private applyFrustum(): void {
    const h = this.viewH / 2;
    const w = h * this.aspect;
    const c = this.camera;
    c.left = -w;
    c.right = w;
    c.top = h;
    c.bottom = -h;
    c.updateProjectionMatrix();
  }

  /** Acessibilidade: desliga o tremor da câmara. */
  shakeEnabled = true;

  shake(amount: number): void {
    if (!this.shakeEnabled) return;
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  snap(px: number, py: number): void {
    this.x = px;
    this.y = py + 3;
  }

  update(dt: number, px: number, py: number, groundY: number, speed: number): void {
    // Enquadramento: em retrato garante pelo menos ~18 m de largura visível
    const speedZoom = (speed - 10) * 0.12;
    const minWidth = 20 + speedZoom * 1.6;
    const desiredH = Math.max(11.5 + speedZoom, minWidth / this.aspect);
    if (Math.abs(desiredH - this.viewH) > 0.01) {
      this.viewH = damp(this.viewH, desiredH, 2, dt);
      this.applyFrustum();
    }
    // Jogador a ~30% da largura a partir da esquerda
    const lookAhead = this.visibleWidth * 0.2;
    this.x = px + lookAhead;
    // Vertical: segue sobretudo o chão, um pouco os saltos
    const ty = Math.max(groundY, py - 3) * 0.75 + py * 0.25 + this.viewH * 0.18;
    this.y = damp(this.y, ty, 4, dt);

    let sx = 0, sy = 0;
    if (this.shakeAmt > 0.001) {
      this.shakeT += dt * 60;
      sx = (Math.sin(this.shakeT * 1.7) + Math.sin(this.shakeT * 3.1)) * 0.5 * this.shakeAmt;
      sy = (Math.cos(this.shakeT * 2.3) + Math.sin(this.shakeT * 1.3)) * 0.5 * this.shakeAmt;
      this.shakeAmt *= Math.exp(-6 * dt);
    }
    this.target.set(this.x + sx, this.y + sy, 0);
    this.camera.position.copy(this.target).add(this.offset);
    this.camera.lookAt(this.target);
  }

  /** Ponto (x, y) onde o eixo de visão (inclinado) cruza o plano de profundidade z. */
  axisX(z: number): number {
    return this.target.x + (this.offset.x / this.offset.z) * z;
  }

  axisY(z: number): number {
    return this.target.y + (this.offset.y / this.offset.z) * z;
  }

  /** Inclinação do eixo (para shaders que calculam posições na GPU). */
  get axisSlopeX(): number {
    return this.offset.x / this.offset.z;
  }

  get axisSlopeY(): number {
    return this.offset.y / this.offset.z;
  }

  get centerX(): number {
    return this.x;
  }

  get centerY(): number {
    return this.y;
  }
}
