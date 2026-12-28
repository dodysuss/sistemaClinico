import React, { useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw, Save } from "lucide-react";
import { api, type Automacao, type AutomacoesResposta } from "../lib/api";
import { dataHora, erroTexto } from "../lib/estetica";
import { navigate } from "../lib/router";

const VARIAVEIS: Record<string, string[]> = {
  agendamento: ["nome", "clinica", "servico", "data", "hora", "profissional", "endereco", "link"],
  confirmacao: ["nome", "clinica", "servico", "data", "hora", "profissional", "endereco", "link"],
  aniversario: ["nome", "clinica", "telefone", "link"],
  pos: ["nome", "clinica", "servico", "profissional", "telefone"],
  retorno: ["nome", "clinica", "servico", "link"],
  cobranca: ["nome", "clinica", "descricao", "valor", "vencimento", "pix"],
};
const EXEMPLO: Record<string, string> = {
  nome: "Ana", clinica: "sua clínica", servico: "Limpeza de pele", data: "20/03/2027", hora: "14:30", profissional: "Dra. Exemplo", endereco: "Rua Exemplo, 100", link: "https://sua-clinica/confirmar", telefone: "(11) 0000-0000", descricao: "Parcela 2 de 6", valor: "R$ 150,00", vencimento: "20/03/2027", pix: "Pix copia e cola: (código)",
};
const UNIDADE = { h: "horas antes", d: "dias depois", da: "dias antes do vencimento" } as const;
const ENVIO = { enviada: { l: "Enviada", c: "badge-ok" }, falhou: { l: "Falhou", c: "badge-err" }, ignorada: { l: "Não enviada", c: "badge-neutral" }, enviando: { l: "Enviando", c: "badge-info" } } as const;

const Cartao: React.FC<{ a: Automacao; onDados: (d: AutomacoesResposta) => void }> = ({ a, onDados }) => {
  const [texto, setTexto] = useState(a.texto);
  const [prazo, setPrazo] = useState(String(a.prazo));
  const [aberto, setAberto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const mudou = texto !== a.texto || prazo !== String(a.prazo);

  const salvar = async (body: { enabled?: boolean; prazo?: number; texto?: string }, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      onDados(await api.automacoes.salvar(a.kind, body));
      setMsg({ ok: true, t: ok });
    } catch (e) {
      setMsg({ ok: false, t: erroTexto(e, "Não deu para salvar.") });
    } finally {
      setBusy(false);
    }
  };
  const inserir = (v: string) => {
    const el = area.current;
    const i = el?.selectionStart ?? texto.length;
    setTexto(texto.slice(0, i) + `{{${v}}}` + texto.slice(el?.selectionEnd ?? i));
    window.setTimeout(() => el?.focus(), 0);
  };

  return (
    <li className="es-card es-card-corpo">
      <div className="es-linha-topo">
        <span className="es-card-nome">
          <strong>{a.nome}</strong>
          <span>{a.quando}</span>
        </span>
        <label className="at-switch">
          <input
            type="checkbox"
            checked={a.enabled}
            disabled={busy}
            aria-label={`Ligar mensagem de ${a.nome}`}
            onChange={(e) => {
              if (mudou) return setMsg({ ok: false, t: "Salve o texto antes de ligar ou desligar." });
              void salvar({ enabled: e.target.checked }, e.target.checked ? "Ligada. Vale daqui para a frente." : "Desligada.");
            }}
          />
          <span className="at-switch-track" aria-hidden="true" />
          {a.enabled ? "Ligada" : "Desligada"}
        </label>
      </div>
      <div className="asp-linha">
        <span className="es-fraco">{a.enviadas30d} enviadas em 30 dias{a.falhas30d ? ` · ${a.falhas30d} falharam` : ""}</span>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>{aberto ? "Fechar" : "Editar mensagem"}</button>
      </div>
      {aberto && (
        <div className="es-auto">
          <div className="es-campo">
            {a.unidade && (
              <label className="es-junto es-sess"><input className="input mono" inputMode="numeric" aria-label="Prazo" value={prazo} onChange={(e) => setPrazo(e.target.value.replace(/\D/g, "").slice(0, 3))} /> {UNIDADE[a.unidade]}</label>
            )}
            <label className="field-label" htmlFor={`au-${a.kind}`}>Mensagem</label>
            <textarea id={`au-${a.kind}`} ref={area} className="input" rows={8} maxLength={1500} value={texto} onChange={(e) => setTexto(e.target.value)} />
            <div className="es-opcoes">{(VARIAVEIS[a.kind] || []).map((v) => <button key={v} type="button" className="ex-chip" onClick={() => inserir(v)}>{v}</button>)}</div>
            <div className="asp-linha">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !mudou} onClick={() => void salvar({ texto, prazo: Number(prazo) || 0 }, "Mensagem salva.")}>{busy ? <Loader2 size={14} className="wa-spin" /> : <Save size={14} />} Salvar</button>
              {texto !== a.textoPadrao && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTexto(a.textoPadrao)}><RotateCcw size={14} /> Texto original</button>}
            </div>
          </div>
          <div className="es-campo">
            <span className="field-label">Como o paciente vê</span>
            <p className="es-balao">{texto.replace(/\{\{\s*(\w+)\s*\}\}/g, (_t, k: string) => EXEMPLO[k.toLowerCase()] ?? "")}</p>
          </div>
        </div>
      )}
      {msg && <p className={msg.ok ? "field-hint" : "anx-err"} role="status">{msg.t}</p>}
    </li>
  );
};

