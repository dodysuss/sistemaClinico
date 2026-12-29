import React, { useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";
import { Campo } from "../Formulario";
import { BarraSalvar, Chave, useSalvar, type PainelProps } from "./Partes";

const ANTECEDENCIA: Array<[number, string]> = [[15, "15 minutos"], [30, "30 minutos"], [60, "1 hora"], [120, "2 horas"], [240, "4 horas"], [720, "12 horas"], [1440, "1 dia"], [2880, "2 dias"], [4320, "3 dias"], [10080, "7 dias"]];
const PRAZO: Array<[number, string]> = [[0, "Nunca, a equipe decide"], [1, "Depois de 1 hora"], [2, "Depois de 2 horas"], [4, "Depois de 4 horas"], [6, "Depois de 6 horas"], [12, "Depois de 12 horas"], [24, "Depois de 1 dia"], [48, "Depois de 2 dias"]];
const MAX = 200;

/** Regras do agendamento que o cliente faz sozinho pelo link. */
export const SiteOnline: React.FC<PainelProps> = ({ dados, onDados, avisar }) => {
  const [f, setF] = useState(dados.online);
  const { busy, salvar } = useSalvar(onDados, avisar);
  const n = dados.site;
  const link = `${window.location.origin}${dados.online.caminho}`;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(link);
      avisar("ok", "Link copiado.");
    } catch {
      avisar("err", "Não deu para copiar. Selecione o link e copie à mão.");
    }
  };
  const numeros: Array<[string, number, string]> = [
    ["Marcados pelo site", n.site, n.total ? `${Math.round((n.site / n.total) * 100)}% de todos os ${n.total}` : "nenhum no período"],
    ["Cancelados", n.cancelados, "pelo cliente ou pela equipe"],
    ["Liberados sem sinal", n.liberados, "voltaram a ficar livres"],
    ["Faltas", n.faltas, "não apareceram"],
  ];
  return (
    <form className="cf-pilha" onSubmit={(e) => { e.preventDefault(); void salvar(() => api.configuracoes.online(f), "Regras do site salvas."); }}>
      <section className="panel cf-cartao">
        <Chave titulo="Aceitar agendamentos pelo site" texto="Desligado, o site continua no ar, mas pede para a pessoa falar com a clínica. Quem já marcou não perde nada." ligado={f.ativo} onChange={(ativo) => setF({ ...f, ativo })} />
        <div className="cf-link">
          <code>{link}</code>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copiar()}><Copy size={14} /> Copiar</button>
          <a className="btn btn-ghost btn-sm" href={dados.online.caminho} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Abrir</a>
        </div>
      </section>
      <section className="panel cf-cartao">
        <h3>Últimos 30 dias</h3>
        <dl className="cf-nums">{numeros.map(([t, v, s]) => <div key={t}><dt>{t}</dt><dd>{v}</dd><small>{s}</small></div>)}</dl>
        {n.esperandoSinal > 0 && <p className="cf-dica">{n.esperandoSinal === 1 ? "1 horário marcado pelo site está" : `${n.esperandoSinal} horários marcados pelo site estão`} esperando o sinal agora.</p>}
      </section>
      <section className="panel cf-cartao">
        <h3>Regras</h3>
        <div className="es-campos">
          <Campo id="on-ant" label="Marcar com antecedência de pelo menos"><select id="on-ant" className="select" value={f.antecedenciaMin} onChange={(e) => setF({ ...f, antecedenciaMin: Number(e.target.value) })}>{ANTECEDENCIA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Campo>
          <Campo id="on-sinal" label="Se o sinal não for pago, soltar o horário"><select id="on-sinal" className="select" value={f.sinalHoras} onChange={(e) => setF({ ...f, sinalHoras: Number(e.target.value) })}>{PRAZO.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Campo>
        </div>
        {f.sinalHoras > 0 && (
          <p className="cf-dica">
            {dados.online.sinalObrigatorio
              ? "Vale para quem marcar a partir de agora, e o prazo aparece para a pessoa. Quem tocou em “Já paguei” e quem a equipe confirmou não perdem o horário. O sistema não consulta o banco: marque o sinal como recebido na agenda."
              : <>O sinal está desligado, então este prazo ainda não tem efeito. <button type="button" className="cf-elo" onClick={() => navigate("/admin/financeiro")}>Ligar o sinal no Financeiro</button></>}
          </p>
        )}
        <Chave titulo="O cliente pode cancelar pelo link" texto="Desligado, ele vê o aviso para falar com a clínica. Remarcar continua liberado." ligado={f.cancelar} onChange={(cancelar) => setF({ ...f, cancelar })} />
        <Campo id="on-aviso" label="Aviso para quem vai marcar" dica={`${f.aviso.length} de ${MAX}. Aparece no começo do agendamento.`} largo><textarea id="on-aviso" className="textarea" rows={3} maxLength={MAX} placeholder="Ex.: Chegue 10 minutos antes e venha sem maquiagem." value={f.aviso} onChange={(e) => setF({ ...f, aviso: e.target.value })} /></Campo>
      </section>
      <BarraSalvar busy={busy} />
    </form>
  );
};
