/**
 * Faz /public/anatomia/corpo-pele-v1.bin: o corpo do mapa de injetáveis com pele lisa, no estilo da cabeça do planejamento 3D.
 * Uso: node scripts/fazer-corpo-pele.mjs
 *
 * Enche de "massa" o corpo de músculos (corpo.glb), alisa por cima e põe a cabeça do planejamento no lugar da dele. A escala e
 * o lugar são os mesmos de antes: os pontos dos mapas corporais já salvos continuam onde estavam.
 * Cada vértice guarda a peça anatômica mais próxima, para dar nome à região clicada.
 *
 * Arquivo: "CPL1", vértices, triângulos, tamanho dos nomes; posições (int16, 1/30000 m), peças (uint16), índices (uint32), nomes (JSON).
 */
import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { MeshoptSimplifier } from "meshoptimizer";

const aqui = (p) => new URL(`../public/${p}`, import.meta.url);
const abrir = async (p) => {
  const b = fs.readFileSync(aqui(p));
  const l = new GLTFLoader();
  l.setMeshoptDecoder(MeshoptDecoder);
  return (await l.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), "")).scene;
};

const V = 0.002; // lado do voxel, em metros
const [X0, Y0, Z0] = [-0.38, -0.93, -0.18];
const [NX, NY, NZ] = [380, 940, 180];
const N = NX * NY * NZ;
const id = (i, j, k) => i + NX * (j + NY * k);

/* ---------- As duas malhas, no mesmo lugar ---------- */
const corpo = await abrir("anatomia/corpo.glb");
const box = new THREE.Box3().setFromObject(corpo);
corpo.scale.multiplyScalar(1.8 / (box.max.y - box.min.y));
corpo.updateMatrixWorld(true);
box.setFromObject(corpo);
corpo.position.sub(box.getCenter(new THREE.Vector3()));
corpo.updateMatrixWorld(true);
const cabeca = await abrir("figuras3d/cabeza-v1.bin");
cabeca.scale.set(0.187, 0.18, 0.18);
cabeca.position.set(0, 0.7145, 0);
cabeca.updateMatrixWorld(true);

const pecas = [];
const amostras = []; // x, y, z, peça
function encher(raiz, comPeca) {
  const cheio = new Uint8Array(N);
  const [a, b, c, p] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  raiz.traverse((o) => {
    if (!o.isMesh) return;
    const dono = o.userData?.name ? o : o.parent?.userData?.name ? o.parent : o;
    const nome = dono.userData?.name || dono.name || o.name;
    const n = comPeca ? pecas.push([nome, dono.userData?.side || "midline"]) - 1 : 0;
    const pos = o.geometry.attributes.position;
    const ix = o.geometry.index;
    const total = ix ? ix.count : pos.count;
    for (let t = 0; t < total; t += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(pos, ix ? ix.getX(t + k) : t + k).applyMatrix4(o.matrixWorld));
      const passos = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (V * 0.7)));
      for (let u = 0; u <= passos; u++) for (let w = 0; w <= passos - u; w++) {
        p.copy(a).multiplyScalar(1 - (u + w) / passos).addScaledVector(b, u / passos).addScaledVector(c, w / passos);
        cheio[id(Math.round((p.x - X0) / V), Math.round((p.y - Y0) / V), Math.round((p.z - Z0) / V))] = 1;
      }
      if (comPeca && t % 6 === 0) amostras.push(a.x, a.y, a.z, n);
    }
  });
  return cheio;
}

