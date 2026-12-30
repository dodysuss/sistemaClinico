import React, { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { rotuloAnatomico } from "../lib/anatomia-pt";
import { pontoTipo, regiaoDaPeca, REGIOES } from "../lib/estetica";
import type { PontoInjetavel } from "../lib/api";
import "../styles/body3d.css";

/*
 * Mapa corporal de injetáveis, com pele lisa no estilo da cabeça do planejamento 3D. Arquivo /anatomia/corpo-pele-v1.bin,
 * feito por scripts/fazer-corpo-pele.mjs a partir do Écorché (CC BY-SA 4.0) e da "Female Head Sculpt" (Aconear, CC BY 4.0).
 *
 * O profissional gira, aproxima e clica no lugar exato da aplicação: o ponto
 * fica preso ali, com o nome da região e do músculo.
 */

interface Pele {
  geometria: THREE.BufferGeometry;
  /** Para cada vértice, qual peça da anatomia está embaixo dele. */
  peca: Uint16Array;
  nomes: [string, string][];
}

async function lerPele(): Promise<Pele> {
  const r = await fetch("/anatomia/corpo-pele-v1.bin");
  if (!r.ok) throw new Error("Corpo 3D não encontrado.");
  const b = await r.arrayBuffer();
  const v = new DataView(b);
  if (v.getUint32(0) !== 0x43504c31) throw new Error("Corpo 3D inválido.");
  const [nv, nt, nn] = [4, 8, 12].map((o) => v.getUint32(o, true));
  const par = (n: number) => (n + 3) & ~3;
  const oPeca = 16 + par(nv * 6);
  const oIndice = oPeca + par(nv * 2);
  const oNomes = oIndice + nt * 12;
  const geometria = new THREE.BufferGeometry();
  geometria.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(new Int16Array(b, 16, nv * 3), (n) => n / 30000), 3));
  geometria.setIndex(new THREE.BufferAttribute(new Uint32Array(b, oIndice, nt * 3), 1));
  geometria.computeVertexNormals();
  geometria.computeBoundingSphere();
  return { geometria, peca: new Uint16Array(b, oPeca, nv), nomes: JSON.parse(new TextDecoder().decode(new Uint8Array(b, oNomes, nn))) };
}

export type ImagemMapa = { titulo: string; jpeg: Blob };
export type NovoPonto = Pick<PontoInjetavel, "x" | "y" | "z" | "region" | "label">;

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80);
const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function rotulo(name: string, side: string): string {
  const musculo = rotuloAnatomico(name, side);
  const r = regiaoDaPeca(name);
  return (r ? `${r.label} · ${musculo}` : musculo).slice(0, 160);
}

