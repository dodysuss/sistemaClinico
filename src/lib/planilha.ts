/** Lê planilha (.xlsx ou .csv) no próprio navegador, sem enviar o arquivo para lugar nenhum. */

const LIMITE = 60 * 1024 * 1024;

async function descompactar(dados: Uint8Array): Promise<Uint8Array> {
  const fluxo = new Blob([dados as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Um .xlsx é um zip com XMLs dentro: devolve só os arquivos pedidos. */
async function abrirZip(buf: ArrayBuffer): Promise<(nome: string | RegExp) => Promise<Document | null>> {
  const v = new DataView(buf);
  const b = new Uint8Array(buf);
  let fim = b.length - 22;
  while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim -= 1;
  if (fim < 0) throw new Error("zip");
  const entradas = new Map<string, { metodo: number; tamanho: number; real: number; pos: number }>();
  let p = v.getUint32(fim + 16, true);
  for (let i = v.getUint16(fim + 10, true); i > 0; i -= 1) {
    const [nome, extra, nota] = [v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true)];
    entradas.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nome)), {
      metodo: v.getUint16(p + 10, true),
      tamanho: v.getUint32(p + 20, true),
      real: v.getUint32(p + 24, true),
      pos: v.getUint32(p + 42, true),
    });
    p += 46 + nome + extra + nota;
  }
  return async (nome) => {
    const chave = typeof nome === "string" ? nome : [...entradas.keys()].filter((k) => nome.test(k)).sort((x, y) => x.localeCompare(y, "en", { numeric: true }))[0];
    const e = chave ? entradas.get(chave) : undefined;
    if (!e) return null;
    if (e.real > LIMITE) throw new Error("grande");
    const ini = e.pos + 30 + v.getUint16(e.pos + 26, true) + v.getUint16(e.pos + 28, true);
    const dados = b.subarray(ini, ini + e.tamanho);
    const xml = new TextDecoder().decode(e.metodo === 0 ? dados : await descompactar(dados));
    return new DOMParser().parseFromString(xml, "application/xml");
  };
}

const tags = (n: Document | Element, nome: string) => Array.from(n.getElementsByTagNameNS("*", nome));
/** Texto de uma célula, sem a leitura fonética que o Excel guarda junto. */
const textoDe = (n: Element) => tags(n, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent || "").join("");

async function lerXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const arquivo = await abrirZip(buf);
  // A primeira aba que aparece no Excel nem sempre é o arquivo "sheet1".
  const rid = tags((await arquivo("xl/workbook.xml")) || new Document(), "sheet")[0]?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  const alvo = tags((await arquivo("xl/_rels/workbook.xml.rels")) || new Document(), "Relationship").find((r) => r.getAttribute("Id") === rid)?.getAttribute("Target");
  const aba = (alvo && (await arquivo(alvo.startsWith("/") ? alvo.slice(1) : `xl/${alvo}`))) || (await arquivo(/^xl\/worksheets\/[^/]+\.xml$/));
  if (!aba) throw new Error("sem aba");
  const textos = tags((await arquivo("xl/sharedStrings.xml")) || new Document(), "si").map(textoDe);
  return tags(aba, "row").map((linha) => {
    const out: string[] = [];
    tags(linha, "c").forEach((c, i) => {
      const letras = (c.getAttribute("r") || "").replace(/\d/g, "");
      const col = letras ? [...letras].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : i;
      if (col > 199) return;
      const tipo = c.getAttribute("t");
      const valor = tags(c, "v")[0]?.textContent || "";
      if (tipo === "s") out[col] = textos[Number(valor)] || "";
      else if (tipo === "inlineStr") out[col] = textoDe(c);
      else if (tipo === "e") out[col] = "";
      // Telefone digitado como número pode vir em notação científica.
      else out[col] = /^\d(\.\d+)?E\+?\d+$/i.test(valor) ? Number(valor).toFixed(0) : valor;
    });
    return Array.from(out, (x) => x ?? "");
  });
}

