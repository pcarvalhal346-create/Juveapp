import * as THREE from 'three';
import { CRUMBLE, WORLD } from '../config';
import type { ObstacleManager } from '../game/ObstacleManager';
import { PALETTE, createBuildingMaterial, neon, stripeTexture } from './materials';

const BUILDING_BOTTOM = -40;
const DEPTH = 6;
const TINTS = [PALETTE.cyan, PALETTE.magenta, PALETTE.purple, PALETTE.amber];

/**
 * Desenha as entidades da simulação com InstancedMesh de capacidade fixa (= pools da lógica):
 * uma draw call por tipo de peça, sem criar objetos durante o jogo.
 */
export class WorldView {
  readonly group = new THREE.Group();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();

  private readonly buildings: THREE.InstancedMesh;
  private readonly edgeFront: THREE.InstancedMesh;
  private readonly edgeBack: THREE.InstancedMesh;
  private readonly barrier: THREE.InstancedMesh;
  private readonly barrierTop: THREE.InstancedMesh;
  private readonly laserCurtain: THREE.InstancedMesh;
  private readonly laserEdge: THREE.InstancedMesh;
  private readonly laserPosts: THREE.InstancedMesh;
  private readonly laserCore: THREE.InstancedMesh;
  private readonly droneBody: THREE.InstancedMesh;
  private readonly droneRing: THREE.InstancedMesh;
  private readonly droneEye: THREE.InstancedMesh;
  private readonly credit: THREE.InstancedMesh;
  private readonly laserMat: THREE.MeshBasicMaterial;
  private readonly creditMat: THREE.MeshBasicMaterial;
  private readonly slab: THREE.InstancedMesh;
  private readonly slabEdge: THREE.InstancedMesh;
  private readonly wallPanel: THREE.InstancedMesh;
  private readonly wallBar: THREE.InstancedMesh;
  private readonly wallMat: THREE.MeshBasicMaterial;
  private readonly powerCore: THREE.InstancedMesh;
  private readonly powerRing: THREE.InstancedMesh;
  private readonly edgeFrontMat: THREE.MeshBasicMaterial;
  private readonly edgeBackMat: THREE.MeshBasicMaterial;
  /** Sem cintilação dos lasers e créditos (acessibilidade). */
  reduceFlashes = false;

  constructor() {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // as instâncias movem-se; evitar bounding sphere desatualizada
      mesh.count = 0;
      this.group.add(mesh);
      return mesh;
    };

    this.buildings = mk(unit, createBuildingMaterial({ base: PALETTE.building, windowDensity: 0.26, windowBrightness: 0.42, roof: 1 }), WORLD.maxPlatforms);
    for (let i = 0; i < WORLD.maxPlatforms; i++) this.buildings.setColorAt(i, PALETTE.cyan);
    this.edgeFrontMat = neon(PALETTE.cyan, 1.35);
    this.edgeBackMat = neon(PALETTE.magenta, 1.2);
    this.edgeFront = mk(unit, this.edgeFrontMat, WORLD.maxPlatforms);
    this.edgeBack = mk(unit, this.edgeBackMat, WORLD.maxPlatforms);

    // Plataformas instáveis: lajes flutuantes com aresta âmbar
    this.slab = mk(unit, new THREE.MeshLambertMaterial({ color: '#6a5068', emissive: '#3a1c0c' }), WORLD.maxPlatforms);
    this.slabEdge = mk(unit, neon(PALETTE.amber, 2.2), WORLD.maxPlatforms * 2);

