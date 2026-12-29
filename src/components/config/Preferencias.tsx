import React, { useState } from "react";
import { api } from "../../lib/api";
import { Campo } from "../Formulario";
import { BarraSalvar, Chave, useSalvar, type PainelProps } from "./Partes";

/** Jeito de usar o sistema, igual para toda a equipe. */
export const Preferencias: React.FC<PainelProps> = ({ dados, onDados, avisar }) => {
  const [f, setF] = useState(dados.preferencias);
  const { busy, salvar } = useSalvar(onDados, avisar);
  return (
    <form className="cf-pilha" onSubmit={(e) => { e.preventDefault(); void salvar(() => api.configuracoes.preferencias(f), "Preferências salvas."); }}>
      <section className="panel cf-cartao">
        <h3>Agenda</h3>
        <div className="es-campos">
          <Campo id="pf-visao" label="A agenda abre em" dica="Quem já escolheu outra visualização no próprio aparelho continua com ela.">
            <select id="pf-visao" className="select" value={f.agendaVisao} onChange={(e) => setF({ ...f, agendaVisao: e.target.value as typeof f.agendaVisao })}>
              <option value="">Automático: dia no computador, lista no celular</option><option value="list">Lista</option><option value="day">Dia</option><option value="week">Semana</option><option value="month">Mês</option>
            </select>
          </Campo>
        </div>
      </section>
      <section className="panel cf-cartao">
        <h3>Cadastro de clientes</h3>
        <Chave titulo="Telefone obrigatório" texto="Desligado, dá para cadastrar e agendar sem telefone. Sem ele, não há lembrete nem confirmação pelo WhatsApp." ligado={f.telefoneObrigatorio} onChange={(telefoneObrigatorio) => setF({ ...f, telefoneObrigatorio })} />
        <Chave titulo="Avisar quando o cadastro parecer repetido" texto="Ao digitar o nome ou o telefone, mostra quem já existe na clínica." ligado={f.avisoParecido} onChange={(avisoParecido) => setF({ ...f, avisoParecido })} />
      </section>
      <section className="panel cf-cartao">
        <h3>Caixa</h3>
        <Chave titulo="Esconder os valores do caixa" texto="O Caixa abre com os valores cobertos, e um botão mostra na hora. Serve para quem atende com a tela virada para o cliente. Não tira a permissão de ninguém." ligado={f.esconderCaixa} onChange={(esconderCaixa) => setF({ ...f, esconderCaixa })} />
      </section>
      <BarraSalvar busy={busy} />
    </form>
  );
};
