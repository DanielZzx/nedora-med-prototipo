// Regras de negócio do estoque: cadastros, entradas, saídas pelo método FEFO, confirmações e alertas.

const { gerarId } = require('../utils/seguranca'); // gera ids únicos
const { ErroRegra } = require('../utils/erros'); // erro com status HTTP
const { hojeISO, diasEntre, formatarBR } = require('../utils/datas'); // funções de data

const DIAS_ALERTA_VENCIMENTO = 30; // com quantos dias de antecedência o sistema avisa sobre vencimento
const MOVIMENTACOES_NO_PAINEL = 8; // quantas movimentações aparecem no painel

class EstoqueService { // serviço que concentra as regras do estoque
  constructor(banco) { // recebe o banco simulado
    this.banco = banco; // guarda a referência
  }

  // ---------- Consultas básicas ----------

  lotesComSaldo(itemId) { // lotes de um item com quantidade maior que zero
    return this.banco.listar('lotes') // pega todos os lotes
      .filter(lote => lote.itemId === itemId && lote.quantidade > 0) // mesmo item e com saldo
      .sort((a, b) => a.validade.localeCompare(b.validade)); // ordena do que vence antes para o que vence depois
  }

  lotesUtilizaveis(itemId) { // lotes que podem sair (FEFO): sem os vencidos
    const hoje = hojeISO(); // data de hoje
    return this.lotesComSaldo(itemId).filter(lote => lote.validade >= hoje); // mantém só os que não venceram
  }

  saldoDoItem(itemId) { // soma o saldo utilizável de um item
    return this.lotesUtilizaveis(itemId).reduce((total, lote) => total + lote.quantidade, 0); // soma as quantidades
  }

  // Soma quanto de um lote já está reservado por saídas pendentes (ainda não baixadas)
  quantidadeReservada(loteId) { // soma as saídas pendentes do lote
    return this.banco.listar('movimentacoes')
      .filter(mov => mov.situacao === 'Pendente' && mov.loteId === loteId) // saídas aguardando confirmação
      .reduce((total, mov) => total + mov.quantidade, 0); // soma o que está reservado
  }

  // Saldo físico do lote menos o que está reservado; é o que pode sair ou ser transferido
  disponivelDoLote(lote) { // calcula o disponível de um lote
    return Math.max(0, lote.quantidade - this.quantidadeReservada(lote.id)); // nunca fica negativo
  }

  // Limite da conferência: o que sobra no lote além das reservas das outras saídas
  maximoConferir(mov) { // pode conferir mais do que foi pedido, sem pegar o que é de outra saída
    const lote = this.banco.buscarPorId('lotes', mov.loteId); // lote reservado por esta saída
    if (!lote) return mov.quantidade; // sem lote, não amplia o limite
    const outrasReservas = this.banco.listar('movimentacoes') // saídas pendentes do mesmo lote
      .filter(outra => outra.situacao === 'Pendente' && outra.loteId === lote.id && outra.id !== mov.id)
      .reduce((total, outra) => total + outra.quantidade, 0); // soma o que está reservado para as outras
    return Math.max(mov.quantidade, lote.quantidade - outrasReservas); // sempre permite o que foi pedido
  }

  // Lotes que podem receber uma nova saída: com saldo, não vencidos e com quantidade livre
  lotesDisponiveis(itemId) { // lotes utilizáveis e sem reserva total
    const hoje = hojeISO(); // data de hoje
    return this.lotesComSaldo(itemId) // lotes com quantidade física
      .filter(lote => lote.validade >= hoje && this.disponivelDoLote(lote) > 0); // não vencidos e com saldo livre
  }

  saldoDisponivelDoItem(itemId) { // soma só o que pode ser retirado agora
    return this.lotesDisponiveis(itemId).reduce((total, lote) => total + this.disponivelDoLote(lote), 0); // soma os disponíveis
  }

  situacaoDoLote(lote) { // diz se o lote está vencido, perto de vencer ou normal
    const hoje = hojeISO(); // data de hoje
    if (lote.validade < hoje) return { texto: 'Vencido, bloqueado', tipo: 'critico' }; // já venceu
    const dias = diasEntre(hoje, lote.validade); // quantos dias faltam
    if (dias <= DIAS_ALERTA_VENCIMENTO) return { texto: `Vence em ${dias} dias`, tipo: 'alerta' }; // perto de vencer
    return { texto: 'Normal', tipo: 'ok' }; // situação normal
  }

  perfisQueConfirmam() { // quais perfis podem confirmar a retirada (administração)
    // Quem administra/entrega confirma a saída; a prescrição é registrada antes, no pedido da saída.
    return ['Técnico de enfermagem', 'Enfermeiro']; // enfermagem confirma medicamentos e materiais
  }

  nomeDoItem(itemId) { // nome de um item pelo id
    const item = this.banco.buscarPorId('itens', itemId); // procura o item
    return item ? item.nome : '—'; // devolve o nome ou um traço
  }

  nomeDoLocal(localId) { // nome de um local pelo id
    const local = this.banco.buscarPorId('locais', localId); // procura o local
    return local ? local.nome : '—'; // devolve o nome ou um traço
  }

  nomeDoUsuario(usuarioId) { // nome de um usuário pelo id
    const usuario = usuarioId ? this.banco.buscarPorId('usuarios', usuarioId) : null; // procura só se houver id
    return usuario ? usuario.nome : '—'; // devolve o nome ou um traço
  }

