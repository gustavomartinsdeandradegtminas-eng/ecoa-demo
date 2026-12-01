// =====================================================================
// relatorios.js — todos os CÁLCULOS do painel (sem tela, sem internet).
// Recebe uma lista de apertos e devolve números e frases prontas.
// Fica separado para ser fácil de testar: npm test
//
// Formato de um aperto aqui dentro:
//   { quando: Date, tecla: "tecla4", frase: "Estou com sede", exemplo: false }
// =====================================================================

// Fuso horário do painel. O Brasil não tem horário de verão desde 2019,
// então o deslocamento de Brasília é sempre -03:00.
export const FUSO = 'America/Sao_Paulo';
const DESLOCAMENTO = '-03:00';
const UM_DIA = 24 * 60 * 60 * 1000;

const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', hourCycle: 'h23' });
const fmtHoraMin = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
const fmtDiaCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, weekday: 'short', day: '2-digit', month: '2-digit' });
const fmtDiaMes = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' });

/** "2026-12-01" (dia no horário de Brasília) */
export const diaLocal = (data) => fmtDia.format(data);
/** 0 a 23 (hora no horário de Brasília) */
export const horaLocal = (data) => Number(fmtHora.format(data));
/** Meia-noite (Brasília) do dia da data informada */
export const inicioDoDia = (data) => new Date(`${diaLocal(data)}T00:00:00${DESLOCAMENTO}`);

export const PERIODOS = {
  hoje: { titulo: 'Hoje', comparado: 'ontem, até este horário' },
  '7d': { titulo: 'Últimos 7 dias', dias: 7, comparado: 'os 7 dias anteriores' },
  '30d': { titulo: 'Últimos 30 dias', dias: 30, comparado: 'os 30 dias anteriores' },
};

/**
 * Início e fim do período escolhido e do período anterior (para comparar).
 * "7 dias" = hoje + os 6 dias anteriores, contados desde a meia-noite.
 * O período anterior vai até o MESMO horário, para a comparação ser justa.
 */
export function intervalos(periodo, agora = new Date()) {
  const p = PERIODOS[periodo] || PERIODOS['7d'];
  const dias = p.dias || 1;
  const inicio = new Date(inicioDoDia(agora).getTime() - (dias - 1) * UM_DIA);
  const passo = dias * UM_DIA;
  return {
    atual: { inicio, fim: agora },
    anterior: { inicio: new Date(inicio.getTime() - passo), fim: new Date(agora.getTime() - passo) },
  };
}

/** Converte as linhas que vêm do banco para o formato usado aqui, em ordem de tempo. */
export function normalizar(linhas) {
  return linhas
    .map((l) => ({ quando: new Date(l.apertado_em), tecla: l.tecla, frase: l.frase, exemplo: !!l.exemplo }))
    .filter((e) => !Number.isNaN(e.quando.getTime()))
    .sort((a, b) => a.quando - b.quando);
}

export function filtrar(eventos, { inicio, fim }) {
  return eventos.filter((e) => e.quando >= inicio && e.quando <= fim);
}

/** Frases mais usadas, da mais para a menos usada. */
export function ranking(eventos) {
  const mapa = new Map();
  for (const e of eventos) {
    const item = mapa.get(e.tecla) || { tecla: e.tecla, frase: e.frase, total: 0 };
    item.total += 1;
    item.frase = e.frase; // fica a frase mais recente da tecla
    mapa.set(e.tecla, item);
  }
  return [...mapa.values()].sort((a, b) => b.total - a.total || a.frase.localeCompare(b.frase, 'pt-BR'));
}

/** Quantos apertos em cada hora do dia: lista com 24 números (0h a 23h). */
export function porHora(eventos) {
  const horas = new Array(24).fill(0);
  for (const e of eventos) horas[horaLocal(e.quando)] += 1;
  return horas;
}

/** As 2 horas seguidas com mais apertos. Ex.: { de: 8, ate: 10, total: 40 } */
export function janelaMaisAtiva(horas) {
  let melhor = null;
  for (let h = 0; h < 23; h++) {
    const total = horas[h] + horas[h + 1];
    if (total > 0 && (!melhor || total > melhor.total)) melhor = { de: h, ate: h + 2, total };
  }
  return melhor;
}

/** Apertos por dia, incluindo dias sem nenhum aperto (com zero). */
export function porDia(eventos, { inicio, fim }) {
  const contagem = new Map();
  for (const e of eventos) contagem.set(diaLocal(e.quando), (contagem.get(diaLocal(e.quando)) || 0) + 1);
  const dias = [];
  const ultimo = diaLocal(fim);
  // anda de dia em dia, sempre ao meio-dia, para não errar a data por causa do fuso
  for (let d = new Date(inicioDoDia(inicio).getTime() + UM_DIA / 2); diaLocal(d) <= ultimo; d = new Date(d.getTime() + UM_DIA)) {
    const chave = diaLocal(d);
    dias.push({ dia: chave, rotulo: fmtDiaCurto.format(d).replace(/[.,]/g, '') /* "qua 25/11" */, rotuloCurto: fmtDiaMes.format(d), total: contagem.get(chave) || 0 });
  }
  return dias;
}

