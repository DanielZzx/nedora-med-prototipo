// Tela de pendências: confirma ou recusa as saídas que aguardam decisão.

import { chamarApi } from '../api.js'; // chamadas à API
import { criarCaixa, criarElemento, criarTabela, criarEtiqueta, formatarDataHora, mostrarAviso, pedirMotivo } from '../ui.js'; // ajudantes de tela

// Desenha a tela de pendências dentro da área recebida
export default async function desenharPendencias(area) {
  const caixa = criarCaixa('Saídas aguardando confirmação'); // caixa com título
  area.appendChild(caixa); // mostra a caixa

  // Confirma a retirada (administração), conferindo a quantidade (RF016)
  async function confirmarRetirada(mov) {
    const prescricao = mov.prescricao // medicamento traz a prescrição registrada pelo médico
      ? [`Prescrição: ${mov.prescricao.dose} · ${mov.prescricao.via} · ${mov.prescricao.frequencia}`,
         `Prescrita por ${mov.prescritoPorNome || '—'}`]
      : []; // material não tem prescrição
    const confirmou = await pedirMotivo({ // abre o diálogo de conferência
      titulo: 'Confirmar retirada', // título do diálogo
      linhas: [ // resumo da saída escolhida
        `Item: ${mov.itemNome}`,
        `Lote: ${mov.numeroLote} · Quantidade solicitada: ${mov.quantidade}`,
        `Destino: ${mov.destino}`,
        `Solicitada em ${formatarDataHora(mov.data)} por ${mov.responsavelNome}`,
        ...prescricao, // dose, via, frequência e quem prescreveu
      ],
      rotulo: 'Justificativa da divergência', // só aparece se a quantidade conferida for diferente
      motivoAoDivergir: true, // a confirmação normal não pede justificativa
      textoBotao: 'Confirmar retirada', // texto do botão principal
      aviso: 'A baixa no estoque acontece agora. Você pode conferir menos ou mais que o solicitado, até o disponível do lote; se for diferente, explique o motivo.', // aviso fixo
      exigirQuantidade: true, // RF016: quantidade conferida
      rotuloQuantidade: 'Quantidade conferida', // rótulo do campo
      valorQuantidade: mov.quantidade, // começa com a quantidade solicitada
      minimoQuantidade: 0, // pode conferir zero
      maximoQuantidade: mov.maximoConferir ?? mov.quantidade, // até o disponível do lote, que pode ser maior que o pedido
      aoConfirmar: (motivo, _senha, quantidade) => chamarApi('POST', `/api/movimentacoes/${mov.id}/confirmar`, {
        quantidadeConferida: Number(quantidade), // quantidade realmente retirada
        justificativa: motivo, // motivo da divergência
      }),
    });
    if (!confirmou) return; // o usuário cancelou
    mostrarAviso(caixa, 'Retirada confirmada e estoque atualizado.', 'ok'); // confirma para o usuário
    await atualizarLista(); // atualiza a tabela
  }

  // Cria os botões de decisão de uma linha
  function criarBotoesAcao(mov) {
    const grupo = criarElemento('div', 'botoes'); // área com os dois botões
    const botaoConfirmar = criarElemento('button', 'botao pequeno', 'Confirmar'); // botão principal
    botaoConfirmar.type = 'button'; // não envia formulário
    botaoConfirmar.addEventListener('click', () => { // ao clicar no botão principal...
      confirmarRetirada(mov) // confere a quantidade e baixa o estoque
        .catch(erro => mostrarAviso(caixa, erro.message, 'erro')); // mostra erro, se houver
    });
    const botaoRecusar = criarElemento('button', 'botao pequeno secundario', 'Recusar'); // botão recusar
    botaoRecusar.type = 'button'; // não envia formulário
    botaoRecusar.addEventListener('click', async () => { // ao clicar em recusar...
      const recusou = await pedirMotivo({ // abre o diálogo de recusa
        titulo: 'Recusar saída', // título do diálogo
        linhas: [ // resumo da saída escolhida
          `Item: ${mov.itemNome}`,
          `Lote: ${mov.numeroLote} · Quantidade: ${mov.quantidade}`,
          `Destino: ${mov.destino}`,
          `Solicitada em ${formatarDataHora(mov.data)} por ${mov.responsavelNome}`,
        ],
        rotulo: 'Motivo da recusa', // rótulo do campo
        textoBotao: 'Confirmar recusa', // texto do botão principal
        aviso: 'A saída será cancelada, a reserva de estoque será liberada e ficará registrado que não houve administração.', // aviso fixo
        aoConfirmar: motivo => chamarApi('POST', `/api/movimentacoes/${mov.id}/recusar`, { motivo }), // recusa a saída
      });
      if (!recusou) return; // o usuário cancelou
      mostrarAviso(caixa, 'Saída recusada.', 'ok'); // confirma para o usuário
      try {
        await atualizarLista(); // atualiza a tabela
      } catch (erro) {
        mostrarAviso(caixa, erro.message, 'erro'); // mostra erro ao atualizar
      }
    });
    grupo.append(botaoConfirmar, botaoRecusar); // junta os botões
    return grupo; // devolve o grupo
  }

  // Mostra o item e, para medicamento, a prescrição logo abaixo
  function itemComPrescricao(mov) {
    const bloco = criarElemento('div'); // nome do item e prescrição juntos
    bloco.appendChild(criarElemento('div', '', mov.itemNome)); // nome do item
    if (mov.prescricao) { // medicamento traz dose, via e frequência
      bloco.appendChild(criarElemento('div', 'nota', `${mov.prescricao.dose} · ${mov.prescricao.via} · ${mov.prescricao.frequencia}`));
    }
    return bloco; // devolve o bloco pronto para a célula
  }

  // Busca as pendências e redesenha a tabela
  async function atualizarLista() {
    const pendentes = await chamarApi('GET', '/api/saidas/pendentes'); // pede as saídas pendentes
    caixa.querySelector('.tabela-area')?.remove(); // apaga a tabela antiga, se houver
    caixa.appendChild(criarTabela(
      ['Data e hora', 'Item', 'Lote', 'Qtd.', 'Destino', 'Atendimento / paciente', 'Solicitado por', 'Quem confirma', 'Ação'],
      pendentes.map(mov => [
        formatarDataHora(mov.data),
        itemComPrescricao(mov), // item com a prescrição, quando houver
        mov.numeroLote,
        mov.quantidade,
        mov.destino,
        [mov.atendimento, mov.paciente].filter(Boolean).join(' · ') || '—', // vínculo com o atendimento (RF005)
        mov.responsavelNome,
        'Enfermagem', // quem confirma a administração/retirada
        mov.podeConfirmar ? criarBotoesAcao(mov) : criarEtiqueta('Sem permissão', 'alerta'), // botões só para quem pode
      ]),
    ));
  }

  await atualizarLista(); // carrega a lista ao abrir a tela
}
