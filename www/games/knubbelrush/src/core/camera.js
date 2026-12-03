// Third-Person-Kamera: Maus/Wischen dreht um die Figur, folgt weich nach.
import * as THREE from '../../../../assets/vendor/three/three.module.min-0.164.1.js';

export function createCameraRig(camera) {
  const rig = {
    yaw: 0, pitch: 0.38, dist: 8.5,
    focus: new THREE.Vector3(),
    target: null,
    shake: 0,
    snap: true,
    look(dx, dy) {
      rig.yaw -= dx;
      rig.pitch = THREE.MathUtils.clamp(rig.pitch + dy, -0.25, 1.2);
    },
    // Vorwärts-Richtung der Kamera auf dem Boden (für die Steuerung)
    forward(out) { return out.set(-Math.sin(rig.yaw), 0, -Math.cos(rig.yaw)); },
    update(dt) {
      if (!rig.target) return;
      const t = rig.target;
      const k = rig.snap ? 1 : 1 - Math.exp(-dt * 10);
      rig.focus.x += (t.x - rig.focus.x) * k;
      rig.focus.z += (t.z - rig.focus.z) * k;
      rig.focus.y += (t.y + 1.1 - rig.focus.y) * (rig.snap ? 1 : 1 - Math.exp(-dt * 6));
      rig.snap = false;
      // Hochkant: weiter weg und etwas höher, damit man nach vorne sieht
      const portrait = camera.aspect < 0.9;
      const dist = rig.dist * (portrait ? 1.35 : 1);
      const cp = Math.cos(rig.pitch);
      camera.position.set(
        rig.focus.x + Math.sin(rig.yaw) * cp * dist,
        rig.focus.y + Math.sin(rig.pitch) * dist + 0.6,
        rig.focus.z + Math.cos(rig.yaw) * cp * dist);
      if (rig.shake > 0) {
        rig.shake = Math.max(0, rig.shake - dt * 2.5);
        const s = rig.shake * 0.25;
        camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s;
      }
      camera.lookAt(rig.focus);
    }
  };
  return rig;
}