function lerCsv(buf: ArrayBuffer): string[][] {
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    // CSV salvo pelo Excel no Windows.
    texto = new TextDecoder("windows-1252").decode(buf);
  }
  const primeira = texto.split(/\r?\n/, 1)[0];
  const sep = [";", "\t", ","].map((s) => ({ s, n: primeira.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (aspas) {
      if (c !== '"') campo += c;
      else if (texto[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else aspas = false;
    } else if (c === '"' && !campo) aspas = true;
    else if (c === sep || c === "\n") {
      linha.push(campo.replace(/\r$/, ""));
      campo = "";
      if (c === "\n") {
        linhas.push(linha);
        linha = [];
      }
    } else campo += c;
  }
  if (campo || linha.length) linhas.push([...linha, campo.replace(/\r$/, "")]);
  return linhas;
}

export async function lerPlanilha(arquivo: File): Promise<string[][]> {
  if (arquivo.size > 15 * 1024 * 1024) throw new Error("A planilha passa de 15 MB. Divida em partes menores.");
  const buf = await arquivo.arrayBuffer();
  const ini = new Uint8Array(buf.slice(0, 4));
  if (ini[0] === 0xd0 && ini[1] === 0xcf) throw new Error("Este arquivo é do Excel antigo (.xls) ou tem senha. Abra no Excel, use Salvar como e escolha .xlsx sem senha.");
  let linhas: string[][];
  try {
    linhas = ini[0] === 0x50 && ini[1] === 0x4b ? await lerXlsx(buf) : lerCsv(buf);
  } catch {
    throw new Error("Não consegui ler este arquivo. Salve a planilha como .xlsx ou .csv e tente de novo.");
  }
  return linhas.map((l) => l.map((c) => c.trim())).filter((l) => l.some(Boolean));
}

export type CampoCliente = "nome" | "telefone" | "email" | "cpf" | "nascimento" | "sexo" | "origem" | "etiquetas" | "desde" | "cep" | "rua" | "numero" | "complemento" | "bairro" | "cidade" | "uf" | "observacoes";
/** Os títulos que cada campo costuma ter; a ordem decide quando dois campos servem para a mesma coluna. */
export const CAMPOS_CLIENTE: Array<{ id: CampoCliente; label: string; acha: RegExp }> = [
  { id: "email", label: "E-mail", acha: /e-?mail/ },
  { id: "cpf", label: "CPF", acha: /\bcpf\b/ },
  { id: "nascimento", label: "Nascimento", acha: /nascimento|\bnasc|aniversario/ },
  { id: "telefone", label: "Telefone / WhatsApp", acha: /celular|whats|telefone|\bfone|\btel\b/ },
  { id: "sexo", label: "Sexo", acha: /^sexo|^genero/ },
  { id: "origem", label: "Como conheceu", acha: /origem|como conheceu|indicacao/ },
  { id: "etiquetas", label: "Etiquetas", acha: /etiqueta|\btags?\b|marcac/ },
  { id: "desde", label: "Cliente desde", acha: /cliente desde|cadastr|criado/ },
  { id: "cep", label: "CEP", acha: /\bcep\b/ },
  { id: "rua", label: "Rua", acha: /endereco|logradouro|\brua\b/ },
  { id: "numero", label: "Número", acha: /^(numero|n[o.º°]?)$/ },
  { id: "complemento", label: "Complemento", acha: /complemento/ },
  { id: "bairro", label: "Bairro", acha: /bairro/ },
  { id: "cidade", label: "Cidade", acha: /cidade|municipio/ },
  { id: "uf", label: "UF", acha: /^uf$|^estado$/ },
  { id: "observacoes", label: "Observações", acha: /observac|\bobs\b|anotac/ },
  { id: "nome", label: "Nome", acha: /^nome|^cliente$|^paciente$/ },
];
const simples = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Campo de cada coluna, adivinhado pelo título ("" = não importar). */
export function adivinharColunas(titulos: string[]): Array<CampoCliente | ""> {
  const usados = new Set<CampoCliente>();
  return titulos.map((t) => {
    const campo = CAMPOS_CLIENTE.find((c) => !usados.has(c.id) && c.acha.test(simples(t)))?.id || "";
    if (campo) usados.add(campo);
    return campo;
  });
}
