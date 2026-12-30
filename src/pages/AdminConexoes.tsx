import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { api, type AdminContextResponse, type ConfiguracoesClinica } from "../lib/api";
import { erroTexto } from "../lib/estetica";
import { navigate } from "../lib/router";
import { AcessosPanel } from "../components/AcessosPanel";
import { AiAssistantPanel } from "../components/AiAssistantPanel";
import { Aparelhos } from "../components/config/Aparelhos";
import { Documentos } from "../components/config/Documentos";
import { Empresa } from "../components/config/Empresa";
import { Expediente } from "../components/config/Expediente";
import { Preferencias } from "../components/config/Preferencias";
import { SiteOnline } from "../components/config/SiteOnline";
import { WhatsAppConexao } from "../components/config/WhatsAppConexao";
import { TeamPanel } from "../components/TeamPanel";
import "../styles/contas.css";
import "../styles/caixa.css";
import "../styles/estoque.css";
import "../styles/compras.css";
import "../styles/relatorios.css";
import "../styles/config-tela.css";

/** id é o #endereço de cada assunto: outros lugares do sistema apontam para eles. */
const GRUPOS: Array<[string, Array<[id: string, nome: string, sub: string]>]> = [
  ["Clínica", [["empresa", "Empresa", "Nome, CNPJ, endereço e responsável."], ["expediente", "Expediente", "Horários da semana, férias, folgas e datas especiais."], ["documentos", "Documentos e PDFs", "Sua assinatura e o visual dos contratos, orçamentos, termos, recibos e relatórios."], ["preferencias", "Preferências", "O jeito de usar o sistema, igual para toda a equipe."]]],
  ["Atendimento", [["online", "Agendamento pelo site", "O link que o cliente usa para marcar sozinho."], ["whatsapp", "WhatsApp", "Conectar o número: QR Code, API oficial da Meta ou gateway."], ["equipe", "Atendimento no WhatsApp", "Quem atende, setores, distribuição das conversas e assinatura."], ["ia", "Assistente de IA", "Responde clientes no WhatsApp com os dados da clínica."]]],
  ["Equipe e segurança", [["acessos", "Funcionários", "Cadastrar, escolher a equipe, trocar senha, apagar e ver como cada equipe."], ["aparelhos", "Aparelhos conectados", "Onde a sua conta está aberta."]]],
  ["Mais", [["outros", "Outros ajustes", "O que fica junto da tela onde é usado."]]],
];
const TODOS = GRUPOS.flatMap(([, l]) => l);
const DA_CLINICA: Record<string, typeof Empresa> = { empresa: Empresa, expediente: Expediente, online: SiteOnline, preferencias: Preferencias, documentos: Documentos };
const OUTROS: Array<[string, string, string]> = [
  ["/admin/site", "Página na internet", "Textos, fotos, cores, profissionais e perguntas"],
  ["/admin/financeiro", "Pix e sinal", "Chave Pix, cobrar sinal e pagar na clínica"],
  ["/admin/servicos", "Serviços e recursos", "Preços, duração, salas e aparelhos"],
  ["/admin/modelos", "Modelos", "Fichas, termos e contratos"],
  ["/admin/automacoes", "Mensagens automáticas", "Lembrete, retorno, aniversário e cobrança"],
  ["/admin/ia", "IA da clínica", "Agentes, permissões e gasto"],
  ["/admin/perfil", "Meu perfil", "Sua foto, senha, código em 2 fatores e certificado"],
];

const doEndereco = () => {
  const h = window.location.hash.slice(1);
  return TODOS.some(([id]) => id === h) ? h : "empresa";
};

