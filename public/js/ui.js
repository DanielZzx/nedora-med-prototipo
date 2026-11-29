// Funções pequenas que criam elementos da tela e mostram mensagens.

// Cria um elemento com classe e texto. Usa textContent, então o texto nunca é lido como HTML (evita injeção de código).
export function criarElemento(tag, classe = '', texto = '') {
  const elemento = document.createElement(tag); // cria o elemento pelo nome da tag
  if (classe) elemento.className = classe; // aplica a classe, se houver
  if (texto !== '') elemento.textContent = texto; // coloca o texto, se houver
  return elemento; // devolve o elemento pronto
}

// Mostra uma mensagem no topo da área indicada e a remove sozinha depois de 6 segundos
export function mostrarAviso(area, texto, tipo = 'ok') {
  const aviso = criarElemento('p', `aviso aviso-${tipo}`, texto); // cria o parágrafo do aviso
  area.prepend(aviso); // coloca no começo da área
  setTimeout(() => aviso.remove(), 6000); // apaga depois de 6 segundos
}

// Cria uma tabela com cabeçalho e linhas. Cada valor pode ser um texto ou um elemento.
export function criarTabela(colunas, linhas) {
  const area = criarElemento('div', 'tabela-area'); // área com rolagem horizontal
  const tabela = criarElemento('table', 'tabela'); // a tabela em si
  const cabeca = document.createElement('thead'); // cabeçalho
  const linhaCabeca = document.createElement('tr'); // linha do cabeçalho
  colunas.forEach(nome => linhaCabeca.appendChild(criarElemento('th', '', nome))); // uma célula por coluna
  cabeca.appendChild(linhaCabeca); // junta a linha ao cabeçalho

  const corpo = document.createElement('tbody'); // corpo com os dados
  if (linhas.length === 0) { // não há dados
    const linha = document.createElement('tr'); // linha de aviso
    const celula = criarElemento('td', 'vazio', 'Nenhum registro encontrado.'); // célula de aviso
    celula.colSpan = colunas.length; // ocupa a largura toda
    linha.appendChild(celula); // coloca a célula na linha
    corpo.appendChild(linha); // coloca a linha no corpo
  }

  linhas.forEach(valores => { // para cada linha de dados...
    const linha = document.createElement('tr'); // cria a linha
    valores.forEach((valor, indice) => { // para cada valor da linha...
      const celula = document.createElement('td'); // cria a célula
      celula.dataset.rotulo = colunas[indice] || ''; // rótulo mostrado quando a tabela vira cartão no celular
      if (valor instanceof Node) celula.appendChild(valor); // se for elemento (etiqueta, botão), coloca dentro
      else celula.textContent = valor ?? '—'; // se for texto, coloca; vazio vira traço
      linha.appendChild(celula); // coloca a célula na linha
    });
    corpo.appendChild(linha); // coloca a linha no corpo
  });

  tabela.append(cabeca, corpo); // junta cabeçalho e corpo na tabela
  area.appendChild(tabela); // coloca a tabela na área com rolagem
  return area; // devolve a área pronta
}

// Cria uma etiqueta com texto e cor (o texto é o sinal principal, a cor é reforço)
export function criarEtiqueta(texto, tipo = 'ok') {
  return criarElemento('span', `etiqueta etiqueta-${tipo}`, texto);
}

// Diz qual cor usar para a situação de uma movimentação
export function tipoDaSituacao(situacao) {
  if (situacao === 'Pendente') return 'alerta'; // aguardando decisão
  if (situacao === 'Recusada') return 'critico'; // recusada
  if (situacao === 'Estornada') return 'alerta'; // entrada desfeita
  return 'ok'; // concluída ou confirmada
}

// Converte uma data AAAA-MM-DD para DD/MM/AAAA
export function formatarData(iso) {
  if (!iso) return '—'; // sem data
  const [ano, mes, dia] = iso.slice(0, 10).split('-'); // separa as partes
  return `${dia}/${mes}/${ano}`; // monta no formato brasileiro
}

// Converte data e hora ISO para o padrão brasileiro
export function formatarDataHora(iso) {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); // ex.: 10/11/26, 09:42
}

// Preenche um select com as opções { valor, texto }. A primeira opção é o texto padrão, sem valor.
export function preencherSelect(select, opcoes, textoPadrao) {
  select.replaceChildren(); // apaga as opções antigas
  select.appendChild(new Option(textoPadrao, '')); // opção padrão vazia
  opcoes.forEach(opcao => select.appendChild(new Option(opcao.texto, opcao.valor))); // uma opção por item
}

