import React, { useState } from "react";
import { api, type ConfiguracoesClinica } from "../../lib/api";
import { CamposEndereco } from "../CamposEndereco";
import { Campo } from "../Formulario";
import { BarraSalvar, useSalvar, type PainelProps } from "./Partes";

type Texto = Exclude<keyof ConfiguracoesClinica["empresa"], "endereco">;

/** Quem é a clínica no papel: aparece em contratos, recibos e no site. */
export const Empresa: React.FC<PainelProps> = ({ dados, onDados, avisar }) => {
  const [f, setF] = useState(dados.empresa);
  const { busy, salvar } = useSalvar(onDados, avisar);
  const campo = (k: Texto, label: string, max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, dica?: string) => (
    <Campo id={`ce-${k}`} label={label} dica={dica}><input id={`ce-${k}`} className="input" maxLength={max} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} /></Campo>
  );
  return (
    <form className="cf-pilha" onSubmit={(e) => { e.preventDefault(); void salvar(() => api.configuracoes.empresa(f), "Dados da empresa salvos."); }}>
      <section className="panel cf-cartao">
        <h3>Identificação</h3>
        <div className="es-campos">
          {campo("nome", "Nome da clínica", 140, { required: true })}
          {campo("razaoSocial", "Razão social", 160)}
          {campo("cnpj", "CNPJ", 18, { placeholder: "00.000.000/0000-00" })}
          {campo("ie", "Inscrição estadual", 20)}
          {campo("im", "Inscrição municipal", 20)}
        </div>
      </section>
      <section className="panel cf-cartao">
        <h3>Contato</h3>
        <div className="es-campos">
          {campo("telefone", "Telefone", 40, { inputMode: "tel" })}
          {campo("whatsapp", "WhatsApp", 20, { inputMode: "tel" }, "É o número do botão do site.")}
          {campo("email", "E-mail", 120, { type: "email" })}
        </div>
      </section>
      <section className="panel cf-cartao">
        <h3>Endereço</h3>
        {f.enderecoAntigo && <p className="cf-dica">Hoje está assim: <strong>{f.enderecoAntigo}</strong>. Preencha os campos para separar. Enquanto a rua estiver vazia, o site continua com esse texto.</p>}
        <div className="es-campos"><CamposEndereco prefixo="ce-end" valor={f.endereco} onChange={(endereco) => setF({ ...f, endereco })} /></div>
      </section>
      <section className="panel cf-cartao">
        <h3>Responsável</h3>
        <p className="cf-dica">Quem responde pela clínica. Dá para usar o nome e o registro nos seus modelos de contrato. Não aparece no site.</p>
        <div className="es-campos">
          {campo("responsavelNome", "Nome", 140)}
          {campo("responsavelRegistro", "Registro no conselho", 60, { placeholder: "CRBM, CRF, COREN…" })}
          {campo("responsavelCpf", "CPF", 14, { inputMode: "numeric" })}
        </div>
      </section>
      <BarraSalvar busy={busy} />
    </form>
  );
};
