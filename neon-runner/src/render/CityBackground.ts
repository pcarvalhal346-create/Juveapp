import * as THREE from 'three';
import { Random } from '../core/Random';
import type { CameraController } from './CameraController';
import { PALETTE, createBuildingMaterial, createSkyMaterial, neon } from './materials';

interface LayerDef {
  z: number;
  /** Escala da camada: numa câmara ortográfica é isto que dá a sensação de distância. */
  scale: number;
  /** Base dos prédios em relação ao fundo do ecrã (metros do mundo). */
  baseY: number;
  parallax: number;
  count: number;
  span: number;
  minH: number;
  maxH: number;
  minW: number;
  maxW: number;
  base: THREE.Color;
  density: number;
  bright: number;
  signs: boolean;
}

interface Layer {
  def: LayerDef;
  mesh: THREE.InstancedMesh;
  signs: THREE.InstancedMesh | null;
  xs: Float32Array;
  data: { w: number; h: number; d: number; sign: number; signY: number; signH: number }[];
  group: THREE.Group;
}

const SIGN_COLORS = [PALETTE.magenta, PALETTE.cyan, PALETTE.purple, PALETTE.lime, PALETTE.amber];

/**
 * Cidade procedural em 3 camadas de profundidade com parallax. A câmara é ortográfica, por
 * isso o parallax é feito à mão: cada camada acompanha a câmara numa fração (`parallax`) e os
 * prédios que saem pela esquerda reaparecem à direita (sem criar nada novo).
 */
export class CityBackground {
  readonly group = new THREE.Group();
  private readonly layers: Layer[] = [];
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly cars: THREE.InstancedMesh;
  private readonly carData: { x: number; y: number; z: number; v: number }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly rng = new Random(9001);

