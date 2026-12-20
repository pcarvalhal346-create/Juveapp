import * as THREE from 'three';
import type { Game } from '../game/Game';
import type { World } from '../world/World';
import { createAtlas } from './Atlas';
import { Effects } from './Effects';
import { SKY, createSky } from './Sky';
import { SoldierView } from './Soldier';
import { ViewModel, type ViewState } from './ViewModel';
import { WorldMesh } from './WorldMesh';

export type Quality = 'high' | 'medium' | 'low';

export const QUALITY: Record<Quality, { pixelRatio: number; fogFar: number; particles: number; antialias: boolean }> = {
  high: { pixelRatio: 2, fogFar: 150, particles: 1, antialias: true },
  medium: { pixelRatio: 1.25, fogFar: 115, particles: 0.7, antialias: false },
  low: { pixelRatio: 0.85, fogFar: 80, particles: 0.45, antialias: false },
};

export interface CameraState {
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  fov: number;
  shake: number;
  roll: number;
}

/**
 * Cena: céu, mundo em chunks (iluminação "cozida" nas cores dos vértices), soldados, caixas de
 * munição, granadas, efeitos e, por cima, a arma na mão numa cena própria.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
  readonly effects = new Effects();
  readonly view = new ViewModel();
  worldMesh!: WorldMesh;
  private readonly atlas: THREE.Texture;
  private readonly sky: THREE.Mesh;
  private readonly soldiers = new Map<number, SoldierView>();
  private readonly soldierPool: SoldierView[] = [];
  private readonly pickupMeshes: THREE.Mesh[] = [];
  private readonly grenadeMeshes: THREE.Mesh[] = [];
  private quality: Quality = 'medium';
  private width = 1;
  private height = 1;
  private shakeT = 0;
  /** Escala de resolução (resolução dinâmica), 0.5–1. */
  resScale = 1;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: QUALITY[quality].antialias, powerPreference: 'high-performance', stencil: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.autoClear = false;
    this.quality = quality;
    this.atlas = createAtlas();
    this.sky = createSky();
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(SKY.horizon.clone().lerp(new THREE.Color('#c9a77a'), 0.3), 30, QUALITY[quality].fogFar);
    // Luz só para os objetos com Lambert (soldados, caixas): o mundo traz a luz nos vértices
    this.scene.add(new THREE.HemisphereLight('#ffe8c8', '#6a5640', 2.1));
    const sun = new THREE.DirectionalLight('#ffd9a0', 1.7);
    sun.position.copy(SKY.sun).multiplyScalar(50);
    this.scene.add(sun);
    this.scene.add(this.effects.group);
    this.camera.rotation.order = 'YXZ';

    const ammoMat = new THREE.MeshLambertMaterial({ color: '#4d5a2c', emissive: '#1a2208' });
    const ammoGeo = new THREE.BoxGeometry(0.5, 0.3, 0.32);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(ammoGeo, ammoMat);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.34), new THREE.MeshLambertMaterial({ color: '#c9a227', emissive: '#3a2a00' }));
      lid.position.y = 0.17;
      m.add(lid);
      m.visible = false;
      this.scene.add(m);
      this.pickupMeshes.push(m);
    }
    const nadeGeo = new THREE.BoxGeometry(0.14, 0.18, 0.14);
    const nadeMat = new THREE.MeshLambertMaterial({ color: '#3d4a2a' });
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(nadeGeo, nadeMat);
      m.visible = false;
      this.scene.add(m);
      this.grenadeMeshes.push(m);
    }
    this.applyQuality(quality);
  }

  setWorld(world: World): void {
    if (!this.worldMesh) {
      this.worldMesh = new WorldMesh(world, this.atlas);
      this.scene.add(this.worldMesh.group);
    } else this.worldMesh.setWorld(world);
    for (const s of this.soldiers.values()) { this.scene.remove(s.root); this.soldierPool.push(s); }
    this.soldiers.clear();
    this.effects.clear();
  }

  applyQuality(q: Quality): void {
    this.quality = q;
    const p = QUALITY[q];
    (this.scene.fog as THREE.Fog).far = p.fogFar;
    (this.scene.fog as THREE.Fog).near = p.fogFar * 0.25;
    this.camera.far = p.fogFar + 20;
    this.camera.updateProjectionMatrix();
    this.effects.density = p.particles;
    this.resize(this.width, this.height, true);
  }

  resize(w: number, h: number, force = false): void {
    if (!force && w === this.width && h === this.height) return;
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    const pr = Math.min(window.devicePixelRatio || 1, QUALITY[this.quality].pixelRatio) * this.resScale;
    this.gl.setPixelRatio(pr);
    this.gl.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.view.setAspect(this.width / this.height);
  }

  setResScale(s: number): void {
    const v = Math.min(1, Math.max(0.5, s));
    if (Math.abs(v - this.resScale) < 0.01) return;
    this.resScale = v;
    this.resize(this.width, this.height, true);
  }

  shake(amount: number): void {
    this.shakeT = Math.max(this.shakeT, amount);
  }

  update(dt: number, game: Game, cam: CameraState, vs: ViewState, time: number): void {
    // Chunks alterados (explosões, tiros)
    this.worldMesh.update();

    // Câmara
    const c = this.camera;
    this.shakeT = Math.max(0, this.shakeT - dt * 1.8);
    const sh = this.shakeT * this.shakeT * 0.35 + cam.shake;
    c.position.set(cam.x + (Math.random() - 0.5) * sh, cam.y + (Math.random() - 0.5) * sh, cam.z + (Math.random() - 0.5) * sh);
    c.rotation.set(cam.pitch, cam.yaw, cam.roll);
    if (Math.abs(c.fov - cam.fov) > 0.01) { c.fov = cam.fov; c.updateProjectionMatrix(); }
    this.sky.position.copy(c.position);

    // Soldados
    const seen = new Set<number>();
    for (const b of game.bots) {
      seen.add(b.id);
      let v = this.soldiers.get(b.id);
      if (!v) {
        v = this.soldierPool.pop() ?? new SoldierView();
        this.soldiers.set(b.id, v);
        this.scene.add(v.root);
      }
      v.update(b, time);
    }
    for (const [id, v] of this.soldiers) {
      if (seen.has(id)) continue;
      this.scene.remove(v.root);
      this.soldiers.delete(id);
      this.soldierPool.push(v);
    }
    // Caixas de munição
    this.pickupMeshes.forEach((m, i) => {
      const k = game.pickups[i];
      m.visible = !!k;
      if (k) { m.position.set(k.x, k.y + 0.2 + Math.sin(time * 3 + i) * 0.05, k.z); m.rotation.y = time * 1.5 + i; }
    });
    this.grenadeMeshes.forEach((m, i) => {
      const g = game.grenades[i];
      m.visible = !!g;
      if (g) { m.position.set(g.x, g.y, g.z); m.rotation.set(time * 9, time * 7, 0); }
    });

    this.effects.setScale((this.height * this.gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(c.fov / 2))));
    this.effects.update(dt);
    this.view.update(dt, vs);

    // Desenho: mundo, depois a arma por cima (limpa só a profundidade)
    this.gl.clear();
    this.gl.render(this.scene, c);
    this.gl.clearDepth();
    this.gl.render(this.view.scene, this.view.camera);
  }

  get stats(): { calls: number; triangles: number } {
    return { calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles };
  }
}
