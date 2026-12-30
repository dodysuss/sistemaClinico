<p align="center"><a href="#bugs-e-prs"><img src="https://img.shields.io/badge/%F0%9F%90%9E%20Bugs%20e%20PRs-leia%20antes%20de%20abrir-ef4444?style=for-the-badge" alt="Bugs e PRs: leia antes de abrir"></a></p>

> [!IMPORTANT]
> **Atualização grande (09/12/2026).** Se você baixou o sistema antes e o `git pull` der erro, rode uma vez dentro da pasta:
> ```
> git fetch origin
> git reset --hard origin/main
> ```
> Atenção: isso descarta alterações que você tenha feito no código. Depois disso o `git pull` volta a funcionar normalmente.

> [!WARNING]
> **Versão beta.** O sistema ainda está em teste. Use com dados de demonstração e não cadastre pacientes reais até as validações terminarem.

<div align="center">

<img src=".github/readme/simbolo.png" width="112" alt="Símbolo do sistema" />

# Sistema de Atendimento em Estética

**Sistema para clínicas. Grátis, aberto e rodando no seu PC ou VPS.**

Agenda com sinal no Pix, recepção com caixa, prontuário com corpo, coração e arcada em 3D, documentos assinados pelo WhatsApp, WhatsApp com IA, financeiro, CRM e o site da clínica no mesmo lugar, sem mensalidade.

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-22c55e?style=flat-square)](./LICENSE)
[![Node 22.13+](https://img.shields.io/badge/node-22.13%2B-3b82f6?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![React 19](https://img.shields.io/badge/react-19-4f46e5?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![Pix](https://img.shields.io/badge/Pix-QR%20na%20hora-32BCAD?style=flat-square&logo=pix&logoColor=white)](#recepção-e-caixa)
[![Open source](https://img.shields.io/badge/open%20source-0800-1f56ff?style=flat-square)](#)

<br />

<a href="#instalação-rápida"><img src="https://img.shields.io/badge/%E2%AC%87%20Como%20instalar-1f56ff?style=for-the-badge" alt="Como instalar" height="44" /></a>
&nbsp;
<a href="https://x.com/mongarde"><img src="https://img.shields.io/badge/Siga%20no%20X-000000?style=for-the-badge&logo=x&logoColor=white" alt="Seguir @mongarde no X" height="44" /></a>

<br /><br />

<img src=".github/readme/telas/hoje.webp" alt="Tela Hoje, com o documento para aprovar, o próximo atendimento, a agenda e o dinheiro do dia" width="100%" />

</div>

## 🚧 Pedágio

O sistema é grátis. O pedágio não custa nada, só faz isso aqui antes de instalar:

- [ ] [Seguir o @mongarde no X](https://x.com/mongarde)
- [ ] [Visitar o deidegraca.com.br](https://deidegraca.com.br)
- [ ] ⭐ Dar uma estrela no projeto original, o Pulso

## Instalação rápida

**Mac ou Linux:**

```bash
git clone https://github.com/dodysuss/sistemaClinico.git
cd sistemaClinico
./instalar.sh
npm start
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/dodysuss/sistemaClinico.git
cd sistemaClinico
powershell -ExecutionPolicy Bypass -File instalar.ps1
npm start
```

Abra <http://127.0.0.1:4320/admin> e crie a conta de quem manda na clínica. Precisa do Node.js 22.13 ou mais novo. Prefere Docker? Veja [Docker e Dokploy](#docker-e-dokploy).

Quer só dar uma olhada antes? Rode `npm run demo` no lugar de `npm start`, abra <http://127.0.0.1:4320/admin?demo> e entre na clínica de exemplo, cheia de pacientes, agenda e financeiro. A demonstração fica desligada no `npm start` e não tem senha fixa: cada instalação gera a sua e mostra no terminal. Também dá para ver como cada pessoa da equipe enxerga o sistema: `?demo=recepcao`, `?demo=enfermagem` ou `?demo=medico`.

## Atualizar sozinho (Windows)

Abra o sistema sempre por **`iniciar.bat`** (dois cliques). Antes de ligar, ele olha a branch `main` deste repositório: se há versão nova, baixa, monta e só então troca. Sem internet, ou se algo der errado, abre a versão que já estava. A pasta `data` (os dados da clínica) não é trocada nem enviada; o banco é copiado para `data/antes-da-atualizacao` antes de cada troca, e a versão anterior do programa fica em `.atualizacao/anterior`.

## Atualizações

- **30/12/2026 · Do WhatsApp ao contrato.** A primeira mensagem de quem não tem ficha entra na coluna **Contato** do CRM. O orçamento para assinar destaca a **parcela**, com o total pequeno embaixo, e a página do orçamento ganhou **Aceitar e assinar**. Saiu o botão "Vender sem assinar". Veja [Do primeiro contato ao contrato](#do-primeiro-contato-ao-contrato).
- **30/12/2026 · Formas de pagamento e receita padrão.** Cada procedimento diz quais formas de pagamento aceita, e elas aparecem no site. Procedimentos, planos e pacotes podem ter **receita padrão**. Veja [Cadastro do procedimento](#cadastro-do-procedimento).
- **30/12/2026 · Contraste no site e correções.** Os cartões de procedimento ficam em lilás claro sobre o fundo escuro, e os de equipe, etapas e avaliações alternam tons claros e escuros da paleta escolhida. As janelas ganharam espaço entre os botões. Pacientes que sumiam do funil depois de agendar pelo site ou de ter a venda aprovada voltam a aparecer.
- **29/12/2026 · Aplicativo Android.** Abre o sistema do seu servidor em tela cheia. O GitHub monta e publica o aplicativo, e o aparelho busca a versão nova sozinho. Como preparar: `android/LEIAME.md`.
- **29/12/2026 · Apagar e restaurar.** A gestão apaga qualquer registro, mesmo confirmado, pago ou finalizado, pelo ícone da lixeira ao lado dele ou em **Sistema → Apagar e restaurar**. A confirmação mostra o que vai junto. Tudo vai para a lixeira e pode voltar. Prontuário e documento assinado não se apagam de vez: ficam guardados por 20 anos.
- **29/12/2026 · Cores do site.** Em **Estúdio do site → Cores do site**, escolha uma paleta pronta ou **Minhas cores** (principal, escura e fundo), com prévia antes de salvar. Valem também nas páginas que o paciente abre. O tom é ajustado sozinho quando o texto ficaria difícil de ler.
- **29/12/2026 · Modelo de contrato por cláusulas.** Em **Modelos e fichas → Contratos**, o contrato novo já começa com as cláusulas padrão e cada uma é editada, movida ou tirada separada. Os modelos antigos abrem do mesmo jeito.
- **29/12/2026 · Site por partes e páginas novas.** Em **Estúdio do site → Páginas e partes**, cada parte do site pode ser mudada, escondida, tirada ou trocada de lugar, com a prévia ao lado antes de salvar. Dá para **criar páginas** com endereço próprio, rascunho ou publicadas, no menu ou não.
- **29/12/2026 · Atualização automática no Windows** pelo `iniciar.bat`.
- **29/12/2026 · Contratos, planos e pacotes.** Vender um plano, pacote, serviço ou orçamento **cria o contrato na ficha do paciente**, com os pagamentos da própria venda; dá para imprimir ou mandar assinar pelo WhatsApp. O texto do contrato é **editado cláusula por cláusula**, e a clínica pode ter o próprio texto padrão. **Planos e Pacotes têm cadastros separados**, o pacote é montado marcando os serviços cadastrados, e o orçamento puxa serviços, planos e pacotes com o preço.
- **29/12/2026 · Mapa de injetáveis.** O mapa facial usa a **mesma cabeça do Planejamento 3D** (ou o rosto do paciente) e pode ser enviado em **PDF pelo WhatsApp**, com as fotos dos pontos.
- **29/12/2026 · Materiais e custo no cadastro do serviço.** Escolha o material do estoque ou cadastre na hora, com quantidade e **preço de custo** por unidade (já vem o da última compra). O sistema soma os materiais aos outros custos e mostra quanto sobra. Injetável entra no custo, e a baixa continua pelo mapa do paciente.
- **29/12/2026 · Todos os serviços no planejamento 3D.** Cada serviço ativo da clínica aparece como opção de marcação, com busca. O campo **No planejamento 3D**, no cadastro do serviço, diz se ele é injetável e em qual unidade; vazio, o sistema descobre pelo nome. **Lote e validade** passaram a ser opcionais também nos injetáveis; sem validade, não há aviso de vencimento.
- **29/12/2026 · Do planejamento 3D para Injetáveis.** O botão **Registrar aplicação** leva os pontos e as quantidades para o mapa de injetáveis. Lá, produto e lote são escolhidos uma vez para cada item, e registrar como aplicado dá baixa no estoque.
- **29/12/2026 · Planejamento facial em 3D.** Nova aba na ficha: marque pontos, linhas e regiões no rosto em 3D, com produto e dose, e baixe o PDF para assinar. Dá para montar o rosto do próprio paciente com a câmera, fotos ou vídeo: as imagens não saem do aparelho, e só o rosto pronto fica guardado, criptografado, na ficha.
- **29/12/2026 · Condições do orçamento.** Parcelas sem juros, desconto à vista e retorno incluso viraram caixas de seleção, com o número ajustável. Sem marcar, o orçamento não promete nada disso ao paciente.
- **29/12/2026 · Recibo de pagamento.** Na ficha do paciente, em Financeiro, cada pagamento abre uma janela para baixar o recibo em PDF ou enviar pelo WhatsApp. O recibo usa os dados de Configurações > Empresa e não substitui a nota fiscal.
- **29/12/2026 · Anexos: correção e envio pelo WhatsApp.** Escolher um arquivo em Anexos não fazia nada; agora ele entra. Cada anexo ganha o botão **Enviar**, que manda o próprio arquivo ao WhatsApp do paciente. Na conversa fica só o aviso do envio, porque a recepção lê as conversas e os anexos são da equipe clínica.
- **29/12/2026 · Orçamento da ficha corrigido.** A aba Orçamentos recusava todo orçamento como se valesse R$ 0,00. Valores como 1.500,00 também passam a ser lidos certo.
- **29/12/2026 · Termos da LGPD pelo WhatsApp.** Em Cadastro > Consentimentos & Preferências, **Enviar pelo WhatsApp** manda um ou mais termos num link só. O paciente responde a cada um, assina e tira a selfie, e a resposta entra no registro. Quem recusa mensagens pelo WhatsApp deixa de receber as automáticas. Os textos são modelos: peça a um advogado para revisar.
- **29/12/2026 · Paletas do site corrigidas.** Esmeralda e Vinho agora mudam mesmo o site e as páginas do paciente (antes ficava azul).
- **29/12/2026 · Cores da logo.** Painel, entrada, textos legais e modo escuro passam de azul para rosé, creme e grafite. O site ganha a paleta **Rosé** em Estúdio do Site > Paleta & Pix. Continuam em azul só onde a cor tem significado: classificação de risco, receita B, etiqueta Azul e mapa de injetáveis.
- **29/12/2026 · Símbolo novo.** A meia-lua da logo da clínica entra no lugar do coração azul: menu, entrada, páginas do paciente, aba do navegador e ícone do celular.
- **29/12/2026 · Nome novo.** O sistema agora se chama **Sistema de Atendimento em Estética** no painel, na entrada, no aplicativo do celular e nos textos legais. Os nomes técnicos (`PULSO_…`, `X-Pulso-…`) continuam iguais, para não quebrar instalações e integrações.
- **29/12/2026 · Anamnese pelo celular.** Em Fichas > Paciente responde (ou em Contratos e termos), a anamnese vai por link no WhatsApp: o paciente confirma quem é, responde, assina e tira a selfie. As respostas entram na aba Fichas, com alertas, autor e comprovante. Perguntas marcadas como **Só a equipe responde** não vão no link. A recepção envia, mas não lê as respostas. O link só abre fora da clínica com `PULSO_PUBLIC_URL`.
- **29/12/2026 · Fichas.** Além da anamnese, a ficha do paciente tem **avaliação** (com o número da vez anterior ao lado) e **evolução** (começa sempre em branco), com modelos prontos. Em Modelos e fichas, **perguntas prontas** por assunto entram com um toque, e cada modelo mostra quantas fichas já saíram dele. **Contrato com a venda:** itens, valor, desconto, pagamento, data e validade vêm da venda do caixa ou do plano escolhido na hora de enviar. Só a recepção e a gestão puxam valores.
- **29/12/2026 · Configurações numa tela só.** Menu por assunto, com os links antigos funcionando. **Empresa** com razão social, inscrições, responsável e endereço por campos. **Expediente** com até cinco períodos por dia, horário próprio por profissional, férias, folgas, feriados e datas especiais; ao cadastrar, mostra quem já estava marcado e ficou fora. **Agendamento pelo site:** ligar e desligar, antecedência de 15 minutos a 7 dias, aviso de até 200 letras, cancelar pelo link ou não, soltar o horário se o sinal não vier (só para quem marcar depois de ligar a regra) e os números de 30 dias. **Preferências:** como a agenda abre, telefone obrigatório, aviso de cadastro parecido e valores do caixa cobertos. **Aparelhos conectados:** ver e encerrar um por um, também em Meu perfil.
- **29/12/2026 · Compras.** Em Estoque > Compras, uma nota entra com vários produtos, frete, impostos e desconto, que são divididos no custo de cada um. Ao confirmar, os produtos entram no estoque e as parcelas vão para contas a pagar. O arquivo XML da nota (NF-e) preenche tudo: ele é lido no navegador e não é guardado. Depois da compra, o sistema mostra o que ficou mais caro e sugere o preço de venda. Compra não se apaga, cancela-se. Fornecedor ganhou CNPJ ou CPF conferido, razão social, inscrições, contato, endereço e histórico de compras.
- **29/12/2026 · Relatórios e painéis.** Em Relatórios: painel com três abas (Geral, Agenda e vendas, Financeiro), comparação com o período e o ano anteriores, calendário e números que abrem a lista que os forma. Onze relatórios com filtros, planilha e impressão, incluindo demonstrativo, quem precisa voltar e quem mudou o quê (vale a partir desta atualização). Orçamento vira venda no Caixa. Listas de categorias, marcas e etiquetas com cor. Compras do paciente na ficha.
- **29/12/2026 · Contas e repasse.** **Contas da clínica** com saldo, extrato, transferência, taxa da maquininha e o dia em que o cartão cai. **Repasse** com desconto opcional de taxa e custo, pagamento registrado e comprovante. O relatório do mês mostra quanto sobra por serviço e as despesas por tipo.
- **29/12/2026 · Contas a pagar e a receber.** O Financeiro ganhou a aba **A pagar e receber**: contas que **se repetem** ou são **parceladas**, **pagamento de só uma parte**, juros, multa e desconto, fornecedor, filtros por vencimento ou pagamento, planilha e impressão. As **categorias e subcategorias** de receita e despesa agora são da clínica.
- **29/12/2026 · Venda completa.** O caixa vende **serviços, atendimentos a receber, produtos e kits na mesma venda**, com profissional e comissão por item, preço e desconto por item, **cartão parcelado com taxa por parcela** e venda **em aberto ou paga em parte**. A gestão cria **campos próprios da venda**, limita o desconto da recepção e **reabre o último caixa**. **Como conheceu a clínica** tem lista própria, campanha e relatório de quanto cada origem trouxe.
- **28/12/2026 · Venda de produtos.** O caixa vende **produtos e kits** com desconto, pagamento dividido, troco e leitor de código de barras, e o estoque baixa sozinho. Cada serviço pode ter os **materiais que gasta**: concluir o atendimento dá a baixa.
- **28/12/2026 · Agenda.** Vários serviços seguidos na mesma visita, **repetição com conferência de cada data** (e outro horário sugerido quando está ocupado), arrastar para remarcar com o mouse e impressão do dia, da semana ou do mês.
- **28/12/2026 · Serviços.** Cor na agenda, custo, comissão própria, quem atende pelo link, preço escondido, alteração em massa e planilha. **Sala e equipamento “um por vez” só recebem um atendimento por horário**, na agenda e no link.
- **28/12/2026 · Estoque.** Produtos, fornecedores, lotes com validade, aviso de produto acabando ou vencendo, saída por uso ou perda, contagem e histórico. **Aplicar um injetável no mapa dá baixa no lote escolhido**, e a gestão vê quais pacientes receberam cada lote.
- **28/12/2026 · Agenda e caixa no celular.** Agenda em **Lista, Dia, Semana e Mês** com faixa de dias, a hora de agora e os **horários livres** prontos para agendar. **Caixa** com abertura, entradas, despesas, sangria, reforço e fechamento conferindo a gaveta. Financeiro por **dia, semana e mês** com os serviços que mais venderam. No celular, **barra de atalhos** e **instalação na tela inicial** (precisa de HTTPS). **Ajuda guiada** em cada tela.
- **28/12/2026 · O sistema agora é da estética.** Anamnese clínica, facial, capilar e corporal com **campos da própria clínica**, **fotos de antes e depois** cifradas, **mapa de injetáveis em 3D** (rosto e corpo, com produto, dose, lote e validade), **planos e pacotes** com controle de sessões, **vouchers** de desconto, procedimento e presente, **modelos** de contratos e termos de consentimento, e **mensagens automáticas** no WhatsApp (vêm desligadas). Tudo do paciente em uma ficha só. **Biomédicos, enfermeiros e esteticistas** entram no cadastro de profissionais. **Saíram:** CID-10, problemas/diagnósticos, painéis de cardiologia, odontologia e fisioterapia, fila com chamada, TV e classificação de risco. Os registros antigos continuam no banco, só não aparecem mais.
- **28/12/2026 · Assinatura pelo celular e farmacêuticos.** Mande um PDF ou um termo pelo WhatsApp e o paciente **lê, assina com o dedo e tira uma selfie** como prova. **Farmacêuticos** entram no cadastro de profissionais, com CRF. Os módulos do SUS e de prefeituras (BPA, Radar SUS, SIGTAP) **saíram**. Quem já usava: os registros antigos continuam no banco, só não aparecem mais.
- **09/12/2026 · O sistema ficou especialista. 🫀🦷** Prontuário com **coração 3D que bate** (câmaras, valvas, coronárias, ECG, eco e escores), **arcada 3D dente por dente** (cárie, canal e implante face por face, que já viram orçamento) e **mapa da dor da fisioterapia** (goniometria, força e testes especiais). **BPA do SUS automático:** a produção do mês sai das evoluções com SIGTAP, um arquivo por prefeitura, no formato do BPA Magnético. **Auditoria do SUS:** o que seria glosado (CBO, CID, sexo, idade, serviço/classificação, fora do contrato, repetido) fica segurado com o motivo, e correção é por adendo. Primeiro acesso com passo do SUS (CNES, CPF/CNS da equipe, SIGTAP e prefeituras) e uma tela de novidades para quem atualizou.
- **09/12/2026 · Segurança.** Webhook da Meta só entra com assinatura válida; agendar, confirmar, triagem e proposta pelo site têm limite por IP; a lista pública de clínicas vem fechada; links de confirmação e triagem vencem 7 dias depois da consulta; chave de API nasce só com leitura; avisos no início do servidor quando falta `PULSO_TRUST_PROXY` ou `NODE_ENV=production`.
- **05/12/2026 · LGPD.** Termos de uso e aviso de privacidade (com link no agendamento, na triagem e no login), **Baixar dados** e **Remover** na ficha do paciente (quem já foi atendido é arquivado e o prontuário fica guardado 20 anos) e consentimento da triagem que não vem mais marcado.
- **05/12/2026 · Correção de segurança, atualize.** ⚠️ O agendamento pelo site não mexe mais na ficha de quem já é paciente (antes, quem sabia o telefone trocava o nome e via CPF, alergias e remédios no link da triagem). A triagem agora só **soma** alergias e remédios, nunca apaga. A recepção não recebe dado clínico nem na resposta de quando salva a ficha. Os links que vão para o paciente usam o endereço da clínica, não o que vem no pedido (configure `PULSO_PUBLIC_URL` no servidor). Só o dono cria ou tira alguém da gestão. E a **TV da recepção agora abre com um código**: clique em **TV** no painel e use o endereço que aparece (termina em `?k=...`) no aparelho da recepção.
- **05/12/2026 · Primeira versão. 🫀** O sistema sai do forno: agenda com sinal no Pix, recepção que recebe no Pix (QR na hora), no dinheiro (com troco) ou no cartão e fecha o caixa do dia, fila com chamada na TV por voz, prontuário com CID-10, SIGTAP e corpo 3D com zoom onde você aponta, WhatsApp com IA, financeiro, CRM, relatórios, contratos, Radar SUS e o site da clínica. Vem muito mais por aí.

## Sobre

Sistema de gestão para clínicas de estética. Junta o site que agenda sozinho, a recepção, o consultório e a gestão numa aplicação local, com dados em SQLite na sua máquina.

> Cada pessoa da equipe vê só o que é dela: a recepção cuida de chegada, agenda, conversas, planos e caixa e **nunca vê prontuário**; quem atende abre o prontuário; a gestão vê tudo.

## O que o sistema reúne

- **Site da clínica e agendamento:** página pronta com fotos, serviços e horários livres. O paciente marca sozinho e paga o sinal no Pix; horário ocupado é recusado.
- **Agenda Blindada:** lista, dia, semana e mês, horários livres, encaixes, bloqueios, confirmação e reagendamento pelo link do paciente.
- **Recepção e caixa:** atendimentos do dia, chegada, Pix com QR e copia e cola gerado na hora, dinheiro com troco, cartão, e o caixa com abertura, lançamentos e fechamento da gaveta.
- **Ficha do paciente:** cadastro, atendimentos, anamnese, prontuário, fotos, injetáveis, planos, orçamentos, financeiro, contratos e anexos em um só lugar.
- **Anamnese e prontuário:** modelos clínico, facial, capilar e corporal que a clínica edita, alertas na ficha, evolução e fotos de antes e depois com comparação.
- **Mapa de injetáveis:** planejador facial e corporal em 3D, com produto, quantidade, lote e validade por ponto e os totais somados.
- **Pacientes:** importação de planilha (.xlsx ou .csv) com conferência antes de gravar, união de cadastros repetidos, etiquetas, filtros e bloqueio do agendamento pelo link por pessoa.
- **Serviços:** preço, parcelas, formas de pagamento, receita padrão, custo, comissão, cor, sala, equipamento e o que aparece no link de agendamento.
- **Estoque:** produtos, lotes, validade, fornecedores e estoque mínimo, com baixa automática pela venda no caixa, pelo serviço concluído e pelo mapa de injetáveis.
- **Planos e vouchers:** pacotes com sessões, validade e parcelas; cupons de desconto, de procedimento e vales-presente.
- **Mensagens automáticas:** agendamento, confirmação, aniversário, pós-atendimento, retorno e cobrança pelo WhatsApp. Na API oficial da Meta, fora da janela de 24 horas só passam modelos aprovados por ela.
- **Documentos para assinar:** o paciente recebe o link no WhatsApp, confirma quem é, lê, assina e tira a selfie. A clínica guarda o comprovante com data, IP, aparelho e a conferência de que nada mudou.
- **Conversas no WhatsApp:** todas as conversas da clínica num lugar, setores, e uma IA que responde, triagem e passa para a equipe em assunto de saúde.
- **CRM e recuperação:** funil Kanban que já recebe quem escreve pelo WhatsApp pela primeira vez, orçamentos parados, faltas e retornos vencidos com mensagem pronta.
- **Financeiro:** quanto entrou, quanto sobrou, saldo das contas, taxas de cartão, repasse por profissional com comprovante, recibo A4 e cobrança Pix.
- **Relatórios e contratos:** números do mês, acordos com empresas e convênios com teto.
- **Agência e API:** chaves de API e webhooks para n8n, ZapFlow e afins.

## Do primeiro contato ao contrato

O caminho do paciente dentro do sistema, passo a passo. Todos os prints usam a clínica de demonstração, com pessoas e valores inventados.

### 1. O primeiro WhatsApp cai no CRM

Quem escreve pela primeira vez e ainda não tem ficha entra sozinho na coluna **Contato** do CRM. À medida que a conversa anda, arraste o cartão para a próxima etapa. Quem já tem ficha continua na etapa em que está, sem cadastro repetido. Quem já tinha escrito antes desta atualização não entra sozinho.

![CRM com a coluna Contato](.github/readme/telas/crm.webp)

### 2. O orçamento vai para o paciente assinar

Na ficha, em **Orçamentos**, crie o orçamento. A janela de envio abre em seguida, já com as parcelas e só com as formas de pagamento que os procedimentos aceitam. Confira e toque em **Enviar pelo WhatsApp**.

![Janela de envio do orçamento](.github/readme/telas/orcamento-enviar.webp)

O paciente recebe o link pronto: abre, confirma quem é, lê, assina com o dedo e tira a selfie. Não precisa pedir nada à clínica. O destaque é a **parcela**; o **valor total** aparece logo abaixo, em letra pequena. O orçamento, o contrato e os termos de consentimento são assinados de uma vez só.

<p align="center">
<img src=".github/readme/telas/cel-orcamento.webp" width="38%" alt="Orçamento no celular, com o botão Aceitar e assinar" />
<img src=".github/readme/telas/cel-assinar.webp" width="38%" alt="Documento para assinar, com a parcela em destaque e o total embaixo" />
</p>

> Para o link sair sozinho, o WhatsApp da clínica precisa estar conectado em **Conexões** e o sistema precisa de um endereço na internet com HTTPS (`PULSO_PUBLIC_URL`). Sem o WhatsApp conectado, a janela oferece **Copiar link** e **Abrir no meu WhatsApp**.

### 3. A gestão aprova e nasce a venda

Assinado, o contrato fica em **rascunho** e aparece na tela **Hoje**. Só depois de **Aprovar** a venda e as parcelas entram no Financeiro e o contrato começa a valer.

![Documento pendente na tela Hoje](.github/readme/telas/hoje.webp)

## Cadastro do procedimento

Em **Serviços**, cada procedimento guarda o que aparece no site, no orçamento e no atendimento.

- **Parcelas no site:** a parcela vai em destaque e o total, pequeno, embaixo.
- **Formas de pagamento aceitas:** marque Pix, cartão de crédito, cartão de débito, dinheiro ou transferência. As marcadas aparecem no cartão do procedimento no site e na hora de enviar o orçamento.
- **Receita padrão:** cadastre uma vez no procedimento, no plano ou no pacote. No prontuário, escolha **Usar receita padrão** e os campos se preenchem. O profissional confere antes de salvar. A receita padrão não vai para o site.

| | |
| --- | --- |
| ![Parcelas e formas de pagamento](.github/readme/telas/formas-pagamento.webp) | ![Receita padrão](.github/readme/telas/receita-padrao.webp) |
| **Parcelas e formas de pagamento:** escolha o que o procedimento aceita. | **Receita padrão:** medicamento, dose, frequência e orientação. |
| ![Receita no prontuário](.github/readme/telas/prontuario.webp) | ![No site](.github/readme/telas/site-servicos.webp) |
| **Receita no prontuário:** um toque preenche, o profissional confere. | **No site:** cartões em lilás claro sobre o fundo escuro, com parcelas e formas de pagamento. |

## Telas

| | |
| --- | --- |
| ![Agenda](.github/readme/telas/agenda.webp) | ![Caixa](.github/readme/telas/caixa.webp) |
| **Agenda:** sala de espera, sinal no Pix e a grade por profissional. | **Caixa:** abertura, vendas, lançamentos e fechamento da gaveta. |
| ![Financeiro](.github/readme/telas/financeiro.webp) | ![Relatórios](.github/readme/telas/relatorios.webp) |
| **Financeiro:** recebido, despesas, o que sobrou e o que falta receber. | **Relatórios:** painel do período, com comparação e calendário. |
| ![Estoque](.github/readme/telas/estoque.webp) | ![Pacientes](.github/readme/telas/pacientes.webp) |
| **Estoque:** produtos, lotes, validade e aviso do que está acabando. | **Pacientes:** toda a base, com filtros, etiquetas e origem. |
| ![Serviços](.github/readme/telas/servicos.webp) | ![Site da clínica](.github/readme/telas/site.webp) |
| **Serviços:** preço, duração, sinal e o que aparece no link. | **Site da clínica:** o paciente agenda sozinho, com sinal no Pix. |
| ![Mapa de injetáveis](.github/readme/telas/injetaveis.webp) | ![Planejamento 3D](.github/readme/telas/planejamento-3d.webp) |
| **Mapa de injetáveis:** corpo e rosto em 3D, com produto, dose e lote por ponto. | **Planejamento 3D:** pontos, linhas e regiões no rosto, com PDF para assinar. |

### No celular

<p align="center">
<img src=".github/readme/telas/cel-hoje.webp" width="31%" alt="Tela Hoje no celular" />
<img src=".github/readme/telas/cel-agenda.webp" width="31%" alt="Agenda no celular" />
<img src=".github/readme/telas/cel-site.webp" width="31%" alt="Site da clínica no celular" />
</p>

## Recepção e caixa

A recepcionista recebe direto na lista do dia, em **Atendimentos**. Todo paciente com valor em aberto tem o botão **Receber**, já com o que falta pagar (preço menos o sinal do site).

| Forma | Como funciona |
| --- | --- |
| **Pix** | O sistema gera o QR e o copia e cola na hora, com a chave Pix da clínica e o valor certo. O paciente paga, cai direto na conta da clínica, e a recepção confirma em **Pix caiu, confirmar**. Se ele pagar a chave sem o QR, é só escolher Pix e confirmar. |
| **Dinheiro** | Informe quanto o paciente entregou e o sistema mostra o troco. |
| **Débito ou crédito** | Passou na maquininha, confirma. |

Ao lado da lista fica o **Caixa de hoje**: o total do dia e quanto entrou em dinheiro, Pix, débito e crédito. O dinheiro é o que tem que estar na gaveta no fim do dia. Relatórios, despesas e repasse ficam com a gestão.

A chave Pix da clínica é cadastrada pela gestão em **Estúdio do Site**. Sem ela, o botão de gerar QR avisa o que falta.

## Documentos para assinar

Na ficha do paciente, abra **Assinaturas** e use **Enviar documento**: escolha um PDF ou escreva o texto. O link vai pelo WhatsApp da clínica e vale pelos dias que você escolher.

- **Precisa de endereço na internet com HTTPS.** Configure `PULSO_PUBLIC_URL` (ex.: `https://clinica.exemplo.com.br`). Sem HTTPS, o navegador não abre a câmera dentro da página.
- **O paciente confirma quem é** com o CPF (ou o nascimento) da ficha antes de ver qualquer coisa. Depois de 5 erros o link trava.
- **Documento, assinatura e selfie ficam criptografados** em `data/exames/assinaturas`. A chave é `data/.pulso-secret.key` (ou `PULSO_SECRET_KEY`): **guarde uma cópia dela; sem a chave não dá para abrir os documentos**.
- **Quem vê:** a selfie e o comprovante são da equipe clínica e da gestão. A recepção envia e acompanha a situação.
- **Valor legal:** é uma assinatura eletrônica com provas (Lei 14.063/2020), não um certificado ICP-Brasil. Documentos que a lei exige com ICP-Brasil não servem aqui. Confirme com o seu advogado.

## Tecnologias

- **Interface:** React 19, TypeScript, Vite, three.js (corpo 3D) e lucide-react.
- **Servidor:** Node.js, Express 5 e módulos ES.
- **Persistência:** SQLite local (`node:sqlite`), com as tabelas criadas e atualizadas pelo próprio servidor.
- **Integrações:** Pix EMVCo com QR, WhatsApp, provedores de IA com chave própria, webhooks e API v1.

## Requisitos

- Node.js 22.13 ou superior (recomendado: a versão LTS).
- npm (vem junto com o Node).
- Para WhatsApp, IA e outras integrações, as contas e chaves de cada serviço, configuradas dentro do sistema.

## Instalação e execução

Com o instalador (instala as dependências e gera a interface):

```bash
git clone https://github.com/dodysuss/sistemaClinico.git
cd sistemaClinico
./instalar.sh        # no Windows: powershell -ExecutionPolicy Bypass -File instalar.ps1
npm start
```

Ou na mão:

```bash
npm ci
npm run build
npm start
```

Abra <http://127.0.0.1:4320>. O site da clínica fica na raiz e o painel em `/admin`.

### Docker e Dokploy

O repositório tem um `Dockerfile`.

```bash
docker build -t pulso .
docker run -d --name pulso --restart unless-stopped -p 4320:4320 -v pulso-data:/app/data pulso
```

Abra <http://127.0.0.1:4320/admin>. Para parar e iniciar de novo: `docker stop pulso` e `docker start pulso`. Os dados continuam no volume `pulso-data`.

**No Dokploy:** crie um serviço do tipo **Application**, escolha **GitHub** como fonte e informe `https://github.com/dodysuss/sistemaClinico`. O Dokploy acha o `Dockerfile` sozinho. Coloque a porta do container `4320`, ligue um domínio com HTTPS pelo proxy da plataforma e adicione um volume persistente com destino **`/app/data`**.

- **`/app/data` é obrigatório:** é ali que ficam o banco, a chave de criptografia, a sessão do WhatsApp, fotos, exames e anexos. Sem o volume, tudo some a cada deploy.
- **Crie sua conta logo depois do deploy.** Em produção, a primeira conta pede o **código de instalação** que aparece no log do servidor ao iniciar (ou o valor de `PULSO_SETUP_TOKEN`).
- Faça backup de `/app/data` antes de atualizar. Para atualizar, faça o redeploy mantendo o mesmo volume.

### Num servidor (VPS), use um domínio com HTTPS

Coloque um proxy com HTTPS na frente: o do Dokploy ou Coolify, Caddy (`seu-dominio { reverse_proxy 127.0.0.1:4320 }`) ou Nginx com Let's Encrypt. Se o proxy estiver em outra máquina, informe-o em `PULSO_TRUST_PROXY`. Com `NODE_ENV=production` o sistema desliga a demonstração, fecha o CORS e passa a pedir o código de instalação.

| Variável | Para quê |
| --- | --- |
| `PORT` / `HOST` | Porta (padrão `4320`) e endereço (padrão `127.0.0.1`; no Docker, `0.0.0.0`). |
| `NODE_ENV=production` | Modo produção: sem demo, CORS fechado e código de instalação. |
| `PULSO_SETUP_TOKEN` | Código de instalação fixo (senão um aleatório sai no log). |
| `PULSO_PUBLIC_URL` | Endereço da clínica na internet (ex.: `https://pulso.suaclinica.com.br`). É ele que vai nos links de confirmação, triagem e Pix. Sem ela, o sistema usa o endereço por onde a equipe entrou no painel. |
| `PULSO_TRUST_PROXY` | Proxy reverso confiável (ex.: `1`, `loopback`, `10.0.0.0/8`). |
| `PULSO_DEMO=1` | Liga a clínica de demonstração (vem desligada). Não use num servidor aberto. |
| `PULSO_PUBLIC_RATE_MAX` | Quantas gravações pelo site cada IP faz a cada 15 min (padrão `20`). |
| `PULSO_PUBLIC_LINK_DAYS` | Dias depois da consulta em que os links de confirmação e triagem ainda abrem (padrão `7`). |
| `PULSO_PUBLIC_CLINIC_LIST=1` | Mostra a lista pública de clínicas da instalação (vem fechada). |

### Desenvolvimento

Em um terminal, o servidor:

```bash
npm start
```

Em outro, o Vite:

```bash
npm run dev
```

## Primeiro acesso

Na primeira vez que abre o painel, o sistema pede a conta de quem manda na clínica e depois guia o primeiro acesso, passo a passo:

1. **Clínica:** nome, especialidade, WhatsApp e endereço.
2. **Horário:** dias e horas de atendimento.
3. **Equipe:** se você também atende e quem mais atende.
4. **Serviços:** o que a clínica oferece, e quanto custa.
5. **Pagamento:** chave Pix e se cobra sinal no agendamento.

Dá para pular e voltar depois. Recepção, enfermagem e profissionais entram com o acesso que a gestão der para cada um.

### Testou a demonstração antes?

Ao trocar `npm run demo` por `npm start`, a tela **Criar conta administradora** pede o **código de instalação**, que aparece na janela do terminal.

### Esqueceu a senha?

No computador ou servidor onde o sistema roda, na pasta do projeto:

```bash
node scripts/usuario.mjs --email voce@clinica.com --senha 'SenhaNovaForte!2026'
```

No Docker: `docker exec -it pulso node scripts/usuario.mjs --email voce@clinica.com --senha '...'`.

### Várias empresas no mesmo sistema

Quem fez a instalação vê a tela **Empresas**: cadastra outra clínica (vazia) e manda o link para a pessoa responsável criar a senha dela. Cada empresa só enxerga os próprios dados, e quem administra o sistema não vê os pacientes das outras. Suspender tira a empresa do ar sem apagar nada.

Para passar essa administração a outra conta: `node scripts/usuario.mjs --email outra@clinica.com --senha '...' --dono-do-sistema`.

## Comandos disponíveis

| Comando | Uso |
| --- | --- |
| `npm run dev` | Inicia a interface Vite para desenvolvimento. |
| `npm run build` | Gera a interface de produção em `dist/`. |
| `npm run typecheck` | Verifica os tipos TypeScript sem emitir arquivos. |
| `npm start` | Inicia o servidor Express e serve a aplicação. |
| `npm test` | Roda a bateria de testes: Pix, agenda, recepção e caixa, prontuário, assinatura, IA e segurança. |

## Estrutura do projeto

```text
server/                 API, SQLite, regras de negócio e integrações
server/dia.mjs          Atendimentos do dia, recepção, caixa, exames e tarefas
server/pix.mjs          Pix EMVCo (payload, CRC16 e QR)
server/modelos.mjs      Modelos de contratos, termos e anamneses
server/fotos.mjs        Fotos de antes e depois (cifradas)
server/injetaveis.mjs   Mapa de injetáveis
server/planos.mjs       Planos, pacotes e vouchers
server/automacoes.mjs   Mensagens automáticas no WhatsApp
server/whatsapp.mjs     WhatsApp e conversas
server/ai.mjs           IA das conversas e do consultório
server/assinaturas.mjs  Documentos assinados pelo celular, com selfie
src/                    Aplicação React e telas
public/anatomia/        Modelo 3D do corpo (corpo-pele-v1.bin, feito de corpo.glb por scripts/fazer-corpo-pele.mjs)
scripts/                Testes e o utilitário de usuário
data/                   Banco local, chaves e arquivos (nunca vai para o git)
```

## Dados e segurança

- O banco e os arquivos da clínica ficam em `data/`. Faça backup dessa pasta antes de atualizar ou migrar.
- **Não publique nem inclua `data/`, bancos SQLite, chaves, tokens ou sessões do WhatsApp em commits, pacotes ou prints.** Perder a chave local impede ler os segredos que já estavam cifrados.
- A recepção nunca recebe dado clínico: o servidor corta o prontuário antes de responder, não só a tela.
- Senhas com scrypt, sessão HttpOnly, proteção contra força bruta e CSRF, CORS fechado, webhooks que não alcançam a rede interna e chaves de API limitadas.
- O banco **não é criptografado inteiro** (só senhas, chaves e tokens são). Use disco criptografado no servidor (FileVault, BitLocker, LUKS ou o volume criptografado do seu provedor) e backup criptografado.

## LGPD, termos e privacidade

Dados de saúde são **dados sensíveis** pela LGPD. A clínica que instala o sistema é a controladora deles. O que o sistema já faz por ela:

- **Aviso de privacidade pronto** para o paciente, em [`/privacidade.html`](./POLITICA-DE-PRIVACIDADE.md), com link no agendamento, na triagem e no login. Troque os campos entre colchetes pelos dados da sua clínica.
- **[Termos de uso](./TERMOS-DE-USO.md)** do software, em `/termos-de-uso.html`.
- **Cópia dos dados (art. 18):** na ficha do paciente, a gestão clica em **Baixar dados** e recebe um arquivo com cadastro, consultas, prontuário, exames, pagamentos e conversas.
- **Saída do cadastro:** **Remover** na ficha. Quem já foi atendido é **arquivado** (some das listas e do CRM, e o prontuário fica guardado 20 anos, como manda a Lei 13.787/2018). Quem nunca foi atendido é apagado de verdade.
- **Consentimento sem caixa marcada:** na triagem o paciente marca sozinho que leu o aviso.
- **Registro de acessos:** login, exportação, remoção e mudanças sensíveis ficam no registro de auditoria.
- **Cada um vê o seu:** recepção sem prontuário, link de triagem secreto.

## Documentação relacionada

- [Termos de uso](./TERMOS-DE-USO.md)
- [Aviso de privacidade](./POLITICA-DE-PRIVACIDADE.md)

## Projeto

Este sistema é baseado no **Pulso**, desenvolvido por [Matheus Mongarde](https://github.com/matheusmongarde).

### Créditos

- Mascote feito com o [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) (MIT).
- Planejamento facial 3D: adaptado de [Estética facial 3D](https://github.com/wolverine307mda/estetica-facial-3d), de Mario de Domingo (MIT). Modelos e licenças em [planejamento/CREDITOS.md](./planejamento/CREDITOS.md).
- Modelo 3D do corpo: *Écorché*, licença [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (veja `public/anatomia`).

## Bugs e PRs

**Este projeto é de vocês.** O código está inteiro aqui, de graça. Baixe, modifique, adapte para o seu cliente, venda, monte sua empresa em cima dele e vá ganhar dinheiro. Sério, fique à vontade: foi para isso que ele foi aberto.

**Não aceitamos Pull Requests.** 🙏 Não é falta de humildade: PR foge do escopo do projeto e atrapalha o desenvolvimento local. Quer algo diferente? Faça um fork e deixe do seu jeito. Os Pull Requests estão desligados neste repositório.

**Achou um bug ou um problema?** Abra uma [issue](../../issues) contando o que aconteceu e como reproduzir. A gente vai ter o maior prazer do mundo em corrigir. 💙

**Não colocamos empresas comerciais nos nossos projetos.** Todas as funções são grátis, 0800, para todo mundo. Integração, patrocínio ou serviço pago de terceiro não entra, nem por PR nem por issue.

**Bots abrindo PR e issue automática:** economizem seus tokens. Vão ser fechados sem leitura. 😄
