// Tela de transferência: move uma quantidade de um lote para outro local de armazenamento.

import { chamarApi } from '../api.js'; // chamadas à API
import { criarCaixa, criarElemento, criarTabela, criarEtiqueta, formatarData, mostrarAviso, preencherSelect } from '../ui.js'; // ajudantes de tela

// Desenha a tela de transferência dentro da área recebida
export default async function desenharTransferencia(area) {
  const itens = await chamarApi('GET', '/api/itens'); // itens para o seletor
  const locais = await chamarApi('GET', '/api/locais'); // locais de armazenamento

  const caixa = criarCaixa('Transferir entre locais'); // caixa com título
  area.appendChild(caixa); // mostra a caixa
  caixa.appendChild(criarElemento('p', 'nota', 'Move uma quantidade de um lote para outro local. Itens termolábeis só podem ir para local refrigerado.'));

  // Formulário fixo (sem dados do usuário dentro do HTML)
  const formulario = criarElemento('form', 'formulario');
  formulario.innerHTML = `
    <label>Item <select name="itemId" required></select></label>
    <label>Lote de origem <select name="loteId" required></select></label>
    <div class="duas-colunas">
      <label>Local de destino <select name="localDestinoId" required></select></label>
      <label>Quantidade <input name="quantidade" type="number" min="1" required></label>
    </div>
    <label>Observação (opcional) <input name="motivo" placeholder="Ex.: remanejamento de rotina"></label>
    <div class="botoes"><button class="botao" type="submit">Transferir</button></div>`;
  caixa.appendChild(formulario); // coloca o formulário na caixa

  const selectItem = formulario.querySelector('[name="itemId"]'); // seletor do item
  const selectLote = formulario.querySelector('[name="loteId"]'); // seletor do lote de origem
  const selectDestino = formulario.querySelector('[name="localDestinoId"]'); // seletor do destino
  const areaLotes = criarElemento('div'); // área da tabela de lotes
  caixa.appendChild(areaLotes); // mostra a área

  preencherSelect(selectItem, itens.map(item => ({ valor: item.id, texto: item.nome })), 'Escolha o item');
  let lotesAtuais = []; // lotes do item escolhido

  // Preenche os destinos possíveis, sem repetir o local atual do lote
  function atualizarDestinos() {
    const lote = lotesAtuais.find(opcao => opcao.id === selectLote.value); // lote escolhido
    const localAtual = lote ? lote.localId : null; // local de origem
    preencherSelect(selectDestino,
      locais.filter(local => local.id !== localAtual).map(local => ({
        valor: local.id,
        texto: local.refrigerado ? `${local.nome} (refrigerado)` : local.nome,
      })), 'Escolha o destino');
  }

  // Carrega os lotes do item escolhido e mostra o que pode ser transferido
  async function carregarLotes() {
    areaLotes.replaceChildren(); // apaga a tabela anterior
    if (!selectItem.value) { // nenhum item escolhido
      lotesAtuais = []; // limpa os lotes
      preencherSelect(selectLote, [], 'Escolha o item primeiro'); // limpa o seletor de lote
      atualizarDestinos(); // mostra todos os destinos
      return;
    }

    lotesAtuais = await chamarApi('GET', `/api/itens/${selectItem.value}/lotes`); // busca os lotes do item
    const utilizaveis = lotesAtuais.filter(lote => lote.situacao.tipo !== 'critico' && lote.disponivel > 0); // vencidos e reservados ficam de fora
    preencherSelect(selectLote, utilizaveis.map(lote => ({
      valor: lote.id,
      texto: `${lote.numero} · vence ${formatarData(lote.validade)} · ${lote.local} · ${lote.disponivel} disp.`,
    })), 'Escolha o lote');
    atualizarDestinos(); // ajusta os destinos ao lote escolhido

    areaLotes.appendChild(criarTabela(
      ['Lote', 'Validade', 'Local', 'Disponível', 'Situação'],
      lotesAtuais.map(lote => [
        lote.numero,
        formatarData(lote.validade),
        lote.local,
        lote.disponivel,
        criarEtiqueta(lote.situacao.texto, lote.situacao.tipo),
      ]),
    ));
  }

  selectItem.addEventListener('change', () => { // ao trocar o item...
    carregarLotes().catch(erro => mostrarAviso(caixa, erro.message, 'erro')); // recarrega os lotes
  });
  selectLote.addEventListener('change', atualizarDestinos); // ao trocar o lote, ajusta os destinos

  // Ao enviar: registra a transferência e recarrega os lotes
  formulario.addEventListener('submit', async evento => {
    evento.preventDefault(); // impede o recarregamento
    const dados = Object.fromEntries(new FormData(formulario)); // lê os campos
    try {
      const mov = await chamarApi('POST', '/api/transferencias', dados); // registra a transferência
      formulario.reset(); // limpa o formulário
      mostrarAviso(caixa, `Transferência registrada: ${mov.quantidade} un. de ${mov.origem} para ${mov.destino}.`, 'ok');
      await carregarLotes(); // atualiza os lotes
    } catch (erro) {
      mostrarAviso(caixa, erro.message, 'erro'); // mostra o erro (ex.: termolábil fora da geladeira)
    }
  });

  await carregarLotes(); // prepara a tela ao abrir
}
