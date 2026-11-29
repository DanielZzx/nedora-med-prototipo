// Tela de histórico: lista todas as movimentações, com busca por item ou lote.

import { chamarApi, lerSessao } from '../api.js'; // chamadas à API e sessão do usuário
import { criarCaixa, criarElemento, criarTabela, criarEtiqueta, formatarDataHora, tipoDaSituacao, mostrarAviso, pedirMotivo } from '../ui.js'; // ajudantes de tela

// Desenha a tela de histórico dentro da área recebida
export default async function desenharHistorico(area) {
  const caixa = criarCaixa('Movimentações'); // caixa com título
  const campoBusca = criarElemento('input'); // campo de busca
  campoBusca.type = 'search'; // tipo busca
  campoBusca.placeholder = 'Buscar por item ou número do lote'; // dica dentro do campo
  caixa.appendChild(campoBusca); // coloca o campo na caixa
  area.appendChild(caixa); // mostra a caixa

  const souAdministrador = lerSessao()?.usuario?.perfil === 'Administrador'; // só o Administrador pode estornar

  // Cria o botão de estorno de uma linha; fora das condições, devolve nulo
  function criarBotaoEstornar(mov) {
    const podeEstornar = souAdministrador && mov.tipo === 'Entrada' && mov.situacao === 'Concluída'; // entrada ainda não estornada
    if (!podeEstornar) return null; // sem ação para esta linha
    const botao = criarElemento('button', 'botao pequeno secundario', 'Estornar'); // botão pequeno e secundário
    botao.type = 'button'; // não envia formulário
    botao.addEventListener('click', async () => { // ao clicar no botão...
      const estornou = await pedirMotivo({ // abre o diálogo de confirmação
        titulo: 'Estornar entrada', // título do diálogo
        linhas: [ // resumo da entrada escolhida
          `Item: ${mov.itemNome}`,
          `Lote: ${mov.numeroLote} · Quantidade: ${mov.quantidade}`,
          `Local da entrada: ${mov.destino}`,
          `Registrada em ${formatarDataHora(mov.data)} por ${mov.responsavelNome}`,
        ],
        rotulo: 'Motivo do estorno', // rótulo do campo
        textoBotao: 'Confirmar estorno', // texto do botão principal
        aviso: 'O estorno é total e não pode ser desfeito.', // aviso fixo
        aoConfirmar: motivo => chamarApi('POST', `/api/movimentacoes/${mov.id}/estornar`, { motivo }), // faz o estorno
      });
      if (!estornou) return; // o usuário cancelou
      mostrarAviso(caixa, 'Entrada estornada.', 'ok'); // confirma para o usuário
      await atualizarTabela(); // atualiza a tabela
      await carregarAlteracoes().catch(erro => mostrarAviso(caixa, erro.message, 'erro')); // a correção aparece no histórico
    });
    return botao; // devolve o botão pronto
  }

  // Cria o botão de devolução de uma saída confirmada (RF016)
  function criarBotaoDevolver(mov) {
    if (!mov.podeDevolver) return null; // este usuário ou esta linha não permite devolução
    const botao = criarElemento('button', 'botao pequeno secundario', 'Devolver'); // botão pequeno e secundário
    botao.type = 'button'; // não envia formulário
    botao.addEventListener('click', async () => { // ao clicar no botão...
      const devolveu = await pedirMotivo({ // abre o diálogo de devolução
        titulo: 'Devolver itens', // título do diálogo
        linhas: [ // resumo da saída original
          `Item: ${mov.itemNome}`,
          `Lote: ${mov.numeroLote} · Conferida: ${mov.quantidadeConferida}`,
          `Já devolvido: ${mov.quantidadeDevolvida} · Pode devolver: ${mov.restanteDevolver}`,
        ],
        rotulo: 'Motivo da devolução', // justificativa obrigatória
        textoBotao: 'Registrar devolução', // texto do botão principal
        aviso: 'A quantidade devolvida volta ao lote de origem.', // aviso fixo
        exigirQuantidade: true, // quantidade devolvida
        rotuloQuantidade: 'Quantidade devolvida', // rótulo do campo
        minimoQuantidade: 1, // devolve pelo menos um
        maximoQuantidade: mov.restanteDevolver, // não devolve mais do que saiu
        aoConfirmar: (motivo, _senha, quantidade) => chamarApi('POST', `/api/movimentacoes/${mov.id}/devolver`, {
          motivo, // justificativa
          quantidade: Number(quantidade), // quantidade devolvida
        }),
      });
      if (!devolveu) return; // o usuário cancelou
      mostrarAviso(caixa, 'Devolução registrada.', 'ok'); // confirma para o usuário
      await atualizarTabela(); // atualiza a tabela
    });
    return botao; // devolve o botão pronto
  }

  // Junta as ações possíveis de uma linha; sem ação, mostra traço
  function criarAcoes(mov) {
    const botoes = [criarBotaoEstornar(mov), criarBotaoDevolver(mov)].filter(Boolean); // só os botões que existem
    if (botoes.length === 0) return '—'; // nenhuma ação
    const grupo = criarElemento('div', 'botoes'); // área dos botões
    grupo.append(...botoes); // junta os botões
    return grupo; // devolve a área pronta
  }

  // RN013: caixa com o histórico de correções e alterações (só Administrador)
  const caixaAlteracoes = souAdministrador ? criarCaixa('Histórico de alterações') : null;
  if (caixaAlteracoes) area.appendChild(caixaAlteracoes); // mostra a caixa, quando houver

  async function carregarAlteracoes() {
    if (!caixaAlteracoes) return; // não é Administrador: não há o que carregar
    const lista = await chamarApi('GET', '/api/alteracoes'); // busca o histórico de alterações
    caixaAlteracoes.querySelector('.tabela-area')?.remove(); // apaga a tabela antiga
    caixaAlteracoes.appendChild(criarTabela(
      ['Data e hora', 'Ação', 'Detalhe', 'Responsável', 'Motivo'],
      lista.map(alteracao => [
        formatarDataHora(alteracao.data),
        alteracao.acao,
        alteracao.detalhe,
        alteracao.responsavelNome,
        alteracao.motivo || '—',
      ]),
    ));
  }

  // Busca o histórico no servidor, usando o texto digitado, e redesenha a tabela
  async function atualizarTabela() {
    const termo = encodeURIComponent(campoBusca.value); // protege o texto para ir na URL
    const movimentacoes = await chamarApi('GET', `/api/movimentacoes?busca=${termo}`); // pede ao servidor
    caixa.querySelector('.tabela-area')?.remove(); // apaga a tabela antiga, se houver

    const colunas = ['Data e hora', 'Tipo', 'Item', 'Lote', 'Qtd.', 'Conferida', 'Origem → destino', 'Atendimento / paciente', 'Prescrição', 'Responsável', 'Confirmado por', 'Situação', 'Ação']; // colunas comuns

    caixa.appendChild(criarTabela(
      colunas,
      movimentacoes.map(mov => [
        formatarDataHora(mov.data),
        mov.tipo,
        mov.itemNome,
        mov.numeroLote,
        mov.quantidade,
        mov.quantidadeConferida ?? '—', // quantidade conferida na retirada (RF016)
        `${mov.origem} → ${mov.destino}`,
        [mov.atendimento, mov.paciente].filter(Boolean).join(' · ') || '—', // vínculo com atendimento (RF005)
        mov.prescricao ? `${mov.prescricao.dose} · ${mov.prescricao.via} · ${mov.prescricao.frequencia}` : '—', // prescrição (RF019)
        mov.responsavelNome,
        mov.confirmadoPorNome,
        criarEtiqueta(mov.situacao, tipoDaSituacao(mov.situacao)), // cor de acordo com a situação
        criarAcoes(mov), // estorno e devolução, quando permitidos
      ]),
    ));
  }

  campoBusca.addEventListener('input', atualizarTabela); // atualiza a cada letra digitada
  await atualizarTabela(); // carrega ao abrir a tela
  await carregarAlteracoes().catch(erro => mostrarAviso(caixa, erro.message, 'erro')); // carrega as alterações, quando Administrador
}
