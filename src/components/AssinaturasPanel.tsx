import React, { useCallback, useEffect, useRef, useState } from "react";
import { Copy, FileSignature, FileText, Loader2, MessageCircle, Send, ShieldCheck, Upload, X } from "lucide-react";
import { api, ApiError, formatCurrency, type Assinatura, type AssinaturaEnvio, type Modelo, type VendaDoContrato } from "../lib/api";
import { buildComprovanteHtml } from "../lib/comprovante-a4";
import { openHtmlPrintWindow } from "../lib/a4-print";
import { fileToBase64 } from "./ExamesPanel";
import { CamposForm } from "./ficha/CamposForm";

const STATUS: Record<Assinatura["status"], { l: string; c: string }> = {
  pendente: { l: "Aguardando", c: "badge-warn" },
  visualizado: { l: "Aberto pelo paciente", c: "badge-info" },
  assinado: { l: "Assinado", c: "badge-ok" },
  recusado: { l: "Recusado", c: "badge-err" },
  expirado: { l: "Venceu", c: "badge-neutral" },
  cancelado: { l: "Cancelado", c: "badge-neutral" },
};

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const erroDe = (e: unknown, padrao: string) => (e instanceof ApiError || e instanceof Error ? e.message : padrao);

function detalhe(a: Assinatura) {
  if (a.status === "assinado") return `Assinado por ${a.signerName} em ${quando(a.signedAt)}`;
  if (a.status === "recusado") return `Recusado em ${quando(a.declinedAt)}${a.declineReason ? `: ${a.declineReason}` : ""}`;
  if (a.blocked) return "Bloqueado: muitas tentativas com dados errados. Mande um novo link.";
  if (a.status === "expirado") return `Venceu em ${quando(a.expiresAt)}`;
  if (a.status === "cancelado") return `Criado em ${quando(a.createdAt)} por ${a.createdBy}`;
  return a.sentAt ? `Enviado em ${quando(a.sentAt)} · vale até ${quando(a.expiresAt)}` : "Ainda não foi enviado pelo WhatsApp";
}

