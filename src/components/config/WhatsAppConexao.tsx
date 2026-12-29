import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  api,
  ApiError,
  type WaConfig,
  type WaProviderId,
  type WaStatus,
} from "../../lib/api";
import "../../styles/whatsapp.css";
import "../../styles/configuracoes.css";

const PROVIDER_ORDER: WaProviderId[] = ["baileys", "meta", "evolution", "zapi", "uazapi", "waha"];

const PROVIDER_HINT: Record<WaProviderId, string> = {
  baileys: "Lê o QR com o celular da clínica, como no WhatsApp Web. Grátis, mas não é oficial.",
  meta: "Número verificado na Meta. O jeito certo para volume alto e para não correr risco de bloqueio.",
  evolution: "Servidor Evolution API que você já tem rodando.",
  zapi: "Instância contratada na Z-API.",
  uazapi: "Instância contratada na UAZAPI.",
  waha: "Servidor WAHA (WhatsApp HTTP API) que você já tem rodando.",
};

const STATUS_LABEL: Record<WaStatus["status"], string> = {
  connected: "Conectado",
  connecting: "Conectando…",
  qr: "Aguardando leitura do QR",
  disconnected: "Desconectado",
};

/** Conectar o número da clínica: QR Code, API oficial da Meta ou gateway. */
export const WhatsAppConexao: React.FC<{ clinicId?: string; onNotice: (tone: "ok" | "err", text: string) => void }> = ({ clinicId, onNotice: flash }) => {
  const [status, setStatus] = useState<WaStatus | null>(null);
  const [config, setConfig] = useState<WaConfig | null>(null);
  const [selected, setSelected] = useState<WaProviderId>("baileys");
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<number | null>(null);
  const load = useCallback(async () => {
    try {
      const [st, cfg] = await Promise.all([api.whatsapp.status(), api.whatsapp.getConfig()]);
      setStatus(st);
      setConfig(cfg);
      setSelected(cfg.activeProvider);
    } catch (err) {
      flash("err", err instanceof ApiError ? err.message : "Não foi possível carregar as conexões.");
    }
  }, [flash]);

  useEffect(() => {
    void load();
  }, [load, clinicId]);

  // Enquanto o QR estiver na tela, acompanha o status a cada 2 s.
  useEffect(() => {
    const waiting = status?.provider === "baileys" && (status.status === "qr" || status.status === "connecting");
    if (!waiting) return;
    pollRef.current = window.setInterval(async () => {
      try {
        setStatus(await api.whatsapp.status());
      } catch {}
    }, 2000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [status?.provider, status?.status]);

  // Ao trocar de provedor, preenche o formulario com o que ja esta salvo (segredos ficam em branco).
  useEffect(() => {
    const info = config?.providers[selected];
    if (!info) return;
    setForm(Object.fromEntries(info.fields.map((f) => [f.key, f.value])));
  }, [selected, config]);

  async function run<T>(fn: () => Promise<T>, okText?: string): Promise<T | null> {
    setBusy(true);
    try {
      const out = await fn();
      if (okText) flash("ok", okText);
      return out;
    } catch (err) {
      flash("err", err instanceof ApiError ? err.message : "Algo deu errado.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectQr() {
    const st = await run(() => api.whatsapp.connect());
    if (st) setStatus(st);
  }

  async function handleDisconnect(wipe: boolean) {
    const st = await run(
      () => api.whatsapp.disconnect(wipe),
      wipe ? "Sessão apagada. Para voltar, leia um QR novo." : "WhatsApp desconectado.",
    );
    if (st) setStatus(st);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cfg = await run(() => api.whatsapp.saveConfig(selected, form), "Conexão salva e ativada.");
    if (cfg) {
      await load();
    }
  }

  async function handleRotate() {
    if (!window.confirm("Gerar um novo token? A URL antiga para de funcionar e você precisa trocar no gateway.")) return;
    const ok = await run(() => api.whatsapp.rotateWebhookToken(), "Novo token gerado. Atualize a URL no gateway.");
    if (ok) await load();
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      flash("ok", "Copiado.");
    } catch {
      flash("err", "Não foi possível copiar.");
    }
  }

  const info = config?.providers[selected];
  const isActive = config?.activeProvider === selected;
  const connected = status?.status === "connected";

  return (
    <div className="cf-pilha">
      {status && (
        <div className={`panel wa-status ${connected ? "is-on" : "is-off"}`}>
          <span className="wa-status-icon" aria-hidden="true">
            {connected ? <Wifi size={20} /> : <WifiOff size={20} />}
          </span>
          <div className="wa-status-copy">
            <strong>
              WhatsApp · {STATUS_LABEL[status.status]}
            </strong>
            <span>
              {status.label}
              {status.connectedUser?.name ? ` · ${status.connectedUser.name}` : ""}
              {status.lastError && !connected ? ` · ${status.lastError}` : ""}
            </span>
          </div>
          {status.official ? (
            <span className="badge badge-ok">
              <ShieldCheck size={13} /> Oficial
            </span>
          ) : (
            <span className="badge badge-warn">Não oficial</span>
          )}
        </div>
      )}

      <div className="wa-providers" role="radiogroup" aria-label="Forma de conexão">
        {PROVIDER_ORDER.map((id) => {
          const p = config?.providers[id];
          if (!p) return null;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected === id}
              className={`wa-provider ${selected === id ? "active" : ""}`}
              onClick={() => setSelected(id)}
            >
              <span className="wa-provider-top">
                <strong>{p.label}</strong>
                {config?.activeProvider === id && <CheckCircle2 size={16} aria-label="Em uso" />}
              </span>
              <span className="wa-provider-desc">{PROVIDER_HINT[id]}</span>
              <span className={`wa-provider-tag ${p.official ? "ok" : "warn"}`}>
                {p.official ? "Oficial" : "Risco de bloqueio"}
              </span>
            </button>
          );
        })}
      </div>

      {info && selected === "baileys" && (
        <div className="panel wa-config">
          <div className="wa-risk">
            <AlertTriangle size={18} />
            <p>
              O QR imita o WhatsApp Web e não tem aval da Meta. Use num número da clínica, para conversa normal com
              pacientes. Disparo em massa pode bloquear o número.
            </p>
          </div>

          {status?.provider === "baileys" && status.status === "qr" && status.qrDataUrl ? (
            <div className="wa-qr">
              <img src={status.qrDataUrl} alt="QR Code para conectar o WhatsApp" width={260} height={260} />
              <ol>
                <li>Abra o WhatsApp no celular da clínica.</li>
                <li>Toque em <strong>Aparelhos conectados</strong> → <strong>Conectar um aparelho</strong>.</li>
                <li>Aponte a câmera para este QR.</li>
              </ol>
            </div>
          ) : status?.provider === "baileys" && status.status === "connecting" ? (
            <p className="wa-wait">
              <Loader2 size={16} className="wa-spin" /> Gerando QR…
            </p>
          ) : null}

          <div className="wa-config-actions">
            {!(status?.provider === "baileys" && connected) && (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleConnectQr()}>
                <QrCode size={16} /> {status?.hasSavedSession ? "Reconectar" : "Conectar com QR"}
              </button>
            )}
            {status?.provider === "baileys" && (connected || status.status === "qr" || status.status === "connecting") && (
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void handleDisconnect(false)}>
                <LogOut size={16} /> Desconectar
              </button>
            )}
            {(status?.hasSavedSession || connected) && (
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void handleDisconnect(true)}>
                <Trash2 size={16} /> Sair do aparelho e apagar sessão
              </button>
            )}
          </div>
        </div>
      )}

      {info && selected !== "baileys" && (
        <form className="panel wa-config" onSubmit={handleSave}>
          <div className="wa-fields">
            {info.fields.map((f) => (
              <div className="field" key={f.key}>
                <label className="field-label" htmlFor={`wa-f-${f.key}`}>
                  {f.label}
                </label>
                <input
                  id={`wa-f-${f.key}`}
                  className="input"
                  type={f.secret ? "password" : "text"}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={f.secret && f.configured ? "•••••••• salvo (deixe em branco para manter)" : ""}
                  value={form[f.key] ?? ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <p className="field-hint">
            <ShieldCheck size={13} /> Tokens e chaves ficam criptografados no banco e nunca voltam para esta tela.
          </p>
          <div className="wa-config-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Save size={16} /> {isActive ? "Salvar" : "Salvar e usar esta conexão"}
            </button>
          </div>
        </form>
      )}

      {info && selected !== "baileys" && config?.webhook && (
        <div className="panel wa-config">
          <p className="panel-title">Receber mensagens (webhook)</p>
          <p className="panel-sub">
            {selected === "meta"
              ? "No painel da Meta, cadastre esta URL de callback e o mesmo verify token que você salvou acima. Salve também o App Secret: assim a assinatura de cada mensagem é conferida."
              : "Cadastre esta URL no seu gateway para as mensagens dos pacientes chegarem aqui. O token na URL é o que autoriza a entrada: trate como senha."}
          </p>
          <div className="wa-webhook">
            <code>{config.webhook.url}</code>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void copy(config.webhook!.url)}
            >
              <Copy size={14} /> Copiar
            </button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void handleRotate()}>
            <RefreshCw size={14} /> Gerar novo token
          </button>
        </div>
      )}

    </div>
  );
};
