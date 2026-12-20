import * as THREE from 'three';

const M = {
  metal: new THREE.MeshLambertMaterial({ color: '#2b2d31' }),
  metalLight: new THREE.MeshLambertMaterial({ color: '#4a4d54' }),
  polymer: new THREE.MeshLambertMaterial({ color: '#1d1e20' }),
  tan: new THREE.MeshLambertMaterial({ color: '#a08a60' }),
  wood: new THREE.MeshLambertMaterial({ color: '#7a4f2c' }),
  glove: new THREE.MeshLambertMaterial({ color: '#5b5240' }),
  sleeve: new THREE.MeshLambertMaterial({ color: '#6b6a4c' }),
  glass: new THREE.MeshBasicMaterial({ color: '#3a6a7a', transparent: true, opacity: 0.35 }),
  dot: new THREE.MeshBasicMaterial({ color: '#ff3020' }),
  flash: new THREE.MeshBasicMaterial({ color: '#ffcf70', transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
};

const box = (g: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.x = rx;
  g.add(m);
  return m;
};

interface Model {
  group: THREE.Group;
  /** Ponta do cano (para o clarão). */
  muzzle: THREE.Vector3;
  /** Altura da linha de mira em relação à origem do modelo. */
  sight: number;
  /** Posição à anca. */
  hip: THREE.Vector3;
}

/** Mãos e mangas (fazem parte de cada arma para acompanharem a animação). */
function hands(g: THREE.Group, frontZ: number, gripZ: number): void {
  box(g, 0.07, 0.07, 0.1, M.glove, 0, -0.07, frontZ);
  box(g, 0.08, 0.09, 0.32, M.sleeve, -0.03, -0.1, frontZ + 0.22, 0.35);
  box(g, 0.07, 0.09, 0.09, M.glove, 0.01, -0.09, gripZ);
  box(g, 0.09, 0.1, 0.34, M.sleeve, 0.05, -0.14, gripZ + 0.22, 0.4);
}

function rifle(): Model {
  const g = new THREE.Group();
  box(g, 0.06, 0.09, 0.4, M.metal, 0, 0, 0);
  box(g, 0.065, 0.075, 0.34, M.tan, 0, -0.005, -0.34); // guarda-mão
  box(g, 0.025, 0.025, 0.2, M.metal, 0, 0.01, -0.6); // cano
  box(g, 0.04, 0.04, 0.06, M.metal, 0, 0.01, -0.72); // quebra-chamas
  box(g, 0.05, 0.16, 0.08, M.polymer, 0, -0.12, -0.08, -0.25); // carregador
  box(g, 0.05, 0.12, 0.05, M.polymer, 0, -0.1, 0.1, 0.35); // punho
  box(g, 0.05, 0.08, 0.26, M.tan, 0, -0.02, 0.32); // coronha
  box(g, 0.02, 0.02, 0.46, M.metalLight, 0, 0.055, -0.15); // calha
  // Mira holográfica: moldura e ponto
  box(g, 0.06, 0.006, 0.07, M.polymer, 0, 0.065, -0.02);
  box(g, 0.006, 0.05, 0.07, M.polymer, -0.028, 0.09, -0.02);
  box(g, 0.006, 0.05, 0.07, M.polymer, 0.028, 0.09, -0.02);
  box(g, 0.06, 0.006, 0.07, M.polymer, 0, 0.115, -0.02);
  box(g, 0.05, 0.045, 0.002, M.glass, 0, 0.09, -0.02);
  box(g, 0.006, 0.006, 0.002, M.dot, 0, 0.09, -0.021);
  hands(g, -0.34, 0.1);
  return { group: g, muzzle: new THREE.Vector3(0, 0.01, -0.76), sight: 0.09, hip: new THREE.Vector3(0.2, -0.2, -0.42) };
}

function shotgun(): Model {
  const g = new THREE.Group();
  box(g, 0.065, 0.1, 0.32, M.metal, 0, 0, 0);
  box(g, 0.035, 0.035, 0.6, M.metal, 0, 0.02, -0.46);
  box(g, 0.03, 0.03, 0.5, M.metalLight, 0, -0.025, -0.4); // tubo
  box(g, 0.06, 0.06, 0.16, M.wood, 0, -0.03, -0.4); // bomba
  box(g, 0.055, 0.09, 0.3, M.wood, 0, -0.04, 0.3); // coronha
  box(g, 0.012, 0.012, 0.012, M.dot, 0, 0.045, -0.74); // mira de grão
  hands(g, -0.4, 0.1);
  return { group: g, muzzle: new THREE.Vector3(0, 0.02, -0.78), sight: 0.045, hip: new THREE.Vector3(0.2, -0.2, -0.42) };
}

function sniper(): Model {
  const g = new THREE.Group();
  box(g, 0.065, 0.09, 0.44, M.polymer, 0, 0, 0);
  box(g, 0.03, 0.03, 0.6, M.metal, 0, 0.01, -0.52);
  box(g, 0.045, 0.045, 0.08, M.metal, 0, 0.01, -0.84);
  box(g, 0.06, 0.1, 0.32, M.polymer, 0, -0.03, 0.34);
  box(g, 0.05, 0.11, 0.06, M.polymer, 0, -0.1, 0.12, 0.3);
  box(g, 0.05, 0.08, 0.1, M.metal, 0, -0.09, -0.06);
  // Luneta
  box(g, 0.055, 0.055, 0.3, M.metal, 0, 0.1, -0.02);
  box(g, 0.07, 0.07, 0.06, M.metal, 0, 0.1, -0.18);
  box(g, 0.065, 0.065, 0.05, M.metal, 0, 0.1, 0.13);
  box(g, 0.02, 0.04, 0.03, M.metal, 0, 0.06, -0.08);
  box(g, 0.02, 0.04, 0.03, M.metal, 0, 0.06, 0.05);
  // Bípode dobrado
  box(g, 0.015, 0.015, 0.2, M.metalLight, -0.02, -0.03, -0.35);
  box(g, 0.015, 0.015, 0.2, M.metalLight, 0.02, -0.03, -0.35);
  hands(g, -0.32, 0.12);
  return { group: g, muzzle: new THREE.Vector3(0, 0.01, -0.9), sight: 0.1, hip: new THREE.Vector3(0.2, -0.22, -0.4) };
}

function pistol(): Model {
  const g = new THREE.Group();
  box(g, 0.04, 0.05, 0.2, M.metal, 0, 0, -0.04);
  box(g, 0.038, 0.035, 0.18, M.polymer, 0, -0.04, -0.03);
  box(g, 0.036, 0.11, 0.05, M.polymer, 0, -0.09, 0.03, 0.25);
  box(g, 0.008, 0.012, 0.01, M.dot, 0, 0.033, -0.13); // mira da frente
  box(g, 0.03, 0.012, 0.01, M.metalLight, 0, 0.033, 0.05);
  box(g, 0.07, 0.07, 0.09, M.glove, 0, -0.09, 0.05);
  box(g, 0.065, 0.06, 0.08, M.glove, -0.035, -0.08, 0.02);
  box(g, 0.08, 0.09, 0.3, M.sleeve, 0.02, -0.14, 0.24, 0.45);
  box(g, 0.08, 0.09, 0.3, M.sleeve, -0.07, -0.13, 0.22, 0.45);
  return { group: g, muzzle: new THREE.Vector3(0, 0.0, -0.15), sight: 0.033, hip: new THREE.Vector3(0.17, -0.17, -0.34) };
}

export interface ViewState {
  weapon: number;
  ads: number;
  /** 0–1 durante a recarga, -1 fora dela. */
  reload: number;
  switchT: number;
  sprint: boolean;
  moving: number;
  onGround: boolean;
  crouched: boolean;
  lookDX: number;
  lookDY: number;
}

/**
 * Arma na mão (cena própria, desenhada por cima do mundo para nunca atravessar paredes):
 * posição à anca/mira, balanço ao andar, inércia ao olhar, coice com mola, recarga,
 * troca de arma, pose de sprint e clarão do disparo.
 */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(56, 1, 0.01, 10);
  private readonly holder = new THREE.Group();
  private readonly models: Model[];
  private readonly flash: THREE.Group;
  private readonly flashLight = new THREE.PointLight('#ffb050', 0, 2, 2);
  private kick = 0;
  private kickV = 0;
  private flashT = 0;
  private bob = 0;
  private swayX = 0;
  private swayY = 0;
  private current = -1;

  constructor() {
    this.scene.add(new THREE.HemisphereLight('#fff0d8', '#5a4a38', 2.2));
    const sun = new THREE.DirectionalLight('#ffe2b0', 1.6);
    sun.position.set(-1, 2, 1);
    this.scene.add(sun, this.flashLight);
    this.models = [rifle(), shotgun(), sniper(), pistol()];
    for (const m of this.models) { m.group.visible = false; this.holder.add(m.group); }
    this.scene.add(this.holder);
    // Clarão: dois planos cruzados
    this.flash = new THREE.Group();
    const pg = new THREE.PlaneGeometry(0.16, 0.16);
    const a = new THREE.Mesh(pg, M.flash);
    const b = new THREE.Mesh(pg, M.flash);
    b.rotation.y = Math.PI / 2;
    const c = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), M.flash);
    this.flash.add(a, b, c);
    this.flash.visible = false;
    this.holder.add(this.flash);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  fire(strength: number): void {
    this.kickV += strength;
    this.flashT = 0.05;
    this.flash.rotation.z = Math.random() * Math.PI;
    const s = 0.8 + Math.random() * 0.6;
    this.flash.scale.setScalar(s);
  }

  /** Esconde a arma (mira da luneta). */
  set visible(v: boolean) {
    this.holder.visible = v;
  }

  update(dt: number, s: ViewState): void {
    if (s.weapon !== this.current) {
      this.models.forEach((m, i) => (m.group.visible = i === s.weapon));
      this.current = s.weapon;
    }
    const m = this.models[s.weapon];
    // Mola do coice
    this.kickV += (-this.kick * 180 - this.kickV * 18) * dt;
    this.kick += this.kickV * dt;
    // Balanço ao andar
    const moving = s.onGround ? s.moving : 0;
    this.bob += dt * (s.sprint ? 13 : 9) * moving;
    const bobAmt = (s.sprint ? 0.028 : 0.012) * moving * (1 - s.ads * 0.85);
    // Inércia ao olhar
    this.swayX += (-s.lookDX * 0.0009 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (s.lookDY * 0.0009 - this.swayY) * Math.min(1, dt * 10);
    const sway = 1 - s.ads * 0.8;

    const hip = m.hip;
    const ads = s.ads;
    const p = this.holder.position;
    p.set(
      hip.x * (1 - ads) + (this.swayX * sway) + Math.sin(this.bob) * bobAmt,
      (hip.y * (1 - ads) + (-m.sight) * ads) + this.swayY * sway - Math.abs(Math.cos(this.bob)) * bobAmt * 0.8 + (s.crouched ? -0.01 : 0),
      (hip.z * (1 - ads) + -0.3 * ads) + this.kick * 0.6,
    );
    const r = this.holder.rotation;
    r.set(this.kick * 2.2 * (1 - ads * 0.6), 0, 0);
    // Sprint: arma de lado
    if (s.sprint) { r.y += 0.7; r.z += 0.4; p.x -= 0.05; p.y -= 0.06; }
    // Recarga: baixa e roda
    if (s.reload >= 0) {
      const k = Math.sin(Math.min(1, s.reload) * Math.PI);
      r.z += k * 0.8;
      r.x -= k * 0.35;
      p.y -= k * 0.12;
    }
    // Troca de arma: baixa e levanta
    if (s.switchT > 0) p.y -= Math.sin((s.switchT / 0.4) * Math.PI) * 0.25 + (s.switchT > 0.2 ? 0.1 : 0);

    // Clarão
    this.flashT -= dt;
    const on = this.flashT > 0;
    this.flash.visible = on;
    this.flash.position.copy(m.muzzle);
    this.flashLight.intensity = on ? 3 : 0;
    this.flashLight.position.copy(m.muzzle).applyEuler(r).add(p);
  }
}
