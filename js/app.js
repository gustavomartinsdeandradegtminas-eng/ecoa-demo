// =====================================================================
// app.js — a "cola" do painel: login, buscar dados, desenhar na tela.
// Os cálculos ficam em relatorios.js; aqui é só tela e banco.
// =====================================================================
import { CONFIG } from './config.js';
import * as R from './relatorios.js';
import { gerarLinhasDemo, TECLAS_DEMO } from './demo.js';

const $ = (id) => document.getElementById(id);
const ATUALIZAR_A_CADA = 60 * 1000; // busca dados novos a cada 1 minuto

let banco = null;          // cliente do Supabase (null no modo demonstração)
let periodo = R.PERIODOS[lerPreferencia()] ? lerPreferencia() : '7d';
let temporizador = null;
let anunciarResumo = false;     // true quando a pessoa troca o período
let conexaoAnterior = null;     // para anunciar só quando a conexão MUDA

/** Fala para o leitor de tela (sem mudar nada na tela). */
function anunciar(texto) {
  $('anuncio').textContent = '';
  setTimeout(() => { $('anuncio').textContent = texto; }, 50);
}

// ---------------------------------------------------------------------
// Telas
// ---------------------------------------------------------------------
function mostrarTela(nome) {
  for (const t of ['carregando', 'login', 'sem-acesso', 'painel']) $(`tela-${t}`).hidden = t !== nome;
  $('botao-sair').hidden = nome !== 'painel' || CONFIG.modoDemo;
}

// ---------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------
async function iniciar() {
  ligarBotoes();
  if (CONFIG.modoDemo) {
    $('aviso-demo').hidden = false;
    mostrarTela('painel');
    return atualizar();
  }
  banco = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseChave, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  const { data } = await banco.auth.getSession();
  await aoMudarSessao(data.session);
  banco.auth.onAuthStateChange((evento, sessao) => {
    if (evento === 'SIGNED_OUT') aoMudarSessao(null);
  });
}

async function aoMudarSessao(sessao) {
  pararAtualizacao();
  if (!sessao) return mostrarTela('login');
  // A conta está liberada (tabela membros)?
  const { data, error } = await banco.from('membros').select('user_id').limit(1);
  if (error || !data.length) return mostrarTela('sem-acesso');
  mostrarTela('painel');
  await atualizar();
}

// ---------------------------------------------------------------------
// Login e saída
// ---------------------------------------------------------------------
async function entrar(evento) {
  evento.preventDefault();
  const email = $('campo-email').value.trim();
  const senha = $('campo-senha').value;
  const erro = $('erro-login');
  erro.hidden = true;
  $('campo-email').removeAttribute('aria-invalid');
  $('campo-senha').removeAttribute('aria-invalid');
  if (!email || !senha) {
    erro.textContent = 'Preencha o e-mail e a senha.';
    erro.hidden = false;
    (!email ? $('campo-email') : $('campo-senha')).setAttribute('aria-invalid', 'true');
    (!email ? $('campo-email') : $('campo-senha')).focus();
    return;
  }
  const botao = $('botao-entrar');
  botao.disabled = true;
  botao.textContent = 'Entrando…';
  const { data, error } = await banco.auth.signInWithPassword({ email, password: senha });
  botao.disabled = false;
  botao.textContent = 'Entrar';
  if (error) {
    erro.textContent = /invalid/i.test(error.message)
      ? 'E-mail ou senha incorretos.'
      : 'Não foi possível entrar agora. Verifique a internet e tente de novo.';
    erro.hidden = false;
    return;
  }
  $('campo-senha').value = '';
  await aoMudarSessao(data.session);
}

async function sair() {
  pararAtualizacao();
  if (banco) await banco.auth.signOut();
  mostrarTela('login');
}

