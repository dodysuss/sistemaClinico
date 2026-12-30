import React, { useEffect, useMemo, useRef, useState } from "react";
import { api, type ContractDetail } from "../../lib/api";
import { APARENCIA_PADRAO, usarAparencia, type AparenciaDocs } from "../../lib/aparencia";
import { buildContractHtml } from "../../lib/contrato-a4";
import { buildOrcamentoHtml, buildTextoHtml } from "../../lib/orcamento-a4";
import { contraste } from "../../lib/paleta";
import { navigate } from "../../lib/router";
import { Campo } from "../Formulario";
import { AssinaturaClinica } from "./AssinaturaClinica";
import { BarraSalvar, Chave, useSalvar, type PainelProps } from "./Partes";

const TAMANHOS = [["pequena", "Pequena"], ["media", "Média"], ["grande", "Grande"]] as const;
const EXEMPLOS = [["contrato", "Contrato"], ["orcamento", "Orçamento"], ["termo", "Termo"]] as const;
const ITENS = [{ serviceId: null, name: "Limpeza de pele", qty: 2, unitCents: 18000, totalCents: 36000 }, { serviceId: null, name: "Peeling facial", qty: 1, unitCents: 29000, totalCents: 29000 }];
const PESSOA = "Paciente de Exemplo";

/** Dados inventados: a prévia nunca usa a ficha de ninguém. */
const contrato = (): ContractDetail => ({
  number: "0001", title: "Plano de cuidados da pele", kind: "paciente", origem: "venda", status: "ativo", clientName: PESSOA, patientName: PESSOA, clientType: "", method: "pix", installments: 1, totalCents: 65000, monthlyCapCents: 0, billingDay: 5, terms: "", items: ITENS,
  patient: { id: "", name: PESSOA, cpf: "", phone: "(11) 90000-0000", email: "" },
  schedule: [{ id: "1", description: "Pix", amountCents: 65000, dueDate: "2027-01-10", status: "paid", paidAt: null }],
  semTermo: [],
  termos: [{ titulo: "Peeling", texto: "Declaro que recebi as explicações sobre o procedimento, em linguagem que entendi, e tirei minhas dúvidas.\n\n1. O que pode acontecer: ardor, vermelhidão, descamação e, mais raramente, manchas.\n\n2. Posso desistir a qualquer momento antes do procedimento." }],
  clausulas: [
    { titulo: "Objeto", texto: "A CONTRATADA prestará ao CONTRATANTE os serviços abaixo, na quantidade e no valor indicados.\n\n{{servicos}}" },
    { titulo: "Valor e pagamento", texto: "O valor total é de **{{total}}**, pago conforme o quadro abaixo.\n\n{{pagamentos}}" },
    { titulo: "Cuidados e retorno", texto: "O CONTRATANTE recebeu as orientações de cuidado antes e depois do procedimento e se compromete a segui-las, avisando a clínica se notar qualquer reação." },
  ],
} as unknown as ContractDetail);

