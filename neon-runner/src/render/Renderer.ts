import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CameraController } from './CameraController';
import { CityBackground } from './CityBackground';
import { BiomeManager } from './Biomes';
import { PALETTE, fogUniforms, timeUniform } from './materials';
import { ParticleSystem } from './ParticleSystem';
import { PlayerView } from './PlayerView';
import type { QualityProfile } from './QualityManager';
import { WorldView } from './WorldView';

/** Chuva: posições calculadas no vertex shader a partir do tempo (zero trabalho no CPU). */
function createRain(count: number): THREE.LineSegments {
  const pos = new Float32Array(count * 6);
  const seed = new Float32Array(count * 2 * 3);
  for (let i = 0; i < count; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random() * 30 - 22;
    const speed = 0.7 + Math.random() * 0.6;
    for (let k = 0; k < 2; k++) {
      const o = (i * 2 + k) * 3;
      pos[o] = 0; pos[o + 1] = k; pos[o + 2] = z;
      seed[o] = x; seed[o + 1] = y; seed[o + 2] = speed;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: timeUniform, uCam: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(60, 30) }, uSlope: { value: new THREE.Vector2() } },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float uTime; uniform vec2 uCam; uniform vec2 uSize; uniform vec2 uSlope;
      varying float vA;
      void main() {
        float y = fract(seed.y - uTime * seed.z * 1.4) * uSize.y;
        float x = fract(seed.x + uTime * 0.02) * uSize.x;
        vec2 c = uCam + uSlope * position.z;
        vec3 p = vec3(c.x - uSize.x * 0.5 + x - position.y * 0.25, c.y - uSize.y * 0.5 + y + position.y * 0.9, position.z);
        vA = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        gl_FragColor = vec4(0.3, 0.5, 1.0, 0.22 * vA);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const lines = new THREE.LineSegments(g, m);
  lines.frustumCulled = false;
  lines.renderOrder = 6;
  return lines;
}

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cameraCtl = new CameraController();
  readonly city = new CityBackground();
  readonly world = new WorldView();
  readonly player = new PlayerView();
  /** Fantasma da melhor corrida (desafio diário / revanche). */
  readonly ghost = new PlayerView({ ghost: true });
  readonly biomes: BiomeManager;
  readonly particles = new ParticleSystem(1400);
  private readonly rain = createRain(420);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private profile: QualityProfile;
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, profile: QualityProfile) {
    this.profile = profile;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.setClearColor(PALETTE.sky0, 1);

    const amb = new THREE.HemisphereLight('#7f6bff', '#1a0630', 1.6);
    const key = new THREE.DirectionalLight('#ff6be0', 1.4);
    this.biomes = new BiomeManager({
      sky0: PALETTE.sky0, sky1: PALETTE.sky1, sky2: PALETTE.sky2,
      fog: fogUniforms.uFogColor.value,
      light: key.color,
      setEdges: (a, b) => this.world.setEdgeColors(a, b),
      setClear: (c) => this.gl.setClearColor(c, 1),
    });
    key.position.set(-6, 10, 8);
    const rim = new THREE.DirectionalLight('#28e8ff', 1.2);
    rim.position.set(8, 3, 6);
    this.scene.add(amb, key, rim);

    this.scene.add(this.city.group, this.world.group, this.player.root, this.player.shadowMesh, this.ghost.root, this.particles.points, this.rain);

    const cam = this.cameraCtl.camera;
    this.composer = new EffectComposer(this.gl);
    this.composer.addPass(new RenderPass(this.scene, cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.1, 1.05);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.ghost.root.visible = false;
    this.applyProfile(profile);
  }

  applyProfile(p: QualityProfile): void {
    this.profile = p;
    this.rain.visible = p.rain && !this.highContrast;
    this.city.setDetail(p.details);
    this.particles.density = p.particleDensity;
    this.resize(this.width, this.height, true);
  }

  resize(w: number, h: number, force = false): void {
    if (!force && w === this.width && h === this.height) return;
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    const pr = Math.min(window.devicePixelRatio || 1, this.profile.maxPixelRatio);
    this.gl.setPixelRatio(pr);
    this.gl.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.width, this.height);
    if (this.profile.bloom) {
      const r = this.profile.bloomResolution;
      this.bloom.resolution.set(this.width * pr * r, this.height * pr * r);
      this.bloom.setSize(Math.round(this.width * pr * r), Math.round(this.height * pr * r));
    }
    this.cameraCtl.setAspect(this.width / this.height);
  }

  /** Atualiza a parte "ambiente" (céu, cidade, chuva, partículas). */
  updateEnvironment(dt: number, time: number): void {
    timeUniform.value = time;
    const c = this.cameraCtl;
    this.city.update(dt, c);
    const ru = (this.rain.material as THREE.ShaderMaterial).uniforms;
    ru.uCam.value.set(c.centerX, c.centerY);
    ru.uSlope.value.set(c.axisSlopeX, c.axisSlopeY);
    ru.uSize.value.set(c.visibleWidth + 20, c.visibleHeight + 12);
    this.particles.setScale((this.height * this.gl.getPixelRatio()) / c.visibleHeight);
    this.particles.update(dt);
  }

  /** Alto contraste: sem chuva nem bloom, para destacar perigos e plataformas. */
  setHighContrast(on: boolean): void {
    this.highContrast = on;
    this.rain.visible = this.profile.rain && !on;
  }
  private highContrast = false;

  render(): void {
    if (this.profile.bloom) this.composer.render();
    else this.gl.render(this.scene, this.cameraCtl.camera);
  }

  get pixelSize(): { w: number; h: number } {
    return { w: this.width, h: this.height };
  }
}
