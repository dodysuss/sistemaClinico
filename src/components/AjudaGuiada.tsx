import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AdminSection } from "../lib/router";
import "../styles/ajuda-guiada.css";

interface Passo {
  /** Valor de data-ajuda ou seletor; sem alvo na tela, o passo é pulado. */
  alvo?: string;
  titulo: string;
  texto: string;
}

const PASSOS: Partial<Record<AdminSection, Passo[]>> = {
  agenda: [
    { alvo: "dias", titulo: "Escolha o dia", texto: "Role para os lados. O ponto mostra os dias com horário marcado; a borda laranja, os que ainda têm paciente sem confirmar." },
    { alvo: "visoes", titulo: "Veja do seu jeito", texto: "Lista, Dia, Semana ou Mês. O sistema lembra a última que você usou neste aparelho." },
    { alvo: "lista", titulo: "O dia em uma linha do tempo", texto: "Aparecem os pacientes, a hora de agora e os horários livres. Toque em um paciente para confirmar, remarcar ou marcar a chegada." },
    { alvo: "agendar", titulo: "Marque um horário", texto: "Escolha o paciente e o serviço. Os horários livres do profissional aparecem prontos para tocar." },
  ],
  caixa: [
    { alvo: "caixa-saldo", titulo: "Comece pelo troco", texto: "Abra o caixa com o dinheiro que já está na gaveta. Depois, este número mostra quanto dinheiro vivo deveria ter nela." },
    { alvo: "caixa-formas", titulo: "O que já entrou", texto: "Tudo o que for recebido nos atendimentos entra aqui sozinho, separado por forma de pagamento." },
    { alvo: "caixa-acoes", titulo: "Venda, lance e feche", texto: "Em Vender, junte serviços, atendimentos a receber e produtos na mesma venda, paga na hora ou em parte. Em Vendas, receba o que ficou em aberto. Lance entradas avulsas, despesas e sangrias. No fim do dia, conte a gaveta e feche: o sistema mostra se bateu." },
  ],
  financeiro: [
    { alvo: "fin-abas", titulo: "As partes do financeiro", texto: "Em A pagar e receber, controle vencimentos, repetições e parcelas. Em Contas bancárias, cadastre o banco e a taxa da maquininha: o saldo se atualiza sozinho. Em Repasse, veja quanto cada profissional tem a receber e registre o pagamento." },
    { alvo: "fin-periodo", titulo: "Hoje, semana ou mês", texto: "Veja quanto entrou, quanto saiu e quanto sobrou no período, e os serviços que mais venderam." },
    { alvo: "fin-vencer", titulo: "O que está para vencer", texto: "Toque em Vencidas, Hoje ou Próximos 7 dias para ver as contas. Em Nova conta, escolha se ela é única, se repete ou é parcelada. Ao pagar, dá para registrar só uma parte, juros e desconto." },
    { alvo: "fin-lancar", titulo: "Lançamento rápido", texto: "Para o que já foi pago ou recebido. Conta com vencimento, repetição ou parcela fica em A pagar e receber." },
  ],
  relatorios: [
    { alvo: "rel-abas", titulo: "Três painéis", texto: "Geral, Agenda e vendas, e Financeiro. Cada número mostra se subiu ou caiu. Toque nele para ver a lista que o forma." },
    { alvo: "rel-menu", titulo: "Todos os relatórios", texto: "Cada um tem filtros, planilha e impressão. Em Quem precisa voltar, chame no WhatsApp ou agende dali mesmo. Em Quem mudou o quê, veja o antes e o depois." },
  ],
  configuracoes: [{ alvo: "cfg-menu", titulo: "Tudo num lugar só", texto: "Escolha o assunto e salve em cada tela. Em Expediente ficam as férias e folgas; em Agendamento pelo site, as regras de quem marca sozinho." }],
  estoque: [
    { alvo: "estoque-abas", titulo: "Produtos, compras e fornecedores", texto: "Em Compras, registre a nota inteira: vários produtos, frete, impostos e parcelas. Dá para preencher tudo com o arquivo XML da nota. Os produtos entram no estoque e as parcelas vão para contas a pagar." },
    { alvo: "estoque-filtros", titulo: "O que precisa de atenção", texto: "Acabando chegou no mínimo que você definiu. Vencendo são os lotes com até 60 dias de validade." },
    { alvo: "estoque-lista", titulo: "Produtos e lotes", texto: "Toque em um produto para ver os lotes e dar saída. Vender no Caixa, concluir um serviço e aplicar um injetável dão baixa sozinhos." },
  ],
  pacientes: [{ alvo: ".pulso-main input", titulo: "Ache o paciente", texto: "Busque pelo nome ou telefone. Na ficha estão o cadastro, os atendimentos, os planos, os pagamentos e o botão do WhatsApp." }],
  atendimentos: [{ titulo: "O dia da clínica", texto: "Marque quem chegou, comece o atendimento e receba o pagamento. A lista se atualiza sozinha." }],
};
const GERAL: Passo[] = [
  { alvo: "barra", titulo: "Atalhos do dia a dia", texto: "As telas mais usadas ficam aqui embaixo. O botão + marca um horário ou lança no caixa." },
  { alvo: "menu", titulo: "Todas as telas", texto: "No menu ficam as outras telas, como planos, vouchers, contratos e configurações." },
];

