import React, { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { Layers, Minus, Plus, RotateCcw } from "lucide-react";
import { rotuloAnatomico } from "../lib/anatomia-pt";
import { pontoTipo, regiaoDaPeca, REGIOES } from "../lib/estetica";
import type { PontoInjetavel } from "../lib/api";
import "../styles/body3d.css";

/*
 * Planejador 3D de injetáveis. Modelo: Écorché (github.com/Charleeh/ecorche),
 * CC BY-SA 4.0, a partir de BodyParts3D (DBCLS, CC BY 4.0) e Z-Anatomy
 * (Gauthier Kervyn, CC BY-SA 4.0). Arquivo em /anatomia/corpo.glb.
 *
 * O profissional gira, aproxima e clica no lugar exato da aplicação: o ponto
 * fica preso ali, com o nome da região e do músculo.
 */

type LayerKey = "superficial" | "deep" | "skeleton";
const LAYER_GROUP: Record<LayerKey, string> = { superficial: "Superficial muscles", deep: "Deep muscles", skeleton: "Skeleton" };
const LAYER_LABEL: Record<LayerKey, string> = { superficial: "Músculos de fora", deep: "Músculos profundos", skeleton: "Ossos" };

interface Peca {
  mesh: THREE.Mesh;
  name: string;
  side: string;
  center: THREE.Vector3;
  radius: number;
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
  area,
  pontos,
  selecionado = null,
  foco = null,
  readOnly = false,
  captura,
  onAdd,
  onSelect,
  onFail,
}: {
  area: "facial" | "corporal";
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
    pecas: Map<string, Peca>;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    groups: Partial<Record<LayerKey, THREE.Object3D>>;
    casa: { pos: THREE.Vector3; target: THREE.Vector3 };
    frente: number;
    tween: (pos: THREE.Vector3, target: THREE.Vector3) => void;
    kick: () => void;
  } | null>(null);
  const vivo = useRef({ readOnly, onAdd, pontos });
  vivo.current = { readOnly, onAdd, pontos };

  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<{ texto: string; x: number; y: number } | null>(null);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({ superficial: true, deep: true, skeleton: true });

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
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    renderer.domElement.className = "b3-canvas";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    const key = new THREE.DirectionalLight(0xffffff, 0.9);
    key.position.set(1.5, 3, 2.5);
    scene.add(key);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.18;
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

    const pecas = new Map<string, Peca>();
    const meshes: THREE.Mesh[] = [];
    const groups: Partial<Record<LayerKey, THREE.Object3D>> = {};
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(
      "/anatomia/corpo.glb",
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        // Centraliza e põe o corpo com 1,8 de altura: as coordenadas dos pontos salvos dependem disto.
        const box = new THREE.Box3().setFromObject(root);
        root.scale.multiplyScalar(1.8 / Math.max(1e-6, box.max.y - box.min.y));
        root.updateMatrixWorld(true);
        box.setFromObject(root);
        root.position.sub(box.getCenter(new THREE.Vector3()));
        root.updateMatrixWorld(true);
        scene.add(root);
        root.traverse((o) => {
          for (const k of Object.keys(LAYER_GROUP) as LayerKey[]) if (o.name.replace(/_/g, " ") === LAYER_GROUP[k]) groups[k] = o;
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.material = (mesh.material as THREE.Material).clone();
          const node = mesh.userData?.name ? mesh : mesh.parent && mesh.parent.userData?.name ? mesh.parent : mesh;
          const ud = (node.userData || {}) as { name?: string; side?: string };
          const name = ud.name || node.name || mesh.name;
          mesh.geometry.computeBoundingSphere();
          const sphere = mesh.geometry.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
          pecas.set(name, { mesh, name, side: ud.side || "midline", center: sphere.center, radius: sphere.radius });
          mesh.userData.peca = name;
          meshes.push(mesh);
        });

        // Onde é a frente: o esterno fica à frente da coluna.
        const esterno = pecas.get("Body of sternum")?.center;
        const vertebra = pecas.get("Fifth thoracic vertebra")?.center;
        const frente = esterno && vertebra ? Math.sign(esterno.z - vertebra.z) || 1 : 1;
        const meia = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const estreito = Math.max(1, 0.8 / camera.aspect);
        let casa = { pos: new THREE.Vector3(0, 0.05, frente * (0.9 / meia) * 1.3), target: new THREE.Vector3(0, -0.04, 0) };
        if (area === "facial") {
          const rosto = new THREE.Box3();
          for (const p of pecas.values()) if (/mandible|frontal bone|zygomatic bone/i.test(p.name)) rosto.expandByObject(p.mesh);
          const c = rosto.getCenter(new THREE.Vector3());
          const alt = rosto.max.y - rosto.min.y;
          casa = { pos: c.clone().add(new THREE.Vector3(0, 0, frente * ((alt * 0.62) / meia + 0.08) * estreito)), target: c };
        }
        camera.position.copy(casa.pos);
        controls.target.copy(casa.target);
        controls.update();
        if (captura) captura.current = () => fotografar(casa);
        cena.current = { pecas, camera, controls, groups, casa, frente, tween, kick };
        kick();
        setReady(true);
      },
      (ev) => {
        if (ev.total) setProgress(Math.round((ev.loaded / ev.total) * 100));
      },
      () => {
        if (!disposed) onFail?.();
      },
    );

    /** Fotos quadradas, com os números desenhados por cima; depois a tela volta como estava. */
    const fotografar = async (casa: { pos: THREE.Vector3; target: THREE.Vector3 }): Promise<ImagemMapa[]> => {
      const L = 900;
      const antes = camera.position.clone();
      renderer.setPixelRatio(1);
      renderer.setSize(L, L, false);
      camera.aspect = 1;
      camera.updateProjectionMatrix();
      const vistas: Array<[string, number]> = area === "facial" ? [["Frente", 0], ["Lado direito", -65], ["Lado esquerdo", 65]] : [["Frente", 0], ["Costas", 180]];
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
    const visivel = (o: THREE.Object3D | null): boolean => !o || (o.visible && visivel(o.parent));
    const acertar = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.intersectObjects(meshes.filter((m) => visivel(m)), false)[0] || null;
    };
    let aceso: THREE.Mesh | null = null;
    const acender = (m: THREE.Mesh | null) => {
      if (m === aceso) return;
      if (aceso) (aceso.material as THREE.MeshStandardMaterial).emissiveIntensity = 0;
      aceso = m;
      if (m) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.emissive.setHex(0x8fb0ff);
        mat.emissiveIntensity = 0.35;
      }
      kick();
    };
    const dedos = new Set<number>();
    let down: { x: number; y: number } | null = null;
    let ultimo = 0;
    const onMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (ev.pointerType !== "mouse" || now - ultimo < 40 || down) return;
      ultimo = now;
      const hit = acertar(ev);
      const mesh = (hit?.object as THREE.Mesh) || null;
      acender(mesh);
      const r = host.getBoundingClientRect();
      const p = mesh ? pecas.get(mesh.userData.peca as string) : null;
      setHover(p ? { texto: rotulo(p.name, p.side), x: ev.clientX - r.left, y: ev.clientY - r.top } : null);
      renderer.domElement.style.cursor = p && !vivo.current.readOnly ? "crosshair" : "grab";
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
      const p = hit ? pecas.get(hit.object.userData.peca as string) : null;
      if (!hit || !p) return;
      const r4 = (n: number) => Math.round(n * 10000) / 10000;
      vivo.current.onAdd({ x: r4(hit.point.x), y: r4(hit.point.y), z: r4(hit.point.z), region: slug(p.name), label: rotulo(p.name, p.side) });
    };
    const onCancel = (ev: PointerEvent) => {
      dedos.delete(ev.pointerId);
      down = null;
    };
    const onLeave = () => {
      acender(null);
      setHover(null);
    };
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
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      el.remove();
      cena.current = null;
      if (captura) captura.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area]);

  useEffect(() => cena.current?.kick(), [pontos, selecionado, ready]);

  useEffect(() => {
    const a = cena.current;
    if (!a) return;
    for (const k of Object.keys(layers) as LayerKey[]) {
      const g = a.groups[k];
      if (g) g.visible = layers[k];
    }
    a.kick();
  }, [layers, ready]);

  const irPara = useCallback((centro: THREE.Vector3, raio: number, costas: boolean) => {
    const a = cena.current;
    if (!a) return;
    const dist = Math.min(2.4, Math.max(0.34, raio * 4.6));
    const dir = new THREE.Vector3(centro.x * 1.6, 0, a.frente * (costas ? -1 : 1) * 0.5).normalize();
    a.tween(centro.clone().add(dir.multiplyScalar(dist)), centro);
  }, []);

  // Botão de região: leva a câmera até lá.
  useEffect(() => {
    const a = cena.current;
    const r = foco && REGIOES.find((x) => x.id === foco.regiao);
    if (!a || !r) return;
    const box = new THREE.Box3();
    for (const p of a.pecas.values()) if (r.peca.test(p.name.toLowerCase()) && regiaoDaPeca(p.name)?.id === r.id) box.expandByObject(p.mesh);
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
          Abrindo o modelo 3D… {progress > 0 ? `${progress}%` : ""}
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
              {area === "corporal" && <button type="button" onClick={() => virar(180)}>Costas</button>}
            </div>
          </div>
          <div className="b3-layers b3-layers-dock" role="group" aria-label="Camadas">
            <Layers size={14} aria-hidden="true" />
            {(Object.keys(LAYER_LABEL) as LayerKey[]).map((k) => (
              <button key={k} type="button" aria-pressed={layers[k]} className={layers[k] ? "is-on" : ""} onClick={() => setLayers((l) => ({ ...l, [k]: !l[k] }))}>
                {LAYER_LABEL[k]}
              </button>
            ))}
          </div>
          {!pontos.length && <p className="b3-hint">{readOnly ? "Arraste para girar · role para dar zoom" : "Clique no lugar da aplicação para marcar · arraste para girar · role para dar zoom"}</p>}
        </>
      )}
      <p className="b3-credit">Corpo 3D: Écorché (CC BY-SA 4.0), a partir de BodyParts3D © DBCLS e Z-Anatomy</p>
    </div>
  );
}
