import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { montarCara, type EscenaCara } from "../../planejamento/src/app/figuras/estetica/escena";
import { registrarServicios, type MarcaPlan } from "../../planejamento/src/app/figuras/estetica/plan";
import { ZONAS_IDS, type ZonaId } from "../../planejamento/src/app/figuras/estetica/zonas-ids";
import { PONTO_TIPOS, pontoTipo } from "../lib/estetica";
import { nomeNoRosto, regiaoNoRosto, ZONAS_ROSTO } from "../lib/rosto3d";
import type { PontoInjetavel } from "../lib/api";
import type { ImagemMapa, NovoPonto } from "./Mapa3D";
import "../styles/body3d.css";

/*
 * Mapa facial na mesma cabeça do Planejamento 3D (planejamento/src/app/figuras/estetica/escena.ts): o modelo ou o rosto do paciente.
 * Os pontos ficam sempre guardados no lugar da cabeça-modelo, e aparecem no lugar certo do rosto que estiver à mostra.
 */
type P3 = [number, number, number];
const produtoDoTipo = (t: string) => `injetavel-${t}`;
registrarServicios(PONTO_TIPOS.map((t) => ({ id: produtoDoTipo(t.id), nome: t.label, cor: t.cor, ativo: false, base: null })));

const zerado = (p: PontoInjetavel) => !p.x && !p.y && !p.z;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export default function MapaRosto3D({ pontos: recebidos, selecionado = null, foco = null, readOnly = false, encaixar = false, lerRosto, captura, onAdd, onSelect, onEncaixar, onFail }: {
  pontos: PontoInjetavel[];
  selecionado?: number | null;
  /** Região para onde a câmera vai (o número muda a cada pedido, para poder repetir). */
  foco?: { regiao: string; n: number } | null;
  readOnly?: boolean;
  /** Os pontos vieram do modelo antigo: encosta cada um na pele assim que o 3D abrir. */
  encaixar?: boolean;
  /** O rosto em 3D do paciente, quando há. */
  lerRosto?: () => Promise<ArrayBuffer>;
  /** Enquanto o 3D está aberto, tira as fotos com os pontos numerados. */
  captura?: React.MutableRefObject<(() => Promise<ImagemMapa[]>) | null>;
  onAdd?: (p: NovoPonto) => void;
  onSelect?: (i: number) => void;
  onEncaixar?: (pontos: PontoInjetavel[]) => void;
  onFail?: () => void;
}) {
  // Só para ver: os pontos encostados na pele ficam aqui, sem mudar o mapa gravado.
  const [presos, setPresos] = useState<PontoInjetavel[] | null>(null);
  const pontos = (readOnly && presos) || recebidos;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const etiquetaRef = useRef<HTMLSpanElement | null>(null);
  const globoRef = useRef<HTMLDivElement | null>(null);
  const pinsRef = useRef<HTMLDivElement | null>(null);
  const cena = useRef<EscenaCara | null>(null);
  const normais = useRef(new Map<string, P3>());
  const vivo = useRef({ readOnly, onAdd, pontos, selecionado });
  vivo.current = { readOnly, onAdd, pontos, selecionado };
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<ZonaId | null>(null);
  const [rosto, setRosto] = useState<"" | "abrindo" | "paciente" | "modelo">("");

  const normalDe = (p: PontoInjetavel): P3 => {
    const k = `${p.x},${p.y},${p.z}`;
    let n = normais.current.get(k);
    if (!n) normais.current.set(k, (n = cena.current!.pegar([p.x, p.y, p.z]).nor));
    return n;
  };
  const mostrar = async (qual: "paciente" | "modelo") => {
    if (!cena.current) return;
    setRosto("abrindo");
    try {
      if (qual === "paciente" && lerRosto) {
        const [{ desembalar }, bytes] = await Promise.all([import("../../planejamento/src/app/figuras/estetica/busto/embalar"), lerRosto()]);
        const busto = await desembalar(new Uint8Array(bytes));
        await cena.current?.busto(busto);
      } else await cena.current.busto(null);
      setRosto(qual);
    } catch {
      // Sem o rosto do paciente, o mapa continua na cabeça-modelo.
      await cena.current?.busto(null);
      setRosto("modelo");
    }
  };

  useEffect(() => {
    let fechado = false;
    const canvas = canvasRef.current!;
    const cor = (v: string, padrao: string) => (/^#[0-9a-f]{6}$/i.test(getComputedStyle(canvas).getPropertyValue(v).trim()) ? getComputedStyle(canvas).getPropertyValue(v).trim() : padrao);
    montarCara(THREE, OrbitControls, canvas, {
      acento: cor("--acao", "#ac585f"),
      linea: cor("--tinta-3", "#8d807c"),
      quieto: Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
      modelo: "/figuras3d/cabeza-v1.bin",
      etiqueta: etiquetaRef.current!,
      globo: globoRef.current!,
      alPasar: setHover,
      alTocar: () => undefined,
      alPunto: (g) => {
        if (vivo.current.readOnly) return;
        const [x, y, z] = g.pos.map(r4);
        normais.current.set(`${x},${y},${z}`, g.nor);
        vivo.current.onAdd?.({ x, y, z, region: regiaoNoRosto(g.zona), label: nomeNoRosto(g.zona, x) });
      },
      alTrazo: () => undefined,
      alBorrar: () => undefined,
      alListo: () => !fechado && setReady(true),
      alCuadro: () => {
        const c = cena.current;
        if (!c) return;
        for (const pin of Array.from(pinsRef.current?.children || []) as HTMLElement[]) {
          const p = vivo.current.pontos[Number(pin.dataset.i)];
          if (!p || zerado(p)) {
            pin.style.display = "none";
            continue;
          }
          const s = c.proyectar([p.x, p.y, p.z], normalDe(p));
          pin.style.display = "";
          pin.style.opacity = s.delante ? "1" : "0.2";
          pin.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
        }
      },
    }).then(
      (c) => {
        if (fechado) return c.liberar();
        cena.current = c;
        c.enfocar(null, true);
        c.herramienta(vivo.current.readOnly ? "mover" : "punto");
      },
      () => !fechado && onFail?.(),
    );
    return () => {
      fechado = true;
      cena.current?.liberar();
      cena.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || !cena.current) return;
    if (encaixar) (readOnly ? setPresos : onEncaixar)?.(pontos.map((p) => {
      if (zerado(p)) return p;
      const [x, y, z] = cena.current!.pegar([p.x, p.y, p.z]).pos.map(r4);
      return { ...p, x, y, z };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, encaixar]);
  useEffect(() => {
    if (ready && lerRosto && !rosto) void mostrar("paciente");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, Boolean(lerRosto)]);
  useEffect(() => {
    if (ready) cena.current?.marcar({ hover, sel: null, pesos: {}, bordes: false, proporciones: false });
  }, [hover, ready]);
  useEffect(() => {
    if (ready && foco && (ZONAS_IDS as readonly string[]).includes(foco.regiao)) cena.current?.enfocar(foco.regiao as ZonaId);
  }, [foco, ready]);
  useEffect(() => {
    if (!captura || !ready || rosto === "abrindo") return;
    captura.current = async () => {
      const c = cena.current;
      if (!c) return [];
      const marcas: MarcaPlan[] = vivo.current.pontos.flatMap((p, i) => (zerado(p) ? [] : [{ id: String(i), tipo: "punto" as const, producto: produtoDoTipo(pontoTipo(p.tipo).id), cantidad: null, zona: null, puntos: [p.x, p.y, p.z], normales: normalDe(p), espejo: false }]));
      c.plan(marcas, false);
      const fotos = await c.fotos(new Map(marcas.map((m) => [m.id, Number(m.id) + 1])), "#f4f2ee");
      return fotos.map((f) => ({ titulo: f.titulo, jpeg: new Blob([f.jpeg as BlobPart], { type: "image/jpeg" }) }));
    };
    return () => { captura.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, rosto, captura]);

  return (
    <div className="b3">
      <canvas ref={canvasRef} className="b3-canvas" aria-label="Rosto em 3D" />
      <span ref={etiquetaRef} hidden />
      {(!ready || rosto === "abrindo") && (
        <div className="b3-loading" role="status">
          <span className="b3-spinner" aria-hidden="true" />
          {ready ? "Abrindo o rosto do paciente…" : "Abrindo o modelo 3D…"}
        </div>
      )}
      <div ref={pinsRef} className="b3-pins" aria-hidden={!ready}>
        {pontos.map((p, i) => (
          <button key={i} type="button" data-i={i} className={`b3-pin${selecionado === i ? " is-sel" : ""}`} style={{ ["--pc" as string]: pontoTipo(p.tipo).cor, display: "none" }} onClick={() => onSelect?.(i)} title={p.label} aria-label={`Ponto ${i + 1}: ${p.label}`}>
            {i + 1}
          </button>
        ))}
      </div>
      <div ref={globoRef} className="b3-globo">{hover && <span className="b3-tip">{ZONAS_ROSTO[hover]}</span>}</div>
      {ready && (
        <>
          <div className="b3-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => cena.current?.acercar(0.75)} aria-label="Aproximar"><Plus size={18} /></button>
            <button type="button" onClick={() => cena.current?.acercar(1.35)} aria-label="Afastar"><Minus size={18} /></button>
            <button type="button" onClick={() => cena.current?.enfocar(null, true)} aria-label="Voltar ao começo" title="Voltar ao começo"><RotateCcw size={16} /></button>
          </div>
          <div className="b3-top">
            <div className="b3-seg" role="group" aria-label="Lado">
              <button type="button" onClick={() => cena.current?.rodear(0)}>Frente</button>
              <button type="button" onClick={() => cena.current?.rodear(-65)}>Lado direito</button>
              <button type="button" onClick={() => cena.current?.rodear(65)}>Lado esquerdo</button>
            </div>
            {lerRosto && rosto && rosto !== "abrindo" && (
              <div className="b3-seg" role="group" aria-label="Rosto">
                <button type="button" onClick={() => void mostrar(rosto === "paciente" ? "modelo" : "paciente")}>{rosto === "paciente" ? "Ver no modelo" : "Ver no rosto do paciente"}</button>
              </div>
            )}
          </div>
          {!pontos.length && !readOnly && <p className="b3-hint">Clique no lugar da aplicação para marcar · arraste para girar · role para dar zoom</p>}
        </>
      )}
    </div>
  );
}
