import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ApagarRegistro } from "../ApagarRegistro";
import { Check, Copy, Download, Loader2, MessageCircle, Pencil, Plus, Save, Send, Trash2 } from "lucide-react";
import { ApiError, api, type ArquivoEnviado, type EstoqueProduto, type MapaInjetaveis, type PontoInjetavel } from "../../lib/api";
import { PLANOS_APLICACAO, PONTO_TIPOS, REGIOES, dataHora, doseTexto, erroTexto, numeroBr, pontoTipo } from "../../lib/estetica";
import "../../styles/estoque.css";
import { doModeloAntigo, regiaoNoRosto, ZONAS_ROSTO, type ZonaRosto } from "../../lib/rosto3d";
import { AvisoArquivo } from "../AvisoArquivo";
import { fileToBase64 } from "../ExamesPanel";
import { Janela } from "../Janela";
import type { ImagemMapa, NovoPonto } from "../Mapa3D";

const Mapa3D = lazy(() => import("../Mapa3D"));
const MapaRosto3D = lazy(() => import("../MapaRosto3D"));

type Padrao = Pick<PontoInjetavel, "tipo" | "produto" | "dose" | "unidade" | "plano" | "lote" | "validade" | "loteId">;
const PADRAO: Padrao = { tipo: "toxina", produto: "", dose: null, unidade: "U", plano: "", lote: "", validade: "" };
interface Rascunho {
  id: string | null;
  area: "facial" | "corporal";
  /** Os mapas faciais são feitos na cabeça do planejamento 3D. */
  modelo: "rosto" | "";
  /** Veio do modelo antigo: as posições são aproximadas até alguém conferir. */
  convertido?: boolean;
  encaixar?: boolean;
  title: string;
  notes: string;
  pontos: PontoInjetavel[];
}

function somar(pontos: PontoInjetavel[]) {
  const m = new Map<string, { nome: string; total: number; unidade: string; pontos: number }>();
  for (const p of pontos) {
    if (!p.dose) continue;
    const nome = p.produto || p.previsto || pontoTipo(p.tipo).label;
    const k = `${nome}|${p.unidade}`;
    const t = m.get(k) || { nome, total: 0, unidade: p.unidade, pontos: 0 };
    t.total = Math.round((t.total + p.dose) * 1000) / 1000;
    t.pontos += 1;
    m.set(k, t);
  }
  return [...m.values()];
}

const Totais: React.FC<{ pontos: PontoInjetavel[] }> = ({ pontos }) => {
  const t = somar(pontos);
  if (!t.length) return null;
  return (
    <div className="es-totais" aria-label="Total por produto">
      {t.map((x) => (
        <span key={`${x.nome}${x.unidade}`}>
          <strong>{numeroBr(x.total)} {x.unidade}</strong> {x.nome} · {x.pontos} {x.pontos === 1 ? "ponto" : "pontos"}
        </span>
      ))}
    </div>
  );
};

