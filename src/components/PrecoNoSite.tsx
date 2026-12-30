import React from "react";
import { precoPublico, totalPublico, type PrecoPublico } from "../lib/api";

/** A parcela em destaque, com asterisco, e o total em letra menor logo abaixo. */
export const PrecoNoSite: React.FC<{ p?: PrecoPublico | null }> = ({ p }) => {
  const total = totalPublico(p);
  return (
    <>
      {precoPublico(p)}
      {total && <>*<small className="cl-preco-total">* {total}</small></>}
    </>
  );
};
