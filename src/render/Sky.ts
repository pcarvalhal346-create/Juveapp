import * as THREE from 'three';

export const SKY = {
  zenith: new THREE.Color('#3f6fa8'),
  horizon: new THREE.Color('#e8c79a'),
  ground: new THREE.Color('#b89a70'),
  sun: new THREE.Vector3(-0.55, 0.32, -0.77).normalize(),
};

/** Céu de fim de tarde: gradiente, sol com halo e uma névoa quente no horizonte. */
export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: SKY.zenith },
      uHorizon: { value: SKY.horizon },
      uGround: { value: SKY.ground },
      uSun: { value: SKY.sun },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uGround, uSun;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(uHorizon, uZenith, pow(clamp(h * 1.6, 0.0, 1.0), 0.7)) : mix(uHorizon, uGround, clamp(-h * 4.0, 0.0, 1.0));
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.78, 0.5) * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6);
        col = mix(col, vec3(1.0, 0.97, 0.88), smoothstep(0.9985, 0.9993, s));
        // Nuvens altas em faixas (procedurais, fixas)
        float band = sin(d.x * 9.0 + d.z * 4.0) * sin(d.z * 7.0 - d.x * 3.0);
        float cloud = smoothstep(0.45, 0.9, band) * smoothstep(0.05, 0.35, h) * (1.0 - smoothstep(0.5, 0.9, h));
        col = mix(col, vec3(1.0, 0.93, 0.85), cloud * 0.35);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
