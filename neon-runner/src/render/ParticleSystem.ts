import * as THREE from 'three';

export interface BurstOptions {
  count: number;
  color: THREE.Color;
  speed: number;
  life: number;
  size: number;
  gravity?: number;
  /** Direção preferida (radianos) e abertura. Sem isto, explode em todas as direções. */
  angle?: number;
  spread?: number;
  /** Velocidade herdada no eixo X (ex.: velocidade do jogador). */
  inheritX?: number;
  drag?: number;
  zSpread?: number;
}

/**
 * Sistema de partículas num único THREE.Points (1 draw call) com buffers pré-alocados.
 * As partículas vivas ficam compactadas no início dos buffers (remoção por troca com a última),
 * e só esse intervalo é desenhado e enviado à GPU.
 */
export class ParticleSystem {
  readonly points: THREE.Points;
  private readonly cap: number;
  private alive = 0;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly baseSize: Float32Array;
  private readonly grav: Float32Array;
  private readonly drag: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.ShaderMaterial;
  /** Multiplicador global (qualidade baixa emite menos). */
  density = 1;

  constructor(capacity = 1200) {
    this.cap = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.baseSize = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);

    this.geo = new THREE.BufferGeometry();
    const attr = (arr: Float32Array, n: number) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', attr(this.pos, 3));
    this.geo.setAttribute('color', attr(this.col, 3));
    this.geo.setAttribute('size', attr(this.size, 1));
    this.geo.setAttribute('alpha', attr(this.alpha, 1));
    this.geo.setDrawRange(0, 0);

    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 40 } },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        attribute vec3 color;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          float a = smoothstep(0.5, 0.0, r);
          a = a * a;
          gl_FragColor = vec4(vColor * (1.0 + a), a * vAlpha);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Pixels por metro (depende da câmara ortográfica e da resolução). */
  setScale(pxPerMeter: number): void {
    this.mat.uniforms.uScale.value = pxPerMeter;
  }

  burst(x: number, y: number, z: number, o: BurstOptions): void {
    const n = Math.max(1, Math.round(o.count * this.density));
    for (let k = 0; k < n; k++) {
      if (this.alive >= this.cap) return;
      const i = this.alive++;
      const a = o.angle !== undefined ? o.angle + (Math.random() - 0.5) * (o.spread ?? Math.PI) : Math.random() * Math.PI * 2;
      const sp = o.speed * (0.35 + Math.random() * 0.65);
      const zs = o.zSpread ?? 1;
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3 * zs;
      this.vel[i * 3] = Math.cos(a) * sp + (o.inheritX ?? 0);
      this.vel[i * 3 + 1] = Math.sin(a) * sp;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * sp * 0.6 * zs;
      this.col[i * 3] = o.color.r;
      this.col[i * 3 + 1] = o.color.g;
      this.col[i * 3 + 2] = o.color.b;
      const life = o.life * (0.6 + Math.random() * 0.4);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.baseSize[i] = o.size * (0.6 + Math.random() * 0.6);
      this.grav[i] = o.gravity ?? 0;
      this.drag[i] = o.drag ?? 1.5;
    }
  }

  clear(): void {
    this.alive = 0;
    this.geo.setDrawRange(0, 0);
  }

  update(dt: number): void {
    let i = 0;
    while (i < this.alive) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.swapRemove(i);
        continue;
      }
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt;
      this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = t;
      this.size[i] = this.baseSize[i] * (0.4 + 0.6 * t);
      i++;
    }
    this.geo.setDrawRange(0, this.alive);
    const n = this.alive;
    for (const name of ['position', 'color', 'size', 'alpha']) {
      const a = this.geo.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      if (n > 0) a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  private swapRemove(i: number): void {
    const last = --this.alive;
    if (i === last) return;
    for (let c = 0; c < 3; c++) {
      this.pos[i * 3 + c] = this.pos[last * 3 + c];
      this.vel[i * 3 + c] = this.vel[last * 3 + c];
      this.col[i * 3 + c] = this.col[last * 3 + c];
    }
    this.life[i] = this.life[last];
    this.maxLife[i] = this.maxLife[last];
    this.baseSize[i] = this.baseSize[last];
    this.grav[i] = this.grav[last];
    this.drag[i] = this.drag[last];
    this.size[i] = this.size[last];
    this.alpha[i] = this.alpha[last];
  }

  get count(): number {
    return this.alive;
  }
}