/** Aparência dos PDFs e das folhas impressas, com a prévia ao lado. */
export const Documentos: React.FC<PainelProps> = ({ dados, onDados, avisar }) => {
  const [f, setF] = useState(dados.documentos);
  const [exemplo, setExemplo] = useState<(typeof EXEMPLOS)[number][0]>("contrato");
  const [escala, setEscala] = useState(0.5);
  const caixa = useRef<HTMLDivElement>(null);
  const { busy, salvar } = useSalvar((d) => { usarAparencia({ name: d.empresa.nome, logoUrl: d.logoUrl, aparenciaDocs: d.documentos }); onDados(d); }, avisar);
  const mudar = (x: Partial<AparenciaDocs>) => setF((v) => ({ ...v, ...x }));
  const e = dados.empresa;

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const ver = new ResizeObserver(() => setEscala(el.clientWidth / 860));
    ver.observe(el);
    return () => ver.disconnect();
  }, []);

  const html = useMemo(() => {
    const clinica = { name: e.nome, logoUrl: dados.logoUrl, assinatura: dados.assinatura, responsavel: e.responsavelNome, phone: e.telefone, email: e.email, cnpj: e.cnpj, razaoSocial: e.razaoSocial, address: [e.endereco.rua, e.endereco.numero].filter(Boolean).join(", "), city: e.endereco.cidade, state: e.endereco.uf };
    if (exemplo === "contrato") return buildContractHtml(contrato(), clinica, f);
    if (exemplo === "orcamento")
      return buildOrcamentoHtml({
        proposal: { title: "Plano de cuidados da pele", summary: "Sugestão montada na avaliação.", items: ITENS, totalCents: 65000, discountCents: 5000, finalCents: 60000, depositCents: 0, installmentsLabel: "Até 3x sem juros", guaranteeText: "Acompanhamento de retorno incluso por 30 dias.", validUntil: "2027-01-31", sentAt: "2027-01-05" },
        clinic: { ...clinica, address: "" }, patient: { name: PESSOA }, professional: { name: "Profissional de Exemplo" },
      }, f);
    return buildTextoHtml({ titulo: "Termo de consentimento: peeling facial", paciente: PESSOA, texto: "O QUE É\n\nO peeling renova a camada mais superficial da pele com a aplicação de um produto próprio para o seu tipo de pele.\n\nRISCOS\n\nPode haver vermelhidão, ardência e descamação nos primeiros dias. Manchas são raras e mais comuns em quem se expõe ao sol.\n\nDECLARAÇÃO\n\nLi este termo, tirei minhas dúvidas e concordo com o procedimento. Posso desistir a qualquer momento antes de começar." }, f);
  }, [f, exemplo, e, dados.logoUrl, dados.assinatura]);

  const escolha = <K extends keyof AparenciaDocs>(k: K, titulo: string, opcoes: ReadonlyArray<readonly [AparenciaDocs[K], string]>, dica?: string) => (
    <Campo id={`dc-${k}`} label={titulo} dica={dica}>
      <select id={`dc-${k}`} className="select" value={String(f[k])} onChange={(ev) => mudar({ [k]: ev.target.value } as unknown as Partial<AparenciaDocs>)}>
        {opcoes.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select>
    </Campo>
  );
  const webp = dados.logoUrl.endsWith(".webp");

  return (
    <div className="cf-docs">
      <div className="cf-pilha">
      <AssinaturaClinica dados={dados} onDados={onDados} avisar={avisar} />
      <form className="cf-pilha" onSubmit={(ev) => { ev.preventDefault(); void salvar(() => api.configuracoes.documentos(f), "Aparência salva. Vale para os próximos documentos."); }}>
        <section className="panel cf-cartao">
          <h3>Caixas e espaço</h3>
          <div className="es-campos">
            {escolha("caixas", "Estilo das caixas (o contrato sai sempre com lilás claro)", [["antigo", "Modelo antigo"], ["sem", "Sem caixas, só o texto"], ["contorno", "Com contorno fino"], ["fundo", "Com fundo claro"]])}
            {escolha("tamanhoCaixa", "Tamanho das caixas", TAMANHOS, "Vale também para a altura das linhas das tabelas.")}
            {escolha("espaco", "Espaço entre as partes", [["junto", "Pouco"], ["normal", "Médio"], ["amplo", "Bastante"]])}
          </div>
          <Chave titulo="Resumo no começo do contrato" texto="Quatro caixas com contratante, contratada, valor e vigência. Esses dados já aparecem no texto do contrato." ligado={f.resumo} onChange={(resumo) => mudar({ resumo })} />
        </section>
        <section className="panel cf-cartao">
          <h3>Cor e letra</h3>
          <div className="es-campos">
            <Campo id="dc-cor" label="Cor principal" dica={contraste(f.cor, "#ffffff") < 4.5 ? "Esta cor é clara: nos títulos ela sai um pouco mais escura, para dar para ler." : undefined}>
              <input id="dc-cor" className="cf-cor" type="color" value={f.cor} onChange={(ev) => mudar({ cor: ev.target.value })} />
            </Campo>
            {escolha("letra", "Letra", [["moderna", "Moderna"], ["classica", "Clássica, com serifa"]])}
            {escolha("tamanhoLetra", "Tamanho da letra", TAMANHOS)}
          </div>
        </section>
        <section className="panel cf-cartao">
          <h3>Topo e rodapé</h3>
          <div className="es-campos">
            {escolha("topo", "Topo da folha", [["linha", "Com linha colorida"], ["faixa", "Faixa colorida"], ["simples", "Simples"]])}
            {escolha("logo", "Logo", [["esquerda", "À esquerda"], ["centro", "No centro"], ["direita", "À direita"], ["nao", "Não mostrar"]])}
            {f.logo !== "nao" && escolha("tamanhoLogo", "Tamanho da logo", TAMANHOS)}
            <Campo id="dc-rodape" label="Texto do rodapé (opcional)" largo>
              <textarea id="dc-rodape" className="input" rows={2} maxLength={300} placeholder="Ex.: horário de atendimento ou rede social" value={f.rodape} onChange={(ev) => mudar({ rodape: ev.target.value })} />
            </Campo>
          </div>
          {f.logo !== "nao" && (!dados.logoUrl || webp) && (
            <p className="cf-dica">{webp ? "Para a logo sair também no recibo, envie a imagem de novo em " : "A clínica ainda não tem logo. Envie em "}<button type="button" className="cf-elo" onClick={() => navigate("/admin/site")}>Página na internet</button>.</p>
          )}
        </section>
        <p className="cf-dica">As receitas controladas mantêm as faixas azul e amarela, que identificam o tipo de receita. PDFs que a clínica enviou prontos não mudam.</p>
        <div className="cf-docs-fim"><button type="button" className="btn btn-ghost" onClick={() => setF(APARENCIA_PADRAO)}>Voltar ao padrão</button><BarraSalvar busy={busy} /></div>
      </form>
      </div>
      <section className="cf-docs-previa" aria-label="Prévia">
        <div className="cx-tipos la-modo" role="radiogroup" aria-label="Documento da prévia">
          {EXEMPLOS.map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={exemplo === id} className={exemplo === id ? "is-on" : ""} onClick={() => setExemplo(id)}>{l}</button>)}
        </div>
        <div ref={caixa} className="cf-docs-folha" style={{ height: 1180 * escala }}><iframe title="Prévia do documento" sandbox="allow-same-origin" srcDoc={html} style={{ transform: `scale(${escala})`, height: 1180 }} /></div>
        <p className="cf-dica">Exemplo com dados inventados. Role a folha para ver o resto.</p>
      </section>
    </div>
  );
};
