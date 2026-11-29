// Tela de relatórios (só Administrador): consumo e movimentações por período.

import { chamarApi } from '../api.js'; // chamadas à API
import { criarCaixa, criarElemento, criarTabela, mostrarAviso } from '../ui.js'; // ajudantes de tela

// Desenha a tela de relatórios dentro da área recebida
export default async function desenharRelatorios(area) {
  const caixa = criarCaixa('Relatório de consumo e movimentações'); // caixa com título
  area.appendChild(caixa); // mostra a caixa
  caixa.appendChild(criarElemento('p', 'nota', 'As saídas contam apenas retiradas confirmadas. Deixe as datas em branco para ver todo o histórico.'));

  // Formulário fixo de período
  const formulario = criarElemento('form', 'formulario');
  formulario.innerHTML = `
    <div class="duas-colunas">
      <label>Data inicial <input name="inicio" type="date"></label>
      <label>Data final <input name="fim" type="date"></label>
    </div>
    <div class="botoes"><button class="botao" type="submit">Gerar relatório</button></div>`;
  caixa.appendChild(formulario); // coloca o formulário na caixa

  const areaResultado = criarElemento('div'); // onde o relatório aparece
  caixa.appendChild(areaResultado); // mostra a área

  // Busca o relatório e desenha os cartões e a tabela
  async function gerar() {
    areaResultado.replaceChildren(); // apaga o resultado anterior
    const campos = Object.fromEntries(new FormData(formulario)); // lê as datas
    const parametros = new URLSearchParams(); // monta a query string
    if (campos.inicio) parametros.set('inicio', campos.inicio); // data inicial, quando informada
    if (campos.fim) parametros.set('fim', campos.fim); // data final, quando informada

    const dados = await chamarApi('GET', `/api/relatorios?${parametros.toString()}`); // pede o relatório

    const cartoes = criarElemento('div', 'cartoes'); // linha de cartões
    [ // rótulo e número de cada cartão
      ['Entradas', dados.totais.entradas],
      ['Saídas confirmadas', dados.totais.saidas],
      ['Devoluções', dados.totais.devolucoes],
      ['Transferências', dados.totais.transferencias],
    ].forEach(([rotulo, numero]) => { // cria um cartão por total
      const cartao = criarElemento('div', 'cartao'); // o cartão
      cartao.appendChild(criarElemento('span', 'cartao-rotulo', rotulo)); // o rótulo
      cartao.appendChild(criarElemento('strong', 'cartao-numero', String(numero))); // o número
      cartoes.appendChild(cartao); // coloca na linha
    });
    areaResultado.appendChild(cartoes); // mostra os cartões

    areaResultado.appendChild(criarTabela(
      ['Item', 'Categoria', 'Entradas', 'Saídas', 'Devoluções', 'Transferências', 'Saldo atual'],
      dados.porItem.map(linha => [
        linha.itemNome,
        linha.categoria,
        linha.entradas,
        linha.saidas,
        linha.devolucoes,
        linha.transferencias,
        linha.saldoAtual,
      ]),
    ));

    const periodo = dados.inicio || dados.fim // texto do período consultado
      ? `Período: ${dados.inicio || 'início'} a ${dados.fim || 'hoje'}`
      : 'Período: todo o histórico';
    areaResultado.prepend(criarElemento('p', 'nota', periodo)); // mostra o período acima dos cartões
  }

  formulario.addEventListener('submit', evento => { // ao gerar...
    evento.preventDefault(); // impede o recarregamento
    gerar().catch(erro => mostrarAviso(caixa, erro.message, 'erro')); // mostra erro, se houver
  });

  await gerar(); // carrega o relatório ao abrir
}