/** Documentos e anamneses que o paciente responde e assina pelo celular, com selfie como prova. */
export const AssinaturasPanel: React.FC<{ patientId: string; clinical: boolean; aberto?: boolean }> = ({ patientId, clinical, aberto = false }) => {
  const [lista, setLista] = useState<Assinatura[] | null>(null);
  const [form, setForm] = useState(aberto);
  const [tipo, setTipo] = useState<"modelo" | "pdf" | "texto">("modelo");
  const [modelos, setModelos] = useState<Modelo[] | null>(null);
  const [modeloId, setModeloId] = useState("");
  const [valores, setValores] = useState<Record<string, unknown>>({});
  const [vendas, setVendas] = useState<VendaDoContrato[] | null>(null);
  const [vendaId, setVendaId] = useState("");
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [dias, setDias] = useState("7");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [envio, setEnvio] = useState<AssinaturaEnvio | null>(null);
  const [copiado, setCopiado] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setLista((await api.assinaturas.listar(patientId)).assinaturas);
    } catch (e) {
      setErr(erroDe(e, "Não foi possível carregar os documentos."));
      setLista((l) => l || []);
    }
  }, [patientId]);
  useEffect(() => {
    setLista(null);
    setVendas(null);
    setVendaId("");
    setEnvio(null);
    void load();
  }, [load]);

  const fazer = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(erroDe(e, "Não deu certo. Tente de novo."));
    } finally {
      setBusy("");
    }
  };
  const depoisDeEnviar = async (r: AssinaturaEnvio) => {
    setEnvio(r);
    setCopiado(false);
    await load();
  };

  useEffect(() => {
    if (!form || modelos) return;
    void api.modelos.listar()
      .then((r) => setModelos(r.modelos.filter((m) => m.kind !== "avaliacao" && m.kind !== "evolucao")))
      .catch((e) => { setErr(erroDe(e, "Não foi possível carregar os modelos.")); setModelos([]); });
  }, [form, modelos]);
  const modelo = modelos?.find((m) => m.id === modeloId);
  /** Anamnese vai direto para o paciente responder: não há texto para montar. */
  const ficha = tipo === "modelo" && modelo?.kind === "anamnese";
  const doPaciente = modelo?.fields.filter((f) => f.type !== "titulo" && !f.equipe).length || 0;
  const usaVenda = Boolean(modelo && /\{\{\s*venda\./i.test(modelo.body));
  // A mais nova já vem escolhida: o contrato costuma sair logo depois da venda.
  useEffect(() => {
    if (!form || !usaVenda || vendas) return;
    let vivo = true;
    api.modelos.vendas(patientId)
      .then((r) => { if (vivo) { setVendas(r.vendas); setVendaId(r.vendas[0]?.id || ""); } })
      .catch((e) => { if (vivo) { setErr(erroDe(e, "Não foi possível carregar as vendas.")); setVendas([]); } });
    return () => { vivo = false; };
  }, [form, usaVenda, vendas, patientId]);
  const montar = () =>
    void fazer("montar", async () => {
      const r = await api.modelos.preparar(modeloId, { patientId, valores, venda: usaVenda && vendaId ? vendaId : undefined });
      setTitulo(r.title);
      setTexto(r.text);
      setTipo("texto");
    });

  const enviar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (tipo === "modelo" && !ficha) return montar();
    if (tipo === "pdf" && !arquivo) return setErr("Escolha o PDF.");
    if (tipo === "texto" && /_{8,}/.test(texto) && !window.confirm("Ainda há lacunas (____) no texto. Enviar assim mesmo?")) return;
    void fazer("novo", async () => {
      const file = tipo === "pdf" && arquivo ? { name: arquivo.name, dataBase64: await fileToBase64(arquivo) } : undefined;
      const r = await api.assinaturas.criar(ficha ? { patientId, templateId: modeloId, days: Number(dias) } : { patientId, title: titulo, days: Number(dias), ...(file ? { file } : { text: texto }) });
      setForm(false);
      setTitulo("");
      setTexto("");
      setArquivo(null);
      setModeloId("");
      setValores({});
      setTipo("modelo");
      await depoisDeEnviar(r);
    });
  };

  const abrirDocumento = (a: Assinatura) =>
    void fazer(a.id, async () => {
      const url = URL.createObjectURL(await api.assinaturas.documento(a.id));
      const el = document.createElement("a");
      el.href = url;
      el.target = "_blank";
      el.rel = "noopener";
      if (a.kind !== "pdf") el.download = `${a.title}.txt`;
      el.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  const abrirComprovante = (a: Assinatura) =>
    void fazer(a.id, async () => {
      if (!openHtmlPrintWindow(buildComprovanteHtml(await api.assinaturas.comprovante(a.id)))) throw new Error("O navegador bloqueou a janela. Libere os pop-ups do sistema.");
    });

  return (
    <section className="p360-section asp" aria-label="Documentos para assinar">
      <div className="asp-topo">
        <div>
          <h3>Contratos e termos</h3>
          <p>O paciente recebe o link no WhatsApp, lê ou responde, assina com o dedo e tira uma selfie.</p>
        </div>
        {!form && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setVendas(null); setForm(true); setEnvio(null); setErr(""); }}>
            <FileSignature size={15} /> Enviar documento
          </button>
        )}
      </div>

      {form && (
        <form className="asp-form" onSubmit={enviar}>
          <div className="asp-tipo" role="group" aria-label="Tipo de documento">
            <button type="button" className={`btn btn-sm ${tipo === "modelo" ? "btn-primary" : "btn-ghost"}`} aria-pressed={tipo === "modelo"} onClick={() => setTipo("modelo")}>
              <FileSignature size={14} /> Usar um modelo
            </button>
            <button type="button" className={`btn btn-sm ${tipo === "pdf" ? "btn-primary" : "btn-ghost"}`} aria-pressed={tipo === "pdf"} onClick={() => setTipo("pdf")}>
              <Upload size={14} /> Arquivo PDF
            </button>
            <button type="button" className={`btn btn-sm ${tipo === "texto" ? "btn-primary" : "btn-ghost"}`} aria-pressed={tipo === "texto"} onClick={() => setTipo("texto")}>
              <FileText size={14} /> Escrever o texto
            </button>
          </div>
          {tipo === "modelo" && (
            modelos === null ? (
              <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
            ) : modelos.length === 0 ? (
              <p className="asp-vazio">Nenhum modelo ativo. A gestão cria em Modelos.</p>
            ) : (
              <>
                <div>
                  <label className="field-label" htmlFor="asp-modelo">O que enviar</label>
                  <select id="asp-modelo" className="select" value={modeloId} onChange={(e) => { setModeloId(e.target.value); setValores({}); }}>
                    <option value="">Escolha…</option>
                    {(["anamnese", "tcle", "contrato"] as const).filter((k) => modelos.some((m) => m.kind === k)).map((k) => (
                      <optgroup key={k} label={k === "anamnese" ? "Anamnese para o paciente responder" : k === "tcle" ? "Termos de consentimento" : "Contratos"}>
                        {modelos.filter((m) => m.kind === k).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </div>
                {usaVenda && (vendas === null ? <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Procurando as vendas…</p> : (
                  <div>
                    <label className="field-label" htmlFor="asp-venda">Venda deste contrato</label>
                    <select id="asp-venda" className="select" value={vendaId} onChange={(e) => setVendaId(e.target.value)}>
                      {vendas.map((v) => <option key={v.id} value={v.id}>{v.data.split("-").reverse().join("/")} · {v.nome} · {formatCurrency(v.totalCents)}</option>)}
                      <option value="">Nenhuma, preencho à mão</option>
                    </select>
                    {!vendas.length && <span className="field-hint">Nenhuma venda ou plano deste paciente. O texto sai com lacunas para completar.</span>}
                  </div>
                ))}
                {ficha && <p className="field-hint">{doPaciente === 1 ? "1 pergunta" : `${doPaciente} perguntas`}. As marcadas “Só a equipe responde” não vão. As respostas entram na aba Fichas, e só a equipe clínica lê.</p>}
                {modelo && !ficha && modelo.fields.length > 0 && <CamposForm campos={modelo.fields} valores={valores} onChange={setValores} prefixo="asp" />}
              </>
            )
          )}
          {tipo !== "modelo" && (
            <div>
              <label className="field-label" htmlFor="asp-titulo">Nome do documento</label>
              <input id="asp-titulo" className="input" maxLength={140} required placeholder="Ex.: Termo de consentimento" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
            </div>
          )}
          {tipo === "pdf" && (
            <div className="asp-linha">
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  if (f.size > 8 * 1024 * 1024) return setErr("O PDF passa de 8 MB.");
                  setErr("");
                  setArquivo(f);
                  if (!titulo) setTitulo(f.name.replace(/\.pdf$/i, "").slice(0, 140));
                }}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                <Upload size={14} /> {arquivo ? "Trocar PDF" : "Escolher PDF"}
              </button>
              <span className="field-hint">{arquivo ? arquivo.name : "Até 8 MB."}</span>
            </div>
          )}
          {tipo === "texto" && (
            <div>
              <label className="field-label" htmlFor="asp-texto">Texto</label>
              <textarea id="asp-texto" className="input" rows={14} maxLength={30000} value={texto} onChange={(e) => setTexto(e.target.value)} />
              <span className="field-hint">Leia com atenção antes de enviar. Dá para mudar o texto só para este paciente.</span>
            </div>
          )}
          {(tipo !== "modelo" || ficha) && (
            <div>
              <label className="field-label" htmlFor="asp-dias">O link vale por</label>
              <select id="asp-dias" className="select" value={dias} onChange={(e) => setDias(e.target.value)}>
                {[1, 3, 7, 15, 30].map((d) => (
                  <option key={d} value={d}>{d === 1 ? "1 dia" : `${d} dias`}</option>
                ))}
              </select>
            </div>
          )}
          <div className="asp-linha">
            {tipo === "modelo" && !ficha ? (
              <button type="submit" className="btn btn-primary btn-sm" disabled={!modeloId || Boolean(busy) || (usaVenda && vendas === null)}>
                {busy === "montar" ? <Loader2 size={15} className="wa-spin" /> : <FileText size={15} />} Montar o documento
              </button>
            ) : (
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy === "novo" || (ficha && !doPaciente)}>
                {busy === "novo" ? <Loader2 size={15} className="wa-spin" /> : <Send size={15} />} Enviar pelo WhatsApp
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(false)}>Cancelar</button>
          </div>
        </form>
      )}

      {err && <p className="anx-err" role="alert">{err}</p>}

      {envio && (
        <div className={`asp-aviso${envio.enviado && !envio.soLocal ? "" : " is-warn"}`} role="status">
          <p>
            <strong>{envio.enviado ? "Link enviado pelo WhatsApp." : `O WhatsApp da clínica não enviou: ${envio.erro}`}</strong>
            {!envio.enviado && " Copie o link ou envie pelo seu WhatsApp. Por segurança, ele não aparece de novo."}
          </p>
          {envio.soLocal ? (
            <p>Este link só abre neste computador. Para o paciente abrir, o sistema precisa de um endereço na internet (PULSO_PUBLIC_URL).</p>
          ) : (
            envio.semHttps && <p>O endereço do sistema está sem HTTPS: a câmera não abre direto na página e o paciente vai precisar usar “Tirar foto pelo celular”.</p>
          )}
          <div className="asp-linha">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(envio.link).then(() => setCopiado(true), () => setErr("Não deu para copiar o link."))}>
              <Copy size={14} /> {copiado ? "Copiado" : "Copiar link"}
            </button>
            {!envio.enviado && envio.whatsappUrl && (
              <a className="btn btn-ghost btn-sm" href={envio.whatsappUrl} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={14} /> Abrir no meu WhatsApp
              </a>
            )}
          </div>
        </div>
      )}

      {lista === null ? (
        <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : lista.length === 0 ? (
        !form && <p className="asp-vazio">Nenhum documento enviado ainda.</p>
      ) : (
        <ul className="asp-lista">
          {lista.map((a) => (
            <li key={a.id}>
              <div className="asp-info">
                <strong>{a.title}</strong>
                <span>
                  <span className={`badge ${STATUS[a.status].c}`}>{STATUS[a.status].l}</span> {detalhe(a)}
                </span>
              </div>
              <div className="asp-linha">
                {a.canOpen && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy === a.id} onClick={() => abrirDocumento(a)}>
                    <FileText size={14} /> Documento
                  </button>
                )}
                {a.status === "assinado" && clinical && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy === a.id} onClick={() => abrirComprovante(a)}>
                    <ShieldCheck size={14} /> Comprovante
                  </button>
                )}
                {["pendente", "visualizado", "expirado"].includes(a.status) && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy === a.id} onClick={() => void fazer(a.id, async () => depoisDeEnviar(await api.assinaturas.reenviar(a.id)))}>
                    <Send size={14} /> Novo link
                  </button>
                )}
                {["pendente", "visualizado"].includes(a.status) && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy === a.id}
                    onClick={() => {
                      if (window.confirm(`Cancelar "${a.title}"? O link do paciente para de funcionar.`)) void fazer(a.id, async () => { await api.assinaturas.cancelar(a.id); await load(); });
                    }}
                  >
                    <X size={14} /> Cancelar
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