  listarLocais() { // todos os locais de armazenamento
    return this.banco.listar('locais'); // devolve a tabela de locais
  }

  listarItens() { // todos os itens com saldo e alerta de estoque mínimo
    return this.banco.listar('itens').map(item => { // para cada item...
      const saldo = this.saldoDoItem(item.id); // calcula o saldo físico disponível
      const reservado = this.banco.listar('movimentacoes') // saídas pendentes que ainda vão baixar
        .filter(mov => mov.situacao === 'Pendente' && mov.itemId === item.id)
        .reduce((total, mov) => total + mov.quantidade, 0); // soma as reservas
      const disponivel = Math.max(0, saldo - reservado); // o que ainda pode ser retirado
      // RN008: alerta quando a quantidade disponível está igual ou abaixo do mínimo
      return { ...item, saldo, reservado, disponivel, abaixoDoMinimo: disponivel <= item.estoqueMinimo }; // junta tudo com o alerta
    });
  }

  listarLotes(itemId) { // lotes com saldo de um item, prontos para a tela
    return this.lotesComSaldo(itemId).map(lote => ({ // para cada lote...
      id: lote.id,
      numero: lote.numero,
      validade: lote.validade,
      localId: lote.localId, // id do local, usado pela tela de transferência
      local: this.nomeDoLocal(lote.localId), // troca o id do local pelo nome
      quantidade: lote.quantidade, // saldo físico do lote
      reservado: this.quantidadeReservada(lote.id), // quantidade presa em saídas pendentes
      disponivel: this.disponivelDoLote(lote), // quantidade que pode sair agora
      situacao: this.situacaoDoLote(lote), // inclui se está vencido ou perto de vencer
    }));
  }

  // ---------- Cadastros ----------

  cadastrarItem(dados) { // cria um item novo
    const nome = String(dados.nome || '').trim(); // pega o nome sem espaços nas pontas
    if (!nome) throw new ErroRegra('Informe o nome do item.'); // nome obrigatório
    const item = { // monta o registro
      id: gerarId(), // id único
      nome, // nome limpo
      categoria: dados.categoria === 'Material' ? 'Material' : 'Medicamento', // só aceita as duas categorias
      unidade: String(dados.unidade || 'unidade').trim(), // unidade padrão se vier vazia
      estoqueMinimo: Math.max(0, Number(dados.estoqueMinimo) || 0), // não deixa ser negativo
      termolabil: Boolean(dados.termolabil), // verdadeiro ou falso
    };
    return this.banco.inserir('itens', item); // grava e devolve o item
  }

  atualizarItem(itemId, dados, usuario) { // edita os campos de um item (RF002)
    const item = this.banco.buscarPorId('itens', itemId); // procura o item
    if (!item) throw new ErroRegra('Item não encontrado.', 404); // não existe

    const antes = { ...item }; // guarda os valores antigos para o histórico de alterações
    const campos = {}; // mudanças que serão aplicadas

    if (dados.nome !== undefined) { // veio um nome novo
      const nome = String(dados.nome || '').trim(); // limpa o nome
      if (!nome) throw new ErroRegra('Informe o nome do item.'); // nome obrigatório
      campos.nome = nome; // aplica o nome limpo
    }
    if (dados.categoria !== undefined) { // veio uma categoria nova
      campos.categoria = dados.categoria === 'Material' ? 'Material' : 'Medicamento'; // só aceita as duas
    }
    if (dados.unidade !== undefined) { // veio uma unidade nova
      campos.unidade = String(dados.unidade || 'unidade').trim(); // unidade padrão se vier vazia
    }
    if (dados.estoqueMinimo !== undefined) { // veio um mínimo novo
      campos.estoqueMinimo = Math.max(0, Number(dados.estoqueMinimo) || 0); // nunca negativo
    }
    if (dados.termolabil !== undefined) { // veio a marcação de termolábil
      campos.termolabil = Boolean(dados.termolabil); // converte para verdadeiro ou falso
    }

    if (campos.termolabil) { // ao marcar termolábil, os lotes existentes precisam estar em local refrigerado
      const locais = this.banco.listar('locais'); // locais cadastrados
      const foraDoRefrigerado = this.banco.listar('lotes') // lotes com saldo deste item
        .filter(lote => lote.itemId === itemId && lote.quantidade > 0)
        .filter(lote => !locais.find(local => local.id === lote.localId)?.refrigerado); // local não refrigerado
      if (foraDoRefrigerado.length > 0) {
        throw new ErroRegra('Há lotes com saldo fora de local refrigerado. Transfira-os antes de marcar o item como termolábil.');
      }
    }

    const atualizado = this.banco.atualizar('itens', itemId, campos); // grava as mudanças
    this.registrarAlteracao({ // RN013: registra a correção com quem alterou
      entidade: 'Item',
      entidadeId: itemId,
      acao: 'Item atualizado',
      detalhe: `Item "${atualizado.nome}" atualizado.`,
      antes,
      depois: { ...atualizado },
      usuario,
    });
    return atualizado; // devolve o item atualizado
  }

