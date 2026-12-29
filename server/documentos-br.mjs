/** Validação de documentos brasileiros usada nos cadastros. */
export function validCpf(value) {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  const digit = (length) => {
    const sum = [...value.slice(0, length)].reduce((total, item, index) => total + Number(item) * (length + 1 - index), 0);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return digit(9) === Number(value[9]) && digit(10) === Number(value[10]);
}

/** CNPJ sem pontuação, ou null se os dígitos verificadores não baterem. Aceita o CNPJ com letras, em uso desde 2026. */
export function normalizarCnpj(value) {
  const v = String(value || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!/^[0-9A-Z]{12}\d{2}$/.test(v) || /^(.)\1{13}$/.test(v)) return null;
  const digito = (n) => {
    let soma = 0;
    for (let i = 0; i < n; i += 1) soma += (v.charCodeAt(i) - 48) * (((n - 1 - i) % 8) + 2);
    return soma % 11 < 2 ? 0 : 11 - (soma % 11);
  };
  return digito(12) === Number(v[12]) && digito(13) === Number(v[13]) ? v : null;
}
