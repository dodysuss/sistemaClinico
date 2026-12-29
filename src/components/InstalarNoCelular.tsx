import React, { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { api } from "../lib/api";
import { aoMudarInstalacao, instalar, jaInstalado, podeInstalar } from "../lib/pwa";

/** Botão de instalar quando o navegador permite; senão, o caminho pelo menu (iPhone não tem botão). */
export const InstalarNoCelular: React.FC = () => {
  const [, redesenhar] = useState(0);
  useEffect(() => aoMudarInstalacao(() => redesenhar((n) => n + 1)), []);
  const android = /android/i.test(navigator.userAgent);
  const [apk, setApk] = useState("");
  useEffect(() => {
    if (android && !jaInstalado()) api.pub.aplicativo().then((r) => setApk(r.link), () => undefined);
  }, [android]);
  if (jaInstalado()) return null;
  if (apk)
    return (
      <section className="panel fpe-app">
        <Smartphone size={22} aria-hidden="true" />
        <div>
          <h2>Aplicativo para Android</h2>
          <p>Baixe, abra o arquivo e permita a instalação. Na primeira vez, digite este endereço: <strong>{window.location.host}</strong>. Depois ele se atualiza sozinho.</p>
        </div>
        <a className="btn btn-primary" href={apk}>Baixar</a>
      </section>
    );
  const iphone = /iphone|ipad/i.test(navigator.userAgent);
  return (
    <section className="panel fpe-app">
      <Smartphone size={22} aria-hidden="true" />
      <div>
        <h2>Sistema na tela inicial</h2>
        <p>
          {podeInstalar()
            ? "Abra o sistema como um aplicativo, sem loja."
            : !window.isSecureContext
              ? "Para instalar, o sistema precisa estar em um endereço com HTTPS. Peça a quem cuida do seu servidor."
              : iphone
                ? "No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início."
                : "No menu do navegador, toque em Instalar aplicativo ou Adicionar à tela inicial."}
        </p>
      </div>
      {podeInstalar() && (
        <button type="button" className="btn btn-primary" onClick={() => void instalar()}>
          Instalar
        </button>
      )}
    </section>
  );
};
