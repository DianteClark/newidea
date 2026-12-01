// Glowing rings + light beams + floating labels for places and job targets.
import * as THREE from '../lib/three.bundle.js';
import { scene } from './gfx.js';

const cache = new Map();   // id -> marker
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0);

function labelTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(15,20,30,0.82)';
  g.beginPath(); g.roundRect(8, 16, 240, 96, 30); g.fill();
  g.strokeStyle = `#${color.toString(16).padStart(6, '0')}`; g.lineWidth = 8; g.stroke();
  g.fillStyle = '#fff';
  g.font = '900 60px -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function make(id, { color, label, radius }) {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.86, radius, 40).rotateX(-Math.PI / 2), ringMat);
  ring.position.y = 0.07;
  const beamMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.scale.set(radius * 0.9, 7, radius * 0.9);
  group.add(ring, beam);
  if (label) {
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(label, color), depthTest: false, transparent: true }));
    spr.scale.set(3.2, 1.6, 1);
    spr.position.y = 5.2;
    spr.renderOrder = 10;
    group.add(spr);
    group.userData.sprite = spr;
  }
  group.userData = { ...group.userData, ring, beam, radius };
  scene.add(group);
  return group;
}

// list: [{ id, x, z, color, label, radius, faint }]
export function showMarkers(list, t) {
  const want = new Set(list.map((m) => m.id));
  for (const [id, g] of cache) if (!want.has(id)) g.visible = false;
  for (const m of list) {
    let g = cache.get(m.id);
    if (!g || g.userData.radius !== m.radius) {
      if (g) scene.remove(g);
      g = make(m.id, m);
      cache.set(m.id, g);
    }
    g.visible = true;
    g.position.set(m.x, 0, m.z);
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    g.userData.beam.material.opacity = (m.faint ? 0.08 : 0.16) + pulse * (m.faint ? 0.04 : 0.12);
    g.userData.ring.material.opacity = m.faint ? 0.35 : 0.85;
    g.userData.ring.scale.setScalar(1 + pulse * 0.05);
    if (g.userData.sprite) g.userData.sprite.position.y = 5.2 + Math.sin(t * 2) * 0.25;
  }
}