  excluirItem(itemId, usuario) { // apaga o item, seus lotes e o histórico dele (só Administrador, após conferir a senha)
    const item = this.banco.buscarPorId('itens', itemId); // procura o item
    if (!item) throw new ErroRegra('Item não encontrado.', 404); // não existe

    const lotesDoItem = this.banco.listar('lotes').filter(lote => lote.itemId === itemId); // lotes que serão apagados
    const movimentacoesDoItem = this.banco.listar('movimentacoes').filter(mov => mov.itemId === itemId); // histórico que será apagado

    movimentacoesDoItem.forEach(mov => this.banco.remover('movimentacoes', mov.id)); // remove do histórico
    lotesDoItem.forEach(lote => this.banco.remover('lotes', lote.id)); // remove os lotes
    this.banco.remover('itens', itemId); // apaga o cadastro

    this.registrarAlteracao({ // RN013: guarda o que existia antes da exclusão
      entidade: 'Item',
      entidadeId: itemId,
      acao: 'Item excluído',
      detalhe: `Item "${item.nome}" excluído com ${lotesDoItem.length} lote(s) e ${movimentacoesDoItem.length} movimentação(ões).`,
      antes: { ...item, lotes: lotesDoItem.length, movimentacoes: movimentacoesDoItem.length },
      depois: null,
      usuario,
    });
    return item; // devolve o item removido
  }

  // ---------- Histórico de alterações (RN013) ----------

  registrarAlteracao({ entidade, entidadeId, acao, detalhe, antes = null, depois = null, usuario, motivo = null }) { // grava uma correção ou alteração
    return this.banco.inserir('alteracoes', { // uma linha por alteração
      id: gerarId(), // id único
      data: new Date().toISOString(), // data e hora do registro
      entidade, // Item, Movimentação etc.
      entidadeId, // id do registro alterado
      acao, // descrição curta da ação
      detalhe, // texto para leitura na tela
      antes, // foto dos valores anteriores (quando houver)
      depois, // foto dos valores novos (quando houver)
      responsavelId: usuario ? usuario.id : null, // quem fez a alteração
      motivo, // justificativa, quando houver
    });
  }

  listarAlteracoes() { // histórico de alterações, do mais novo para o mais antigo
    return this.banco.listar('alteracoes')
      .slice() // não mexe no array original
      .sort((a, b) => b.data.localeCompare(a.data)) // mais recente primeiro
      .map(alteracao => ({
        ...alteracao,
        responsavelNome: this.nomeDoUsuario(alteracao.responsavelId), // troca o id pelo nome
      }));
  }

  // ---------- Movimentações ----------

  registrarMovimentacao({ tipo, item, lote, quantidade, origem, destino, usuario, situacao, extras = {} }) { // grava uma linha no histórico
    return this.banco.inserir('movimentacoes', { // cria o registro de movimentação
      id: gerarId(), // id único
      data: new Date().toISOString(), // data e hora do momento
      tipo, // Entrada, Saída, Estorno, Transferência ou Devolução
      itemId: item.id, // item movimentado
      loteId: lote.id, // lote movimentado
      numeroLote: lote.numero, // número do lote, para facilitar a busca
      quantidade, // quantidade movimentada
      origem, // de onde saiu
      destino, // para onde foi
      responsavelId: usuario.id, // quem registrou
      situacao, // Concluída, Pendente, Confirmada ou Recusada
      confirmadoPorId: null, // ainda ninguém confirmou
      motivo: null, // motivo de recusa, estorno ou devolução
      atendimento: null, // vínculo com atendimento (RF005)
      paciente: null, // identificação sintética do paciente (RF005)
      quantidadeConferida: null, // quantidade efetivamente conferida (RF016)
      justificativa: null, // justificativa da conferência ou divergência (RF016)
      prescricao: null, // dose, via e frequência prescritas pelo médico (RF019)
      devolucaoDeMovimentacaoId: null, // saída que originou a devolução (RF016)
      ...extras, // campos específicos de cada tipo de movimento
    });
  }

  registrarEntrada({ itemId, numeroLote, validade, localId, quantidade, usuario }) { // recebe um lote no estoque
    const item = this.banco.buscarPorId('itens', itemId); // procura o item
    const local = this.banco.buscarPorId('locais', localId); // procura o local
    const qtd = Number(quantidade); // converte a quantidade para número
    const numero = String(numeroLote || '').trim(); // número do lote sem espaços
    const hoje = hojeISO(); // data de hoje

    if (!item) throw new ErroRegra('Escolha um item cadastrado.'); // item precisa existir
    if (!numero) throw new ErroRegra('Informe o número do lote.'); // número obrigatório
    if (!validade || validade < hoje) throw new ErroRegra('Lote sem validade ou vencido: não pode ser recebido.'); // validade válida
    if (!Number.isInteger(qtd) || qtd <= 0) throw new ErroRegra('A quantidade deve ser um número inteiro maior que zero.'); // quantidade válida
    if (!local) throw new ErroRegra('Escolha o local de armazenamento.'); // local obrigatório
    if (item.termolabil && !local.refrigerado) throw new ErroRegra('Item termolábil só pode ir para local refrigerado.'); // regra de temperatura

    const existente = this.banco.listar('lotes').find(lote => // procura o mesmo lote no mesmo local
      lote.itemId === itemId && lote.numero === numero && lote.localId === localId && lote.validade === validade);
    let lote; // guarda o lote que vai ser usado na movimentação
    if (existente) { // o lote já existe
      this.banco.atualizar('lotes', existente.id, { quantidade: existente.quantidade + qtd }); // soma a quantidade
      lote = existente; // usa o lote existente
    } else { // lote novo
      lote = this.banco.inserir('lotes', { id: gerarId(), itemId, numero, validade, localId, quantidade: qtd }); // cria o lote
    }

    return this.registrarMovimentacao({ tipo: 'Entrada', item, lote, quantidade: qtd, origem: 'Fornecedor', destino: local.nome, usuario, situacao: 'Concluída' }); // registra no histórico
  }

