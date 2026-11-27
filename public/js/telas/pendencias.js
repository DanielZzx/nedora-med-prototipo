// Tela de pendências: confirma ou recusa as saídas que aguardam decisão.

import { chamarApi } from '../api.js'; // chamadas à API
import { criarCaixa, criarElemento, criarTabela, criarEtiqueta, formatarDataHora, mostrarAviso, pedirMotivo } from '../ui.js'; // ajudantes de tela

// Desenha a tela de pendências dentro da área recebida
export default async function desenharPendencias(area) {
  const caixa = criarCaixa('Saídas aguardando confirmação'); // caixa com título
  area.appendChild(caixa); // mostra a caixa

  // Confirma uma retirada de material, conferindo a quantidade (RF016)
  async function confirmarRetirada(mov) {
    const confirmou = await pedirMotivo({ // abre o diálogo de conferência
      titulo: 'Confirmar retirada', // título do diálogo
      linhas: [ // resumo da saída escolhida
        `Item: ${mov.itemNome}`,
        `Lote: ${mov.numeroLote} · Quantidade solicitada: ${mov.quantidade}`,
        `Destino: ${mov.destino}`,
        `Solicitada em ${formatarDataHora(mov.data)} por ${mov.responsavelNome}`,
      ],
      rotulo: 'Justificativa da conferência', // explica divergências
      textoBotao: 'Confirmar retirada', // texto do botão principal
      aviso: 'A baixa no estoque acontece agora. Se a quantidade conferida for diferente, explique o motivo.', // aviso fixo
      exigirQuantidade: true, // RF016: quantidade conferida
      rotuloQuantidade: 'Quantidade conferida', // rótulo do campo
      valorQuantidade: mov.quantidade, // começa com a quantidade solicitada
      minimoQuantidade: 0, // pode conferir zero
      maximoQuantidade: mov.quantidade, // não confere mais do que foi pedido
      aoConfirmar: (motivo, _senha, quantidade) => chamarApi('POST', `/api/movimentacoes/${mov.id}/confirmar`, {
        quantidadeConferida: Number(quantidade), // quantidade realmente retirada
        justificativa: motivo, // motivo da divergência
      }),
    });
    if (!confirmou) return; // o usuário cancelou
    mostrarAviso(caixa, 'Retirada confirmada e estoque atualizado.', 'ok'); // confirma para o usuário
    await atualizarLista(); // atualiza a tabela
  }

  // Médico prescreve o medicamento e confirma a retirada (RF019 / RN014)
  async function prescreverMedicamento(mov) {
    const prescreveu = await pedirMotivo({ // abre o diálogo de prescrição
      titulo: 'Prescrever e confirmar', // título do diálogo
      linhas: [ // resumo da saída escolhida
        `Medicamento: ${mov.itemNome}`,
        `Lote: ${mov.numeroLote} · Quantidade solicitada: ${mov.quantidade}`,
        `Destino: ${mov.destino}`,
        `Solicitada em ${formatarDataHora(mov.data)} por ${mov.responsavelNome}`,
      ],
      rotulo: 'Justificativa da conferência', // explica divergências
      textoBotao: 'Prescrever e confirmar', // texto do botão principal
      aviso: 'A prescrição é exclusiva do médico. Finalizar confirma a retirada e baixa o estoque.', // aviso fixo
      exigirQuantidade: true, // RF016: quantidade conferida
      rotuloQuantidade: 'Quantidade conferida', // rótulo do campo
      valorQuantidade: mov.quantidade, // começa com a quantidade solicitada
      minimoQuantidade: 0, // pode conferir zero
      maximoQuantidade: mov.quantidade, // não confere mais do que foi pedido
      camposExtras: [ // RN014: dados da prescrição
        { nome: 'dose', rotulo: 'Dose', obrigatorio: true, placeholder: 'Ex.: 500 mg' },
        { nome: 'via', rotulo: 'Via de administração', obrigatorio: true, placeholder: 'Ex.: Oral' },
        { nome: 'frequencia', rotulo: 'Frequência', obrigatorio: true, placeholder: 'Ex.: A cada 6 horas' },
      ],
      aoConfirmar: (motivo, _senha, quantidade, extras) => chamarApi('POST', `/api/movimentacoes/${mov.id}/prescrever`, {
        dose: extras.dose, // dose prescrita
        via: extras.via, // via de administração
        frequencia: extras.frequencia, // frequência
        quantidadeConferida: Number(quantidade), // quantidade conferida
        justificativa: motivo, // motivo da divergência, quando houver
      }),
    });
    if (!prescreveu) return; // o usuário cancelou
    mostrarAviso(caixa, 'Prescrição registrada e retirada confirmada.', 'ok'); // confirma para o usuário
    await atualizarLista(); // atualiza a tabela
  }

  // Cria os botões de decisão de uma linha
  function criarBotoesAcao(mov) {
    const grupo = criarElemento('div', 'botoes'); // área com os dois botões
    const ehMedicamento = mov.categoria === 'Medicamento'; // medicamento exige prescrição
    const botaoConfirmar = criarElemento('button', 'botao pequeno', ehMedicamento ? 'Prescrever e confirmar' : 'Confirmar'); // botão principal
    botaoConfirmar.type = 'button'; // não envia formulário
    botaoConfirmar.addEventListener('click', () => { // ao clicar no botão principal...
      (ehMedicamento ? prescreverMedicamento(mov) : confirmarRetirada(mov)) // medicamento prescreve; material confere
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
        aviso: 'A saída será cancelada e a reserva de estoque será liberada.', // aviso fixo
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

  // Busca as pendências e redesenha a tabela
  async function atualizarLista() {
    const pendentes = await chamarApi('GET', '/api/saidas/pendentes'); // pede as saídas pendentes
    caixa.querySelector('.tabela-area')?.remove(); // apaga a tabela antiga, se houver
    caixa.appendChild(criarTabela(
      ['Data e hora', 'Item', 'Lote', 'Qtd.', 'Destino', 'Atendimento / paciente', 'Solicitado por', 'Quem confirma', 'Ação'],
      pendentes.map(mov => [
        formatarDataHora(mov.data),
        mov.itemNome,
        mov.numeroLote,
        mov.quantidade,
        mov.destino,
        [mov.atendimento, mov.paciente].filter(Boolean).join(' · ') || '—', // vínculo com o atendimento (RF005)
        mov.responsavelNome,
        mov.perfisQueConfirmam.join(' ou '), // mostra quem pode confirmar
        mov.podeConfirmar ? criarBotoesAcao(mov) : criarEtiqueta('Sem permissão', 'alerta'), // botões só para quem pode
      ]),
    ));
  }

  await atualizarLista(); // carrega a lista ao abrir a tela
}
