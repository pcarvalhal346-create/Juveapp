import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlayerState } from '../game/types';
import { PALETTE, blobTexture, neon } from './materials';

const damp = (a: number, b: number, l: number, dt: number) => a + (b - a) * (1 - Math.exp(-l * dt));

interface Limb {
  upper: THREE.Group;
  lower: THREE.Group;
}

/**
 * Corredor low-poly feito só com caixas e articulações (sem modelos externos).
 * Animação procedural: ciclo de corrida ligado à distância, pose de salto, mortal no salto
 * duplo, slide deitado para trás e inclinação no dash.
 */
export class PlayerView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly hips = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legs: Limb[] = [];
  private readonly arms: Limb[] = [];
  private readonly accentMat: THREE.MeshBasicMaterial;
  private readonly visorMat: THREE.MeshBasicMaterial;
  private readonly shadow: THREE.Mesh;
  private phase = 0;
  private slideBlend = 0;
  private airBlend = 0;
  private dashBlend = 0;
  private flip = 0;
  private lastJumps = 0;
  private deadT = 0;

  constructor() {
    const suit = new THREE.MeshLambertMaterial({ color: '#5b5390', emissive: '#1a1440' });
    const dark = new THREE.MeshLambertMaterial({ color: '#2c2748', emissive: '#0d0a20' });
    const skin = new THREE.MeshLambertMaterial({ color: '#c98f8a', emissive: '#2a1420' });
    this.accentMat = neon(PALETTE.cyan, 1.8);
    this.visorMat = neon(PALETTE.magenta, 2.2);
    // As caixas de cada parte rígida são fundidas por material no fim (menos draw calls).
    const pending = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
    const part = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, y = 0, x = 0, z = 0) => {
      let byMat = pending.get(parent);
      if (!byMat) pending.set(parent, (byMat = new Map()));
      const list = byMat.get(mat) ?? [];
      list.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
      byMat.set(mat, list);
    };

    this.root.add(this.body);
    this.body.add(this.hips);
    this.body.position.y = 0.9;

    // Tronco
    this.hips.add(this.torso);
    part(this.torso, 0.36, 0.2, 0.3, dark, 0.02);
    part(this.torso, 0.42, 0.52, 0.32, suit, 0.36);
    part(this.torso, 0.44, 0.05, 0.34, this.accentMat, 0.2);
    part(this.torso, 0.05, 0.4, 0.33, this.accentMat, 0.38, -0.2);
    // Mochila com núcleo de energia
    part(this.torso, 0.16, 0.34, 0.26, dark, 0.38, -0.27);
    part(this.torso, 0.04, 0.22, 0.12, this.visorMat, 0.38, -0.36);

    // Cabeça com capuz e viseira
    this.torso.add(this.head);
    this.head.position.y = 0.74;
    part(this.head, 0.28, 0.3, 0.27, skin, 0.0);
    part(this.head, 0.32, 0.14, 0.31, suit, 0.14, -0.03);
    part(this.head, 0.07, 0.08, 0.29, this.visorMat, 0.02, 0.14);

    // Pernas
    for (const z of [0.12, -0.12]) {
      const upper = new THREE.Group();
      upper.position.set(0, 0, z);
      part(upper, 0.17, 0.46, 0.17, suit, -0.23);
      const lower = new THREE.Group();
      lower.position.y = -0.46;
      part(lower, 0.15, 0.44, 0.15, dark, -0.22);
      part(lower, 0.26, 0.09, 0.17, this.accentMat, -0.42, 0.05);
      upper.add(lower);
      this.hips.add(upper);
      this.legs.push({ upper, lower });
    }
    // Braços
    for (const z of [0.28, -0.28]) {
      const upper = new THREE.Group();
      upper.position.set(0, 0.58, z);
      part(upper, 0.13, 0.32, 0.13, suit, -0.16);
      const lower = new THREE.Group();
      lower.position.y = -0.32;
      part(lower, 0.11, 0.3, 0.11, skin, -0.15);
      part(lower, 0.12, 0.05, 0.12, this.accentMat, -0.02);
      upper.add(lower);
      this.torso.add(upper);
      this.arms.push({ upper, lower });
    }

    for (const [parent, byMat] of pending) {
      for (const [mat, geos] of byMat) {
        const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
        if (geos.length > 1) geos.forEach((g) => g.dispose());
        parent.add(new THREE.Mesh(merged, mat));
      }
    }

    // Sombra no telhado
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1.4),
      new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
  }

  reset(): void {
    this.deadT = 0;
    this.flip = 0;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0.9, 0);
    this.root.visible = true;
    this.shadow.visible = true;
  }

  get shadowMesh(): THREE.Mesh {
    return this.shadow;
  }

  update(dt: number, p: PlayerState, x: number, y: number, groundY: number | null, time: number): void {
    this.root.position.set(x, y, 0);

    if (!p.alive) {
      this.deadT += dt;
      this.root.visible = this.deadT < 0.05;
      this.shadow.visible = false;
      return;
    }

    // Blends suaves entre poses
    this.slideBlend = damp(this.slideBlend, p.sliding ? 1 : 0, 22, dt);
    this.airBlend = damp(this.airBlend, p.grounded ? 0 : 1, 14, dt);
    this.dashBlend = damp(this.dashBlend, p.dashing ? 1 : 0, 20, dt);

    // Mortal no salto duplo
    if (p.jumpsUsed === 2 && this.lastJumps < 2) this.flip = 1;
    this.lastJumps = p.jumpsUsed;
    if (this.flip > 0) this.flip = Math.max(0, this.flip - dt * 2.6);
    if (p.grounded) this.flip = 0;

    this.phase += p.vx * dt * 0.95;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const run = (1 - this.airBlend) * (1 - this.slideBlend);

    // Corpo
    const lean = 0.18 * run + this.dashBlend * 0.45 - this.slideBlend * 1.25;
    this.body.rotation.z = -lean + (this.flip > 0 ? -(1 - this.flip) * Math.PI * 2 : 0);
    this.body.position.y = 0.9 + Math.abs(c) * 0.08 * run - this.slideBlend * 0.5;
    this.body.position.x = this.slideBlend * -0.1;

    // Pernas
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? 1 : -1;
      const leg = this.legs[i];
      const swing = s * sign;
      const runThigh = swing * 0.95;
      const runKnee = -Math.max(0, -Math.sin(this.phase * 1 + (sign > 0 ? 0 : Math.PI) - 0.6)) * 1.4 - 0.15;
      const airThigh = i === 0 ? 1.1 : -0.3;
      const airKnee = i === 0 ? -1.5 : -0.4;
      const slideThigh = 1.35;
      const slideKnee = i === 0 ? -0.1 : -0.9;
      leg.upper.rotation.z = runThigh * run + airThigh * this.airBlend * (1 - this.slideBlend) + slideThigh * this.slideBlend;
      leg.lower.rotation.z = runKnee * run + airKnee * this.airBlend * (1 - this.slideBlend) + slideKnee * this.slideBlend;
    }
    // Braços
    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? -1 : 1;
      const arm = this.arms[i];
      const runA = s * sign * 1.0;
      const airA = i === 0 ? 2.6 : -0.8;
      const dashA = -1.3;
      const slideA = 1.6;
      arm.upper.rotation.z =
        (runA * run + airA * this.airBlend * (1 - this.slideBlend) + slideA * this.slideBlend) * (1 - this.dashBlend) + dashA * this.dashBlend;
      arm.lower.rotation.z = (1.3 * run + 0.4 * this.airBlend) * (1 - this.dashBlend) + 0.2;
    }
    this.head.rotation.z = this.slideBlend * 0.9 - this.dashBlend * 0.2;

    // Brilho do fato: pulsa e acende com o dash
    const glow = 1.6 + Math.sin(time * 6) * 0.2 + this.dashBlend * 2.4;
    this.accentMat.color.copy(PALETTE.cyan).multiplyScalar(glow);
    if (p.dashing) this.visorMat.color.copy(PALETTE.cyan).multiplyScalar(3);
    else this.visorMat.color.copy(PALETTE.magenta).multiplyScalar(2.2);

    // Sombra
    if (groundY !== null && y >= groundY - 0.01) {
      const h = y - groundY;
      const k = Math.max(0.25, 1 - h * 0.18);
      this.shadow.visible = true;
      this.shadow.position.set(x, groundY + 0.02, 0);
      this.shadow.scale.set(k * (1 + this.slideBlend * 0.6), k, 1);
    } else {
      this.shadow.visible = false;
    }
  }
}