  registrarSaida({ itemId, numeroLote, loteId, quantidade, destino, atendimento, paciente, dose, via, frequencia, usuario }) { // registra a retirada; a baixa só ocorre na confirmação (RN006)
    const item = this.banco.buscarPorId('itens', itemId); // procura o item
    const qtd = Number(quantidade); // converte a quantidade
    const destinoLimpo = String(destino || '').trim(); // destino sem espaços
    const atendimentoLimpo = String(atendimento || '').trim() || null; // vínculo com atendimento (RF005)
    const pacienteLimpo = String(paciente || '').trim() || null; // identificação sintética (RF005)

    if (!item) throw new ErroRegra('Escolha um item.'); // item obrigatório
    if (!Number.isInteger(qtd) || qtd <= 0) throw new ErroRegra('A quantidade deve ser um número inteiro maior que zero.'); // quantidade válida
    if (!destinoLimpo) throw new ErroRegra('Informe o destino ou o motivo.'); // destino obrigatório

    let prescricao = null; // prescrição que origina a saída (RF019/RN014)
    if (item.categoria === 'Medicamento') { // medicamento só sai com prescrição registrada
      if (usuario.perfil !== 'Médico') { // a prescrição é um ato do médico
        throw new ErroRegra('Somente o Médico pode registrar a saída de um medicamento, com a prescrição.', 403);
      }
      const doseLimpa = String(dose || '').trim(); // dose prescrita
      const viaLimpa = String(via || '').trim(); // via de administração
      const frequenciaLimpa = String(frequencia || '').trim(); // frequência
      if (!doseLimpa || !viaLimpa || !frequenciaLimpa) {
        throw new ErroRegra('Informe a dose, a via e a frequência da prescrição.'); // campos obrigatórios
      }
      prescricao = { dose: doseLimpa, via: viaLimpa, frequencia: frequenciaLimpa, medicoId: usuario.id, data: new Date().toISOString() };
    }

    let lotes = this.lotesDisponiveis(itemId); // lotes na ordem FEFO, sem vencidos e sem o que já está reservado
    if (loteId) { // o usuário escolheu um lote específico pelo id
      lotes = lotes.filter(lote => lote.id === loteId); // usa só esse lote
      if (lotes.length === 0) throw new ErroRegra('Este lote está vencido, sem saldo ou reservado: bloqueado.', 409); // bloqueado
    } else if (numeroLote) { // compatibilidade: escolha pelo número do lote
      lotes = lotes.filter(lote => lote.numero === numeroLote); // usa os lotes com esse número
      if (lotes.length === 0) throw new ErroRegra('Este lote está vencido, sem saldo ou reservado: bloqueado.', 409); // bloqueado
    }

    const saldo = lotes.reduce((total, lote) => total + this.disponivelDoLote(lote), 0); // soma o que pode sair
    if (qtd > saldo) throw new ErroRegra(`Saldo insuficiente. Disponível: ${saldo}.`, 409); // não tem o suficiente

    const movimentacoes = []; // guarda as saídas criadas, uma por lote usado
    let restante = qtd; // quanto ainda falta retirar
    for (const lote of lotes) { // percorre os lotes na ordem FEFO
      if (restante === 0) break; // já retirou tudo
      const disponivel = this.disponivelDoLote(lote); // considera o que já está reservado
      if (disponivel === 0) continue; // lote todo reservado: passa para o próximo
      const retirada = Math.min(disponivel, restante); // tira o que está livre, até o necessário
      restante -= retirada; // diminui o que falta
      // RN006: o lote só é baixado quando a saída for confirmada; agora a quantidade fica reservada
      movimentacoes.push(this.registrarMovimentacao({ // registra a saída pendente deste lote
        tipo: 'Saída', item, lote, quantidade: retirada,
        origem: this.nomeDoLocal(lote.localId), destino: destinoLimpo, usuario, situacao: 'Pendente',
        extras: { atendimento: atendimentoLimpo, paciente: pacienteLimpo, prescricao }, // guarda atendimento, paciente e prescrição
      }));
    }
    return movimentacoes; // devolve as saídas criadas
  }

  // ---------- Confirmação e recusa ----------

  buscarSaidaPendente(movimentacaoId, usuario) { // acha uma saída pendente e confere se o usuário pode decidir
    const mov = this.banco.buscarPorId('movimentacoes', movimentacaoId); // procura a movimentação
    if (!mov) throw new ErroRegra('Movimentação não encontrada.', 404); // não existe
    if (mov.situacao !== 'Pendente') throw new ErroRegra('Esta saída não está mais pendente.', 409); // já foi decidida
    const item = this.banco.buscarPorId('itens', mov.itemId); // item da movimentação
    if (!item) throw new ErroRegra('Item da movimentação não encontrado.', 409); // dado inconsistente
    const permitidos = this.perfisQueConfirmam(item); // perfis que podem decidir
    if (!permitidos.includes(usuario.perfil)) { // o perfil do usuário não está na lista
      throw new ErroRegra(`Somente ${permitidos.join(' ou ')} pode confirmar esta retirada.`, 403); // sem permissão
    }
    return mov; // devolve a movimentação
  }

