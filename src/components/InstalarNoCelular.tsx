import React, { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { aoMudarInstalacao, instalar, jaInstalado, podeInstalar } from "../lib/pwa";

/** Botão de instalar quando o navegador permite; senão, o caminho pelo menu (iPhone não tem botão). */
export const InstalarNoCelular: React.FC = () => {
  const [, redesenhar] = useState(0);
  useEffect(() => aoMudarInstalacao(() => redesenhar((n) => n + 1)), []);
  if (jaInstalado()) return null;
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
