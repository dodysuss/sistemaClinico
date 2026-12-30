import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Pencil, Plus, Syringe, Trash2, X } from "lucide-react";
import { api, type Planejamento3d } from "../../lib/api";
import { aparenciaAtual, clinicaAtual, corDeTexto } from "../../lib/aparencia";
import { misturar } from "../../lib/paleta";
import { dataHora, erroTexto } from "../../lib/estetica";

/** Nome da clínica e cores do PDF que a ferramenta monta: os mesmos dos outros documentos. */
const documentoDaClinica = (): Ponte["documento"] => {
  const [a, c] = [aparenciaAtual(), clinicaAtual()];
  return { clinica: c?.name || "", contato: [c?.phone, c?.email].filter(Boolean).join(" · "), cor: a.cor, texto: corDeTexto(a.cor), fundo: a.caixas === "contorno" ? "#ffffff" : misturar(a.cor, "#ffffff", 0.88), linha: misturar(a.cor, "#d9d6df", 0.8), caixas: a.caixas !== "sem" };
};

/** O que a ferramenta (pasta planejamento/, src/app/ponte.ts) lê e chama. Só existe enquanto ela está aberta. */
interface Ponte {
  tema: "light" | "dark";
  paciente: string;
  profissional: string;
  plano: unknown;
  temRosto: boolean;
  servicos: unknown[];
  documento: { clinica: string; contato: string; cor: string; texto: string; fundo: string; linha: string; caixas: boolean };
  salvarPlano: (p: unknown) => void;
  lerRosto: () => Promise<ArrayBuffer>;
  salvarRosto: (b: Uint8Array) => Promise<void>;
  apagarRosto: () => Promise<void>;
}
declare global {
  interface Window {
    planejamento3d?: Ponte;
  }
}

type Aberto = { plan: Planejamento3d; plano: unknown; profissional: string; temRosto: boolean; servicos: unknown[] };