    // Painéis holográficos de wall-run
    this.wallMat = neon(PALETTE.cyan, 0.5, { transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.wallPanel = mk(unit, this.wallMat, WORLD.maxWalls);
    this.wallBar = mk(unit, neon(PALETTE.cyan, 1.5), WORLD.maxWalls * 6);

    // Power-ups (cor por tipo através de instanceColor)
    this.powerCore = mk(new THREE.IcosahedronGeometry(0.32, 0), neon(new THREE.Color(1, 1, 1), 2.2), WORLD.maxPowerUps);
    this.powerRing = mk(new THREE.TorusGeometry(0.55, 0.05, 4, 20), neon(new THREE.Color(1, 1, 1), 1.8), WORLD.maxPowerUps);
    for (let i = 0; i < WORLD.maxPowerUps; i++) { this.powerCore.setColorAt(i, PALETTE.cyan); this.powerRing.setColorAt(i, PALETTE.cyan); }

    const stripes = stripeTexture();
    this.barrier = mk(unit, new THREE.MeshBasicMaterial({ map: stripes, color: '#c8c0d8' }), WORLD.maxHazards);
    this.barrierTop = mk(unit, neon(PALETTE.amber, 2.4), WORLD.maxHazards);

    this.laserMat = neon(PALETTE.red, 1.6, { transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.laserCurtain = mk(unit, this.laserMat, WORLD.maxHazards);
    this.laserEdge = mk(unit, neon(PALETTE.red, 3.2), WORLD.maxHazards);
    this.laserCore = mk(unit, neon(new THREE.Color(1, 0.75, 0.8), 1.6), WORLD.maxHazards);
    this.laserPosts = mk(unit, new THREE.MeshLambertMaterial({ color: '#2a2540' }), WORLD.maxHazards * 2);

    this.droneBody = mk(new THREE.IcosahedronGeometry(0.38, 0), new THREE.MeshLambertMaterial({ color: '#d2caff', emissive: '#5a46b0', flatShading: true }), WORLD.maxHazards);
    this.droneRing = mk(new THREE.TorusGeometry(0.56, 0.07, 4, 16), neon(new THREE.Color(1, 1, 1), 2.4), WORLD.maxHazards);
    for (let i = 0; i < WORLD.maxHazards; i++) this.droneRing.setColorAt(i, PALETTE.magenta);
    this.droneEye = mk(new THREE.OctahedronGeometry(0.17, 0), neon(PALETTE.red, 3.4), WORLD.maxHazards);

    this.creditMat = neon(PALETTE.gold, 1.9);
    this.credit = mk(new THREE.OctahedronGeometry(0.3, 0), this.creditMat, WORLD.maxCredits);
  }

  private set(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): void {
    this.pos.set(x, y, z);
    this.scl.set(sx, sy, sz);
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(this.pos, this.q, this.scl);
    mesh.setMatrixAt(i, this.m);
  }

  /** Cores das arestas (mudam com o bioma). */
  setEdgeColors(front: THREE.Color, back: THREE.Color): void {
    this.edgeFrontMat.color.copy(front).multiplyScalar(1.35);
    this.edgeBackMat.color.copy(back).multiplyScalar(1.2);
    this.wallMat.color.copy(front).multiplyScalar(0.5);
  }

  update(world: ObstacleManager, time: number): void {
    // Plataformas (prédios até ao abismo; as instáveis são lajes que tremem e caem)
    const pls = world.platforms;
    const wt = world.time;
    let n = 0, ns = 0, nse = 0;
    for (let i = 0; i < pls.length; i++) {
      const p = pls[i];
      const w = p.x1 - p.x0;
      if (w <= 0.01) continue;
      const cx = (p.x0 + p.x1) / 2;
      if (p.kind === 'crumble') {
        const since = p.triggerAt >= 0 ? wt - p.triggerAt : -1;
        const shake = since >= 0 && since < CRUMBLE.delay ? Math.sin(time * 90) * 0.06 : 0;
        const tilt = since > CRUMBLE.delay ? (since - CRUMBLE.delay) * 0.6 : 0;
        this.set(this.slab, ns++, cx + shake, p.top - 0.35, 0, w, 0.7, DEPTH * 0.8, 0, 0, tilt * (p.id % 2 ? 1 : -1));
        this.set(this.slabEdge, nse++, cx + shake, p.top - 0.04, DEPTH * 0.4, w + 0.04, 0.09, 0.09, 0, 0, tilt * (p.id % 2 ? 1 : -1));
        this.set(this.slabEdge, nse++, cx + shake, p.top - 0.66, DEPTH * 0.4, w * 0.7, 0.06, 0.06, 0, 0, tilt * (p.id % 2 ? 1 : -1));
        continue;
      }
      const h = p.top - BUILDING_BOTTOM;
      this.set(this.buildings, n, cx, BUILDING_BOTTOM + h / 2, 0, w, h, DEPTH);
      this.buildings.setColorAt(n, TINTS[p.id % TINTS.length]);
      this.set(this.edgeFront, n, cx, p.top - 0.04, DEPTH / 2, w + 0.04, 0.09, 0.09);
      this.set(this.edgeBack, n, cx, p.top - 0.04, -DEPTH / 2, w + 0.04, 0.07, 0.07);
      n++;
    }
    this.buildings.count = this.edgeFront.count = this.edgeBack.count = n;
    this.buildings.instanceMatrix.needsUpdate = true;
    if (this.buildings.instanceColor) this.buildings.instanceColor.needsUpdate = true;
    this.edgeFront.instanceMatrix.needsUpdate = true;
    this.edgeBack.instanceMatrix.needsUpdate = true;
    this.slab.count = ns;
    this.slabEdge.count = nse;
    this.slab.instanceMatrix.needsUpdate = true;
    this.slabEdge.instanceMatrix.needsUpdate = true;

    // Paredes de wall-run: painel translúcido atrás do corredor + barras de néon
    const walls = world.walls;
    let nw = 0, nwb = 0;
    for (let i = 0; i < walls.length; i++) {
      const wz = walls[i];
      const w = wz.x1 - wz.x0, h = wz.y1 - wz.y0;
      const cx = (wz.x0 + wz.x1) / 2, cy = (wz.y0 + wz.y1) / 2;
      this.set(this.wallPanel, nw++, cx, cy, -1.4, w, h, 0.05);
      this.set(this.wallBar, nwb++, cx, wz.y1, -1.35, w, 0.08, 0.08);
      this.set(this.wallBar, nwb++, cx, wz.y0, -1.35, w, 0.08, 0.08);
      this.set(this.wallBar, nwb++, wz.x0, cy, -1.35, 0.08, h, 0.08);
      this.set(this.wallBar, nwb++, wz.x1, cy, -1.35, 0.08, h, 0.08);
      // faixas de "scan" que correm ao longo do painel
      for (let k = 0; k < 2; k++) {
        const f = ((time * 0.6 + k * 0.5) % 1);
        this.set(this.wallBar, nwb++, wz.x0 + w * f, cy, -1.38, 0.05, h * 0.9, 0.05);
      }
    }
    this.wallPanel.count = nw;
    this.wallBar.count = nwb;
    this.wallPanel.instanceMatrix.needsUpdate = true;
    this.wallBar.instanceMatrix.needsUpdate = true;

    // Power-ups
    const pw = world.powerUps;
    let npw = 0;
    for (let i = 0; i < pw.length; i++) {
      const u = pw[i];
      if (u.taken) continue;
      const col = u.kind === 'magnet' ? PALETTE.red : u.kind === 'shield' ? PALETTE.cyan : PALETTE.lime;
      const bob = Math.sin(time * 3 + u.x) * 0.12;
      this.set(this.powerCore, npw, u.x, u.y + bob, 0, 1, 1, 1, time * 1.3, time * 2, 0);
      this.set(this.powerRing, npw, u.x, u.y + bob, 0, 1, 1, 1, Math.PI / 2 + Math.sin(time * 2) * 0.4, time * 2.5, 0);
      this.powerCore.setColorAt(npw, col);
      this.powerRing.setColorAt(npw, col);
      npw++;
    }
    this.powerCore.count = this.powerRing.count = npw;
    this.powerCore.instanceMatrix.needsUpdate = this.powerRing.instanceMatrix.needsUpdate = true;
    if (this.powerCore.instanceColor) this.powerCore.instanceColor.needsUpdate = true;
    if (this.powerRing.instanceColor) this.powerRing.instanceColor.needsUpdate = true;

    // Perigos
    let nb = 0, nl = 0, np = 0, nd = 0;
    const hz = world.hazards;
    for (let i = 0; i < hz.length; i++) {
      const h = hz[i];
      if (!h.alive) continue;
      if (h.kind === 'barrier') {
        this.set(this.barrier, nb, h.x, h.y + h.h / 2, 0, h.w, h.h, 2.6);
        this.set(this.barrierTop, nb, h.x, h.y + h.h + 0.04, 0, h.w + 0.06, 0.08, 2.7);
        nb++;
      } else if (h.kind === 'laser') {
        const flick = this.reduceFlashes ? 1 : 0.85 + Math.sin(time * 40 + h.phase) * 0.15;
        this.set(this.laserCurtain, nl, h.x, h.y + h.h / 2, 0, 0.5 * flick, h.h, 2.8);
        this.set(this.laserCore, nl, h.x, h.y + h.h / 2, 0, 0.07, h.h, 2.85);
        this.set(this.laserEdge, nl, h.x, h.y + 0.07, 0, 0.8, 0.14, 3.0);
        this.set(this.laserPosts, np++, h.x, h.y + h.h / 2 - 0.3, 1.55, 0.22, h.h + 0.6, 0.22);
        this.set(this.laserPosts, np++, h.x, h.y + h.h / 2 - 0.3, -1.55, 0.22, h.h + 0.6, 0.22);
        nl++;
      } else {
        const cy = h.curY + h.h / 2;
        this.set(this.droneBody, nd, h.x, cy, 0, 1, 0.8, 1, 0, time * 1.5 + h.phase, 0.3);
        this.set(this.droneRing, nd, h.x, cy, 0, 1, 1, 1, Math.PI / 2 - 0.25 + Math.sin(time * 3 + h.phase) * 0.12, 0, time * 4);
        this.set(this.droneEye, nd, h.x - 0.3, cy + 0.02, 0.32, 1, 1, 1, 0, time * 3, 0);
        this.droneRing.setColorAt(nd, h.amp > 0 ? PALETTE.amber : PALETTE.magenta);
        nd++;
      }
    }
    this.laserMat.opacity = this.reduceFlashes ? 0.38 : 0.35 + Math.sin(time * 23) * 0.08;
    if (this.droneRing.instanceColor) this.droneRing.instanceColor.needsUpdate = true;
    this.barrier.count = this.barrierTop.count = nb;
    this.laserCurtain.count = this.laserEdge.count = this.laserCore.count = nl;
    this.laserPosts.count = np;
    this.droneBody.count = this.droneRing.count = this.droneEye.count = nd;
    for (const mesh of [this.barrier, this.barrierTop, this.laserCurtain, this.laserCore, this.laserEdge, this.laserPosts, this.droneBody, this.droneRing, this.droneEye]) {
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Créditos
    let nc = 0;
    const cr = world.credits;
    for (let i = 0; i < cr.length; i++) {
      const c = cr[i];
      if (c.collected) continue;
      const bob = Math.sin(time * 4 + c.x * 0.7) * 0.06;
      this.set(this.credit, nc++, c.x, c.y + bob, 0, 1, 1.3, 1, 0, time * 3 + c.x, 0);
    }
    this.credit.count = nc;
    this.credit.instanceMatrix.needsUpdate = true;
    this.creditMat.color.copy(PALETTE.gold).multiplyScalar(this.reduceFlashes ? 1.7 : 1.7 + Math.sin(time * 8) * 0.25);
  }
}