  confirmarSaida(movimentacaoId, usuario, dados = {}) { // confirma a retirada e só agora baixa o estoque (RN006)
    const mov = this.buscarSaidaPendente(movimentacaoId, usuario); // valida antes
    const item = this.banco.buscarPorId('itens', mov.itemId); // item da movimentação
    if (!item) throw new ErroRegra('Item da movimentação não encontrado.', 409); // dado inconsistente

    // A prescrição de medicamento já foi registrada quando a saída foi pedida pelo médico (RF019/RN014).

    const conferida = dados.quantidadeConferida === undefined || dados.quantidadeConferida === null || dados.quantidadeConferida === ''
      ? mov.quantidade // sem conferência informada, considera a quantidade solicitada
      : Number(dados.quantidadeConferida); // usa a quantidade conferida
    const maximo = this.maximoConferir(mov); // pode conferir menos ou mais que o pedido, até o disponível do lote
    if (!Number.isInteger(conferida) || conferida < 0 || conferida > maximo) {
      throw new ErroRegra(`A quantidade conferida deve ser um número inteiro entre 0 e ${maximo}.`);
    }

    const justificativa = String(dados.justificativa ?? mov.justificativa ?? '').trim(); // explica divergências (RF016)
    if (conferida !== mov.quantidade && !justificativa) {
      throw new ErroRegra('Informe a justificativa da divergência entre a quantidade solicitada e a conferida.');
    }

    const lote = this.banco.buscarPorId('lotes', mov.loteId); // lote reservado pela saída
    if (!lote) throw new ErroRegra('Lote da saída não encontrado.', 409); // dado inconsistente
    if (lote.quantidade < conferida) {
      throw new ErroRegra(`Saldo do lote insuficiente. Disponível: ${lote.quantidade}.`, 409); // não deixa o saldo negativo
    }

    if (conferida > 0) { // baixa só a quantidade efetivamente retirada
      this.banco.atualizar('lotes', lote.id, { quantidade: lote.quantidade - conferida }); // atualiza o saldo do lote
    }

    const confirmada = this.banco.atualizar('movimentacoes', mov.id, { // marca como confirmada
      situacao: 'Confirmada',
      confirmadoPorId: usuario.id,
      quantidadeConferida: conferida,
      justificativa: justificativa || null,
    });

    if (conferida !== mov.quantidade) { // RN013: divergência fica registrada no histórico de alterações
      this.registrarAlteracao({
        entidade: 'Movimentação',
        entidadeId: mov.id,
        acao: 'Divergência na conferência',
        detalhe: `Saída do item "${item.nome}", lote ${mov.numeroLote}: solicitada ${mov.quantidade}, conferida ${conferida}.`,
        antes: { quantidade: mov.quantidade },
        depois: { quantidade: conferida },
        usuario,
        motivo: justificativa,
      });
    }

    return confirmada; // devolve a movimentação atualizada
  }

  recusarSaida(movimentacaoId, motivo, usuario) { // recusa a retirada; nada é baixado, então não há o que devolver
    const mov = this.buscarSaidaPendente(movimentacaoId, usuario); // valida antes
    const motivoLimpo = String(motivo || '').trim(); // motivo sem espaços
    if (!motivoLimpo) throw new ErroRegra('Escreva o motivo da recusa.'); // motivo obrigatório
    // A reserva some sozinha quando a situação deixa de ser "Pendente"
    return this.banco.atualizar('movimentacoes', mov.id, { situacao: 'Recusada', confirmadoPorId: usuario.id, motivo: motivoLimpo }); // marca como recusada
  }

  // ---------- Estorno de entrada ----------

  estornarEntrada(movimentacaoId, motivo, usuario) { // desfaz uma entrada lançada por engano (estorno sempre total)
    const mov = this.banco.buscarPorId('movimentacoes', movimentacaoId); // procura a movimentação pelo id
    if (!mov) throw new ErroRegra('Movimentação não encontrada.', 404); // não existe
    if (mov.tipo !== 'Entrada') throw new ErroRegra('Somente entradas podem ser estornadas.'); // saídas não entram nesta regra
    if (mov.situacao !== 'Concluída') throw new ErroRegra('Esta entrada já foi estornada.', 409); // impede estorno repetido

    const motivoLimpo = String(motivo || '').trim(); // motivo sem espaços nas pontas
    if (!motivoLimpo) throw new ErroRegra('Escreva o motivo do estorno.'); // motivo obrigatório

    const item = this.banco.buscarPorId('itens', mov.itemId); // item da entrada
    const lote = this.banco.buscarPorId('lotes', mov.loteId); // lote que recebeu a entrada
    if (!item) throw new ErroRegra('Item da entrada não encontrado.', 409); // dado inconsistente
    if (!lote) throw new ErroRegra('Lote da entrada não encontrado.', 409); // dado inconsistente
    const reservado = this.quantidadeReservada(lote.id); // parte do saldo pode estar presa em saídas pendentes
    if (lote.quantidade - mov.quantidade < reservado) { // o estorno não pode tirar o que já está reservado
      const disponivel = Math.max(0, lote.quantidade - reservado); // quanto pode voltar sem furar a reserva
      throw new ErroRegra(`Saldo do lote já movimentado. Disponível para estorno: ${disponivel} de ${mov.quantidade}.`, 409);
    }

    this.banco.atualizar('lotes', lote.id, { quantidade: lote.quantidade - mov.quantidade }); // devolve o lote ao saldo anterior

    const estorno = this.registrarMovimentacao({ // grava o estorno no histórico
      tipo: 'Estorno', item, lote, quantidade: mov.quantidade, // mesma quantidade da entrada: estorno total
      origem: mov.destino, destino: 'Estorno de entrada', usuario, situacao: 'Concluída', // mostra de onde o saldo saiu
    });
    this.banco.atualizar('movimentacoes', estorno.id, { motivo: motivoLimpo, estornaMovimentacaoId: mov.id }); // liga o estorno à entrada original
    this.banco.atualizar('movimentacoes', mov.id, { situacao: 'Estornada', motivo: motivoLimpo, estornoMovimentacaoId: estorno.id }); // marca a entrada original

    this.registrarAlteracao({ // RN013: registra a correção da entrada
      entidade: 'Movimentação',
      entidadeId: mov.id,
      acao: 'Entrada estornada',
      detalhe: `Entrada do item "${item.nome}", lote ${mov.numeroLote}, ${mov.quantidade} un., estornada.`,
      antes: { situacao: 'Concluída' },
      depois: { situacao: 'Estornada' },
      usuario,
      motivo: motivoLimpo,
    });

    return estorno; // devolve o estorno criado
  }