/** Mensagens automáticas no WhatsApp: ligar, prazo, texto e histórico. */
export const AdminAutomacoes: React.FC = () => {
  const [d, setD] = useState<AutomacoesResposta | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api.automacoes.ver().then(setD).catch((e) => setErr(erroTexto(e, "Não foi possível carregar as mensagens.")));
  }, []);
  const horario = (p: Partial<AutomacoesResposta["config"]>) => d && void api.automacoes.config({ ...d.config, ...p }).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(erroTexto(e, "Não deu para salvar o horário.")));
  const nomes = Object.fromEntries((d?.automacoes || []).map((a) => [a.kind, a.nome]));
  const horas = (de: number, ate: number) => Array.from({ length: ate - de + 1 }, (_, i) => de + i);

  return (
    <div className="page sv-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1 className="page-title">Mensagens automáticas</h1>
          <p className="page-sub">Depois de ligadas, saem sozinhas pelo WhatsApp da clínica. Cada paciente recebe cada aviso uma vez só.</p>
        </div>
      </div>
      {err && <p className="anx-err" role="alert">{err}</p>}
      {!d ? (
        !err && <p className="asp-vazio"><Loader2 size={14} className="wa-spin" /> Carregando…</p>
      ) : (
        <>
          {!d.whatsapp.conectado && (
            <div className="asp-aviso is-warn">
              <p><strong>O WhatsApp da clínica não está conectado.</strong> Nenhuma mensagem sai até conectar.</p>
              <div className="asp-linha"><button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate("/admin/configuracoes")}>Conectar WhatsApp</button></div>
            </div>
          )}
          {d.whatsapp.oficial && (
            <div className="asp-aviso is-warn"><p><strong>API oficial da Meta:</strong> ela só entrega texto livre para quem escreveu nas últimas 24 horas. Fora disso a mensagem falha, porque a Meta exige um modelo aprovado por ela.</p></div>
          )}
          <section className="panel sv-panel">
            <div className="asp-linha">
              <span>Enviar só das</span>
              <select className="select es-hora" aria-label="Começar a enviar" value={d.config.horaInicio} onChange={(e) => horario({ horaInicio: Number(e.target.value) })}>{horas(6, d.config.horaFim - 1).map((h) => <option key={h} value={h}>{h}h</option>)}</select>
              <span>às</span>
              <select className="select es-hora" aria-label="Parar de enviar" value={d.config.horaFim} onChange={(e) => horario({ horaFim: Number(e.target.value) })}>{horas(d.config.horaInicio + 1, 22).map((h) => <option key={h} value={h}>{h}h</option>)}</select>
            </div>
            <p className="field-hint">Quem responde SAIR deixa de receber. Dá para desligar por paciente na ficha, aba Cadastro.</p>
            <ul className="es-lista">{d.automacoes.map((a) => <Cartao key={a.kind} a={a} onDados={setD} />)}</ul>
          </section>
          <section className="panel sv-panel">
            <h2 className="es-sub">Últimas mensagens</h2>
            {d.ultimas.length === 0 ? <p className="asp-vazio">Nenhuma mensagem enviada ainda.</p> : (
              <ul className="es-linhas">
                {d.ultimas.map((u) => (
                  <li key={u.id}>
                    <span><strong>{u.patientName || "Paciente"}</strong> · {nomes[u.kind] || u.kind}<br /><span className="es-fraco">{dataHora(u.at)}{u.error ? ` · ${u.error}` : ""}</span></span>
                    <span className={`badge ${ENVIO[u.status].c}`}>{ENVIO[u.status].l}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
};
