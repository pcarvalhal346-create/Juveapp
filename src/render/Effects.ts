import * as THREE from 'three';

const MAX_P = 1600;
const MAX_TRACERS = 48;

export interface BurstOpts {
  count: number;
  color: THREE.Color;
  speed: number;
  life: number;
  size: number;
  gravity?: number;
  /** Direção preferida (normal da face, por exemplo). */
  dir?: { x: number; y: number; z: number };
  spread?: number;
  drag?: number;
  /** Partículas que crescem e desvanecem devagar (fumo). */
  smoke?: boolean;
}

/**
 * Efeitos do mundo: partículas num só THREE.Points (estilhaços dos blocos, faíscas, fumo,
 * explosões), traçantes das balas e clarões. Pools fixas: nada é alocado durante o jogo.
 */
export class Effects {
  readonly group = new THREE.Group();
  private readonly pos = new Float32Array(MAX_P * 3);
  private readonly vel = new Float32Array(MAX_P * 3);
  private readonly col = new Float32Array(MAX_P * 3);
  private readonly size = new Float32Array(MAX_P);
  private readonly alpha = new Float32Array(MAX_P);
  private readonly life = new Float32Array(MAX_P);
  private readonly maxLife = new Float32Array(MAX_P);
  private readonly grav = new Float32Array(MAX_P);
  private readonly drag = new Float32Array(MAX_P);
  private readonly grow = new Float32Array(MAX_P);
  private readonly baseSize = new Float32Array(MAX_P);
  private next = 0;
  private readonly points: THREE.Points;
  private readonly pgeo = new THREE.BufferGeometry();
  private readonly tracerPos = new Float32Array(MAX_TRACERS * 6);
  private readonly tracerCol = new Float32Array(MAX_TRACERS * 6);
  private readonly tracerLife = new Float32Array(MAX_TRACERS);
  private readonly tracerColor: THREE.Color[] = [];
  private tnext = 0;
  private readonly tgeo = new THREE.BufferGeometry();
  private readonly flashes: { sprite: THREE.Sprite; t: number; max: number }[] = [];
  density = 1;

  constructor() {
    this.pgeo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.pgeo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.pgeo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.pgeo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 400 } },
      vertexShader: /* glsl */ `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying vec3 vColor; varying float vAlpha; varying float vSoft;
        uniform float uScale;
        void main() {
          vColor = color; vAlpha = alpha; vSoft = size < 0.0 ? 1.0 : 0.0;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = alpha > 0.0 ? min(abs(size) * uScale / -mv.z, 900.0) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor; varying float vAlpha; varying float vSoft;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          if (vSoft > 0.5) {
            float r = length(d);
            if (r > 0.5) discard;
            gl_FragColor = vec4(vColor, vAlpha * (1.0 - smoothstep(0.1, 0.5, r)));
            #include <colorspace_fragment>
            return;
          }
          // Quadrados (estilo de blocos) com borda suave
          float m = max(abs(d.x), abs(d.y));
          if (m > 0.5) discard;
          gl_FragColor = vec4(vColor, vAlpha * (1.0 - smoothstep(0.38, 0.5, m) * 0.6));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.pgeo, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    this.tgeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.tgeo.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    const lines = new THREE.LineSegments(this.tgeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    lines.frustumCulled = false;
    this.group.add(lines);
    for (let i = 0; i < MAX_TRACERS; i++) this.tracerColor.push(new THREE.Color());

    // Clarões (explosões, disparos dos inimigos)
    const tex = radialTexture();
    for (let i = 0; i < 12; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#ffc070', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      sprite.visible = false;
      this.group.add(sprite);
      this.flashes.push({ sprite, t: 0, max: 1 });
    }
  }

  setScale(pxPerUnitAtOneMeter: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = pxPerUnitAtOneMeter;
  }

  burst(x: number, y: number, z: number, o: BurstOpts): void {
    const n = Math.max(1, Math.round(o.count * this.density));
    const spread = o.spread ?? 1;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX_P;
      let dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      if (o.dir) { dx = o.dir.x + dx * spread; dy = o.dir.y + dy * spread; dz = o.dir.z + dz * spread; }
      const l = Math.hypot(dx, dy, dz) || 1;
      const sp = o.speed * (0.4 + Math.random() * 0.6);
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = (dx / l) * sp; this.vel[i * 3 + 1] = (dy / l) * sp; this.vel[i * 3 + 2] = (dz / l) * sp;
      const v = 0.85 + Math.random() * 0.3;
      this.col[i * 3] = o.color.r * v; this.col[i * 3 + 1] = o.color.g * v; this.col[i * 3 + 2] = o.color.b * v;
      this.baseSize[i] = o.size * (0.6 + Math.random() * 0.8);
      this.size[i] = this.baseSize[i];
      this.life[i] = this.maxLife[i] = o.life * (0.6 + Math.random() * 0.6);
      this.grav[i] = o.gravity ?? 9;
      this.drag[i] = o.drag ?? 1;
      this.grow[i] = o.smoke ? 1 : 0;
      this.alpha[i] = 1;
    }
  }

  tracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.Color, life = 0.06): void {
    const i = this.tnext;
    this.tnext = (this.tnext + 1) % MAX_TRACERS;
    this.tracerPos.set([ax, ay, az, bx, by, bz], i * 6);
    this.tracerLife[i] = life;
    this.tracerColor[i].copy(color);
  }

  flash(x: number, y: number, z: number, size: number, life: number, color = '#ffc070'): void {
    const f = this.flashes.find((q) => q.t <= 0) ?? this.flashes[0];
    f.sprite.position.set(x, y, z);
    f.sprite.scale.setScalar(size);
    (f.sprite.material as THREE.SpriteMaterial).color.set(color);
    f.t = f.max = life;
    f.sprite.visible = true;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_P; i++) {
      if (this.alpha[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 2] *= d;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      if (this.grow[i]) {
        // tamanho negativo = fumo (redondo e suave no shader)
        this.size[i] = -this.baseSize[i] * (1 + (1 - t) * 2.5);
        this.alpha[i] = t * 0.55;
      } else this.alpha[i] = Math.min(1, t * 2.5);
    }
    this.pgeo.attributes.position.needsUpdate = true;
    this.pgeo.attributes.color.needsUpdate = true;
    this.pgeo.attributes.size.needsUpdate = true;
    this.pgeo.attributes.alpha.needsUpdate = true;

    for (let i = 0; i < MAX_TRACERS; i++) {
      const l = this.tracerLife[i];
      if (l > 0) this.tracerLife[i] = l - dt;
      const k = Math.max(0, l) / 0.06;
      const c = this.tracerColor[i];
      this.tracerCol.set([c.r * k * 0.3, c.g * k * 0.3, c.b * k * 0.3, c.r * k, c.g * k, c.b * k], i * 6);
    }
    this.tgeo.attributes.position.needsUpdate = true;
    this.tgeo.attributes.color.needsUpdate = true;

    for (const f of this.flashes) {
      if (f.t <= 0) continue;
      f.t -= dt;
      const k = Math.max(0, f.t / f.max);
      (f.sprite.material as THREE.SpriteMaterial).opacity = k;
      if (f.t <= 0) f.sprite.visible = false;
    }
  }

  clear(): void {
    this.alpha.fill(0);
    this.tracerLife.fill(0);
    for (const f of this.flashes) { f.t = 0; f.sprite.visible = false; }
  }
}

function radialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,220,160,0.8)');
  grad.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