export default function Mapa3D({
  pontos,
  selecionado = null,
  foco = null,
  readOnly = false,
  captura,
  onAdd,
  onSelect,
  onFail,
}: {
  pontos: PontoInjetavel[];
  selecionado?: number | null;
  /** Região para onde a câmera vai (o número muda a cada pedido, para poder repetir). */
  foco?: { regiao: string; n: number } | null;
  readOnly?: boolean;
  /** Enquanto o 3D está aberto, tira as fotos com os pontos numerados. */
  captura?: React.MutableRefObject<(() => Promise<ImagemMapa[]>) | null>;
  onAdd?: (p: NovoPonto) => void;
  onSelect?: (i: number) => void;
  onFail?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pinsRef = useRef<HTMLDivElement | null>(null);
  const cena = useRef<{
    pele: Pele;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    casa: { pos: THREE.Vector3; target: THREE.Vector3 };
    tween: (pos: THREE.Vector3, target: THREE.Vector3) => void;
    kick: () => void;
  } | null>(null);
  const vivo = useRef({ readOnly, onAdd, pontos });
  vivo.current = { readOnly, onAdd, pontos };

  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<{ texto: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let raf = 0;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      onFail?.();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    renderer.domElement.className = "b3-canvas";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    // Mesmas luzes e acabamento da cabeça do planejamento 3D (montagem "estudio" de escena.ts).
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight(0xf4f6ff, 0x30302c, 0.55));
    for (const [cor, forca, x, y, z] of [[0xfff4ea, 2.3, -3, 3.2, 4], [0xdfe8ff, 0.55, 3.5, 0.4, 3], [0xffffff, 1.4, -1.5, 2.5, -4]]) {
      const luz = new THREE.DirectionalLight(cor, forca);
      luz.position.set(x, y, z);
      scene.add(luz);
    }

    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.3;
    controls.maxDistance = 7;
    controls.rotateSpeed = 0.7;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;

    // Só redesenha quando algo muda: parado, não gasta processador.
    let dirty = 4;
    const kick = () => {
      dirty = Math.max(dirty, 3);
    };
    const size = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      kick();
    };
    size();
    controls.addEventListener("change", kick);
    const ro = new ResizeObserver(size);
    ro.observe(host);

    let anim: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t0: number } | null = null;
    const tween = (pos: THREE.Vector3, target: THREE.Vector3) => {
      kick();
      if (reduceMotion()) {
        camera.position.copy(pos);
        controls.target.copy(target);
        anim = null;
        return;
      }
      anim = { from: camera.position.clone(), to: pos.clone(), tFrom: controls.target.clone(), tTo: target.clone(), t0: performance.now() };
    };

    let malha: THREE.Mesh | null = null;
    let pele: Pele | null = null;
    lerPele().then((p) => {
      if (disposed) return p.geometria.dispose();
      pele = p;
      // A mesma porcelana da cabeça do planejamento 3D.
      malha = new THREE.Mesh(p.geometria, new THREE.MeshPhysicalMaterial({ color: 0xe8e4de, roughness: 0.52, metalness: 0, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffffff), clearcoat: 0.12, clearcoatRoughness: 0.5 }));
      scene.add(malha);
      const meia = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const casa = { pos: new THREE.Vector3(0, 0.05, (0.9 / meia) * 1.3), target: new THREE.Vector3(0, 0.05, 0) };
      camera.position.copy(casa.pos);
      controls.target.copy(casa.target);
      controls.update();
      if (captura) captura.current = () => fotografar(casa);
      cena.current = { pele: p, camera, controls, casa, tween, kick };
      kick();
      setReady(true);
    }).catch(() => !disposed && onFail?.());

    /** Fotos quadradas, com os números desenhados por cima; depois a tela volta como estava. */
    const fotografar = async (casa: { pos: THREE.Vector3; target: THREE.Vector3 }): Promise<ImagemMapa[]> => {
      const L = 900;
      const antes = camera.position.clone();
      renderer.setPixelRatio(1);
      renderer.setSize(L, L, false);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      const vistas: Array<[string, number]> = [["Frente", 0], ["Costas", 180]];
      const telas = vistas.map(([titulo, graus]) => {
        const olho = casa.pos.clone().sub(casa.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(graus));
        camera.position.copy(casa.target).add(olho);
        camera.lookAt(casa.target);
        camera.updateMatrixWorld();
        renderer.render(scene, camera);
        const tela = document.createElement("canvas");
        tela.width = tela.height = L;
        const g = tela.getContext("2d")!;
        g.fillStyle = "#f4f2ee";
        g.fillRect(0, 0, L, L);
        g.drawImage(renderer.domElement, 0, 0, L, L);
        g.font = "700 20px sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        vivo.current.pontos.forEach((p, i) => {
          if (!p.x && !p.y && !p.z) return;
          const q = new THREE.Vector3(p.x, p.y, p.z);
          if (q.clone().sub(new THREE.Vector3(0, p.y, 0)).dot(camera.position.clone().sub(q)) < 0) return;
          q.project(camera);
          const [x, y] = [((q.x + 1) / 2) * L, ((1 - q.y) / 2) * L];
          g.beginPath();
          g.arc(x, y, 17, 0, Math.PI * 2);
          g.fillStyle = pontoTipo(p.tipo).cor;
          g.fill();
          g.lineWidth = 2;
          g.strokeStyle = "#ffffff";
          g.stroke();
          g.fillStyle = "#ffffff";
          g.fillText(String(i + 1), x, y + 1);
        });
        return { titulo, tela };
      });
      camera.position.copy(antes);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      size();
      controls.update();
      return Promise.all(telas.map(async ({ titulo, tela }) => {
        const jpeg = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/jpeg", 0.9));
        if (!jpeg) throw new Error("Não foi possível fazer a foto do mapa.");
        return { titulo, jpeg };
      }));
    };

    // ---------- Clique (sem arrastar) marca o ponto exato ----------
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const acertar = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = malha && ray.intersectObject(malha, false)[0];
      if (!hit?.face || !pele) return null;
      const [name, side] = pele.nomes[pele.peca[hit.face.a]];
      return { point: hit.point, name, side };
    };
    const dedos = new Set<number>();
    let down: { x: number; y: number } | null = null;
    let ultimo = 0;
    const onMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (ev.pointerType !== "mouse" || now - ultimo < 40 || down) return;
      ultimo = now;
      const hit = acertar(ev);
      const r = host.getBoundingClientRect();
      setHover(hit ? { texto: rotulo(hit.name, hit.side), x: ev.clientX - r.left, y: ev.clientY - r.top } : null);
      renderer.domElement.style.cursor = hit && !vivo.current.readOnly ? "crosshair" : "grab";
    };
    const onDown = (ev: PointerEvent) => {
      dedos.add(ev.pointerId);
      // Dois dedos é zoom: não marca ponto quando soltar.
      down = dedos.size === 1 ? { x: ev.clientX, y: ev.clientY } : null;
    };
    const onUp = (ev: PointerEvent) => {
      dedos.delete(ev.pointerId);
      const d = down;
      down = null;
      if (!d || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 6 || vivo.current.readOnly || !vivo.current.onAdd) return;
      const hit = acertar(ev);
      if (!hit) return;
      const r4 = (n: number) => Math.round(n * 10000) / 10000;
      vivo.current.onAdd({ x: r4(hit.point.x), y: r4(hit.point.y), z: r4(hit.point.z), region: slug(hit.name), label: rotulo(hit.name, hit.side) });
    };
    const onCancel = (ev: PointerEvent) => {
      dedos.delete(ev.pointerId);
      down = null;
    };
    const onLeave = () => setHover(null);
    const el = renderer.domElement;
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onCancel);
    el.addEventListener("pointerleave", onLeave);

    const v = new THREE.Vector3();
    const eixo = new THREE.Vector3();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (controls.update()) kick();
      if (anim) kick();
      if (dirty <= 0) return;
      dirty -= 1;
      if (anim) {
        const k = Math.min(1, (performance.now() - anim.t0) / 650);
        const e = 1 - Math.pow(1 - k, 3);
        camera.position.lerpVectors(anim.from, anim.to, e);
        controls.target.lerpVectors(anim.tFrom, anim.tTo, e);
        if (k >= 1) anim = null;
      }
      renderer.render(scene, camera);
      const w = host.clientWidth;
      const h = host.clientHeight;
      for (const pin of Array.from(pinsRef.current?.children || []) as HTMLElement[]) {
        const p = vivo.current.pontos[Number(pin.dataset.i)];
        // Posição zerada = ponto marcado pela lista, sem o 3D.
        if (!p || (!p.x && !p.y && !p.z)) {
          pin.style.display = "none";
          continue;
        }
        v.set(p.x, p.y, p.z);
        // Do outro lado do corpo o ponto fica apagado.
        const atras = v.clone().sub(eixo.set(0, p.y, 0)).dot(camera.position.clone().sub(v)) < 0;
        v.project(camera);
        pin.style.display = v.z > 1 ? "none" : "";
        pin.style.opacity = atras ? "0.25" : "1";
        pin.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
      }
    };
    loop();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onCancel);
      el.removeEventListener("pointerleave", onLeave);
      controls.dispose();
      if (malha) {
        malha.geometry.dispose();
        (malha.material as THREE.Material).dispose();
      }
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      el.remove();
      cena.current = null;
      if (captura) captura.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => cena.current?.kick(), [pontos, selecionado, ready]);

  const irPara = useCallback((centro: THREE.Vector3, raio: number, costas: boolean) => {
    const a = cena.current;
    if (!a) return;
    const dist = Math.min(2.4, Math.max(0.34, raio * 4.6));
    const dir = new THREE.Vector3(centro.x * 1.6, 0, (costas ? -1 : 1) * 0.5).normalize();
    a.tween(centro.clone().add(dir.multiplyScalar(dist)), centro);
  }, []);

  // Botão de região: leva a câmera até lá.
  useEffect(() => {
    const a = cena.current;
    const r = foco && REGIOES.find((x) => x.id === foco.regiao);
    if (!a || !r) return;
    const box = new THREE.Box3();
    const { pele } = a;
    const daRegiao = pele.nomes.map(([name]) => regiaoDaPeca(name)?.id === r.id);
    const pos = pele.geometria.getAttribute("position");
    const v = new THREE.Vector3();
    pele.peca.forEach((n, i) => daRegiao[n] && box.expandByPoint(v.fromBufferAttribute(pos, i)));
    if (box.isEmpty()) return;
    const s = box.getBoundingSphere(new THREE.Sphere());
    irPara(s.center, s.radius, Boolean(r.costas));
  }, [foco, ready, irPara]);

  const zoom = (f: number) => {
    const a = cena.current;
    if (!a) return;
    const dir = a.camera.position.clone().sub(a.controls.target);
    a.tween(a.controls.target.clone().add(dir.setLength(THREE.MathUtils.clamp(dir.length() * f, a.controls.minDistance, a.controls.maxDistance))), a.controls.target.clone());
  };
  const virar = (graus: number) => {
    const a = cena.current;
    if (!a) return;
    const d = a.casa.pos.clone().sub(a.casa.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(graus));
    a.tween(a.casa.target.clone().add(d), a.casa.target.clone());
  };

  return (
    <div className="b3">
      <div ref={hostRef} className="b3-host" />
      {!ready && (
        <div className="b3-loading" role="status">
          <span className="b3-spinner" aria-hidden="true" />
          Abrindo o modelo 3D…
        </div>
      )}
      <div ref={pinsRef} className="b3-pins" aria-hidden={!ready}>
        {pontos.map((p, i) => (
          <button
            key={i}
            type="button"
            data-i={i}
            className={`b3-pin${selecionado === i ? " is-sel" : ""}`}
            style={{ ["--pc" as string]: pontoTipo(p.tipo).cor }}
            onClick={() => onSelect?.(i)}
            title={p.label}
            aria-label={`Ponto ${i + 1}: ${p.label}`}
          >
            {i + 1}
          </button>
        ))}
      </div>
      {hover && (
        <div className="b3-tip" style={{ transform: `translate(${hover.x + 14}px, ${hover.y + 10}px)` }}>
          {hover.texto}
        </div>
      )}
      {ready && (
        <>
          <div className="b3-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => zoom(0.75)} aria-label="Aproximar">
              <Plus size={18} />
            </button>
            <button type="button" onClick={() => zoom(1.35)} aria-label="Afastar">
              <Minus size={18} />
            </button>
            <button type="button" onClick={() => virar(0)} aria-label="Voltar ao começo" title="Voltar ao começo">
              <RotateCcw size={16} />
            </button>
          </div>
          <div className="b3-top">
            <div className="b3-seg" role="group" aria-label="Lado">
              <button type="button" onClick={() => virar(0)}>Frente</button>
              <button type="button" onClick={() => virar(-65)}>Lado direito</button>
              <button type="button" onClick={() => virar(65)}>Lado esquerdo</button>
              <button type="button" onClick={() => virar(180)}>Costas</button>
            </div>
          </div>
          {!pontos.length && <p className="b3-hint">{readOnly ? "Arraste para girar · role para dar zoom" : "Clique no lugar da aplicação para marcar · arraste para girar · role para dar zoom"}</p>}
        </>
      )}
      <p className="b3-credit">Corpo 3D: Écorché (CC BY-SA 4.0), a partir de BodyParts3D © DBCLS e Z-Anatomy · Cabeça: Aconear (CC BY 4.0)</p>
    </div>
  );
}