  // ---------- Transferência entre locais (RF011 / RN011) ----------

  transferirLote({ loteId, localDestinoId, quantidade, motivo, usuario }) { // move uma quantidade de um lote para outro local
    const lote = this.banco.buscarPorId('lotes', loteId); // lote de origem
    if (!lote) throw new ErroRegra('Lote não encontrado.', 404); // não existe
    const item = this.banco.buscarPorId('itens', lote.itemId); // item do lote
    if (!item) throw new ErroRegra('Item do lote não encontrado.', 409); // dado inconsistente
    const destino = this.banco.buscarPorId('locais', localDestinoId); // local de destino
    if (!destino) throw new ErroRegra('Escolha o local de destino.'); // destino obrigatório
    if (destino.id === lote.localId) throw new ErroRegra('Escolha um local de destino diferente do atual.'); // não transfere para o mesmo local

    const qtd = Number(quantidade); // quantidade transferida
    if (!Number.isInteger(qtd) || qtd <= 0) throw new ErroRegra('A quantidade deve ser um número inteiro maior que zero.'); // quantidade válida

    const disponivel = this.disponivelDoLote(lote); // não move o que está reservado para saída
    if (qtd > disponivel) throw new ErroRegra(`Quantidade acima do disponível para transferir: ${disponivel}.`, 409); // não tem o suficiente

    if (item.termolabil && !destino.refrigerado) { // regra de temperatura continua valendo na transferência
      throw new ErroRegra('Item termolábil só pode ir para local refrigerado.');
    }

    const origem = this.nomeDoLocal(lote.localId); // nome do local de origem
    this.banco.atualizar('lotes', lote.id, { quantidade: lote.quantidade - qtd }); // tira do lote de origem

    const existente = this.banco.listar('lotes').find(outro => // procura lote igual no destino
      outro.itemId === item.id && outro.numero === lote.numero && // mesmo item e mesmo número
      outro.localId === destino.id && outro.validade === lote.validade); // mesmo local e validade
    if (existente) { // já existe: soma
      this.banco.atualizar('lotes', existente.id, { quantidade: existente.quantidade + qtd }); // soma no lote de destino
    } else { // não existe: cria
      this.banco.inserir('lotes', { // novo lote no destino
        id: gerarId(), itemId: item.id, numero: lote.numero, validade: lote.validade, // mesmos dados do lote
        localId: destino.id, quantidade: qtd, // no local de destino
      });
    }

    return this.registrarMovimentacao({ // registra a transferência no histórico
      tipo: 'Transferência', item, lote, quantidade: qtd, // dados do movimento
      origem, destino: destino.nome, usuario, situacao: 'Concluída', // origem, destino e responsável
      extras: { motivo: String(motivo || '').trim() || null }, // observação opcional
    });
  }

  // ---------- Devolução (RF016) ----------

  devolverItens(movimentacaoId, usuario, dados = {}) { // devolve ao estoque itens de uma saída confirmada
    const mov = this.banco.buscarPorId('movimentacoes', movimentacaoId); // movimentação original
    if (!mov) throw new ErroRegra('Movimentação não encontrada.', 404); // não existe
    if (mov.tipo !== 'Saída') throw new ErroRegra('Somente saídas podem receber devolução.'); // tipo errado
    if (mov.situacao !== 'Confirmada') throw new ErroRegra('Só é possível devolver itens de uma saída confirmada.', 409); // precisa estar confirmada

    const item = this.banco.buscarPorId('itens', mov.itemId); // item da saída
    if (!item) throw new ErroRegra('Item da movimentação não encontrado.', 409); // dado inconsistente

    const permitidos = this.perfisQueConfirmam(item); // quem pode conferir este item
    if (usuario.perfil !== 'Administrador' && !permitidos.includes(usuario.perfil)) {
      throw new ErroRegra(`Somente ${permitidos.join(' ou ')} ou o Administrador pode devolver este item.`, 403); // sem permissão
    }

    const motivo = String(dados.motivo || '').trim(); // justificativa obrigatória
    if (!motivo) throw new ErroRegra('Escreva o motivo da devolução.'); // motivo obrigatório

    const conferida = mov.quantidadeConferida ?? mov.quantidade; // quantidade que chegou a sair
    const jaDevolvida = this.banco.listar('movimentacoes') // devoluções já feitas para esta saída
      .filter(outra => outra.devolucaoDeMovimentacaoId === mov.id)
      .reduce((total, outra) => total + outra.quantidade, 0); // soma o que já voltou
    const restante = conferida - jaDevolvida; // quanto ainda pode voltar
    const qtd = Number(dados.quantidade); // quantidade devolvida
    if (!Number.isInteger(qtd) || qtd <= 0) throw new ErroRegra('A quantidade devolvida deve ser um número inteiro maior que zero.'); // quantidade válida
    if (qtd > restante) throw new ErroRegra(`Quantidade acima do que pode ser devolvido: ${Math.max(0, restante)}.`, 409); // não devolve mais do que saiu

    const lote = this.banco.buscarPorId('lotes', mov.loteId); // lote que recebe a devolução
    if (!lote) throw new ErroRegra('Lote da saída não encontrado.', 409); // dado inconsistente
    this.banco.atualizar('lotes', lote.id, { quantidade: lote.quantidade + qtd }); // devolve ao saldo do lote

    return this.registrarMovimentacao({ // registra a devolução no histórico
      tipo: 'Devolução', item, lote, quantidade: qtd, // dados do movimento
      origem: mov.destino, destino: this.nomeDoLocal(lote.localId), usuario, situacao: 'Concluída', // de onde voltou e para onde foi
      extras: { motivo, devolucaoDeMovimentacaoId: mov.id }, // liga à saída original
    });
  }