// ---------------------------------------------------------------------
// Buscar dados
// ---------------------------------------------------------------------
async function buscarDados(desde) {
  if (CONFIG.modoDemo) {
    const agora = new Date();
    const todas = gerarLinhasDemo(agora);
    return {
      linhas: todas.filter((l) => new Date(l.apertado_em) >= desde),
      teclas: TECLAS_DEMO,
      ultimoContato: new Date(agora.getTime() - 20 * 1000),
      ultimoAperto: todas.at(-1) || null,
    };
  }
  // O banco entrega no máximo 1000 linhas por vez: buscamos em páginas.
  const linhas = [];
  for (let pagina = 0; ; pagina++) {
    const { data, error } = await banco
      .from('eventos')
      .select('apertado_em, tecla, frase, exemplo')
      .gte('apertado_em', desde.toISOString())
      .order('apertado_em', { ascending: true })
      .range(pagina * 1000, pagina * 1000 + 999);
    if (error) throw error;
    linhas.push(...data);
    if (data.length < 1000) break;
  }
  const [teclas, dispositivo, ultimo] = await Promise.all([
    banco.from('teclas').select('tecla, frase, posicao').order('posicao'),
    banco.from('dispositivos').select('ultimo_contato').order('ultimo_contato', { ascending: false, nullsFirst: false }).limit(1),
    banco.from('eventos').select('apertado_em, tecla, frase, exemplo').order('apertado_em', { ascending: false }).limit(1),
  ]);
  return {
    linhas,
    teclas: teclas.data || [],
    ultimoContato: dispositivo.data?.[0]?.ultimo_contato || null,
    ultimoAperto: ultimo.data?.[0] || null,
  };
}

async function atualizar() {
  const agora = new Date();
  const { atual, anterior } = R.intervalos(periodo, agora);
  try {
    const dados = await buscarDados(anterior.inicio);
    const todos = R.normalizar(dados.linhas);
    desenhar({
      agora,
      atual,
      atuais: R.filtrar(todos, atual),
      anteriores: R.filtrar(todos, anterior),
      todos,
      dados,
    });
    $('atualizado').textContent = `Atualizado às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: R.FUSO })}. Atualiza sozinho a cada minuto.`;
  } catch (e) {
    console.error(e);
    $('atualizado').textContent = 'Não foi possível buscar os dados agora. Tentaremos de novo em 1 minuto.';
    if (e?.code === 'PGRST301' || e?.status === 401) return sair(); // sessão expirou
  }
  agendarAtualizacao();
}

function agendarAtualizacao() {
  pararAtualizacao();
  temporizador = setTimeout(() => {
    if (document.visibilityState === 'visible') atualizar();
    else agendarAtualizacao();
  }, ATUALIZAR_A_CADA);
}
function pararAtualizacao() {
  clearTimeout(temporizador);
}

