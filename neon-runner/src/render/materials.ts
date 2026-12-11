import * as THREE from 'three';

export const PALETTE = {
  sky0: new THREE.Color('#04010d'),
  sky1: new THREE.Color('#1b0838'),
  sky2: new THREE.Color('#5a1468'),
  fog: new THREE.Color('#2b1050'),
  cyan: new THREE.Color('#19f0ff'),
  magenta: new THREE.Color('#ff2bd6'),
  purple: new THREE.Color('#8a3bff'),
  amber: new THREE.Color('#ffb347'),
  red: new THREE.Color('#ff2346'),
  gold: new THREE.Color('#ffd84a'),
  lime: new THREE.Color('#9dff3a'),
  building: new THREE.Color('#151428'),
};

/** Uniforms de nevoeiro partilhados por todos os shaders próprios. */
export const fogUniforms = {
  uFogColor: { value: PALETTE.fog.clone() },
  uFogNear: { value: 60 },
  uFogFar: { value: 300 },
};

export const timeUniform = { value: 0 };

export interface BuildingMaterialOptions {
  base: THREE.Color;
  windowDensity: number;
  windowBrightness: number;
  roof: number;
  /** Tamanho da célula de janela (x, y) em metros. */
  cell?: [number, number];
}

/**
 * Material de prédio com janelas procedurais calculadas no shader a partir da posição no mundo:
 * sem texturas, sem distorção ao esticar as instâncias, e com cor por instância (instanceColor).
 */
export function createBuildingMaterial(o: BuildingMaterialOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...fogUniforms,
      uTime: timeUniform,
      uBase: { value: o.base.clone() },
      uDensity: { value: o.windowDensity },
      uBright: { value: o.windowBrightness },
      uRoof: { value: o.roof },
      uCell: { value: new THREE.Vector2(...(o.cell ?? [1.1, 1.4])) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec3 vTint;
      varying float vDepth;
      varying float vSeed;
      void main() {
        mat4 m = modelMatrix;
        vec4 lp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          lp = instanceMatrix * lp;
          m = m * instanceMatrix;
          vSeed = instanceMatrix[3][0] * 0.137 + instanceMatrix[3][2] * 0.71;
        #else
          vSeed = 0.0;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #else
          vTint = vec3(0.1, 0.9, 1.0);
        #endif
        vec4 wp = m * vec4(position, 1.0);
        // Coordenadas no espaço da camada: janelas com o mesmo tamanho relativo em qualquer escala
        vWorld = lp.xyz;
        vN = normalize(mat3(m) * normal);
        vec4 mv = viewMatrix * wp;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uDensity;
      uniform float uBright;
      uniform float uRoof;
      uniform float uTime;
      uniform vec2 uCell;
      varying vec3 vWorld;
      varying vec3 vN;
      varying vec3 vTint;
      varying float vDepth;
      varying float vSeed;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 n = normalize(vN);
        float light = 0.45 + 0.55 * max(dot(n, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);
        vec3 col = uBase * light;
        if (n.y > 0.5) {
          // Telhado: grelha subtil néon (superfície onde se corre)
          vec2 g = abs(fract(vWorld.xz * 0.5) - 0.5);
          float line = smoothstep(0.47, 0.5, max(g.x, g.y));
          col = mix(uBase * 1.6, vTint * 0.9, line * uRoof) + vTint * 0.06 * uRoof;
        } else if (n.y > -0.5) {
          vec2 uv = abs(n.z) > 0.5 ? vWorld.xy : vWorld.zy;
          vec2 c = uv / uCell;
          vec2 id = floor(c);
          vec2 f = fract(c);
          float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.28, f.y) * step(f.y, 0.78);
          float h = hash(id + vSeed);
          float lit = step(1.0 - uDensity, h);
          // Algumas janelas cintilam
          float flick = 0.75 + 0.25 * step(0.5, fract(sin(h * 91.0 + floor(uTime * 2.0 + h * 7.0)) * 13.0));
          vec3 wc = mix(vec3(1.0, 0.72, 0.42), vTint, step(0.55, hash(id * 1.37 + vSeed)));
          col += win * lit * wc * uBright * flick;
        } else {
          col *= 0.3;
        }
        float fog = smoothstep(uFogNear, uFogFar, vDepth);
        // Escurece e tinge a base dos prédios (abismo entre telhados)
        float depthDown = smoothstep(-2.0, -22.0, vWorld.y) * step(0.5, uRoof);
        col = mix(col, uFogColor * 0.6, depthDown * 0.85);
        gl_FragColor = vec4(mix(col, uFogColor, fog), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Céu: gradiente, estrelas, lua listrada e neblina no horizonte. */
export function createSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTime: timeUniform,
      uC0: { value: PALETTE.sky0 },
      uC1: { value: PALETTE.sky1 },
      uC2: { value: PALETTE.sky2 },
      uScroll: { value: 0 },
      uSize: { value: new THREE.Vector2(60, 25) },
      uMoonR: { value: 2.2 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2;
      uniform float uTime; uniform float uScroll; uniform vec2 uSize; uniform float uMoonR;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        float y = vUv.y;
        vec3 col = mix(uC2, uC1, smoothstep(0.0, 0.45, y));
        col = mix(col, uC0, smoothstep(0.45, 1.0, y));
        // Estrelas
        vec2 sp = vec2(vUv.x * 520.0 + uScroll * 2.0, vUv.y * 230.0);
        vec2 id = floor(sp);
        float s = step(0.988, hash(id)) * smoothstep(0.4, 0.8, y);
        float tw = 0.6 + 0.4 * sin(uTime * 2.0 + hash(id) * 40.0);
        col += vec3(0.8, 0.85, 1.0) * s * tw * (1.0 - length(fract(sp) - 0.5) * 2.2);
        // Lua com listras horizontais
        vec2 mc = vec2(0.64, 0.56);
        vec2 d = (vUv - mc) * uSize;          // em metros
        float r = length(d) / uMoonR;         // 1 = borda da lua
        float disc = smoothstep(1.0, 0.96, r);
        float ly = (d.y / uMoonR + 1.0) * 0.5;
        float stripes = step(0.0, sin(ly * 40.0) + ly * 2.4 - 0.6);
        vec3 moon = mix(vec3(1.0, 0.2, 0.7), vec3(1.0, 0.86, 0.35), smoothstep(0.0, 1.0, ly));
        col = mix(col, moon * 1.05, disc * stripes);
        col += moon * 0.22 * smoothstep(3.5, 0.0, r);
        // Neblina do horizonte
        col += vec3(1.0, 0.2, 0.7) * 0.18 * smoothstep(0.35, 0.0, y);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Material néon (cor > 1 para alimentar o bloom). */
export function neon(color: THREE.Color, intensity = 2, opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(intensity), toneMapped: false, fog: false, ...opts });
}

/** Textura procedural de riscas de aviso (para barreiras). */
export function stripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#120a1c';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffb000';
  for (let i = -64; i < 128; i += 22) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 11, 0);
    g.lineTo(i + 11 - 64, 64);
    g.lineTo(i - 64, 64);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Sombra circular suave (blob shadow) desenhada num canvas. */
export function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
