// =====================================================================
// demo.js — dados FICTÍCIOS para ver o painel sem banco de dados.
// Só é usado quando o site não tem endereço do Supabase configurado
// (ex.: rodando no computador de um estudante). Imita o gerar_exemplo.py.
// =====================================================================

export const TECLAS_DEMO = [
  'Sim', 'Não', 'Eu te amo', 'Estou com sede', 'Água, por favor', 'Estou com dor',
  'Quero ir ao banheiro', 'Estou com fome', 'Quero mudar de posição', 'Estou com frio',
  'Estou com calor', 'Chame a enfermagem', 'Obrigado',
].map((frase, i) => ({ tecla: `tecla${i + 1}`, frase, posicao: i + 1 }));

const PESO_HORA = [0, 0, 0, 0, 0, 0, 1, 3, 8, 9, 6, 4, 5, 6, 3, 2, 3, 4, 6, 7, 5, 3, 1, 0];
const PESO_TECLA = [10, 6, 8, 9, 0, 5, 6, 5, 4, 2, 0.1, 3, 0.6];
const SEQUENCIAS = { tecla4: ['tecla5', 0.7], tecla6: ['tecla12', 0.5], tecla8: ['tecla13', 0.3] };

// Sorteio com "semente": gera sempre os mesmos dados (bom para demonstração)
function sorteador(semente) {
  let s = semente;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
function escolher(pesos, rnd) {
  let x = rnd() * pesos.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pesos.length; i++) if ((x -= pesos[i]) < 0) return i;
  return pesos.length - 1;
}

/** Linhas no mesmo formato que vêm do banco (apertado_em, tecla, frase, exemplo). */
export function gerarLinhasDemo(agora = new Date(), dias = 62) {
  const rnd = sorteador(42);
  const linhas = [];
  const porTecla = Object.fromEntries(TECLAS_DEMO.map((t) => [t.tecla, t]));
  const add = (t, quando) => {
    if (quando <= agora) linhas.push({ apertado_em: quando.toISOString(), tecla: t.tecla, frase: t.frase, exemplo: true });
  };
  for (let d = dias; d >= 0; d--) {
    const meiaNoite = new Date(agora);
    meiaNoite.setDate(meiaNoite.getDate() - d);
    meiaNoite.setHours(0, 0, 0, 0);
    const quantos = 14 + Math.floor(rnd() * 15) + (d < 7 ? 6 : 0);
    for (let i = 0; i < quantos; i++) {
      const quando = new Date(meiaNoite.getTime() + (escolher(PESO_HORA, rnd) * 60 + Math.floor(rnd() * 60)) * 60000);
      const t = TECLAS_DEMO[escolher(PESO_TECLA, rnd)];
      add(t, quando);
      const seq = SEQUENCIAS[t.tecla];
      if (seq && rnd() < seq[1]) add(porTecla[seq[0]], new Date(quando.getTime() + (8 + Math.floor(rnd() * 110)) * 1000));
    }
  }
  return linhas.sort((a, b) => a.apertado_em.localeCompare(b.apertado_em));
}