const achar = (alvo?: string): HTMLElement | null => {
  if (!alvo) return null;
  const todos = document.querySelectorAll<HTMLElement>(/^[\w-]+$/.test(alvo) ? `[data-ajuda="${alvo}"]` : alvo);
  return [...todos].find((e) => e.getClientRects().length > 0) || null;
};

/** Passo a passo por cima da tela atual: destaca cada parte e explica em uma frase. */
export const AjudaGuiada: React.FC<{ section: AdminSection; onFechar: () => void }> = ({ section, onFechar }) => {
  const passos = useMemo(() => [...(PASSOS[section] || []), ...GERAL].filter((p) => !p.alvo || achar(p.alvo)), [section]);
  const [i, setI] = useState(0);
  const [caixa, setCaixa] = useState<DOMRect | null>(null);
  const balao = useRef<HTMLDivElement | null>(null);
  const [topo, setTopo] = useState(0);
  const passo = passos[i];

  const medir = useCallback(() => setCaixa(achar(passo?.alvo)?.getBoundingClientRect() || null), [passo]);

  useLayoutEffect(() => {
    const mostrar = () => {
      const el = achar(passo?.alvo);
      // Barra fixa não rola; alvo mais alto que a tela aparece pelo começo.
      if (el) el.scrollIntoView({ block: el.offsetHeight > window.innerHeight * 0.5 ? "start" : "center" });
      medir();
    };
    mostrar();
    // Conteúdo que termina de carregar empurra o alvo: mostra de novo.
    const obs = new ResizeObserver(mostrar);
    for (const x of [document.body, document.querySelector("main")]) if (x) obs.observe(x);
    window.addEventListener("resize", medir);
    window.addEventListener("scroll", medir, true);
    return () => {
      obs.disconnect();
      window.removeEventListener("resize", medir);
      window.removeEventListener("scroll", medir, true);
    };
  }, [passo, medir]);

  // O balão fica embaixo do destaque; sem espaço, em cima; alvo enorme, no pé da tela.
  useLayoutEffect(() => {
    const h = balao.current?.offsetHeight || 0;
    const vh = window.innerHeight;
    if (!caixa) return setTopo(Math.max(12, (vh - h) / 2));
    if (caixa.bottom + h + 24 < vh) return setTopo(caixa.bottom + 14);
    if (caixa.top - h - 24 > 0 && caixa.top < vh) return setTopo(caixa.top - h - 14);
    setTopo(vh - h - 16);
  }, [caixa, i]);

  useEffect(() => {
    balao.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFechar();
      if (e.key === "ArrowRight") setI((x) => Math.min(passos.length - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [passos.length, onFechar]);

  useEffect(() => {
    if (!passo) onFechar();
  }, [passo, onFechar]);
  if (!passo) return null;
  const largura = Math.min(360, window.innerWidth - 24);
  const esquerda = caixa ? Math.min(Math.max(12, caixa.left + caixa.width / 2 - largura / 2), window.innerWidth - largura - 12) : (window.innerWidth - largura) / 2;
  const ultimo = i === passos.length - 1;

  return (
    <div className={`aj${caixa ? "" : " is-solto"}`}>
      {caixa && <div className="aj-foco" style={{ top: caixa.top - 6, left: caixa.left - 6, width: caixa.width + 12, height: caixa.height + 12 }} aria-hidden="true" />}
      <div ref={balao} tabIndex={-1} className="aj-balao" role="dialog" aria-modal="true" aria-label="Ajuda guiada" style={{ top: topo, left: esquerda, width: largura }}>
        <small>{i + 1} de {passos.length}</small>
        <h2>{passo.titulo}</h2>
        <p>{passo.texto}</p>
        <div>
          <button type="button" className="btn btn-ghost" onClick={onFechar}>Sair</button>
          {i > 0 && <button type="button" className="btn btn-secondary" onClick={() => setI(i - 1)}>Voltar</button>}
          <button type="button" className="btn btn-primary" onClick={() => (ultimo ? onFechar() : setI(i + 1))}>{ultimo ? "Entendi" : "Próximo"}</button>
        </div>
      </div>
    </div>
  );
};

const VISTO = "pulso_ajuda_vista";
/** Telas que se explicam sozinhas na primeira visita neste aparelho. */
export function primeiraVez(section: AdminSection): boolean {
  if (section !== "agenda" && section !== "caixa") return false;
  try {
    const vistas = (window.localStorage.getItem(VISTO) || "").split(",").filter(Boolean);
    if (vistas.includes(section)) return false;
    window.localStorage.setItem(VISTO, [...vistas, section].join(","));
    return true;
  } catch {
    return false;
  }
}