  // ---------- Relatórios por período (RF017) ----------

  relatorio(inicio, fim) { // consumo e movimentações em um período
    const de = String(inicio || '').trim(); // data inicial AAAA-MM-DD
    const ate = String(fim || '').trim(); // data final AAAA-MM-DD
    const formato = /^\d{4}-\d{2}-\d{2}$/; // formato aceito
    const dataReal = texto => { // confere se a data existe no calendário
      const [ano, mes, dia] = texto.split('-').map(Number); // separa as partes
      const data = new Date(Date.UTC(ano, mes - 1, dia)); // monta em UTC para não sofrer fuso
      return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia; // mesma data de volta
    };
    if (de && (!formato.test(de) || !dataReal(de))) throw new ErroRegra('Data inicial inválida. Use AAAA-MM-DD.'); // valida início
    if (ate && (!formato.test(ate) || !dataReal(ate))) throw new ErroRegra('Data final inválida. Use AAAA-MM-DD.'); // valida fim
    if (de && ate && de > ate) throw new ErroRegra('A data inicial não pode ser depois da final.'); // período coerente

    const noPeriodo = mov => { // diz se a movimentação está no período
      const dia = String(mov.data).slice(0, 10); // só a data, sem hora
      return (!de || dia >= de) && (!ate || dia <= ate); // dentro dos limites informados
    };
    const movimentacoes = this.banco.listar('movimentacoes').filter(noPeriodo); // movimentações do período

    const porItem = this.listarItens().map(item => { // agrupa por item
      const doItem = movimentacoes.filter(mov => mov.itemId === item.id); // movimentações deste item
      const entradas = doItem.filter(mov => mov.tipo === 'Entrada' && mov.situacao !== 'Estornada') // entradas válidas
        .reduce((total, mov) => total + mov.quantidade, 0); // soma as entradas
      const saidas = doItem.filter(mov => mov.tipo === 'Saída' && mov.situacao === 'Confirmada') // saídas confirmadas
        .reduce((total, mov) => total + (mov.quantidadeConferida ?? mov.quantidade), 0); // soma o que realmente saiu
      const devolucoes = doItem.filter(mov => mov.tipo === 'Devolução') // devoluções
        .reduce((total, mov) => total + mov.quantidade, 0); // soma o que voltou
      const transferencias = doItem.filter(mov => mov.tipo === 'Transferência') // transferências
        .reduce((total, mov) => total + mov.quantidade, 0); // soma o que foi movido
      return { // linha do relatório
        itemId: item.id, itemNome: item.nome, categoria: item.categoria, // identificação
        entradas, saidas, devolucoes, transferencias, saldoAtual: item.saldo, // números
      };
    });

    const totais = porItem.reduce((soma, linha) => ({ // soma geral de todas as linhas
      entradas: soma.entradas + linha.entradas,
      saidas: soma.saidas + linha.saidas,
      devolucoes: soma.devolucoes + linha.devolucoes,
      transferencias: soma.transferencias + linha.transferencias,
    }), { entradas: 0, saidas: 0, devolucoes: 0, transferencias: 0 });

    return { inicio: de || null, fim: ate || null, porItem, totais }; // devolve o relatório pronto
  }

  // ---------- Listas e painel ----------

  quantidadeDevolvida(movimentacaoId) { // soma o que já voltou de uma saída
    return this.banco.listar('movimentacoes')
      .filter(mov => mov.devolucaoDeMovimentacaoId === movimentacaoId) // devoluções ligadas a esta saída
      .reduce((total, mov) => total + mov.quantidade, 0); // soma as quantidades
  }

