// Tela de itens: lista com saldo e formulário para cadastrar item novo.

import { chamarApi } from '../api.js'; // chamadas à API
import { criarCaixa, criarElemento, criarTabela, criarEtiqueta, formatarData, mostrarAviso, pedirMotivo, preencherSelect, normalizarTexto } from '../ui.js'; // ajudantes de tela

// Desenha a tela de itens dentro da área recebida
export default async function desenharItens(area, usuario) {
  const souAdministrador = usuario?.perfil === 'Administrador'; // só o Administrador pode excluir itens
  const caixaLista = criarCaixa('Itens cadastrados'); // caixa da lista
  const caixaLotes = criarCaixa('Lotes do item'); // caixa para consultar os lotes
  const caixaCadastro = criarCaixa('Cadastrar novo item'); // caixa do formulário
  area.append(caixaLista, caixaLotes, caixaCadastro); // mostra as três caixas

  // RF003: busca por nome ou categoria
  const campoBusca = criarElemento('input'); // campo de busca da lista
  campoBusca.type = 'search'; // tipo busca
  campoBusca.placeholder = 'Buscar por nome ou categoria'; // dica dentro do campo
  caixaLista.appendChild(campoBusca); // coloca o campo no topo da lista

  let itensAtuais = []; // lista recebida da API, usada pela busca
  let itemEmEdicao = null; // guarda o item aberto para edição (RF002)
  let botaoSalvar = null; // botão de salvar do formulário
  let botaoCancelar = null; // botão de cancelar a edição

  // Seletor de item e área onde a tabela de lotes aparece
  const rotuloItem = criarElemento('label', '', 'Item'); // rótulo do seletor
  const selecaoItem = criarElemento('select'); // seletor de item
  rotuloItem.appendChild(selecaoItem); // coloca o seletor dentro do rótulo
  const areaLotes = criarElemento('div'); // área da tabela de lotes
  caixaLotes.append(rotuloItem, areaLotes); // coloca seletor e área na caixa

  // Cria o botão de excluir de uma linha (só aparece para o Administrador)
  function criarBotaoExcluir(item) {
    const botao = criarElemento('button', 'botao pequeno perigo', 'Excluir'); // botão pequeno de ação destrutiva
    botao.type = 'button'; // não envia formulário
    botao.addEventListener('click', async () => { // ao clicar no botão...
      const excluiu = await pedirMotivo({ // abre o diálogo de confirmação com senha
        titulo: 'Excluir item', // título do diálogo
        linhas: [ // resumo do item escolhido
          `Item: ${item.nome}`,
          `Categoria: ${item.categoria} · Unidade: ${item.unidade}`,
          `Saldo atual: ${item.saldo}`,
        ],
        textoBotao: 'Excluir item', // texto do botão principal
        aviso: 'Esta ação não pode ser desfeita. Os lotes e as movimentações deste item também serão excluídos do histórico.', // aviso fixo
        exigirMotivo: false, // exclusão não pede motivo
        exigirSenha: true, // confirma com a senha do Administrador logado
        aoConfirmar: (_, senha) => chamarApi('DELETE', `/api/itens/${item.id}`, { senha }), // apaga o item e o histórico dele
      });
      if (!excluiu) return; // o usuário cancelou
      mostrarAviso(caixaLista, 'Item, lotes e movimentações excluídos.', 'ok'); // confirma para o usuário
      await atualizarLista(); // atualiza a tabela
    });
    return botao; // devolve o botão pronto
  }

  // RF002: abre o formulário preenchido para editar um item
  function iniciarEdicao(item) {
    itemEmEdicao = item; // guarda qual item está sendo editado
    formulario.querySelector('[name="nome"]').value = item.nome; // nome atual
    formulario.querySelector('[name="categoria"]').value = item.categoria; // categoria atual
    formulario.querySelector('[name="unidade"]').value = item.unidade; // unidade atual
    formulario.querySelector('[name="estoqueMinimo"]').value = item.estoqueMinimo; // mínimo atual
    formulario.querySelector('[name="termolabil"]').checked = Boolean(item.termolabil); // termolábil atual
    caixaCadastro.querySelector('h2').textContent = 'Editar item'; // muda o título da caixa
    botaoSalvar.textContent = 'Salvar alterações'; // muda o texto do botão
    botaoCancelar.hidden = false; // mostra o botão de cancelar
    caixaCadastro.scrollIntoView({ behavior: 'smooth', block: 'start' }); // leva o usuário até o formulário
  }

  // Cancela a edição e volta o formulário ao modo de cadastro
  function cancelarEdicao() {
    itemEmEdicao = null; // sai do modo de edição
    formulario.reset(); // limpa os campos
    caixaCadastro.querySelector('h2').textContent = 'Cadastrar novo item'; // volta o título
    botaoSalvar.textContent = 'Salvar item'; // volta o texto do botão
    botaoCancelar.hidden = true; // esconde o cancelar
  }

  // Cria o botão de editar de uma linha (só aparece para o Administrador)
  function criarBotaoEditar(item) {
    const botao = criarElemento('button', 'botao pequeno secundario', 'Editar'); // botão pequeno de edição
    botao.type = 'button'; // não envia formulário
    botao.addEventListener('click', () => iniciarEdicao(item)); // preenche o formulário com o item
    return botao; // devolve o botão pronto
  }

  // Mostra os lotes do item escolhido no seletor
  async function carregarLotes() {
    areaLotes.replaceChildren(); // apaga a tabela antiga
    if (!selecaoItem.value) return; // nenhum item escolhido: nada a mostrar
    const lotes = await chamarApi('GET', `/api/itens/${selecaoItem.value}/lotes`); // busca os lotes do item
    areaLotes.appendChild(criarTabela(
      ['Lote', 'Validade', 'Local', 'Quantidade', 'Situação'],
      lotes.map(lote => [
        lote.numero,
        formatarData(lote.validade),
        lote.local,
        lote.quantidade,
        criarEtiqueta(lote.situacao.texto, lote.situacao.tipo),
      ]),
    ));
  }

  selecaoItem.addEventListener('change', () => { // ao trocar o item...
    carregarLotes().catch(erro => mostrarAviso(caixaLotes, erro.message, 'erro')); // mostra erro, se falhar
  });

  // Redesenha a tabela aplicando a busca (RF003)
  function desenharTabela() {
    caixaLista.querySelector('.tabela-area')?.remove(); // apaga a tabela antiga, se houver
    const termo = normalizarTexto(campoBusca.value); // termo sem acentos e em minúsculas
    const filtrados = itensAtuais.filter(item => // mantém quem combina com a busca
      normalizarTexto(item.nome).includes(termo) || normalizarTexto(item.categoria).includes(termo));

    const colunas = ['Item', 'Categoria', 'Unidade', 'Mínimo', 'Saldo', 'Disponível', 'Situação']; // colunas comuns
    if (souAdministrador) colunas.push('Ações'); // editar e excluir só para o Administrador

    caixaLista.appendChild(criarTabela(
      colunas,
      filtrados.map(item => {
        const valores = [
          item.nome,
          item.categoria,
          item.unidade,
          item.estoqueMinimo,
          item.saldo,
          item.disponivel, // saldo físico menos o que está reservado por saídas pendentes
          criarEtiqueta(item.abaixoDoMinimo ? 'Abaixo do mínimo' : 'Normal', item.abaixoDoMinimo ? 'alerta' : 'ok'),
        ];
        if (souAdministrador) { // monta os dois botões da última coluna
          const acoes = criarElemento('div', 'botoes');
          acoes.append(criarBotaoEditar(item), criarBotaoExcluir(item));
          valores.push(acoes);
        }
        return valores;
      }),
    ));
  }

  campoBusca.addEventListener('input', desenharTabela); // refiltra a cada letra digitada

  // Busca a lista no servidor e redesenha a tabela
  async function atualizarLista() {
    itensAtuais = await chamarApi('GET', '/api/itens'); // pede os itens com saldo
    desenharTabela(); // aplica a busca atual

    // Atualiza o seletor de itens, mantendo a escolha quando o item ainda existir
    const escolhido = selecaoItem.value;
    preencherSelect(selecaoItem, itensAtuais.map(item => ({ valor: item.id, texto: item.nome })), 'Escolha o item');
    if (itensAtuais.some(item => item.id === escolhido)) selecaoItem.value = escolhido; // restaura a escolha
    else if (itensAtuais.length > 0) selecaoItem.value = itensAtuais[0].id; // mostra os lotes do primeiro item por padrão
    await carregarLotes(); // recarrega os lotes do item escolhido (ou limpa a área)
  }

  // Formulário de cadastro (o HTML aqui é fixo, sem dados do usuário)
  const formulario = criarElemento('form', 'formulario formulario-item'); // campos mais compactos
  formulario.innerHTML = `
    <label>Nome do item <input name="nome" required></label>
    <label>Categoria
      <select name="categoria">
        <option value="Medicamento">Medicamento</option>
        <option value="Material">Material</option>
      </select>
    </label>
    <label>Unidade <input name="unidade" placeholder="comprimido, frasco, pacote..."></label>
    <label>Estoque mínimo <input name="estoqueMinimo" type="number" min="0" value="0"></label>
    <label class="linha-check"><input name="termolabil" type="checkbox"> Termolábil (precisa de geladeira)</label>
    <div class="botoes">
      <button class="botao" type="submit">Salvar item</button>
      <button class="botao pequeno secundario" type="button" data-cancelar hidden>Cancelar edição</button>
    </div>`;
  caixaCadastro.appendChild(formulario); // coloca o formulário na caixa

  botaoSalvar = formulario.querySelector('button[type="submit"]'); // botão que envia o formulário
  botaoCancelar = formulario.querySelector('[data-cancelar]'); // botão que cancela a edição
  botaoCancelar.addEventListener('click', cancelarEdicao); // volta ao modo de cadastro

  // Ao enviar: cadastra um item novo ou salva a edição
  formulario.addEventListener('submit', async evento => {
    evento.preventDefault(); // impede o recarregamento da página
    const dados = Object.fromEntries(new FormData(formulario)); // lê os campos como objeto
    dados.termolabil = formulario.querySelector('[name="termolabil"]').checked; // checkbox vira verdadeiro ou falso
    const editando = itemEmEdicao; // guarda o item antes de limpar o estado
    try {
      if (editando) { // modo de edição
        await chamarApi('PUT', `/api/itens/${editando.id}`, dados); // salva as alterações (RF002)
      } else { // modo de cadastro
        await chamarApi('POST', '/api/itens', dados); // cadastra o item
      }
      cancelarEdicao(); // limpa o formulário e volta ao modo de cadastro
      mostrarAviso(caixaCadastro, editando ? 'Item atualizado.' : 'Item cadastrado.', 'ok'); // confirma para o usuário
      await atualizarLista(); // atualiza a tabela
    } catch (erro) {
      mostrarAviso(caixaCadastro, erro.message, 'erro'); // mostra o erro
    }
  });

  await atualizarLista(); // preenche a lista ao abrir a tela
}