/** Dose digitada com vírgula sem o campo "comer" o texto no meio. */
const Dose: React.FC<{ id: string; valor: number | null; onChange: (n: number | null) => void }> = ({ id, valor, onChange }) => {
  const [t, setT] = useState(valor ? String(valor).replace(".", ",") : "");
  const num = (s: string) => {
    const n = Number(s.replace(",", "."));
    return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
  };
  useEffect(() => {
    if (num(t) !== valor) setT(valor ? String(valor).replace(".", ",") : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <input
      id={id}
      className="input mono"
      inputMode="decimal"
      value={t}
      onChange={(e) => {
        const s = e.target.value.replace(/[^\d.,]/g, "").slice(0, 8);
        setT(s);
        onChange(num(s));
      }}
    />
  );
};

const mesBr = (v: string) => v.split("-").reverse().join("/");
/** Lotes que podem ir para o mapa: injetáveis com saldo (e o que já está escolhido, mesmo sem saldo). */
const lotesDe = (estoque: EstoqueProduto[], atual?: string) =>
  estoque.flatMap((p) => (p.tipo && p.active ? p.lotes.filter((l) => l.saldo > 0 || l.id === atual).map((l) => ({ p, l })) : []));

const CamposPonto: React.FC<{ v: Padrao; onChange: (v: Partial<Padrao>) => void; prefixo: string; estoque: EstoqueProduto[]; grupo?: boolean }> = ({ v, onChange, prefixo, estoque, grupo }) => {
  // Para vários pontos de uma vez, só entram lotes do mesmo tipo e unidade: a quantidade planejada continua valendo.
  const lotes = lotesDe(estoque, v.loteId).filter(({ p, l }) => !grupo || l.id === v.loteId || (p.tipo === v.tipo && p.unit === v.unidade));
  const doEstoque = Boolean(v.loteId);
  const escolher = (id: string) => {
    const x = lotes.find((y) => y.l.id === id);
    if (!x) return onChange({ loteId: undefined, lote: "", validade: "" });
    onChange({ loteId: id, tipo: x.p.tipo || v.tipo, produto: [x.p.name, x.p.brand].filter(Boolean).join(" · "), unidade: x.p.unit, lote: x.l.lote, validade: x.l.validade });
  };
  return (
  <div className="es-campos es-ponto-campos">
    {(lotes.length > 0 || doEstoque) && (
      <div className="es-campo inj-estoque">
        <label className="field-label" htmlFor={`${prefixo}-est`}>Do estoque</label>
        <select id={`${prefixo}-est`} className="select" value={v.loteId || ""} onChange={(e) => escolher(e.target.value)}>
          <option value="">Digitar à mão (não dá baixa)</option>
          {doEstoque && !lotes.some((x) => x.l.id === v.loteId) && <option value={v.loteId}>{[v.produto, v.lote && `lote ${v.lote}`].filter(Boolean).join(" · ")}</option>}
          {lotes.map(({ p, l }) => <option key={l.id} value={l.id}>{[p.name, l.lote ? `lote ${l.lote}` : "sem lote", `${numeroBr(l.saldo)} ${p.unit}`, l.situacao === "vencido" ? "VENCIDO" : l.validade && `val. ${mesBr(l.validade)}`].filter(Boolean).join(" · ")}</option>)}
        </select>
      </div>
    )}
    {!grupo && <div className="es-campo">
      <label className="field-label" htmlFor={`${prefixo}-tipo`}>Tipo</label>
      <select id={`${prefixo}-tipo`} className="select" disabled={doEstoque} value={v.tipo} onChange={(e) => { const t = pontoTipo(e.target.value as Padrao["tipo"]); onChange({ tipo: t.id, unidade: t.unidade }); }}>
        {PONTO_TIPOS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </div>}
    <div className="es-campo">
      <label className="field-label" htmlFor={`${prefixo}-prod`}>Produto</label>
      <input id={`${prefixo}-prod`} className="input" disabled={doEstoque} maxLength={120} value={v.produto} onChange={(e) => onChange({ produto: e.target.value })} placeholder="Marca" />
    </div>
    {!grupo && <div className="es-campo es-dose">
      <label className="field-label" htmlFor={`${prefixo}-dose`}>Quantidade</label>
      <div>
        <Dose id={`${prefixo}-dose`} valor={v.dose} onChange={(dose) => onChange({ dose })} />
        <select className="select" aria-label="Unidade" disabled={doEstoque} value={v.unidade} onChange={(e) => onChange({ unidade: e.target.value as Padrao["unidade"] })}>
          {["U", "mL", "mg", "un"].map((u) => <option key={u}>{u}</option>)}
        </select>
      </div>
    </div>}
    <div className="es-campo">
      <label className="field-label" htmlFor={`${prefixo}-plano`}>Plano de aplicação</label>
      <select id={`${prefixo}-plano`} className="select" value={v.plano} onChange={(e) => onChange({ plano: e.target.value })}>
        <option value="">Não informado</option>
        {PLANOS_APLICACAO.map((p) => <option key={p}>{p}</option>)}
      </select>
    </div>
    <div className="es-campo">
      <label className="field-label" htmlFor={`${prefixo}-lote`}>Lote (opcional)</label>
      <input id={`${prefixo}-lote`} className="input mono" disabled={doEstoque} maxLength={60} value={v.lote} onChange={(e) => onChange({ lote: e.target.value })} />
    </div>
    <div className="es-campo">
      <label className="field-label" htmlFor={`${prefixo}-val`}>Validade (opcional)</label>
      <input id={`${prefixo}-val`} className="input" disabled={doEstoque} type="month" value={v.validade} onChange={(e) => onChange({ validade: e.target.value })} />
    </div>
  </div>
  );
};

const TabelaPontos: React.FC<{ pontos: PontoInjetavel[]; sel?: number | null; onSel?: (i: number) => void; onDel?: (i: number) => void }> = ({ pontos, sel = null, onSel, onDel }) => (
  <ol className="es-pontos">
    {pontos.map((p, i) => (
      <li key={i} className={sel === i ? "is-on" : ""}>
        <span className="es-pin" style={{ background: pontoTipo(p.tipo).cor }}>{i + 1}</span>
        <button type="button" className="es-ponto-nome" onClick={() => onSel?.(i)} disabled={!onSel}>
          <strong>{p.label}</strong>
          <span>{[p.produto || (p.previsto ? `${p.previsto} (falta o produto)` : pontoTipo(p.tipo).label), doseTexto(p), p.plano, p.lote && `lote ${p.lote}`, p.nota].filter(Boolean).join(" · ")}</span>
        </button>
        {onDel && <button type="button" className="pulso-icon-btn" onClick={() => onDel(i)} aria-label={`Tirar o ponto ${i + 1}`}><Trash2 size={14} /></button>}
      </li>
    ))}
  </ol>
);

const nomeDoMapa = (m: MapaInjetaveis) => m.title || (m.area === "facial" ? "Mapa facial" : "Mapa corporal");
/** Rascunho a partir de um mapa gravado. Os faciais de antes passam para a cabeça do planejamento 3D. */
const rascunhoDe = (m: MapaInjetaveis): Rascunho => {
  const antigo = m.area === "facial" && m.modelo !== "rosto";
  return { id: m.id, area: m.area, modelo: m.area === "facial" ? "rosto" : "", convertido: antigo, encaixar: antigo, title: m.title, notes: m.notes, pontos: antigo ? m.pontos.map(doModeloAntigo) : m.pontos };
};

const AVISO_ANTIGO = "Este mapa foi feito em um modelo antigo. No rosto novo, as posições são aproximadas.";

/** O mapa em PDF, com as fotos do 3D: baixar ou mandar pelo WhatsApp do paciente. */
const EnviarMapa: React.FC<{ mapa: MapaInjetaveis; phone?: string | null; sem3d: boolean; ver: (captura: React.MutableRefObject<(() => Promise<ImagemMapa[]>) | null>) => React.ReactNode; onClose: () => void }> = ({ mapa, phone, sem3d, ver, onClose }) => {
  const captura = useRef<(() => Promise<ImagemMapa[]>) | null>(null);
  const [observacoes, setObservacoes] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [busy, setBusy] = useState<"" | "pdf" | "wa">("");
  const [envio, setEnvio] = useState<ArquivoEnviado | null>(null);
  const [err, setErr] = useState("");
  const temObs = Boolean(mapa.notes) || mapa.pontos.some((p) => p.nota);
  const corpo = async () => {
    if (!captura.current && !sem3d) throw new Error("Espere o mapa 3D terminar de abrir.");
    const fotos = (await captura.current?.()) || [];
    return { observacoes, imagens: await Promise.all(fotos.map(async (f) => ({ titulo: f.titulo, jpeg: await fileToBase64(f.jpeg as File) }))) };
  };
  const fazer = async (qual: "pdf" | "wa", fn: () => Promise<void>) => {
    setBusy(qual);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const baixar = () =>
    void fazer("pdf", async () => {
      const url = URL.createObjectURL(await api.injetaveis.pdf(mapa.id, await corpo()));
      const a = document.createElement("a");
      a.href = url;
      a.download = "mapa-de-injetaveis.pdf";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  return (
    <Janela larga titulo="Enviar mapa ao paciente" sub={nomeDoMapa(mapa)} onClose={onClose}>
      <div className="at-modal-body">
        {ver(captura)}
        <p className="field-hint">O PDF leva as fotos do mapa, os produtos, as doses e os lotes.</p>
        {temObs && <label className="es-check"><input type="checkbox" checked={observacoes} onChange={(e) => setObservacoes(e.target.checked)} /> Incluir as observações da equipe</label>}
        {err && <p className="anx-err" role="alert">{err}</p>}
        {envio && <AvisoArquivo nome="O mapa" envio={envio} baixar={baixar} />}
        {confirmar ? (
          <div className="pg-acoes">
            <p>Enviar o mapa para {phone}?</p>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmar(false)}>Voltar</button>
            <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void fazer("wa", async () => { setEnvio(await api.injetaveis.enviar(mapa.id, await corpo())); setConfirmar(false); })}>
              {busy === "wa" ? <Loader2 size={16} className="wa-spin" /> : <Send size={16} />} Enviar
            </button>
          </div>
        ) : (
          <div className="pg-acoes">
            <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={baixar}>{busy === "pdf" ? <Loader2 size={16} className="wa-spin" /> : <Download size={16} />} Baixar PDF</button>
            <button type="button" className="btn btn-primary" disabled={!phone || Boolean(busy)} onClick={() => { setEnvio(null); setConfirmar(true); }}><MessageCircle size={16} /> Enviar pelo WhatsApp</button>
            {!phone && <p className="field-hint">Para enviar, cadastre o telefone do paciente.</p>}
          </div>
        )}
      </div>
    </Janela>
  );
};

/** Mapa de injetáveis: planejador facial e corporal em 3D. */
export const InjetaveisPanel: React.FC<{ patientId: string; phone?: string | null; appointmentId?: string; inicial?: { id: string; fora: number } | null; onInicial?: () => void }> = ({ patientId, phone, appointmentId, inicial, onInicial }) => {
  const [lista, setLista] = useState<MapaInjetaveis[] | null>(null);
  const [r, setR] = useState<Rascunho | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [padrao, setPadrao] = useState<Padrao>(PADRAO);
  const [sel, setSel] = useState<number | null>(null);
  const [foco, setFoco] = useState<{ regiao: string; n: number } | null>(null);
  const [sem3d, setSem3d] = useState(false);
  const [enviar, setEnviar] = useState<MapaInjetaveis | null>(null);
  const [temRosto, setTemRosto] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [sujo, setSujo] = useState(false);
  const [estoque, setEstoque] = useState<EstoqueProduto[]>([]);
  // Sem estoque carregado, o mapa continua funcionando com o produto digitado à mão.
  const loadEstoque = useCallback(() => api.estoque.ver().then((e) => setEstoque(e.produtos), () => undefined), []);
  useEffect(() => void loadEstoque(), [loadEstoque]);

  const load = useCallback(async () => {
    try {
      setLista((await api.injetaveis.listar(patientId)).mapas);
    } catch (e) {
      setErr(erroTexto(e, "Não foi possível carregar os mapas."));
      setLista((l) => l || []);
    }
  }, [patientId]);
  useEffect(() => {
    setLista(null);
    setR(null);
    setAberto(null);
    setEnviar(null);
    setTemRosto(false);
    let vivo = true;
    api.planejamento3d.listar(patientId).then((x) => vivo && setTemRosto(Boolean(x.rostoEm)), () => undefined);
    void load();
    return () => { vivo = false; };
  }, [load, patientId]);
  const lerRosto = useCallback(async () => (await api.planejamento3d.lerRosto(patientId)).arrayBuffer(), [patientId]);

  const abrir = (x: Rascunho) => {
    setR(x);
    setSel(null);
    setFoco(null);
    setErr("");
    setSujo(false);
    setAberto(null);
    setFora(0);
  };
  // Mapa que acabou de vir do planejamento 3D: já abre para escolher produto e lote.
  const [fora, setFora] = useState(0);
  useEffect(() => {
    if (!inicial || !lista) return;
    const m = lista.find((x) => x.id === inicial.id && x.status === "planejado");
    if (m) {
      abrir(rascunhoDe(m));
      setFora(inicial.fora);
    }
    onInicial?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inicial, lista]);
  const repetir = (m: MapaInjetaveis) => {
    const x = rascunhoDe(m);
    abrir({ ...x, id: null, notes: "", pontos: x.pontos.map((p) => ({ ...p, lote: "", validade: "", loteId: undefined })) });
  };
  const muda = (x: Partial<Rascunho>) => {
    setR((v) => (v ? { ...v, ...x } : v));
    setSujo(true);
  };
  const mudaPonto = (i: number, x: Partial<PontoInjetavel>) => r && muda({ pontos: r.pontos.map((p, k) => (k === i ? { ...p, ...x } : p)) });
  const adicionar = (n: NovoPonto) => {
    if (!r) return;
    if (r.pontos.length >= 200) return setErr("São no máximo 200 pontos por mapa.");
    muda({ pontos: [...r.pontos, { ...n, ...padrao, nota: "" }] });
    setSel(r.pontos.length);
  };
  const tirar = (i: number) => {
    if (!r) return;
    muda({ pontos: r.pontos.filter((_, k) => k !== i) });
    setSel(null);
  };

  const fazer = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
      return false;
    } finally {
      setBusy("");
    }
  };
  const salvar = async (aplicar: boolean) => {
    if (!r) return;
    if (aplicar && !window.confirm("Registrar como aplicado? Depois disso o mapa vira registro do prontuário e não muda mais.")) return;
    const corpo = { area: r.area, modelo: r.modelo, title: r.title, notes: r.notes, pontos: r.pontos };
    const ok = await fazer("salvar", async () => {
      const { mapa } = r.id ? await api.injetaveis.salvar(r.id, { ...corpo, ...(appointmentId ? { appointmentId } : {}) }) : await api.injetaveis.criar({ ...corpo, patientId, appointmentId });
      // Se o "aplicar" falhar, o próximo clique continua neste mesmo mapa em vez de criar outro.
      setR((v) => (v ? { ...v, id: mapa.id } : v));
      setSujo(false);
      if (!aplicar) return;
      try {
        await api.injetaveis.aplicar(mapa.id);
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "STOCK_CONFIRM") throw e;
        if (!window.confirm(`Confira o estoque:\n\n${e.message}\n\nRegistrar a aplicação mesmo assim?`)) throw new Error("Aplicação não registrada. O planejamento ficou salvo.");
        await api.injetaveis.aplicar(mapa.id, true);
      }
      void loadEstoque();
    });
    if (ok) setR(null);
  };
  const fechar = () => {
    if (!sujo || window.confirm("Sair sem salvar o mapa?")) setR(null);
  };

  // Mesmo nome com outro tipo ou unidade é outro item.
  const itemDe = (p: PontoInjetavel) => `${p.previsto}|${p.tipo}|${p.unidade}`;
  const grupos = [...new Set((r?.pontos || []).filter((p) => p.previsto).map(itemDe))];
  const mudaGrupo = (item: string, x: Partial<Padrao>) => r && muda({ pontos: r.pontos.map((p) => (p.previsto && itemDe(p) === item ? { ...p, ...x } : p)) });
  const ponto = r && sel !== null ? r.pontos[sel] : null;
  const regioes = !r ? [] : r.modelo === "rosto" ? (Object.keys(ZONAS_ROSTO) as ZonaRosto[]).map((id) => ({ id, label: ZONAS_ROSTO[id], region: regiaoNoRosto(id) })) : REGIOES.filter((x) => x.area === r.area).map((x) => ({ id: x.id, label: x.label, region: x.id }));
  const mapa3d = (x: { area: "facial" | "corporal"; modelo: string; pontos: PontoInjetavel[]; encaixar?: boolean }, editavel: boolean, captura?: React.MutableRefObject<(() => Promise<ImagemMapa[]>) | null>) =>
    sem3d ? (
      <p className="es-caixa">O 3D não abre neste computador. {editavel ? "Clique nas regiões abaixo para marcar os pontos." : "A lista de pontos está abaixo."}</p>
    ) : (
      <Suspense fallback={<div className="b3 b3-wait">Abrindo o modelo 3D…</div>}>
        {x.modelo === "rosto" ? (
          <MapaRosto3D
            key={editavel ? "ed" : "ver"}
            pontos={x.pontos}
            selecionado={editavel ? sel : null}
            foco={editavel ? foco : null}
            readOnly={!editavel}
            encaixar={x.encaixar}
            onEncaixar={(pontos) => setR((v) => (v ? { ...v, pontos, encaixar: false } : v))}
            lerRosto={temRosto ? lerRosto : undefined}
            captura={captura}
            onAdd={editavel ? adicionar : undefined}
            onSelect={editavel ? setSel : undefined}
            onFail={() => setSem3d(true)}
          />
        ) : <Mapa3D
          captura={captura}
          key={`${x.area}-${editavel ? "ed" : "ver"}`}
                    pontos={x.pontos}
          selecionado={editavel ? sel : null}
          foco={editavel ? foco : null}
          readOnly={!editavel}
          onAdd={editavel ? adicionar : undefined}
          onSelect={editavel ? setSel : undefined}
          onFail={() => setSem3d(true)}
        />}
      </Suspense>
    );

  return (
    <section className="p360-section" aria-label="Mapa de injetáveis">
      <div className="asp-topo">
        <div>
          <h3>Mapa de injetáveis</h3>
          <p>Marque no 3D onde aplicar, com produto, dose e lote.</p>
        </div>
        {!r && (
          <div className="asp-linha">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => abrir({ id: null, area: "facial", modelo: "rosto", title: "", notes: "", pontos: [] })}><Plus size={14} /> Mapa facial</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => abrir({ id: null, area: "corporal", modelo: "", title: "", notes: "", pontos: [] })}><Plus size={14} /> Mapa corporal</button>
          </div>
        )}
      </div>

      {r && (
        <div className="es-editor">
          <div className="es-editor-3d">
            {mapa3d(r, true)}
            <div className="es-opcoes es-regioes" role="group" aria-label={sem3d ? "Marcar ponto na região" : "Ir para a região"}>
              {regioes.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className={`ex-chip${foco?.regiao === x.id && !sem3d ? " is-on" : ""}`}
                  onClick={() => (sem3d ? adicionar({ x: 0, y: 0, z: 0, region: x.region, label: x.label }) : setFoco((f) => ({ regiao: x.id, n: (f?.n || 0) + 1 })))}
                >
                  {x.label}
                </button>
              ))}
            </div>
          </div>
          <div className="es-editor-lado">
            <div className="es-campo">
              <label className="field-label" htmlFor="inj-titulo">Nome do mapa</label>
              <input id="inj-titulo" className="input" maxLength={140} value={r.title} onChange={(e) => muda({ title: e.target.value })} placeholder={r.area === "facial" ? "Ex.: Toxina terço superior" : "Ex.: Bioestimulador glúteo"} />
            </div>

            {r.convertido && <p className="es-caixa">Este mapa foi feito no modelo de rosto antigo. Os pontos passaram para o novo em posição aproximada: confira cada um antes de salvar.</p>}
            {grupos.length > 0 && (
              <div className="es-caixa">
                <strong>Produto de cada item</strong>
                <span className="es-fraco">Vale para todos os pontos do item.</span>
                {fora > 0 && <span className="es-fraco">{fora === 1 ? "1 marcação ficou" : `${fora} marcações ficaram`} só no planejamento, por não ser injetável.</span>}
                {grupos.map((g, i) => {
                  const doGrupo = r.pontos.filter((p) => p.previsto && itemDe(p) === g);
                  const v = doGrupo[0];
                  const outraUnidade = !v.loteId && lotesDe(estoque).some(({ p }) => p.tipo === v.tipo && p.unit !== v.unidade) && !lotesDe(estoque).some(({ p }) => p.tipo === v.tipo && p.unit === v.unidade);
                  return (
                    <fieldset key={g} className="es-campo inj-grupo">
                      <legend>{v.previsto} · {doGrupo.length} {doGrupo.length === 1 ? "ponto" : "pontos"}</legend>
                      <CamposPonto grupo prefixo={`gr${i}`} estoque={estoque} v={v} onChange={(x) => mudaGrupo(g, x)} />
                      {outraUnidade && <span className="es-fraco">O estoque controla este produto em outra unidade, não em {v.unidade}. Escolha o lote em cada ponto e confira a quantidade.</span>}
                    </fieldset>
                  );
                })}
              </div>
            )}
            {ponto && sel !== null ? (
              <div className="es-caixa">
                <div className="es-linha-topo">
                  <strong><span className="es-pin" style={{ background: pontoTipo(ponto.tipo).cor }}>{sel + 1}</span> {ponto.label}</strong>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSel(null)}>Pronto</button>
                </div>
                {/* O que muda aqui também vale para os próximos pontos. */}
                <CamposPonto prefixo="pt" estoque={estoque} v={ponto} onChange={(x) => { mudaPonto(sel, x); setPadrao((p) => ({ ...p, ...x })); }} />
                <div className="es-campo">
                  <label className="field-label" htmlFor="pt-nota">Observação do ponto</label>
                  <input id="pt-nota" className="input" maxLength={300} value={ponto.nota} onChange={(e) => mudaPonto(sel, { nota: e.target.value })} />
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => tirar(sel)}><Trash2 size={14} /> Tirar este ponto</button>
              </div>
            ) : (
              <div className="es-caixa">
                <strong>Próximos pontos</strong>
                <CamposPonto prefixo="pd" estoque={estoque} v={padrao} onChange={(x) => setPadrao((p) => ({ ...p, ...x }))} />
              </div>
            )}

            <Totais pontos={r.pontos} />
            {r.pontos.length === 0 ? <p className="asp-vazio">Nenhum ponto marcado ainda.</p> : <TabelaPontos pontos={r.pontos} sel={sel} onSel={setSel} onDel={tirar} />}
            <div className="es-campo">
              <label className="field-label" htmlFor="inj-notas">Observações</label>
              <textarea id="inj-notas" className="input" rows={2} maxLength={2000} value={r.notes} onChange={(e) => muda({ notes: e.target.value })} />
            </div>
            {err && <p className="anx-err" role="alert">{err}</p>}
            <div className="asp-linha">
              <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy) || !r.pontos.length} onClick={() => void salvar(false)}><Save size={14} /> Salvar planejamento</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy) || !r.pontos.length} onClick={() => void salvar(true)}>
                {busy ? <Loader2 size={14} className="wa-spin" /> : <Check size={14} />} Registrar aplicação
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={fechar}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
      {!r && err && <p className="anx-err" role="alert">{err}</p>}

      {lista === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : lista.length === 0 ? (
        !r && <p className="asp-vazio">Nenhum mapa ainda.</p>
      ) : (
        !r && (
          <ul className="es-lista">
            {lista.map((m) => (
              <li key={m.id} className="es-card es-card-corpo">
                <div className="es-linha-topo">
                  <button type="button" className="es-card-nome es-link" onClick={() => setAberto(aberto === m.id ? null : m.id)} aria-expanded={aberto === m.id}>
                    <strong>{nomeDoMapa(m)}</strong>
                    <span>{m.status === "aplicado" ? `Aplicado em ${dataHora(m.appliedAt)} por ${m.appliedBy}${m.appliedRegistry ? ` (${m.appliedRegistry})` : ""}` : `Planejado em ${dataHora(m.createdAt)} por ${m.createdBy}`}</span>
                  </button>
                  <span className={`badge ${m.status === "aplicado" ? "badge-ok" : "badge-warn"}`}>{m.status === "aplicado" ? "Aplicado" : "Planejado"}</span>
                </div>
                <Totais pontos={m.pontos} />
                {aberto === m.id && (
                  <>
                    {mapa3d(rascunhoDe(m), false)}
                    {rascunhoDe(m).convertido && <p className="field-hint">{AVISO_ANTIGO}</p>}
                    <TabelaPontos pontos={m.pontos} />
                    {m.notes && <p className="es-notas">{m.notes}</p>}
                  </>
                )}
                <div className="asp-linha">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(aberto === m.id ? null : m.id)}>{aberto === m.id ? "Fechar" : "Ver mapa"}</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setAberto(null); setEnviar(m); }}><MessageCircle size={14} /> Enviar pelo WhatsApp</button>
                  {m.status === "planejado" && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => abrir(rascunhoDe(m))}><Pencil size={14} /> Editar ou aplicar</button>
                  )}
                  {/* Lote e validade mudam de um atendimento para o outro: não vêm na cópia. */}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => repetir(m)}><Copy size={14} /> Repetir</button>
                  {m.status === "aplicado" && <ApagarRegistro tipo="injetavel" id={m.id} nome={nomeDoMapa(m)} texto onApagado={() => void load()} />}
                  {m.status === "planejado" && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy === m.id} onClick={() => { if (window.confirm("Apagar este planejamento?")) void fazer(m.id, () => api.injetaveis.apagar(m.id)); }}><Trash2 size={14} /> Apagar</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )
      )}
      {enviar && <EnviarMapa mapa={enviar} phone={phone} sem3d={sem3d} ver={(captura) => mapa3d(rascunhoDe(enviar), false, captura)} onClose={() => setEnviar(null)} />}
    </section>
  );
};
