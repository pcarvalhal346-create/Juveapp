import * as THREE from 'three';
import type { Bot } from '../game/Bot';

const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
};

/** Materiais partilhados por todos os soldados inimigos. */
class SoldierMaterials {
  readonly uniform = new THREE.MeshLambertMaterial({ color: '#a8956b' });
  readonly uniformDark = new THREE.MeshLambertMaterial({ color: '#7d6c4c' });
  readonly vest = new THREE.MeshLambertMaterial({ color: '#4a4c36' });
  readonly pouch = new THREE.MeshLambertMaterial({ color: '#3a3c2a' });
  readonly skin = new THREE.MeshLambertMaterial({ color: '#a8785a' });
  readonly mask = new THREE.MeshLambertMaterial({ color: '#2b2a26' });
  readonly helmet = new THREE.MeshLambertMaterial({ color: '#5a5a42' });
  readonly boots = new THREE.MeshLambertMaterial({ color: '#2e2620' });
  readonly band = new THREE.MeshLambertMaterial({ color: '#c42a22', emissive: '#3a0806' });
  readonly gun = new THREE.MeshLambertMaterial({ color: '#25262a' });
  readonly goggles = new THREE.MeshLambertMaterial({ color: '#1a1a1a', emissive: '#3a2a10' });
  readonly flash = new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
}

let mats: SoldierMaterials | null = null;

/**
 * Soldado inimigo em blocos: farda cor de areia, colete, capacete, óculos e braçadeira
 * vermelha (identifica o inimigo). Animação procedural: passada, mira e queda ao morrer.
 */
export class SoldierView {
  readonly root = new THREE.Group();
  private readonly hips = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly flash: THREE.Mesh;
  private fall = 0;

  constructor() {
    const m = (mats ??= new SoldierMaterials());
    this.root.add(this.hips);
    this.hips.position.y = 0.92;
    // Pernas
    for (const x of [-0.13, 0.13]) {
      const leg = new THREE.Group();
      leg.position.set(x, 0, 0);
      leg.add(box(0.22, 0.5, 0.24, m.uniformDark, 0, -0.25, 0));
      leg.add(box(0.2, 0.36, 0.22, m.uniform, 0, -0.65, 0));
      leg.add(box(0.22, 0.1, 0.32, m.boots, 0, -0.87, -0.04));
      leg.add(box(0.06, 0.12, 0.2, m.pouch, x > 0 ? 0.12 : -0.12, -0.3, 0)); // bolsa da coxa
      this.hips.add(leg);
      this.legs.push(leg);
    }
    // Tronco
    this.hips.add(this.torso);
    this.torso.add(box(0.5, 0.6, 0.3, m.uniform, 0, 0.3, 0));
    this.torso.add(box(0.54, 0.44, 0.36, m.vest, 0, 0.34, 0));
    this.torso.add(box(0.4, 0.14, 0.06, m.pouch, 0, 0.22, -0.2));
    this.torso.add(box(0.3, 0.24, 0.14, m.pouch, 0, 0.38, 0.24)); // mochila pequena
    // Cabeça: máscara, óculos, capacete
    this.head.position.y = 0.74;
    this.torso.add(this.head);
    this.head.add(box(0.3, 0.32, 0.3, m.mask, 0, 0, 0));
    this.head.add(box(0.26, 0.08, 0.05, m.goggles, 0, 0.04, -0.16));
    this.head.add(box(0.36, 0.14, 0.36, m.helmet, 0, 0.17, 0));
    this.head.add(box(0.12, 0.06, 0.03, m.skin, 0, 0.1, -0.165));
    // Braços: os dois seguram a arma à frente
    for (const [arm, x] of [[this.armL, -0.31], [this.armR, 0.31]] as const) {
      arm.position.set(x, 0.55, 0);
      arm.add(box(0.16, 0.34, 0.18, m.uniform, 0, -0.15, 0));
      arm.add(box(0.14, 0.3, 0.15, m.uniform, 0, -0.43, -0.04));
      arm.add(box(0.17, 0.06, 0.19, m.band, 0, -0.08, 0));
      this.torso.add(arm);
    }
    // Espingarda (presa ao tronco, inclina com a mira)
    const gun = new THREE.Group();
    gun.position.set(0.08, 0.38, -0.32);
    gun.add(box(0.07, 0.1, 0.7, m.gun, 0, 0, -0.1));
    gun.add(box(0.06, 0.16, 0.08, m.gun, 0, -0.1, -0.05));
    gun.add(box(0.06, 0.08, 0.22, m.gun, 0, -0.01, 0.32));
    gun.add(box(0.03, 0.03, 0.2, m.gun, 0, 0.02, -0.55));
    this.flash = box(0.16, 0.16, 0.22, m.flash, 0, 0.02, -0.72);
    this.flash.visible = false;
    gun.add(this.flash);
    this.torso.add(gun);
    this.root.traverse((o) => { o.castShadow = false; o.frustumCulled = true; });
  }

  update(b: Bot, time: number): void {
    const body = b.body;
    this.root.position.set(body.x, body.y, body.z);
    this.root.rotation.y = b.yaw;
    if (!b.alive) {
      // Cai para trás (ou de lado se foi na cabeça), depois afunda e desaparece
      this.fall = Math.min(1, this.fall + 0.06);
      const e = 1 - (1 - this.fall) ** 3;
      this.hips.rotation.x = e * (Math.PI / 2) * 0.95;
      this.hips.rotation.z = b.headKill ? e * 0.3 : 0;
      this.hips.position.y = 0.92 - e * 0.62;
      this.flash.visible = false;
      if (b.deathT > 3) this.root.position.y -= (b.deathT - 3) * 1.2;
      return;
    }
    this.fall = 0;
    this.hips.rotation.set(0, 0, 0);
    this.hips.position.y = 0.92;
    const speed = Math.hypot(body.vx, body.vz);
    const swing = Math.sin(b.walk * 3.2) * Math.min(1, speed / 3) * 0.7;
    this.legs[0].rotation.x = swing;
    this.legs[1].rotation.x = -swing;
    this.hips.position.y = 0.92 + Math.abs(Math.cos(b.walk * 3.2)) * 0.04 * Math.min(1, speed / 3);
    // Mira: braços e tronco seguem o pitch
    const aim = b.state === 'engage' ? 1 : 0.4;
    this.torso.rotation.x = b.pitch * 0.5 * aim - b.flinch * 1.1;
    this.armL.rotation.set(1.25 * aim + 0.2, -0.35, 0);
    this.armR.rotation.set(1.05 * aim + 0.2, 0.25, 0);
    this.head.rotation.x = b.pitch * 0.4;
    this.flash.visible = b.shotT < 0.05;
    if (this.flash.visible) this.flash.rotation.z = time * 40;
  }
}