// ---------------------------------------------------------------------
// Desenhar
// ---------------------------------------------------------------------
function desenhar({ agora, atual, atuais, anteriores, todos, dados }) {
  // Estado do Mac
  const estado = R.estadoDoDispositivo(dados.ultimoContato, agora);
  $('estado-conexao').classList.toggle('ok', estado.conectado);
  $('estado-conexao').classList.toggle('alerta', !estado.conectado);
  $('estado-conexao').querySelector('.estado-texto').textContent = estado.texto;
  if (conexaoAnterior !== null && conexaoAnterior !== estado.conectado) anunciar(estado.texto);
  conexaoAnterior = estado.conectado;
  const u = dados.ultimoAperto;
  $('estado-ultimo-texto').textContent = u
    ? `Último aperto ${R.tempoRelativo(new Date(u.apertado_em), agora)}: “${u.frase}”`
    : 'Nenhum aperto recebido ainda.';
  $('aviso-demo').hidden = !(CONFIG.modoDemo || atuais.some((e) => e.exemplo));
  $('saudacao').textContent = saudacao(agora);

  // Resumo
  $('resumo-periodo').textContent = R.PERIODOS[periodo].titulo.toLowerCase();
  $('resumo').textContent = R.resumo({ periodo, atuais, anteriores });
  for (const id of ['resumo', 'num-total', 'num-horario']) animarTroca($(id));
  if (anunciarResumo) {
    anunciar($('resumo').textContent);
    anunciarResumo = false;
  }

  // Números
  $('num-total').textContent = atuais.length.toLocaleString('pt-BR');
  const v = R.variacao(atuais.length, anteriores.length);
  const comparado = R.PERIODOS[periodo].comparado;
  $('num-comparacao').textContent =
    v === null ? `Sem dados de ${comparado} para comparar.`
      : v === 0 ? `Igual a ${comparado}.`
        : `${v > 0 ? '▲' : '▼'} ${Math.abs(v)}% ${v > 0 ? 'a mais' : 'a menos'} que ${comparado} (${anteriores.length.toLocaleString('pt-BR')}).`;

  const horas = R.porHora(atuais);
  const janela = R.janelaMaisAtiva(horas);
  $('num-horario').textContent = janela ? `${janela.de}h–${janela.ate}h` : '–';
  $('num-horario-sub').textContent = janela ? `${R.apertos(janela.total)} nesse intervalo.` : '';

  desenharRanking(R.ranking(atuais));
  desenharColunas('horas', horas.map((total, h) => ({ rotulo: `${h}h`, nomeCompleto: `${h}h às ${h + 1}h`, total })));
  $('horas-legenda').textContent = janela ? `Mais ativo ${R.faixaHoras(janela)}.` : 'Sem apertos neste período.';

  // Dia a dia (não faz sentido para "Hoje")
  $('cartao-dias').hidden = periodo === 'hoje';
  if (periodo !== 'hoje') {
    const dias = R.porDia(atuais, atual);
    desenharColunas('dias', dias.map((d) => ({ rotulo: periodo === '7d' ? d.rotulo : d.rotuloCurto, nomeCompleto: d.rotulo, total: d.total })));
    const melhor = dias.reduce((a, b) => (b.total > a.total ? b : a), dias[0]);
    const media = Math.round(atuais.length / dias.length);
    $('dias-legenda').textContent = atuais.length ? `Média de ${R.apertos(media)} por dia. Dia com mais uso: ${melhor.rotulo} (${melhor.total}).` : '';
    desenharEixoDias(dias);
  }

  // Em 7 e 30 dias, exigimos 3 repetições para não mostrar coincidências
  desenharLista('sequencias', R.sequencias(atuais, { minimo: periodo === 'hoje' ? 2 : 3 }), (s) =>
    `<span class="frase">“${esc(s.primeira)}” <span class="seta"><span aria-hidden="true">→</span><span class="visualmente-oculto">seguida de</span></span> “${esc(s.segunda)}”</span> <span class="contagem">${R.vezes(s.total)}</span>`);

  // Pouco usadas (só para 7 e 30 dias: "hoje" é curto demais para concluir algo)
  $('cartao-pouco').hidden = periodo === 'hoje';
  if (periodo !== 'hoje') {
    const limite = R.limitePoucoUso(atuais.length);
    $('pouco-regra').textContent = limite === 1 ? 'Usadas 0 ou 1 vez no período.' : `Usadas ${limite} vezes ou menos no período.`;
    desenharLista('pouco-usadas', R.poucoUsadas(atuais, dados.teclas, todos), (t) =>
      `<span class="frase">“${esc(t.frase)}”</span> <span class="contagem">${t.total === 0 ? 'nenhuma vez' : R.vezes(t.total)}</span>`);
  }
}

function desenharRanking(lista) {
  const ol = $('ranking');
  $('ranking-vazio').hidden = lista.length > 0;
  const maior = lista[0]?.total || 1;
  ol.innerHTML = lista.slice(0, 8).map((r) => `
    <li>
      <span class="frase">${esc(r.frase)}</span>
      <span class="barra-trilho" aria-hidden="true"><span class="barra" data-largura="${(r.total / maior) * 100}"></span></span>
      <span class="contagem">${r.total.toLocaleString('pt-BR')}</span>
    </li>`).join('');
  // largura definida via JS (a política de segurança do site bloqueia estilos escritos no HTML)
  ol.querySelectorAll('.barra').forEach((b) => { b.style.width = `${Math.max(2, Number(b.dataset.largura))}%`; });
}

/** Gráfico de colunas simples, com dica ao tocar/passar o mouse e tabela acessível. */
function desenharColunas(nome, itens) {
  const grafico = $(`grafico-${nome}`);
  const dica = $(`dica-${nome}`);
  const maior = Math.max(1, ...itens.map((i) => i.total));
  grafico.innerHTML = itens.map((i, n) => `<span class="coluna" data-n="${n}"><span class="coluna-barra"></span></span>`).join('');
  grafico.querySelectorAll('.coluna').forEach((col, n) => {
    const barra = col.firstElementChild;
    barra.style.height = itens[n].total ? `${Math.max(3, (itens[n].total / maior) * 100)}%` : '0';
    const mostrar = () => {
      grafico.querySelectorAll('.coluna').forEach((c) => c.classList.toggle('ativa', c === col));
      dica.textContent = `${itens[n].nomeCompleto}: ${R.apertos(itens[n].total)}`;
    };
    col.addEventListener('pointerenter', mostrar);
    col.addEventListener('click', mostrar);
  });
  grafico.onpointerleave = () => {
    grafico.querySelectorAll('.coluna').forEach((c) => c.classList.remove('ativa'));
    dica.textContent = 'Toque numa barra para ver o número.';
  };
  $(`tabela-${nome}`).innerHTML = itens.map((i) => `<tr><td>${esc(i.nomeCompleto)}</td><td>${i.total}</td></tr>`).join('');
}

