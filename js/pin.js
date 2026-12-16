// pin.js — small map pin marking the selected (clicked) place on the globe (task 8).
// A sizeAttenuation:false sprite anchored at its tip, constant CSS pixel size, no depth test but hidden when the
// place is behind the globe's horizon (same test as the city labels).
import * as THREE from 'three';

/** @returns {{sprite, set(lat|null, lon?), get(), dispose()}} */
export function createPin({ globe, heightPx = 22, color = '#ff5a3c' }) {
  const dpr = 2, W = 32 * dpr, H = 44 * dpr;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  // teardrop pin, tip at the bottom centre
  g.beginPath();
  g.moveTo(16, 43);
  g.bezierCurveTo(13, 34, 4, 26, 4, 16);
  g.arc(16, 16, 12, Math.PI, 0);
  g.bezierCurveTo(28, 26, 19, 34, 16, 43);
  g.closePath();
  g.fillStyle = color; g.fill();
  g.lineWidth = 2; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.stroke();
  g.beginPath(); g.arc(16, 16, 4.5, 0, 2 * Math.PI); g.fillStyle = '#fff'; g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.name = 'selected-place-pin';
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 10;
  sprite.visible = false;
  const vp = new THREE.Vector4(), wp = new THREE.Vector3(), cp = new THREE.Vector3();
  const aspect = W / H;
  sprite.onBeforeRender = (renderer, scene, camera) => {
    renderer.getCurrentViewport(vp);
    const hPx = vp.w / renderer.getPixelRatio();
    let k = heightPx / (camera.projectionMatrix.elements[5] * hPx / 2);
    sprite.getWorldPosition(wp); camera.getWorldPosition(cp);
    const face = wp.clone().normalize().dot(cp.sub(wp).normalize());
    if (face < 0.02) k = 1e-9;
    sprite.scale.set(k * aspect, k, 1);
    sprite.updateMatrixWorld();
  };
  globe.group.add(sprite);
  let cur = null;
  return {
    sprite,
    set(lat, lon) {
      if (lat === null || lat === undefined) { sprite.visible = false; cur = null; return; }
      cur = { lat, lon };
      sprite.position.copy(globe.latLonToVector3(lat, lon, 1.001));
      sprite.visible = true;
    },
    get() { return cur; },
    dispose() { globe.group.remove(sprite); tex.dispose(); mat.dispose(); },
  };
}
