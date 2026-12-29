import React, { useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { PulsoLogo } from "../components/PulsoLogo";
import { api, type ConviteInfo } from "../lib/api";
import { erroTexto } from "../lib/estetica";

/** Convite de empresa: a pessoa responsável cria a senha e entra na clínica dela. */
export const ConvitePage: React.FC<{ token: string }> = ({ token }) => {
  const [info, setInfo] = useState<ConviteInfo | null>(null);
  const [nome, setNome] = useState("");
  const [senha, setSenha] = useState("");
  const [senha2, setSenha2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    api.convite.ver(token).then((r) => { setInfo(r); setNome(r.nome); }, (e) => setErr(erroTexto(e, "Não foi possível abrir o convite.")));
  }, [token]);
  const aceitar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info) return;
    if (!info.temConta && senha.length < 10) return setErr("A senha precisa ter pelo menos 10 caracteres.");
    if (!info.temConta && senha !== senha2) return setErr("As duas senhas estão diferentes.");
    setBusy(true);
    setErr("");
    try {
      await api.convite.aceitar(token, { nome, senha });
      window.location.replace("/admin");
    } catch (e2) {
      setErr(erroTexto(e2, "Não deu certo. Tente de novo."));
      setBusy(false);
    }
  };
  return (
    <div className="auth-stage">
      <main className="panel" style={{ width: "min(440px, 100%)", padding: 28, display: "grid", gap: 16 }}>
        <span className="pulso-brand-mark"><PulsoLogo size={22} /></span>
        <div>
          <h1 className="auth-form-title">{info ? info.empresa : "Convite"}</h1>
          <p className="auth-form-sub">{info ? (info.temConta ? "Você já usa o sistema. Confirme sua senha para ganhar acesso a esta empresa." : "Crie sua senha para começar. Você vai ser responsável por esta empresa.") : err ? "" : "Abrindo o convite…"}</p>
        </div>
        {err && <div className="auth-error" role="alert">{err}</div>}
        {info && (
          <form className="auth-form" onSubmit={aceitar} noValidate>
            <div className="field"><label className="field-label" htmlFor="cv-mail">Seu login</label><input id="cv-mail" className="input" type="email" autoComplete="username" readOnly value={info.email} /></div>
            {!info.temConta && <div className="field"><label className="field-label" htmlFor="cv-nome">Seu nome</label><input id="cv-nome" className="input" autoComplete="name" maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} /></div>}
            <div className="field"><label className="field-label" htmlFor="cv-senha">{info.temConta ? "Sua senha atual" : "Crie uma senha"}</label><input id="cv-senha" className="input" type="password" autoComplete={info.temConta ? "current-password" : "new-password"} value={senha} onChange={(e) => setSenha(e.target.value)} />{!info.temConta && <span className="field-hint">Pelo menos 10 caracteres.</span>}</div>
            {!info.temConta && <div className="field"><label className="field-label" htmlFor="cv-senha2">Repita a senha</label><input id="cv-senha2" className="input" type="password" autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} /></div>}
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={16} className="wa-spin" /> : <ArrowRight size={16} />} {info.temConta ? "Aceitar convite" : "Criar conta e entrar"}</button>
          </form>
        )}
      </main>
    </div>
  );
};
