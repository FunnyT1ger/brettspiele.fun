// Bausteine für Level: Quader/Zylinder = Mesh + Kollisionskörper in einem Rutsch.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';
import { Body } from '../core/physics.js?v=202611302354';
import { toon } from '../core/engine.js?v=202611302354';

const _e = new THREE.Euler();

export class LevelBuilder {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    this.group = new THREE.Group(); scene.add(this.group);
    this.movers = [];          // fn(t, dt) je Bild
    this.checkpoints = [];     // {min,max (Box3), spawn, yaw, index}
    this.finish = null;        // Box3
  }
  // size = volle Maße; rot = [x,y,z] in Radiant
  box(pos, size, color, opts = {}) {
    const mesh = opts.noMesh ? null : new THREE.Mesh(opts.geometry || new THREE.BoxGeometry(size[0], size[1], size[2]), opts.material || toon(color));
    if (mesh) { mesh.castShadow = opts.shadow !== false; mesh.receiveShadow = true; this.group.add(mesh); }
    const quat = new THREE.Quaternion().setFromEuler(_e.set(...(opts.rot || [0, 0, 0])));
    const b = new Body({ shape: 'box', half: new THREE.Vector3(size[0] / 2, size[1] / 2, size[2] / 2), pos: new THREE.Vector3(...pos), quat, mesh, ...opts });
    if (opts.solid !== false) this.world.add(b);
    return b;
  }
  cyl(pos, radius, height, color, opts = {}) {
    const mesh = opts.noMesh ? null : new THREE.Mesh(opts.geometry || new THREE.CylinderGeometry(radius, radius, height, opts.segments || 32), opts.material || toon(color));
    if (mesh) { mesh.castShadow = opts.shadow !== false; mesh.receiveShadow = true; this.group.add(mesh); }
    const quat = new THREE.Quaternion().setFromEuler(_e.set(...(opts.rot || [0, 0, 0])));
    const b = new Body({ shape: 'cyl', radius, halfH: height / 2, pos: new THREE.Vector3(...pos), quat, mesh, ...opts });
    if (opts.solid !== false) this.world.add(b);
    return b;
  }
  ballBody(pos, radius, color, opts = {}) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 12), opts.material || toon(color));
    mesh.castShadow = true; this.group.add(mesh);
    const b = new Body({ shape: 'ball', radius, pos: new THREE.Vector3(...pos), mesh, ...opts });
    this.world.add(b);
    return b;
  }
  deco(obj) { this.group.add(obj); return obj; }
  move(fn) { this.movers.push(fn); }
  checkpoint(center, size, spawn, yaw = 0) {
    const c = new THREE.Vector3(...center), h = new THREE.Vector3(...size).multiplyScalar(0.5);
    const cp = { box: new THREE.Box3(c.clone().sub(h), c.clone().add(h)), spawn: new THREE.Vector3(...spawn), yaw, index: this.checkpoints.length };
    this.checkpoints.push(cp);
    return cp;
  }
  // Flagge für Checkpoints/Start
  flag(pos, color) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 8), toon('#ffffff'));
    pole.position.y = 1.2;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.04), toon(color));
    cloth.position.set(0.47, 2.05, 0);
    g.add(pole, cloth); g.position.set(...pos);
    this.group.add(g);
    this.move(t => { cloth.rotation.y = Math.sin(t * 3 + pos[0]) * 0.25; });
    return g;
  }
  update(t, dt) {
    for (const f of this.movers) f(t, dt);
    for (const b of this.world.bodies) b.sync();
  }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
    this.world.clear();
  }
}
