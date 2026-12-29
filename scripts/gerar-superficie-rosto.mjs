// Gera server/dados/superficie-rosto.json: pontos da superfície da cabeça do modelo dos Injetáveis (public/anatomia/corpo.glb).
// Serve para encaixar nela o que foi marcado no planejamento 3D. Só rode de novo se o corpo.glb mudar.
// Modelo: Écorché, CC BY-SA 4.0 (veja public/anatomia); o arquivo gerado segue a mesma licença.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

globalThis.self = globalThis;
const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const b = fs.readFileSync(path.join(raiz, "public/anatomia/corpo.glb"));
await MeshoptDecoder.ready;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const { scene } = await new Promise((ok, erro) => loader.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), "", ok, erro));
// O mesmo enquadramento de src/components/Mapa3D.tsx: as coordenadas dos pontos dependem dele.
const caixa = new THREE.Box3().setFromObject(scene);
scene.scale.multiplyScalar(1.8 / (caixa.max.y - caixa.min.y));
scene.updateMatrixWorld(true);
caixa.setFromObject(scene);
scene.position.sub(caixa.getCenter(new THREE.Vector3()));
scene.updateMatrixWorld(true);

const FORA = /clavicle|rib|costal|scapula|deltoid|trapezius|pectoral|manubrium|sternum|supraspinatus|vertebra|rhomboid/i;
const mais = new Map(); // o ponto mais de fora em cada casela
const v = new THREE.Vector3();
scene.traverse((m) => {
  if (!m.isMesh) return;
  const no = m.userData?.name ? m : m.parent?.userData?.name ? m.parent : m;
  const nome = no.userData?.name || no.name;
  if (FORA.test(nome)) return;
  const pos = m.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    if (v.y < 0.575) continue;
    const cy = Math.min(v.y, 0.82);
    const [dx, dy, dz] = [v.x, v.y - cy, v.z + 0.02];
    const r = Math.hypot(dx, dy, dz);
    if (r > 0.16) continue;
    const giro = Math.round((Math.atan2(dx, dz) / Math.PI) * 40);
    const k = `${giro}|${v.y < 0.82 ? Math.round(v.y / 0.004) : `t${Math.round((Math.asin(dy / r) / Math.PI) * 60)}`}`;
    if (!mais.has(k) || mais.get(k).r < r) mais.set(k, { r, p: [v.x, v.y, v.z], nome });
  }
});
const pontos = [...mais.values()];
if (process.argv.includes("--nomes")) console.log(JSON.stringify(pontos.map((x) => [...x.p, x.nome])));
else {
  fs.mkdirSync(path.join(raiz, "server/dados"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "server/dados/superficie-rosto.json"), `${JSON.stringify(pontos.flatMap((x) => x.p.map((n) => Math.round(n * 1e4) / 1e4)))}\n`);
  console.log(`${pontos.length} pontos`);
}