  constructor() {
    this.skyMat = createSkyMaterial();
    this.sky = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.group.add(this.sky);

    const defs: LayerDef[] = [
      { z: -150, scale: 0.22, baseY: 2.2, parallax: 0.94, count: 44, span: 300, minH: 10, maxH: 32, minW: 5, maxW: 13, base: new THREE.Color('#2a1a52'), density: 0.3, bright: 0.8, signs: false },
      { z: -70, scale: 0.36, baseY: 1.4, parallax: 0.82, count: 32, span: 190, minH: 5, maxH: 17, minW: 4, maxW: 10, base: new THREE.Color('#221544'), density: 0.32, bright: 0.85, signs: true },
      { z: -26, scale: 0.6, baseY: 0.6, parallax: 0.6, count: 22, span: 110, minH: 3, maxH: 9, minW: 3, maxW: 8, base: new THREE.Color('#1a1236'), density: 0.32, bright: 0.85, signs: true },
    ];
    for (const def of defs) this.layers.push(this.buildLayer(def));

    // Carros voadores (luzes a atravessar a cidade)
    this.cars = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.35, 0.6), neon(PALETTE.amber, 2.2), 14);
    this.cars.frustumCulled = false;
    this.cars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const carColors = [PALETTE.amber, PALETTE.cyan, PALETTE.red, PALETTE.magenta];
    for (let i = 0; i < 14; i++) {
      const z = this.rng.range(-90, -35);
      this.carData.push({ x: this.rng.range(-30, 30), y: this.rng.range(0.15, 0.45), z, v: this.rng.range(2, 7) * (this.rng.chance(0.5) ? 1 : -1) });
      this.cars.setColorAt(i, carColors[i % carColors.length].clone().multiplyScalar(2));
    }
    this.group.add(this.cars);

  }

  private buildLayer(def: LayerDef): Layer {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = createBuildingMaterial({ base: def.base, windowDensity: def.density, windowBrightness: def.bright, roof: 0, cell: [1.4, 1.8] });
    const mesh = new THREE.InstancedMesh(geo, mat, def.count);
    mesh.frustumCulled = false;
    const group = new THREE.Group();
    group.add(mesh);
    let signs: THREE.InstancedMesh | null = null;
    if (def.signs) {
      signs = new THREE.InstancedMesh(geo, neon(new THREE.Color(1, 1, 1), 1), def.count);
      signs.frustumCulled = false;
      group.add(signs);
    }
    const xs = new Float32Array(def.count);
    const data: Layer['data'] = [];
    const tints = [PALETTE.cyan, PALETTE.magenta, PALETTE.purple, PALETTE.amber];
    for (let i = 0; i < def.count; i++) {
      xs[i] = (i / def.count) * def.span - def.span / 2 + this.rng.range(-2, 2);
      const h = this.rng.range(def.minH, def.maxH);
      data.push({
        w: this.rng.range(def.minW, def.maxW),
        h,
        d: this.rng.range(6, 14),
        sign: this.rng.chance(0.55) ? this.rng.int(0, SIGN_COLORS.length - 1) : -1,
        signY: this.rng.range(0.35, 0.8) * h,
        signH: this.rng.range(2, 6),
      });
      mesh.setColorAt(i, tints[i % tints.length]);
      if (signs) {
        const d = data[i];
        signs.setColorAt(i, d.sign >= 0 ? SIGN_COLORS[d.sign].clone().multiplyScalar(this.rng.range(1.4, 2.4)) : new THREE.Color(0, 0, 0));
      }
    }
    group.position.z = def.z;
    group.scale.setScalar(def.scale);
    this.group.add(group);
    const layer: Layer = { def, mesh, signs, xs, data, group };
    for (let i = 0; i < def.count; i++) this.writeBuilding(layer, i);
    return layer;
  }

  private writeBuilding(l: Layer, i: number): void {
    const d = l.data[i];
    const base = -12;
    this.v.set(l.xs[i], base + (d.h - base) / 2, 0);
    this.s.set(d.w, d.h - base, d.d);
    this.q.identity();
    this.m.compose(this.v, this.q, this.s);
    l.mesh.setMatrixAt(i, this.m);
    l.mesh.instanceMatrix.needsUpdate = true;
    if (l.signs) {
      if (d.sign >= 0) {
        // Letreiro vertical na fachada, ligeiramente à frente
        this.v.set(l.xs[i] + d.w * 0.3, d.signY, d.d / 2 + 0.3);
        this.s.set(0.6, d.signH, 0.2);
      } else {
        this.s.set(0, 0, 0);
      }
      this.m.compose(this.v, this.q, this.s);
      l.signs.setMatrixAt(i, this.m);
      l.signs.instanceMatrix.needsUpdate = true;
    }
  }

  setDetail(high: boolean): void {
    this.cars.visible = high;
    this.layers[0].group.visible = true;
  }

  update(dt: number, cam: CameraController): void {
    const camX = cam.centerX, camY = cam.centerY, viewW = cam.visibleWidth, viewH = cam.visibleHeight;
    // A câmara está inclinada: a cada profundidade, o centro do ecrã fica noutro (x, y).
    // Céu cobre todo o enquadramento, muito atrás
    this.sky.position.set(cam.axisX(-260), cam.axisY(-260) + viewH * 0.15, -260);
    this.sky.scale.set(viewW * 2.6, viewH * 2.2, 1);
    this.skyMat.uniforms.uScroll.value = camX * 0.002;
    this.skyMat.uniforms.uSize.value.set(this.sky.scale.x, this.sky.scale.y);
    this.skyMat.uniforms.uMoonR.value = Math.min(viewW, viewH) * 0.19;

    for (const l of this.layers) {
      const def = l.def;
      // A camada acompanha a câmara numa fração; vista do ecrã move-se a (1 - parallax)
      const sx = cam.axisX(def.z) - camX;
      const sy = cam.axisY(def.z) - camY;
      l.group.position.x = camX * def.parallax + sx;
      // Ligeiro parallax vertical: as camadas distantes acompanham mais a câmara
      l.group.position.y = camY + sy - viewH * 0.5 + def.baseY - (camY - 4) * (1 - def.parallax) * 0.5;
      const left = (camX + sx - l.group.position.x) / def.scale - def.span / 2;
      for (let i = 0; i < def.count; i++) {
        if (l.xs[i] < left - 10) {
          l.xs[i] += def.span;
          this.writeBuilding(l, i);
        } else if (l.xs[i] > left + def.span + 10) {
          l.xs[i] -= def.span;
          this.writeBuilding(l, i);
        }
      }
    }

    if (this.cars.visible) {
      for (let i = 0; i < this.carData.length; i++) {
        const c = this.carData[i];
        c.x += c.v * dt;
        const half = viewW * 0.75;
        const rel = c.x - camX * 0.18;
        if (rel > half) c.x -= half * 2;
        else if (rel < -half) c.x += half * 2;
        // Posição relativa ao enquadramento (como se estivessem longe, na camada do meio)
        this.v.set(camX * 0.82 + c.x + (cam.axisX(c.z) - camX), cam.axisY(c.z) - viewH * 0.5 + c.y * viewH * 1.6, c.z);
        this.s.set(c.v > 0 ? 0.45 : -0.45, 0.45, 0.45);
        this.q.identity();
        this.m.compose(this.v, this.q, this.s);
        this.cars.setMatrixAt(i, this.m);
      }
      this.cars.instanceMatrix.needsUpdate = true;
    }
  }
}