/* ---------- Contas no volume ---------- */
/** Distância (em voxels) até o voxel marcado mais próximo. */
function distancia(marcado) {
  const d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = marcado[i] ? 0 : 1e9;
  const M = Math.max(NX, NY, NZ);
  const [f, z, v] = [new Float64Array(M), new Float64Array(M + 1), new Int32Array(M)];
  const eixo = (ini, passo, n) => {
    for (let q = 0; q < n; q++) f[q] = d[ini + q * passo];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s;
      while ((s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])) <= z[k]) k--;
      v[++k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[ini + q * passo] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) eixo(id(0, j, k), 1, NX);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) eixo(id(i, 0, k), NX, NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) eixo(id(i, j, 0), NX * NY, NZ);
  for (let i = 0; i < N; i++) d[i] = Math.sqrt(d[i]);
  return d;
}
/** Fecha vãos de até 2×raio e devolve a profundidade em relação à pele (positivo dentro, negativo fora). */
function massa(cheio, raio, pele) {
  const d = distancia(cheio);
  const fora = new Uint8Array(N);
  const fila = new Int32Array(N);
  let fim = 1;
  fora[0] = 1;
  for (let c = 0; c < fim; c++) {
    const q = fila[c];
    const i = q % NX, j = Math.floor(q / NX) % NY, k = Math.floor(q / (NX * NY));
    const ver = (ok, r) => { if (ok && !fora[r] && d[r] > raio) { fora[r] = 1; fila[fim++] = r; } };
    ver(i > 0, q - 1); ver(i < NX - 1, q + 1); ver(j > 0, q - NX); ver(j < NY - 1, q + NX); ver(k > 0, q - NX * NY); ver(k < NZ - 1, q + NX * NY);
  }
  const r = distancia(fora);
  // Do lado de fora vale a distância até a pele: sem isso a fusão com a cabeça deixaria um degrau.
  for (let i = 0; i < N; i++) r[i] = fora[i] ? Math.max(pele - d[i], -40) : Math.min(r[i], raio * 2 + 12) - (raio - pele);
  return r;
}
function alisar(a, sigma) {
  const raio = Math.ceil(sigma * 2.5);
  const peso = Array.from({ length: raio * 2 + 1 }, (_, i) => Math.exp(-((i - raio) ** 2) / (2 * sigma * sigma)));
  const soma = peso.reduce((n, x) => n + x, 0);
  const M = Math.max(NX, NY, NZ);
  const l = new Float32Array(M);
  const eixo = (ini, passo, n) => {
    for (let q = 0; q < n; q++) l[q] = a[ini + q * passo];
    for (let q = 0; q < n; q++) {
      let s = 0;
      for (let t = -raio; t <= raio; t++) s += peso[t + raio] * l[Math.min(n - 1, Math.max(0, q + t))];
      a[ini + q * passo] = s / soma;
    }
  };
  for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) eixo(id(0, j, k), 1, NX);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) eixo(id(i, 0, k), NX, NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) eixo(id(i, j, 0), NX * NY, NZ);
  return a;
}
const degrau = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const musculos = encher(corpo, true);
const liso = alisar(massa(musculos, 7, 1.5), 4.5);
const fino = alisar(massa(musculos, 1.6, 0.6), 1.2);
const rosto = alisar(massa(encher(cabeca, false), 1.5, 0), 0.7);
for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
  const q = id(i, j, k);
  const [x, y] = [Math.abs(X0 + i * V), Y0 + j * V];
  // Mãos e pés precisam de menos alisamento, para os dedos não se juntarem.
  const detalhe = Math.max(degrau(0.02, -0.05, y) * degrau(0.2, 0.24, x), degrau(-0.8, -0.85, y));
  let c = liso[q] * (1 - detalhe) + fino[q] * detalhe;
  // Acima dos ombros vale a cabeça; na base do pescoço as duas formas se fundem numa curva suave.
  c = Math.min(c, (0.63 - y) / V);
  const r = Math.min(rosto[q], (y - 0.55) / V);
  const h = Math.max(0, 14 - Math.abs(c - r)) / 14;
  liso[q] = Math.max(c, r) + h * h * 3.5;
}

