import * as THREE from 'three';
import type { World } from '../world/World';
import { heightMap, meshChunk, updateHeight } from '../world/Mesher';

/** Uma malha por chunk; só refaz os chunks marcados (até N por frame para não engasgar). */
export class WorldMesh {
  readonly group = new THREE.Group();
  private meshes = new Map<number, THREE.Mesh>();
  private heights: Int16Array;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(private world: World, atlas: THREE.Texture) {
    this.material = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, fog: true });
    this.heights = heightMap(world);
  }

  setWorld(world: World): void {
    for (const m of this.meshes.values()) { m.geometry.dispose(); this.group.remove(m); }
    this.meshes.clear();
    this.world = world;
    this.heights = heightMap(world);
    world.markAllDirty();
  }

  /** Um bloco mudou: atualiza a altura da coluna (luz do céu) e marca os vizinhos. */
  blockChanged(x: number, z: number): void {
    const w = this.world;
    updateHeight(w, this.heights, x, z);
    // A luz do céu de faces vizinhas pode mudar: marca também os chunks à volta
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.inside(x + dx, 0, z + dz)) w.markDirty(x + dx, z + dz);
  }

  update(maxPerFrame = 64): number {
    const w = this.world;
    let n = 0;
    for (const key of w.dirty) {
      if (n >= maxPerFrame) break;
      w.dirty.delete(key);
      const cx = key % w.ncx, cz = Math.floor(key / w.ncx);
      const data = meshChunk(w, cx, cz, this.heights);
      let mesh = this.meshes.get(key);
      if (!data.faces) {
        if (mesh) { mesh.geometry.dispose(); this.group.remove(mesh); this.meshes.delete(key); }
        n++;
        continue;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
      geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
      geo.computeBoundingSphere();
      if (mesh) { mesh.geometry.dispose(); mesh.geometry = geo; }
      else {
        mesh = new THREE.Mesh(geo, this.material);
        mesh.matrixAutoUpdate = false;
        this.meshes.set(key, mesh);
        this.group.add(mesh);
      }
      n++;
    }
    return n;
  }

  get triangles(): number {
    let t = 0;
    for (const m of this.meshes.values()) t += (m.geometry.index?.count ?? 0) / 3;
    return t;
  }
}
