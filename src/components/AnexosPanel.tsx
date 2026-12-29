import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, FileText, Loader2, MessageCircle, Paperclip, Send, Trash2, Upload } from "lucide-react";
import { api, ApiError, type Anexo } from "../lib/api";
import { fileToBase64 } from "./ExamesPanel";

const ACEITA = ["application/pdf", "image/jpeg", "image/png"];
/** O Windows às vezes não diz o tipo do arquivo: vale a extensão, e o servidor confere o conteúdo. */
const POR_EXTENSAO: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
const tipoDe = (f: File) => f.type || POR_EXTENSAO[f.name.split(".").pop()?.toLowerCase() || ""] || "";
const MAX = 8 * 1024 * 1024;

function tamanho(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function quando(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Fotos, laudos e documentos do paciente. Arraste ou escolha; só a equipe clínica vê. */
export const AnexosPanel: React.FC<{
  patientId: string;
  phone?: string | null;
  appointmentId?: string | null;
  canDeleteAll?: boolean;
  onCount?: (n: number) => void;
}> = ({ patientId, phone = "", appointmentId = null, canDeleteAll = false, onCount }) => {
  const [anexos, setAnexos] = useState<Anexo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [over, setOver] = useState(false);
  const [mandar, setMandar] = useState<string | null>(null);
  const [envio, setEnvio] = useState<{ anexo: Anexo; enviado: boolean; erro: string; whatsappUrl: string } | null>(null);
  const [apagar, setApagar] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.dia.anexos(patientId);
      setAnexos(r.anexos);
      onCount?.(r.anexos.length);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Não foi possível carregar os anexos.");
      setAnexos([]);
    }
  }, [patientId, onCount]);

  useEffect(() => {
    void load();
  }, [load]);

  const enviar = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    setErr("");
    setBusy(true);
    try {
      for (const f of list) {
        const mime = tipoDe(f);
        if (!ACEITA.includes(mime)) throw new Error(`${f.name}: envie PDF, JPG ou PNG.`);
        if (f.size > MAX) throw new Error(`${f.name}: maior que 8 MB.`);
        const dataBase64 = await fileToBase64(f);
        await api.dia.anexar({ patientId, appointmentId, file: { name: f.name, mime, dataBase64 } });
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Não deu para anexar.");
    } finally {
      setBusy(false);
      await load();
    }
  };

  const mandarPeloWhatsapp = async (anexo: Anexo) => {
    setBusy(true);
    setErr("");
    setEnvio(null);
    try {
      setEnvio({ anexo, ...(await api.dia.enviarAnexo(anexo.id)) });
      await load();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Não deu para enviar pelo WhatsApp.");
    } finally {
      setMandar(null);
      setBusy(false);
    }
  };

  const remover = async (id: string) => {
    setBusy(true);
    try {
      await api.dia.apagarAnexo(id);
      setApagar(null);
      await load();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Não deu para apagar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="anx">
      <input
        ref={fileRef}
        type="file"
        accept={ACEITA.join(",")}
        multiple
        hidden
        onChange={(e) => {
          // Copia antes de limpar: a lista do campo é viva e esvazia junto com ele.
          const f = Array.from(e.target.files || []);
          e.target.value = "";
          void enviar(f);
        }}
      />
      <button
        type="button"
        className={`anx-drop${over ? " is-over" : ""}`}
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void enviar(e.dataTransfer.files);
        }}
      >
        {busy ? <Loader2 size={18} className="wa-spin" /> : <Upload size={18} />}
        <span>
          <strong>{busy ? "Enviando…" : "Anexar arquivo"}</strong>
          <span>Foto, laudo ou documento. PDF, JPG ou PNG até 8 MB. Pode arrastar para cá.</span>
        </span>
      </button>

      {err && (
        <p className="anx-err" role="alert">
          {err}
        </p>
      )}

      {envio && (
        <div className={`asp-aviso${envio.enviado ? "" : " is-warn"}`} role="status">
          <p>
            <strong>{envio.enviado ? `${envio.anexo.fileName} foi enviado pelo WhatsApp.` : `O WhatsApp da clínica não enviou: ${envio.erro}`}</strong>
            {!envio.enviado && " Se preferir, baixe o arquivo, abra a conversa e anexe por lá."}
          </p>
          {!envio.enviado && (
            <div className="asp-linha">
              <a className="btn btn-ghost btn-sm" href={api.dia.anexoUrl(envio.anexo.id)} download={envio.anexo.fileName}><Download size={14} /> Baixar arquivo</a>
              <a className="btn btn-ghost btn-sm" href={envio.whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} /> Abrir a conversa</a>
            </div>
          )}
        </div>
      )}

      {anexos === null ? (
        <p className="anx-empty">
          <Loader2 size={14} className="wa-spin" /> Carregando…
        </p>
      ) : anexos.length === 0 ? (
        <p className="anx-empty">
          <Paperclip size={14} /> Nenhum arquivo anexado ainda.
        </p>
      ) : (
        <ul className="anx-grid">
          {anexos.map((a) => {
            const img = a.mime.startsWith("image/");
            const url = api.dia.anexoUrl(a.id);
            return (
              <li key={a.id} className="anx-item">
                <a className="anx-thumb" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${a.fileName}`}>
                  {img ? <img src={url} alt="" loading="lazy" /> : <FileText size={28} aria-hidden="true" />}
                </a>
                <div className="anx-meta">
                  <a href={url} target="_blank" rel="noopener noreferrer" className="anx-name" title={a.fileName}>
                    {a.title || a.fileName}
                  </a>
                  <span>
                    {quando(a.createdAt)} · {tamanho(a.sizeBytes)}
                    {a.appointmentId && a.appointmentId === appointmentId ? " · nesta consulta" : ""}
                  </span>
                  <span>{a.createdBy}</span>
                  {a.sentAt && <span>Enviado pelo WhatsApp em {quando(a.sentAt)}</span>}
                </div>
                {mandar === a.id ? (
                  <div className="anx-enviar">
                    <span>Enviar para {phone}?</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMandar(null)}>Voltar</button>
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void mandarPeloWhatsapp(a)}>
                      {busy ? <Loader2 size={14} className="wa-spin" /> : <Send size={14} />} Enviar
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!phone || busy} title={phone ? undefined : "O paciente está sem telefone na ficha."} aria-label={`Enviar ${a.fileName} pelo WhatsApp`} onClick={() => { setApagar(null); setMandar(a.id); }}>
                    <MessageCircle size={14} /> Enviar
                  </button>
                )}
                {mandar !== a.id && (a.mine || canDeleteAll) &&
                  (apagar === a.id ? (
                    <div className="anx-confirm">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setApagar(null)}>
                        Manter
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => void remover(a.id)}>
                        Apagar
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="pulso-icon-btn anx-del" aria-label={`Apagar ${a.fileName}`} onClick={() => { setMandar(null); setApagar(a.id); }}>
                      <Trash2 size={15} />
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
