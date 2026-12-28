import type { SwingEntry, SwingPrevisao } from "../types";

/**
 * CSV da aba Swing trade: baixado no dia da simulação e enviado de volta um mês depois para
 * avaliar. Separador ";" e vírgula decimal (abre direto no Excel em português). A leitura aceita
 * também "," como separador, ponto decimal e datas em dd/mm/aaaa, caso o Excel regrave o arquivo.
 */

type Chave = keyof SwingPrevisao;

interface Coluna {
  titulo: string;
  chave?: Chave; // colunas sem chave são só informativas e não são lidas de volta
  valor: (e: SwingEntry, i: number, extra: Extra) => string | number | null;
}

interface Extra {
  horizonte: number;
  alvo: number;
  stop: number;
  metodo: string;
  outras_vendas: number;
  custo_pct: number;
  corretagem: number;
}

const preco = (base: number, pct: number) => Math.round(base * (1 + pct / 100) * 100) / 100;

const COLUNAS: Coluna[] = [
  { titulo: "Posição", chave: "posicao", valor: (_, i) => i + 1 },
  { titulo: "Ticker", chave: "ticker", valor: (e) => e.ticker },
  { titulo: "Empresa", valor: (e) => e.company_name },
  { titulo: "Setor", valor: (e) => e.setor },
  { titulo: "Data base", chave: "data_base", valor: (e) => e.data_base },
  { titulo: "Data alvo aprox.", valor: (e) => e.data_alvo },
  { titulo: "Pregões", chave: "horizonte", valor: (_, __, x) => x.horizonte },
  { titulo: "Preço base", chave: "preco_base", valor: (e) => e.preco_base },
  { titulo: "Mediana %", chave: "p50", valor: (e) => e.p50 },
  { titulo: "P5 %", chave: "p5", valor: (e) => e.p5 },
  { titulo: "P10 %", chave: "p10", valor: (e) => e.p10 },
  { titulo: "P25 %", chave: "p25", valor: (e) => e.p25 },
  { titulo: "P75 %", chave: "p75", valor: (e) => e.p75 },
  { titulo: "P90 %", chave: "p90", valor: (e) => e.p90 },
  { titulo: "P95 %", chave: "p95", valor: (e) => e.p95 },
  { titulo: "Média %", valor: (e) => e.media },
  { titulo: "Chance de alta %", chave: "prob_alta", valor: (e) => e.prob_alta },
  { titulo: "Alvo %", chave: "alvo", valor: (_, __, x) => x.alvo },
  { titulo: "Chance de tocar o alvo %", chave: "prob_tocar_alvo", valor: (e) => e.prob_tocar_alvo },
  { titulo: "Chance de fechar acima do alvo %", valor: (e) => e.prob_acima_alvo },
  { titulo: "Stop %", chave: "stop", valor: (_, __, x) => x.stop },
  { titulo: "Chance de tocar o stop %", chave: "prob_tocar_stop", valor: (e) => e.prob_tocar_stop },
  { titulo: "Alvo antes do stop %", valor: (e) => e.prob_alvo_antes_stop },
  { titulo: "Preço P5", valor: (e) => preco(e.preco_base, e.p5) },
  { titulo: "Preço mediano", valor: (e) => preco(e.preco_base, e.p50) },
  { titulo: "Preço P95", valor: (e) => preco(e.preco_base, e.p95) },
  { titulo: "Preço do alvo", valor: (e, _, x) => preco(e.preco_base, x.alvo) },
  { titulo: "Preço do stop", valor: (e, _, x) => preco(e.preco_base, -x.stop) },
  { titulo: "Valor do trade R$", chave: "valor", valor: (e) => e.valor },
  { titulo: "Outras vendas no mês R$", chave: "outras_vendas", valor: (e, _, x) => (e.valor ? x.outras_vendas : null) },
  { titulo: "Custos por ordem %", chave: "custo_pct", valor: (e, _, x) => (e.valor ? x.custo_pct : null) },
  { titulo: "Corretagem por ordem R$", chave: "corretagem", valor: (e, _, x) => (e.valor ? x.corretagem : null) },
  { titulo: "Lucro mediano R$", valor: (e) => e.lucro_mediano },
  { titulo: "Imposto mediano R$", valor: (e) => e.imposto_mediano },
  { titulo: "Líquido mediano R$", valor: (e) => e.liquido_mediano },
  { titulo: "Líquido P5 R$", valor: (e) => e.liquido_p5 },
  { titulo: "Líquido P95 R$", valor: (e) => e.liquido_p95 },
  { titulo: "Chance de pagar IR %", valor: (e) => e.prob_pagar_imposto },
  { titulo: "Volume médio R$/dia", valor: (e) => Math.round(e.volume_medio) },
  { titulo: "Retorno último mês %", valor: (e) => e.retorno_1m },
  { titulo: "Volatilidade recente a.a. %", valor: (e) => e.vol_anual_recente },
  { titulo: "Método", valor: (_, __, x) => x.metodo },
];

