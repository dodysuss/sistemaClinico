import React, { useCallback, useEffect, useRef, useState } from "react";
import { Copy, FileSignature, FileText, Loader2, MessageCircle, Send, ShieldCheck, Upload, X } from "lucide-react";
import { api, ApiError, type Assinatura, type AssinaturaEnvio } from "../lib/api";
import { buildComprovanteHtml } from "../lib/comprovante-a4";
import { openHtmlPrintWindow } from "../lib/a4-print";
import { fileToBase64 } from "./ExamesPanel";
import "../styles/assinar.css";

const STATUS: Record<Assinatura["status"], { l: string; c: string }> = {
  pendente: { l: "Aguardando", c: "badge-warn" },
  visualizado: { l: "Aberto pelo paciente", c: "badge-info" },
  assinado: { l: "Assinado", c: "badge-ok" },
  recusado: { l: "Recusado", c: "badge-err" },
  expirado: { l: "Venceu", c: "badge-neutral" },
  cancelado: { l: "Cancelado", c: "badge-neutral" },
};

/** Pontos de partida: a clínica completa e revisa antes de enviar. */
const MODELOS: Array<{ id: string; label: string; titulo: string; texto: string }> = [
  {
    id: "procedimento",
    label: "Consentimento para procedimento",
    titulo: "Termo de consentimento para procedimento",
    texto:
      "Declaro que recebi explicações claras sobre o procedimento: [NOME DO PROCEDIMENTO].\n\nForam explicados o objetivo, como é feito, os benefícios esperados, os riscos e efeitos possíveis ([RISCOS]), as alternativas e os cuidados depois dele.\n\nPude fazer perguntas e todas foram respondidas. Sei que posso desistir a qualquer momento antes do procedimento, sem prejuízo do meu atendimento.\n\nInformei à equipe minhas alergias, doenças e medicamentos em uso.\n\nAutorizo a realização do procedimento.",
  },
  {
    id: "imagem",
    label: "Uso de imagem",
    titulo: "Autorização de uso de imagem",
    texto:
      "Autorizo a clínica a usar fotos e vídeos do meu tratamento para: [FINALIDADE, ex.: divulgação no site e nas redes sociais].\n\nA autorização é gratuita e vale por [PRAZO]. Posso cancelar quando quiser, avisando a clínica, que deixará de usar as imagens a partir do aviso.\n\nMeu nome [SERÁ / NÃO SERÁ] divulgado junto com as imagens.",
  },
];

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

/** Documentos que o paciente assina pelo celular, com selfie como prova. */
export const AssinaturasPanel: React.FC<{ patientId: string; clinical: boolean }> = ({ patientId, clinical }) => {
  const [lista, setLista] = useState<Assinatura[] | null>(null);
  const [form, setForm] = useState(false);
  const [tipo, setTipo] = useState<"pdf" | "texto">("pdf");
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

  const enviar = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (tipo === "pdf" && !arquivo) return setErr("Escolha o PDF.");
    if (tipo === "texto" && /\[[^\]]+\]/.test(texto)) return setErr("Complete os trechos entre [colchetes] antes de enviar.");
    void fazer("novo", async () => {
      const file = tipo === "pdf" && arquivo ? { name: arquivo.name, dataBase64: await fileToBase64(arquivo) } : undefined;
      const r = await api.assinaturas.criar({ patientId, title: titulo, days: Number(dias), ...(file ? { file } : { text: texto }) });
      setForm(false);
      setTitulo("");
      setTexto("");
      setArquivo(null);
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
      if (a.kind === "texto") el.download = `${a.title}.txt`;
      el.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  const abrirComprovante = (a: Assinatura) =>
    void fazer(a.id, async () => {
      if (!openHtmlPrintWindow(buildComprovanteHtml(await api.assinaturas.comprovante(a.id)))) throw new Error("O navegador bloqueou a janela. Libere os pop-ups do Pulso.");
    });

  return (
    <section className="p360-section asp" aria-label="Documentos para assinar">
      <div className="asp-topo">
        <div>
          <h3>Documentos para assinar</h3>
          <p>O paciente recebe o link no WhatsApp, lê, assina com o dedo e tira uma selfie.</p>
        </div>
        {!form && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setForm(true); setEnvio(null); setErr(""); }}>
            <FileSignature size={15} /> Enviar documento
          </button>
        )}
      </div>

      {form && (
        <form className="asp-form" onSubmit={enviar}>
          <div className="asp-tipo" role="group" aria-label="Tipo de documento">
            <button type="button" className={`btn btn-sm ${tipo === "pdf" ? "btn-primary" : "btn-ghost"}`} aria-pressed={tipo === "pdf"} onClick={() => setTipo("pdf")}>
              <Upload size={14} /> Arquivo PDF
            </button>
            <button type="button" className={`btn btn-sm ${tipo === "texto" ? "btn-primary" : "btn-ghost"}`} aria-pressed={tipo === "texto"} onClick={() => setTipo("texto")}>
              <FileText size={14} /> Escrever o texto
            </button>
          </div>
          <div>
            <label className="field-label" htmlFor="asp-titulo">Nome do documento</label>
            <input id="asp-titulo" className="input" maxLength={140} required placeholder="Ex.: Termo de consentimento" value={titulo} onChange={(e) => setTitulo(e.target.value)} />
          </div>
          {tipo === "pdf" ? (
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
          ) : (
            <div>
              <div className="asp-linha">
                <span className="field-hint">Começar de um modelo:</span>
                {MODELOS.map((m) => (
                  <button key={m.id} type="button" className="btn btn-ghost btn-sm" onClick={() => { setTitulo(m.titulo); setTexto(m.texto); }}>
                    {m.label}
                  </button>
                ))}
              </div>
              <label className="field-label" htmlFor="asp-texto">Texto</label>
              <textarea id="asp-texto" className="input" rows={9} maxLength={30000} value={texto} onChange={(e) => setTexto(e.target.value)} />
              <span className="field-hint">Os modelos são um ponto de partida. Complete os [colchetes] e revise.</span>
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="asp-dias">O link vale por</label>
            <select id="asp-dias" className="select" value={dias} onChange={(e) => setDias(e.target.value)}>
              {[1, 3, 7, 15, 30].map((d) => (
                <option key={d} value={d}>{d === 1 ? "1 dia" : `${d} dias`}</option>
              ))}
            </select>
          </div>
          <div className="asp-linha">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy === "novo"}>
              {busy === "novo" ? <Loader2 size={15} className="wa-spin" /> : <Send size={15} />} Enviar pelo WhatsApp
            </button>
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
            <p>Este link só abre neste computador. Para o paciente abrir, o Pulso precisa de um endereço na internet (PULSO_PUBLIC_URL).</p>
          ) : (
            envio.semHttps && <p>O endereço do Pulso está sem HTTPS: a câmera não abre direto na página e o paciente vai precisar usar “Tirar foto pelo celular”.</p>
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
