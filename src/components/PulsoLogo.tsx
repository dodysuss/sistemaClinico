import React from "react";

interface PulsoLogoProps {
  size?: number;
}

/**
 * Símbolo do sistema: a meia-lua da logo da clínica (public/simbolo.svg).
 * `size` é o tamanho do antigo ícone; o símbolo sai um pouco maior para ler bem.
 */
export const PulsoLogo: React.FC<PulsoLogoProps> = ({ size = 22 }) => {
  const px = Math.round(size * 1.75);
  return <img className="pulso-mascote" src="/simbolo.svg" width={px} height={px} alt="" aria-hidden="true" draggable={false} />;
};