function celula(v: string | number | null): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return String(Math.round(v * 10000) / 10000).replace(".", ",");
  return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function baixarCsvSwing(itens: SwingEntry[], extra: Extra) {
  const linhas = [
    COLUNAS.map((c) => c.titulo),
    ...itens.map((e, i) => COLUNAS.map((c) => celula(c.valor(e, i, extra)))),
  ];
  const csv = "\uFEFF" + linhas.map((l) => l.join(";")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `swing-trade-${itens[0]?.data_base ?? "simulacao"}-${extra.horizonte}pregoes.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------- leitura

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

const POR_TITULO = new Map<string, Chave>(
  COLUNAS.filter((c) => c.chave).map((c) => [normalizar(c.titulo), c.chave as Chave]),
);
const OBRIGATORIAS: Chave[] = ["ticker", "data_base", "horizonte", "p5", "p25", "p50", "p75", "p95", "prob_alta"];
const TEXTO: Chave[] = ["ticker", "data_base"];

function dividir(linha: string, sep: string): string[] {
  const out: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i];
    if (aspas) {
      if (ch === '"' && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else if (ch === '"') aspas = false;
      else atual += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) {
      out.push(atual);
      atual = "";
    } else atual += ch;
  }
  out.push(atual);
  return out.map((s) => s.trim());
}

function numero(s: string): number | null {
  let t = s.replace(/[R$%\s]/g, "");
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) t = t.replace(/\./g, "").replace(",", ".");
  else if (t.includes(",")) t = t.replace(",", ".");
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function dataIso(s: string): string {
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  return s.slice(0, 10);
}

export function lerCsvSwing(texto: string): SwingPrevisao[] {
  const linhas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (linhas.length < 2) throw new Error("O arquivo está vazio.");
  const sep = linhas[0].includes(";") ? ";" : linhas[0].includes("\t") ? "\t" : ",";
  const chaves = dividir(linhas[0], sep).map((t) => POR_TITULO.get(normalizar(t)));
  const faltam = OBRIGATORIAS.filter((c) => !chaves.includes(c));
  if (faltam.length) {
    throw new Error(
      `Este não parece um CSV baixado nesta aba (faltam as colunas: ${faltam.join(", ")}). Envie o arquivo do botão "Baixar simulação".`,
    );
  }
  const previsoes: SwingPrevisao[] = [];
  for (const linha of linhas.slice(1)) {
    const celulas = dividir(linha, sep);
    const p: Record<string, string | number | null> = {
      posicao: null, preco_base: null, p10: null, p90: null, alvo: null, stop: null,
      prob_tocar_alvo: null, prob_tocar_stop: null, valor: null, outras_vendas: null, custo_pct: null,
      corretagem: null,
    };
    chaves.forEach((c, i) => {
      if (!c) return;
      const bruto = celulas[i] ?? "";
      p[c] = TEXTO.includes(c) ? (c === "data_base" ? dataIso(bruto) : bruto.toUpperCase()) : numero(bruto);
    });
    if (!p.ticker || OBRIGATORIAS.some((c) => p[c] === null || p[c] === "")) continue;
    previsoes.push(p as unknown as SwingPrevisao);
  }
  if (!previsoes.length) throw new Error("Nenhuma linha válida no arquivo.");
  return previsoes;
}