function desenharEixoDias(dias) {
  const eixo = $('eixo-dias');
  // 7 dias: todos os rótulos; 30 dias: um a cada 7
  const passo = dias.length <= 7 ? 1 : 7;
  eixo.classList.toggle('eixo-7', dias.length <= 7);
  eixo.innerHTML = dias.map((d, i) => {
    if (dias.length <= 7) {
      const [semana, data] = d.rotulo.split(' ');   // "qua" em cima, "25/11" embaixo
      return `<span>${esc(semana)}<br>${esc(data)}</span>`;
    }
    return `<span>${i % passo === 0 ? esc(d.rotuloCurto) : ''}</span>`;
  }).join('');
}

function desenharLista(id, itens, modelo) {
  $(id).innerHTML = itens.map((i) => `<li>${modelo(i)}</li>`).join('');
  $(`${id === 'pouco-usadas' ? 'pouco' : id}-vazio`).hidden = itens.length > 0;
}

/** "Bom dia" / "Boa tarde" / "Boa noite", no horário de Brasília. */
function saudacao(agora) {
  const h = R.horaLocal(agora);
  return h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Faz o texto "respirar" quando muda (a animação some se o aparelho pedir menos movimento). */
function animarTroca(el) {
  el.classList.remove('trocando');
  void el.offsetWidth; // reinicia a animação
  el.classList.add('trocando');
}

/** Evita que um texto vindo do banco vire código na página. */
function esc(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------------------------------------------------------------
// Apagar todos os dados
// ---------------------------------------------------------------------
function abrirApagar() {
  $('campo-confirmar').value = '';
  $('botao-confirmar-apagar').disabled = true;
  $('erro-apagar').hidden = true;
  $('dialogo-apagar').showModal();
  $('campo-confirmar').focus();
}

async function confirmarApagar(evento) {
  evento.preventDefault();
  if ($('campo-confirmar').value.trim().toUpperCase() !== 'APAGAR') return;
  const erro = $('erro-apagar');
  if (CONFIG.modoDemo) {
    erro.textContent = 'No modo demonstração não há dados reais para apagar.';
    erro.hidden = false;
    return;
  }
  const botao = $('botao-confirmar-apagar');
  botao.disabled = true;
  botao.textContent = 'Apagando…';
  const { data, error } = await banco.rpc('apagar_todos_os_dados');
  botao.textContent = 'Apagar tudo';
  if (error) {
    erro.textContent = 'Não foi possível apagar agora. Tente de novo.';
    erro.hidden = false;
    botao.disabled = false;
    return;
  }
  $('dialogo-apagar').close();
  $('resumo').textContent = `Pronto: ${R.apertos(data || 0)} apagados.`;
  await atualizar();
}

// ---------------------------------------------------------------------
// Botões
// ---------------------------------------------------------------------
function ligarBotoes() {
  $('form-login').addEventListener('submit', entrar);
  $('botao-sair').addEventListener('click', sair);
  $('botao-sair-2').addEventListener('click', sair);
  document.querySelectorAll('[data-periodo]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.periodo === periodo));
    b.addEventListener('click', () => {
      periodo = b.dataset.periodo;
      anunciarResumo = true;
      salvarPreferencia(periodo);
      document.querySelectorAll('[data-periodo]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      atualizar();
    });
  });
  $('botao-apagar').addEventListener('click', abrirApagar);
  $('botao-cancelar').addEventListener('click', () => $('dialogo-apagar').close());
  $('campo-confirmar').addEventListener('input', (e) => {
    $('botao-confirmar-apagar').disabled = e.target.value.trim().toUpperCase() !== 'APAGAR';
  });
  $('form-apagar').addEventListener('submit', confirmarApagar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('tela-painel').hidden) atualizar();
  });
}

// O período escolhido fica lembrado neste aparelho (só a escolha, nenhum dado)
function lerPreferencia() {
  try { return localStorage.getItem('ecoa-periodo'); } catch { return null; }
}
function salvarPreferencia(valor) {
  try { localStorage.setItem('ecoa-periodo', valor); } catch { /* sem problema */ }
}

iniciar().catch((e) => {
  console.error(e);
  $('tela-carregando').innerHTML = '<p>Não foi possível abrir o painel. Recarregue a página.</p>';
});