  formatarMovimentacao(mov, usuario = null) { // transforma a movimentação gravada em dados prontos para a tela
    const item = this.banco.buscarPorId('itens', mov.itemId); // item da movimentação
    const devolvida = this.quantidadeDevolvida(mov.id); // quanto desta saída já voltou
    const conferida = mov.quantidadeConferida ?? (mov.tipo === 'Saída' && mov.situacao === 'Confirmada' ? mov.quantidade : null); // quantidade confirmada
    const restanteDevolver = conferida === null ? 0 : Math.max(0, conferida - devolvida); // quanto ainda pode voltar
    const podeDevolver = Boolean( // regra de quem pode registrar devolução
      usuario && mov.tipo === 'Saída' && mov.situacao === 'Confirmada' && item && restanteDevolver > 0 &&
      (usuario.perfil === 'Administrador' || this.perfisQueConfirmam(item).includes(usuario.perfil))
    );

    return {
      id: mov.id,
      data: mov.data,
      tipo: mov.tipo,
      itemNome: this.nomeDoItem(mov.itemId), // troca o id pelo nome
      numeroLote: mov.numeroLote,
      quantidade: mov.quantidade,
      origem: mov.origem,
      destino: mov.destino,
      responsavelNome: this.nomeDoUsuario(mov.responsavelId), // quem registrou
      confirmadoPorNome: this.nomeDoUsuario(mov.confirmadoPorId), // quem confirmou
      situacao: mov.situacao,
      motivo: mov.motivo,
      atendimento: mov.atendimento || null, // vínculo com atendimento (RF005)
      paciente: mov.paciente || null, // identificação sintética do paciente (RF005)
      quantidadeConferida: conferida, // quantidade conferida na retirada (RF016)
      justificativa: mov.justificativa || null, // justificativa da divergência (RF016)
      prescricao: mov.prescricao || null, // prescrição do médico (RF019)
      prescritoPorNome: mov.prescricao ? this.nomeDoUsuario(mov.prescricao.medicoId) : null, // nome de quem prescreveu
      devolucaoDeMovimentacaoId: mov.devolucaoDeMovimentacaoId || null, // saída de origem da devolução
      quantidadeDevolvida: devolvida, // quanto já voltou
      restanteDevolver, // quanto ainda pode voltar
      podeDevolver, // se este usuário pode registrar devolução agora
    };
  }

  listarMovimentacoes(busca = '', usuario = null) { // histórico, do mais novo para o mais antigo, com busca por item ou lote
    const termo = busca.trim().toLowerCase(); // termo em minúsculas
    return this.banco.listar('movimentacoes')
      .filter(mov => { // mantém quem combina com a busca
        const nome = this.nomeDoItem(mov.itemId).toLowerCase(); // nome do item em minúsculas
        return nome.includes(termo) || String(mov.numeroLote || '').toLowerCase().includes(termo); // acha no nome ou no lote
      })
      .sort((a, b) => b.data.localeCompare(a.data)) // mais recente primeiro
      .map(mov => this.formatarMovimentacao(mov, usuario)); // formata cada uma com as permissões do usuário
  }

  listarPendentes(usuario) { // saídas aguardando decisão, com indicação se este usuário pode decidir
    return this.banco.listar('movimentacoes')
      .filter(mov => mov.situacao === 'Pendente') // só as pendentes
      .sort((a, b) => a.data.localeCompare(b.data)) // as mais antigas primeiro
      .map(mov => {
        const item = this.banco.buscarPorId('itens', mov.itemId); // item da saída
        const permitidos = item ? this.perfisQueConfirmam(item) : []; // perfis que podem decidir
        return { // junta os dados da saída com as permissões
          ...this.formatarMovimentacao(mov, usuario),
          categoria: item ? item.categoria : null, // a tela usa para pedir prescrição quando for medicamento
          perfisQueConfirmam: permitidos,
          podeConfirmar: permitidos.includes(usuario.perfil), // true ou false para este usuário
          maximoConferir: this.maximoConferir(mov), // limite do campo de quantidade conferida
        };
      });
  }

  painel() { // resumo para a tela inicial
    const hoje = hojeISO(); // data de hoje
    const itens = this.listarItens(); // itens com saldo
    const lotesComSaldo = this.banco.listar('lotes').filter(lote => lote.quantidade > 0); // lotes com quantidade
    const vencidos = lotesComSaldo.filter(lote => lote.validade < hoje); // já venceram
    const vencendo = lotesComSaldo.filter(lote => // vão vencer dentro do prazo de alerta
      lote.validade >= hoje && diasEntre(hoje, lote.validade) <= DIAS_ALERTA_VENCIMENTO);
    const abaixoDoMinimo = itens.filter(item => item.abaixoDoMinimo); // itens com saldo baixo
    const pendentes = this.banco.listar('movimentacoes').filter(mov => mov.situacao === 'Pendente'); // aguardando decisão

    const alertas = [ // junta todos os alertas em uma lista só
      ...vencidos.map(lote => ({
        tipo: 'Vencido', itemNome: this.nomeDoItem(lote.itemId), numeroLote: lote.numero,
        detalhe: `Venceu em ${formatarBR(lote.validade)}`,
      })),
      ...vencendo.map(lote => ({
        tipo: 'Vence em breve', itemNome: this.nomeDoItem(lote.itemId), numeroLote: lote.numero,
        detalhe: `Vence em ${formatarBR(lote.validade)}`,
      })),
      ...abaixoDoMinimo.map(item => ({
        tipo: 'Estoque baixo', itemNome: item.nome, numeroLote: '—',
        detalhe: `Disponível ${item.disponivel} (mínimo ${item.estoqueMinimo})`,
      })),
    ];

    return {
      contadores: { // números dos cartões
        abaixoDoMinimo: abaixoDoMinimo.length,
        vencendo: vencendo.length,
        vencidos: vencidos.length,
        pendentes: pendentes.length,
      },
      alertas,
      ultimasMovimentacoes: this.listarMovimentacoes().slice(0, MOVIMENTACOES_NO_PAINEL), // as mais recentes
    };
  }
}

module.exports = { EstoqueService }; // exporta o serviço