/* ---------- Malha (surface nets) ---------- */
const verts = [];
const tris = [];
const doCubo = new Int32Array(N).fill(-1);
const cantos = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n & 1, (n >> 1) & 1, n >> 2]);
const arestas = cantos.flatMap((a, n) => [1, 2, 4].filter((b) => !(n & b)).map((b) => [n, n | b]));
for (let k = 0; k < NZ - 1; k++) for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
  const v = cantos.map(([a, b, c]) => liso[id(i + a, j + b, k + c)]);
  const dentro = v.filter((x) => x > 0).length;
  if (!dentro || dentro === 8) continue;
  let [x, y, z, n] = [0, 0, 0, 0];
  for (const [a, b] of arestas) if (v[a] > 0 !== v[b] > 0) {
    const t = v[a] / (v[a] - v[b]);
    x += cantos[a][0] + t * (cantos[b][0] - cantos[a][0]);
    y += cantos[a][1] + t * (cantos[b][1] - cantos[a][1]);
    z += cantos[a][2] + t * (cantos[b][2] - cantos[a][2]);
    n++;
  }
  doCubo[id(i, j, k)] = verts.length / 3;
  verts.push(X0 + (i + x / n) * V, Y0 + (j + y / n) * V, Z0 + (k + z / n) * V);
}
const P = [1, NX, NX * NY];
for (let k = 1; k < NZ - 1; k++) for (let j = 1; j < NY - 1; j++) for (let i = 1; i < NX - 1; i++) {
  const q = id(i, j, k);
  for (let e = 0; e < 3; e++) {
    const [a, b] = [liso[q] > 0, liso[q + P[e]] > 0];
    if (a === b) continue;
    const [u, w] = [P[(e + 1) % 3], P[(e + 2) % 3]];
    const f = [doCubo[q], doCubo[q - u], doCubo[q - u - w], doCubo[q - w]];
    tris.push(...(a ? [f[0], f[1], f[2], f[0], f[2], f[3]] : [f[0], f[2], f[1], f[0], f[3], f[2]]));
  }
}
await MeshoptSimplifier.ready;
const [menos] = MeshoptSimplifier.simplify(new Uint32Array(tris), new Float32Array(verts), 3, 130000 * 3, 0.01, []);
// Só a pele de fora: solta bolhas que tenham ficado por dentro.
const pai = new Int32Array(verts.length / 3).map((_, i) => i);
const raizDe = (i) => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i; };
for (let t = 0; t < menos.length; t += 3) { pai[raizDe(menos[t])] = raizDe(menos[t + 1]); pai[raizDe(menos[t + 1])] = raizDe(menos[t + 2]); }
const conta = new Map();
for (const i of menos) conta.set(raizDe(i), (conta.get(raizDe(i)) || 0) + 1);
const maior = [...conta].sort((a, b) => b[1] - a[1])[0][0];
const novo = new Map();
const indices = [];
for (const i of menos) if (raizDe(i) === maior) { if (!novo.has(i)) novo.set(i, novo.size); indices.push(novo.get(i)); }

/* ---------- Nome da peça em cada vértice ---------- */
const LADO = 0.012;
const celula = (x, y, z) => `${Math.floor(x / LADO)},${Math.floor(y / LADO)},${Math.floor(z / LADO)}`;
const grade = new Map();
for (let s = 0; s < amostras.length; s += 4) {
  const c = celula(amostras[s], amostras[s + 1], amostras[s + 2]);
  if (!grade.has(c)) grade.set(c, []);
  grade.get(c).push(s);
}
const pos = new Int16Array(novo.size * 3);
const peca = new Uint16Array(novo.size);
for (const [velho, n] of novo) {
  const [x, y, z] = [0, 1, 2].map((e) => verts[velho * 3 + e]);
  pos.set([x, y, z].map((v) => Math.round(v * 30000)), n * 3);
  let [melhor, perto] = [Infinity, 0];
  for (let r = 1; r <= 5 && melhor === Infinity; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++)
    for (const s of grade.get(celula(x + a * LADO, y + b * LADO, z + c * LADO)) || []) {
      const d = (amostras[s] - x) ** 2 + (amostras[s + 1] - y) ** 2 + (amostras[s + 2] - z) ** 2;
      if (d < melhor) [melhor, perto] = [d, amostras[s + 3]];
    }
  peca[n] = perto;
}
const nomes = Buffer.from(JSON.stringify(pecas));
const topo = Buffer.alloc(16);
topo.write("CPL1");
topo.writeUInt32LE(novo.size, 4);
topo.writeUInt32LE(indices.length / 3, 8);
topo.writeUInt32LE(nomes.length, 12);
const par = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
fs.writeFileSync(aqui("anatomia/corpo-pele-v1.bin"), Buffer.concat([topo, par(Buffer.from(pos.buffer)), par(Buffer.from(peca.buffer)), Buffer.from(new Uint32Array(indices).buffer), nomes]));
console.log(`${novo.size} vértices, ${indices.length / 3} triângulos, peças soltas ignoradas: ${conta.size - 1}`);