/** Configurações da clínica numa tela só. */
export const AdminConexoes: React.FC<{ context: AdminContextResponse; onRefreshContext?: () => void }> = ({ context, onRefreshContext }) => {
  const clinicId = context.clinic?.id;
  const [atual, setAtual] = useState(doEndereco);
  const [dados, setDados] = useState<ConfiguracoesClinica | null>(null);
  const [erro, setErro] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const avisoRef = useRef<HTMLDivElement>(null);

  const flash = useCallback((tone: "ok" | "err", text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 6000);
  }, []);
  useEffect(() => {
    if (notice) avisoRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [notice]);

  const carregar = useCallback(() => {
    setErro("");
    api.configuracoes.tudo().then(setDados).catch((e) => setErro(erroTexto(e, "Não deu para carregar as configurações.")));
  }, []);
  useEffect(() => {
    setDados(null);
    carregar();
  }, [carregar, clinicId]);

  useEffect(() => {
    const ir = () => setAtual(doEndereco());
    const eventos = ["hashchange", "popstate", "pulso:navigate"];
    eventos.forEach((e) => window.addEventListener(e, ir));
    return () => eventos.forEach((e) => window.removeEventListener(e, ir));
  }, []);
  const abrir = (id: string) => {
    setNotice(null);
    navigate(`/admin/configuracoes#${id}`);
  };

  const [, nome, sub] = TODOS.find(([id]) => id === atual)!;
  const Painel = DA_CLINICA[atual];
  return (
    <div className="rel-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Configurações</h1>
          <p className="page-sub">Tudo o que a gestão ajusta na clínica.</p>
        </div>
      </div>
      <div className="rl-grade">
        <nav className="rl-menu" aria-label="Configurações" data-ajuda="cfg-menu">
          {GRUPOS.map(([g, l]) => (
            <div key={g}><span>{g}</span>{l.map(([id, n]) => <button key={id} type="button" className={id === atual ? "is-on" : ""} aria-current={id === atual ? "page" : undefined} onClick={() => abrir(id)}>{n}</button>)}</div>
          ))}
        </nav>
        <label className="rl-menu-cel">O que você quer ajustar
          <select className="select" value={atual} onChange={(e) => abrir(e.target.value)}>
            {GRUPOS.map(([g, l]) => <optgroup key={g} label={g}>{l.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</optgroup>)}
          </select>
        </label>
        <div className="cf-pilha cf-conteudo">
          <header><h2>{nome}</h2><p>{sub}</p></header>
          <div ref={avisoRef} className="cf-avisos">{notice && <div className={`fin-notice is-${notice.tone}`} role={notice.tone === "err" ? "alert" : "status"}><span>{notice.text}</span></div>}</div>
          {Painel && (dados
            ? <Painel key={`${atual}${clinicId}`} dados={dados} avisar={flash} onDados={(d) => { setDados(d); onRefreshContext?.(); }} />
            : erro ? <div className="panel cf-cartao"><p>{erro}</p><button type="button" className="btn btn-secondary" onClick={carregar}>Tentar de novo</button></div> : <p className="cf-vazio">Carregando…</p>)}
          {atual === "whatsapp" && <WhatsAppConexao clinicId={clinicId} onNotice={flash} />}
          {atual === "equipe" && <TeamPanel clinicId={clinicId} onNotice={flash} />}
          {atual === "ia" && <AiAssistantPanel clinicId={clinicId} onNotice={flash} />}
          {atual === "acessos" && <AcessosPanel clinicId={clinicId} meId={context.user?.id} isOwner={context.clinics?.find((c) => c.id === clinicId)?.role === "owner"} onNotice={flash} />}
          {atual === "aparelhos" && <section className="panel cf-cartao"><Aparelhos /><p className="cf-dica">Cada pessoa da equipe vê e encerra os próprios em Meu perfil. Para tirar o acesso de alguém, use Funcionários.</p></section>}
          {atual === "outros" && <div className="cf-outros">{OUTROS.map(([to, t, s]) => <button key={to} type="button" onClick={() => navigate(to)}><span><strong>{t}</strong><small>{s}</small></span><ArrowRight size={17} aria-hidden="true" /></button>)}</div>}
        </div>
      </div>
    </div>
  );
};