const Editor: React.FC<{ aberto: Aberto; patientId: string; patientName: string; onClose: () => void }> = ({ aberto, patientId, patientName, onClose }) => {
  const [titulo, setTitulo] = useState(aberto.plan.title);
  const [estado, setEstado] = useState<"salvo" | "salvando" | "erro">("salvo");
  const [err, setErr] = useState("");
  const [pronto, setPronto] = useState(false);
  const versao = useRef(aberto.plan.version);
  const pendente = useRef<{ plano?: unknown; title?: string } | null>(null);
  const timer = useRef(0);
  const fila = useRef<Promise<boolean>>(Promise.resolve(true));

  /** Um envio de cada vez, sempre com a última versão do que mudou. */
  const enviar = useCallback(() => {
    window.clearTimeout(timer.current);
    fila.current = fila.current.then(async () => {
      const corpo = pendente.current;
      if (!corpo) return true;
      pendente.current = null;
      try {
        const { planejamento } = await api.planejamento3d.salvar(aberto.plan.id, { ...corpo, version: versao.current });
        versao.current = planejamento.version;
        if (!pendente.current) setEstado("salvo");
        setErr("");
        return true;
      } catch (e) {
        pendente.current = { ...corpo, ...(pendente.current || {}) };
        setEstado("erro");
        setErr(erroTexto(e, "Não foi possível salvar. Confira a conexão."));
        return false;
      }
    });
    return fila.current;
  }, [aberto.plan.id]);
  const mudou = useCallback((x: { plano?: unknown; title?: string }) => {
    pendente.current = { ...(pendente.current || {}), ...x };
    setEstado("salvando");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void enviar(), 700);
  }, [enviar]);

  useEffect(() => {
    window.planejamento3d = {
      tema: document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
      paciente: patientName,
      profissional: aberto.profissional,
      plano: aberto.plano,
      temRosto: aberto.temRosto,
      servicos: aberto.servicos,
      documento: documentoDaClinica(),
      salvarPlano: (plano) => mudou({ plano }),
      lerRosto: async () => (await api.planejamento3d.lerRosto(patientId)).arrayBuffer(),
      salvarRosto: (b) => api.planejamento3d.salvarRosto(patientId, b),
      apagarRosto: async () => void (await api.planejamento3d.apagarRosto(patientId)),
    };
    setPronto(true);
    const sair = (e: BeforeUnloadEvent) => {
      if (pendente.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", sair);
    const rolagem = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("beforeunload", sair);
      document.body.style.overflow = rolagem;
      delete window.planejamento3d;
      if (pendente.current) void enviar();
    };
    // Abre uma vez por planejamento: o que muda depois já está na ferramenta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fechar = async () => {
    if ((await enviar()) || window.confirm("As últimas mudanças não foram salvas. Fechar mesmo assim?")) {
      pendente.current = null;
      onClose();
    }
  };

  return createPortal(
    <div className="p3d" role="dialog" aria-modal="true" aria-label={`Planejamento 3D de ${patientName}`}>
      <header className="p3d-topo">
        <input className="input" aria-label="Nome do planejamento" placeholder="Nome do planejamento" maxLength={140} value={titulo} onChange={(e) => { setTitulo(e.target.value); mudou({ title: e.target.value }); }} />
        <span className="p3d-paciente">{patientName}</span>
        <span className={`p3d-estado${estado === "erro" ? " is-err" : ""}`} role="status">{estado === "salvando" ? "Salvando…" : estado === "salvo" ? "Salvo na ficha" : "Não salvo"}</span>
        <button type="button" className="pulso-icon-btn" onClick={() => void fechar()} aria-label="Fechar o planejamento"><X size={18} /></button>
      </header>
      {err && (
        <p className="anx-err p3d-erro" role="alert">{err} <button type="button" className="btn btn-ghost btn-sm" onClick={() => void enviar()}>Tentar de novo</button></p>
      )}
      {pronto && <iframe title="Planejamento facial 3D" src="/planejamento/index.html" allow="camera; screen-wake-lock" />}
    </div>,
    document.body,
  );
};

/** Planejamentos faciais do paciente: a lista na ficha e a ferramenta 3D em tela cheia. */
export const Planejamento3dPanel: React.FC<{ patientId: string; patientName: string; appointmentId?: string; onInjetaveis: (m: { id: string; fora: number }) => void }> = ({ patientId, patientName, appointmentId, onInjetaveis }) => {
  const [lista, setLista] = useState<Planejamento3d[] | null>(null);
  const [rostoEm, setRostoEm] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const r = await api.planejamento3d.listar(patientId);
    setLista(r.planejamentos);
    setRostoEm(r.rostoEm);
    return r;
  }, [patientId]);
  useEffect(() => {
    load().catch((e) => { setLista([]); setErr(erroTexto(e, "Não foi possível carregar os planejamentos.")); });
  }, [load]);

  const fazer = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroTexto(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const abrir = async (id: string) => {
    const [r, l] = await Promise.all([api.planejamento3d.abrir(id), load()]);
    setAberto({ plan: r.planejamento, plano: r.plano, profissional: r.profissional, temRosto: Boolean(l.rostoEm), servicos: r.servicos });
  };

  const levar = async (p: Planejamento3d) => {
    let outro = false;
    if (p.mapa) {
      const aplicado = p.mapa.status === "aplicado";
      outro = window.confirm(aplicado ? `Este planejamento já foi aplicado em ${dataHora(p.mapa.appliedAt)}. Registrar uma nova aplicação?` : "Este planejamento já está em Injetáveis.\n\nOK: criar outro com as marcações de agora.\nCancelar: abrir o que já existe.");
      if (!outro) return aplicado ? undefined : onInjetaveis({ id: p.mapa.id, fora: 0 });
    }
    const r = await api.planejamento3d.levarParaInjetaveis(p.id, { appointmentId, outro });
    onInjetaveis({ id: r.mapaId, fora: r.fora });
  };

  return (
    <section className="p360-section" aria-label="Planejamento 3D">
      <div className="asp-topo">
        <div>
          <h3>Planejamento 3D</h3>
          <p>Desenhe no rosto em 3D os pontos, linhas e regiões, com produto e dose, e baixe o PDF.</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(busy)} onClick={() => void fazer("novo", async () => abrir((await api.planejamento3d.criar(patientId, "")).planejamento.id))}>
          {busy === "novo" ? <Loader2 size={14} className="wa-spin" /> : <Plus size={14} />} Novo planejamento
        </button>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      {rostoEm && (
        <div className="es-item">
          <span className="es-card-nome"><strong>Rosto do paciente em 3D</strong><span>Feito em {dataHora(rostoEm)}</span></span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => { if (window.confirm("Apagar o rosto em 3D deste paciente? Os planejamentos continuam, no modelo genérico.")) void fazer("rosto", async () => { await api.planejamento3d.apagarRosto(patientId); await load(); }); }}><Trash2 size={14} /> Apagar rosto</button>
        </div>
      )}
      {lista === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : lista.length === 0 ? (
        <p className="asp-vazio">Nenhum planejamento ainda.</p>
      ) : (
        <ul className="es-lista">
          {lista.map((p) => (
            <li key={p.id} className="es-item">
              <span className="es-card-nome">
                <strong>{p.title || "Planejamento sem nome"}</strong>
                <span>{p.marcas} {p.marcas === 1 ? "marcação" : "marcações"} · {dataHora(p.updatedAt)} · {p.updatedBy}</span>
                {p.mapa && <span>{p.mapa.status === "aplicado" ? `Aplicado em ${dataHora(p.mapa.appliedAt)}` : "Em Injetáveis, falta aplicar"}</span>}
              </span>
              <span className="asp-linha">
                <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => void fazer(p.id, () => abrir(p.id))}>{busy === p.id ? <Loader2 size={14} className="wa-spin" /> : <Pencil size={14} />} Abrir</button>
                {p.marcas > 0 && <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(busy)} onClick={() => void fazer(`i${p.id}`, () => levar(p))}><Syringe size={14} /> Registrar aplicação</button>}
                <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(busy)} onClick={() => { if (window.confirm(`Apagar “${p.title || "Planejamento sem nome"}”?`)) void fazer(`x${p.id}`, async () => { await api.planejamento3d.apagar(p.id); await load(); }); }}><Trash2 size={14} /> Apagar</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {aberto && <Editor aberto={aberto} patientId={patientId} patientName={patientName} onClose={() => { setAberto(null); void load().catch(() => undefined); }} />}
    </section>
  );
};