// Cria uma caixa com título para agrupar um bloco da tela
export function criarCaixa(titulo) {
  const caixa = criarElemento('section', 'caixa'); // a caixa
  caixa.appendChild(criarElemento('h2', '', titulo)); // o título dentro dela
  return caixa; // devolve a caixa
}

// Abre um diálogo nativo para pedir um motivo (ou só confirmar) e executar uma ação após a confirmação.
// Devolve true quando a ação termina com sucesso e false quando o usuário cancela.
export function pedirMotivo({ titulo, linhas = [], rotulo = 'Motivo', textoBotao = 'Confirmar', aviso = 'Esta ação não pode ser desfeita.', exigirMotivo = true, motivoAoDivergir = false, exigirSenha = false, rotuloSenha = 'Senha do Administrador', exigirQuantidade = false, rotuloQuantidade = 'Quantidade', valorQuantidade = '', minimoQuantidade = 0, maximoQuantidade = null, camposExtras = [], aoConfirmar }) {
  return new Promise(resolver => { // a promessa termina quando o diálogo fechar
    const dialogo = criarElemento('dialog', 'dialogo'); // elemento nativo de diálogo
    dialogo.setAttribute('aria-label', titulo); // nome acessível do diálogo
    const formulario = criarElemento('form', 'formulario'); // formulário dentro do diálogo
    dialogo.appendChild(formulario); // coloca o formulário no diálogo

    formulario.appendChild(criarElemento('h2', 'dialogo-titulo', titulo)); // título do diálogo

    if (linhas.length > 0) { // se veio um resumo para mostrar...
      const resumo = criarElemento('div', 'dialogo-resumo'); // área do resumo
      linhas.forEach(textoLinha => resumo.appendChild(criarElemento('p', '', textoLinha))); // uma linha por informação
      formulario.appendChild(resumo); // coloca o resumo no formulário
    }

    formulario.appendChild(criarElemento('p', 'dialogo-aviso', aviso)); // aviso fixo da ação

    const erro = criarElemento('p', 'aviso aviso-erro', ''); // área para erros do servidor
    erro.setAttribute('role', 'alert'); // avisa leitores de tela
    erro.hidden = true; // começa escondida
    formulario.appendChild(erro); // coloca a área de erro no formulário

    let campo = null; // campo de motivo; fica nulo quando a ação só precisa de confirmação
    let rotuloCampo = null; // rótulo do motivo; escondido quando só aparece em divergência
    if (exigirMotivo || motivoAoDivergir) { // pede o motivo quando a ação exige ou quando há divergência
      rotuloCampo = criarElemento('label', '', rotulo); // rótulo do campo de motivo
      campo = criarElemento('textarea'); // campo de texto livre
      campo.required = !motivoAoDivergir; // obrigatório, exceto no modo divergência
      campo.rows = 3; // altura inicial confortável
      campo.placeholder = 'Descreva o que aconteceu'; // dica dentro do campo
      rotuloCampo.appendChild(campo); // coloca o campo dentro do rótulo
      if (!motivoAoDivergir) formulario.appendChild(rotuloCampo); // no modo divergência, entra depois da quantidade
    }

    let campoSenha = null; // campo de senha; fica nulo quando a ação não pede senha
    if (exigirSenha) { // só pede a senha quando a ação exige
      const rotuloCampoSenha = criarElemento('label', '', rotuloSenha); // rótulo do campo de senha
      campoSenha = criarElemento('input'); // campo de senha
      campoSenha.type = 'password'; // esconde o que for digitado
      campoSenha.required = true; // senha obrigatória
      campoSenha.autocomplete = 'current-password'; // ajuda o navegador a preencher
      rotuloCampoSenha.appendChild(campoSenha); // coloca o campo dentro do rótulo
      formulario.appendChild(rotuloCampoSenha); // coloca o campo no formulário
    }

    let campoQuantidade = null; // campo de quantidade; fica nulo quando a ação não pede
    if (exigirQuantidade) { // só pede quantidade quando a ação exige
      const rotuloCampoQuantidade = criarElemento('label', '', rotuloQuantidade); // rótulo do campo
      campoQuantidade = criarElemento('input'); // campo numérico
      campoQuantidade.type = 'number'; // aceita só números
      campoQuantidade.min = String(minimoQuantidade); // limite inferior
      if (maximoQuantidade !== null) campoQuantidade.max = String(maximoQuantidade); // limite superior, quando houver
      campoQuantidade.value = String(valorQuantidade); // valor inicial sugerido
      campoQuantidade.required = true; // quantidade obrigatória
      rotuloCampoQuantidade.appendChild(campoQuantidade); // coloca o campo dentro do rótulo
      formulario.appendChild(rotuloCampoQuantidade); // coloca o rótulo no formulário
    }

    // No modo divergência, o motivo entra depois da quantidade e só aparece se a quantidade mudar
    function motivoDivergente() { // diz se a quantidade digitada difere da solicitada
      if (!motivoAoDivergir || !campoQuantidade) return false; // sem quantidade, não há divergência
      return campoQuantidade.value !== '' && Number(campoQuantidade.value) !== Number(valorQuantidade); // difere do solicitado
    }

    function atualizarMotivoDivergente() { // mostra e exige o motivo só quando há divergência
      if (!motivoAoDivergir || !campo || !rotuloCampo) return; // só vale no modo divergência
      const divergente = motivoDivergente(); // a quantidade conferida mudou?
      rotuloCampo.hidden = !divergente; // esconde na confirmação normal
      campo.required = divergente; // pede explicação só quando diverge
      if (!divergente) campo.value = ''; // limpa a explicação ao voltar para a quantidade certa
    }

    if (motivoAoDivergir && rotuloCampo) formulario.appendChild(rotuloCampo); // motivo abaixo da quantidade

    const camposExtra = []; // campos adicionais pedidos pelo chamador (ex.: dose, via, frequência)
    camposExtras.forEach(extra => { // para cada campo adicional...
      const rotuloExtra = criarElemento('label', '', extra.rotulo); // rótulo do campo
      const entrada = criarElemento('input'); // campo de texto
      entrada.type = extra.tipo || 'text'; // tipo informado, texto por padrão
      if (extra.placeholder) entrada.placeholder = extra.placeholder; // dica dentro do campo
      if (extra.valor !== undefined) entrada.value = extra.valor; // valor inicial, quando houver
      entrada.required = Boolean(extra.obrigatorio); // obrigatório, quando pedido
      if (extra.min !== undefined) entrada.min = String(extra.min); // limite inferior numérico
      if (extra.max !== undefined) entrada.max = String(extra.max); // limite superior numérico
      rotuloExtra.appendChild(entrada); // coloca o campo dentro do rótulo
      formulario.appendChild(rotuloExtra); // coloca o rótulo no formulário
      camposExtra.push({ definicao: extra, elemento: entrada }); // guarda para ler depois
      entrada.addEventListener('input', aoDigitar); // libera o botão ao digitar
    });

    const acoes = criarElemento('div', 'botoes dialogo-acoes'); // área dos botões
    const cancelar = criarElemento('button', 'botao pequeno secundario', 'Cancelar'); // botão cancelar
    cancelar.type = 'button'; // não envia o formulário
    const confirmar = criarElemento('button', 'botao pequeno', textoBotao); // botão confirmar
    confirmar.type = 'submit'; // envia o formulário
    function camposPreenchidos() { // diz se os campos obrigatórios já foram preenchidos
      const motivoOk = motivoAoDivergir // no modo divergência, só exige o motivo quando a quantidade difere
        ? (!motivoDivergente() || (campo && campo.value.trim() !== ''))
        : (!exigirMotivo || (campo && campo.value.trim() !== '')); // motivo, quando obrigatório
      const senhaOk = !exigirSenha || (campoSenha && campoSenha.value !== ''); // senha, quando obrigatória
      const quantidadeOk = !exigirQuantidade || (campoQuantidade && campoQuantidade.value !== '' && // quantidade, quando obrigatória
        Number(campoQuantidade.value) >= minimoQuantidade && // respeita o mínimo
        (maximoQuantidade === null || Number(campoQuantidade.value) <= maximoQuantidade)); // e o máximo, quando houver
      const extrasOk = camposExtra.every(({ definicao, elemento }) => // campos adicionais obrigatórios
        !definicao.obrigatorio || elemento.value.trim() !== ''); // precisam estar preenchidos
      return motivoOk && senhaOk && quantidadeOk && extrasOk; // só libera quando tudo estiver preenchido
    }
    atualizarMotivoDivergente(); // esconde o motivo enquanto a quantidade estiver certa
    confirmar.disabled = !camposPreenchidos(); // começa bloqueado se houver campo obrigatório vazio
    acoes.append(cancelar, confirmar); // junta os botões
    formulario.appendChild(acoes); // coloca os botões no formulário

    let enviando = false; // indica que a ação está em andamento
    let fechado = false; // evita fechar e resolver duas vezes

    function fechar(confirmou) { // fecha o diálogo e devolve o resultado
      if (fechado) return; // já fechou: não faz nada
      fechado = true; // marca como fechado
      dialogo.close(); // fecha o elemento nativo
      dialogo.remove(); // tira o diálogo da página
      resolver(confirmou); // devolve true (sucesso) ou false (cancelado)
    }

    function aoDigitar() { // a cada alteração nos campos...
      atualizarMotivoDivergente(); // mostra o motivo quando a quantidade divergir
      confirmar.disabled = !camposPreenchidos(); // libera o botão quando os obrigatórios estiverem preenchidos
      erro.hidden = true; // esconde o erro antigo
    }
    if (campo) campo.addEventListener('input', aoDigitar); // alteração no motivo
    if (campoSenha) campoSenha.addEventListener('input', aoDigitar); // alteração na senha
    if (campoQuantidade) campoQuantidade.addEventListener('input', aoDigitar); // alteração na quantidade

    function campoDeFoco() { // primeiro campo que faz sentido receber o foco
      if (motivoAoDivergir) return campoQuantidade || camposExtra[0]?.elemento || campo; // quantidade vem antes do motivo
      return campo || campoSenha || campoQuantidade || camposExtra[0]?.elemento; // ordem normal das ações
    }

    cancelar.addEventListener('click', () => { // ao clicar em cancelar...
      if (!enviando) fechar(false); // fecha sem enviar
    });

    formulario.addEventListener('submit', async evento => { // ao confirmar...
      evento.preventDefault(); // impede o envio padrão do formulário
      const motivo = campo ? campo.value.trim() : ''; // lê o motivo sem espaços nas pontas
      const senha = campoSenha ? campoSenha.value : ''; // lê a senha, quando houver
      const quantidade = campoQuantidade ? campoQuantidade.value : ''; // lê a quantidade, quando houver
      const extras = Object.fromEntries(camposExtra.map(({ definicao, elemento }) => // lê os campos adicionais
        [definicao.nome, elemento.value.trim()])); // um valor por campo
      if (!camposPreenchidos() || enviando) return; // campos obrigatórios vazios ou já enviando: não faz nada
      enviando = true; // marca o envio em andamento
      confirmar.disabled = true; // evita clique duplo
      cancelar.disabled = true; // evita cancelar durante o envio
      try {
        await aoConfirmar(motivo, senha, quantidade, extras); // executa a ação passada pelo chamador
        fechar(true); // ação concluída: fecha com sucesso
      } catch (falha) {
        erro.textContent = falha?.message || 'Erro ao concluir a ação.'; // mostra a mensagem do servidor
        erro.hidden = false; // torna o erro visível
        enviando = false; // libera um novo envio
        confirmar.disabled = false; // reabilita o botão confirmar
        cancelar.disabled = false; // reabilita o botão cancelar
        campoDeFoco()?.focus(); // devolve o foco ao primeiro campo
      }
    });

    dialogo.addEventListener('cancel', evento => { // tecla Esc...
      evento.preventDefault(); // controla o fechamento pelo nosso código
      if (!enviando) fechar(false); // fecha sem enviar
    });

    dialogo.addEventListener('close', () => { // se o navegador fechar por outro motivo...
      if (!fechado) fechar(false); // resolve como cancelamento
    });

    document.body.appendChild(dialogo); // coloca o diálogo na página
    dialogo.showModal(); // abre como modal
    campoDeFoco()?.focus(); // foco inicial no primeiro campo
  });
}

// Deixa o texto em minúsculas e sem acentos, para buscas que ignoram acentuação
export function normalizarTexto(valor) {
  return String(valor || '')
    .normalize('NFD') // separa letra e acento
    .replace(/\p{Diacritic}/gu, '') // remove os acentos
    .toLowerCase() // tudo em minúsculas
    .trim(); // tira espaços das pontas
}