/** Variação em % entre o período atual e o anterior (null se não dá para calcular). */
export function variacao(atual, anterior) {
  if (!anterior) return null;
  return Math.round(((atual - anterior) / anterior) * 100);
}

/**
 * Frases quase nunca usadas no período: até 1% dos apertos (mínimo: 0 ou 1 vez).
 * Ex.: em 800 apertos, frases usadas até 8 vezes.
 * Usa a lista de teclas configuradas; se não houver, usa as que já apareceram.
 */
export function limitePoucoUso(totalDeApertos) {
  return Math.max(1, Math.floor(totalDeApertos * 0.01));
}
export function poucoUsadas(eventosDoPeriodo, teclas, todosEventos = []) {
  const contagem = new Map(ranking(eventosDoPeriodo).map((r) => [r.tecla, r.total]));
  const limite = limitePoucoUso(eventosDoPeriodo.length);
  const base = teclas && teclas.length ? teclas.map((t) => ({ tecla: t.tecla, frase: t.frase })) : ranking(todosEventos);
  return base
    .map((t) => ({ tecla: t.tecla, frase: t.frase, total: contagem.get(t.tecla) || 0 }))
    .filter((t) => t.total <= limite)
    .sort((a, b) => a.total - b.total || a.frase.localeCompare(b.frase, 'pt-BR'));
}

/**
 * Sequências frequentes: uma frase seguida de outra em até 5 minutos.
 * Ex.: [{ primeira: "Estou com sede", segunda: "Água, por favor", total: 12 }]
 */
export function sequencias(eventos, { segundos = 300, minimo = 2, limite = 5 } = {}) {
  const mapa = new Map();
  for (let i = 1; i < eventos.length; i++) {
    const a = eventos[i - 1];
    const b = eventos[i];
    if (a.tecla === b.tecla) continue;
    if (b.quando - a.quando > segundos * 1000) continue;
    const chave = `${a.tecla}→${b.tecla}`;
    const item = mapa.get(chave) || { primeira: a.frase, segunda: b.frase, total: 0 };
    item.total += 1;
    mapa.set(chave, item);
  }
  return [...mapa.values()]
    .filter((s) => s.total >= minimo)
    .sort((x, y) => y.total - x.total)
    .slice(0, limite);
}

export const vezes = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'vez' : 'vezes'}`;
export const apertos = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'aperto' : 'apertos'}`;
export const faixaHoras = (j) => `entre ${j.de}h e ${j.ate}h`;

/** O resumo em linguagem simples que aparece no topo do painel. */
export function resumo({ periodo, atuais, anteriores }) {
  const inicioFrase = { hoje: 'Hoje', '7d': 'Nos últimos 7 dias', '30d': 'Nos últimos 30 dias' }[periodo];
  if (!atuais.length) {
    return `${inicioFrase}, nenhuma tecla foi apertada.`;
  }
  const [primeira] = ranking(atuais);
  const partes = [`${inicioFrase}, a frase mais usada foi “${primeira.frase}”, com ${vezes(primeira.total)}.`];

  const v = variacao(atuais.length, anteriores.length);
  const comparado = PERIODOS[periodo].comparado.replace(/,.*$/, '');
  if (v === null) partes.push(`Foram ${apertos(atuais.length)}.`);
  else if (v === 0) partes.push(`Foram ${apertos(atuais.length)}, igual a ${comparado}.`);
  else partes.push(`Foram ${apertos(atuais.length)}, ${Math.abs(v)}% ${v > 0 ? 'a mais' : 'a menos'} que ${comparado}.`);

  const janela = janelaMaisAtiva(porHora(atuais));
  if (janela && atuais.length >= 5) partes.push(`O horário mais ativo foi ${faixaHoras(janela)}.`);
  return partes.join(' ');
}

/** Está conectado? O Mac dá sinal a cada 1 minuto; 3 minutos sem sinal = desconectado. */
export function estadoDoDispositivo(ultimoContato, agora = new Date()) {
  if (!ultimoContato) return { conectado: false, texto: 'O Mac ainda não deu sinal' };
  const quando = new Date(ultimoContato);
  const conectado = agora - quando < 3 * 60 * 1000;
  return {
    conectado,
    texto: conectado ? 'Mac conectado' : `Sem sinal do Mac ${tempoRelativo(quando, agora)}`,
  };
}

/** "agora mesmo", "há 5 min", "há 2 h", "ontem às 14:32", "25/11 às 09:10" */
export function tempoRelativo(data, agora = new Date()) {
  const seg = Math.max(0, (agora - data) / 1000);
  if (seg < 60) return 'agora mesmo';
  if (seg < 3600) return `há ${Math.floor(seg / 60)} min`;
  if (diaLocal(data) === diaLocal(agora)) return `há ${Math.floor(seg / 3600)} h`;
  const ontem = diaLocal(new Date(agora.getTime() - UM_DIA));
  if (diaLocal(data) === ontem) return `ontem às ${fmtHoraMin.format(data)}`;
  return `${fmtDiaMes.format(data)} às ${fmtHoraMin.format(data)}`;
}
