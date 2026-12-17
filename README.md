# 🏐 G-Torneio

Criei o G-Torneio para organizar torneios de vôlei de quadra, quarteto e praia sem depender de internet. Ele roda no Windows (um executável, sem instalação) e no celular (instalado pelo navegador).

Site: https://willow0305.github.io/torneio-volei/

## O que dá para fazer

- Criar um torneio por um assistente de 6 passos: dados, categoria, inscrições, formato, regras e resumo. Já deixei valores padrão em tudo, e qualquer coisa pode ser mudada depois em ⚙ Ajustes.
- Acompanhar o que falta por uma linha logo abaixo das abas, que mostra só o próximo passo (configurar, cadastrar times, receber fichas, sortear, lançar os jogos). Um toque abre a lista completa, e a linha some quando os jogos começam. O progresso também aparece no cartão do torneio na tela inicial.
- Escolher a modalidade: vôlei de quadra, quarteto (4 em quadra) ou vôlei de praia (duplas). O app já sugere o número de jogadores, se tem líbero, o que a ficha pede e os pontos de cada set (25 na quadra e no quarteto, 21 na praia). Tudo pode ser mudado.
- Guardar vários torneios no mesmo aparelho, cada um com nome, data e local.
- Definir categoria (ex.: Sub-17) e naipe (masculino, feminino ou misto). A idade conta pelo ano de nascimento, como nas categorias de base, e quem estiver fora da faixa aparece com aviso.
- Limitar as inscrições de cada time: máximo de jogadores, máximo de líberos, mínimo de jogadores e prazo. O padrão segue a FIVB (14 jogadores e 2 líberos). Os limites valem na ficha do técnico, na edição do time e na importação.
- Cadastrar os times de uma vez (colando a lista, um por linha), com comissão técnica e jogadores (camisa, data de nascimento e posição).
- Recolher só as fichas de inscrição, sem montar torneio (**+ Novo → Coleta de fichas**), para jogos escolares, ligas ou amistosos. Eu escolho o que a ficha pede além do nome: número da camisa, data de nascimento, posição e comissão técnica (em categoria por idade, a data de nascimento é sempre pedida). O técnico recebe o link, preenche só esses campos, e a ficha em PDF sai com as mesmas colunas. Se depois os times forem jogar entre si, a coleta vira torneio com um toque, sem perder nada. A escolha de campos também existe nos torneios, em ⚙ Ajustes → Inscrições.
- Colocar o escudo de cada time, se quiser. A imagem é reduzida para um escudo pequeno e aparece nas listas, chaves, jogos, classificação, mata-mata e no PDF. Time sem escudo mostra as iniciais.
- Escolher o formato:
  - todos contra todos, com returno opcional;
  - chaves e depois mata-mata;
  - mata-mata desde o início.
- Sortear as chaves com os cabeças de chave separados, ou montar as chaves eu mesmo (por exemplo, quando o sorteio foi feito em outro lugar). Depois disso as chaves ficam bloqueadas; antes do primeiro resultado dá para tocar em Editar chaves, trocar times de chave ou sortear de novo, e Salvar ou Cancelar.
- Ver a tabela de jogos por rodada, sem time jogando duas vezes na mesma rodada, ou numerada em sequência (jogo 1, 2, 3…) intercalando as chaves (A, B, C, A, B, C…). Na sequência, o app tenta ao máximo evitar que um time jogue duas vezes seguidas; quando não dá (uma chave única de 4 times, por exemplo), ele marca esses jogos. Dá para informar o horário de início.
- Lançar o placar set a set. O app confere as regras (pontos do set, tie-break de 15, diferença de 2), e também registra W.O., quadra e horário.
- Ver a classificação com desempate:
  - pelo critério da FIVB: vitórias, pontos, sets average, pontos average, confronto direto e sorteio;
  - ou por outras opções: pontos primeiro, saldo de sets e de pontos, ou uma ordem que você monta.
- Usar quantidade de sets diferente por fase (ex.: chaves em melhor de 3, semifinal e final em melhor de 5). Vitória por 3x0 ou 3x1 vale 3 pontos; no tie-break, quem vence leva 2 e quem perde leva 1.
- Escolher quantos times passam de cada chave e quantos entram como melhores entre os de fora. Como as chaves podem ter tamanhos diferentes, essa comparação é feita por jogo (ex.: saldo de pontos por jogo), para não favorecer quem jogou mais.
- Montar o mata-mata automaticamente pela campanha: o 1º enfrenta o pior classificado, times da mesma chave não se cruzam na primeira rodada, há folga quando o número de times não fecha a chave, e tem disputa de 3º lugar.
- Trocar informações por código de texto, que pode ir por WhatsApp, SMS, e-mail ou Bluetooth:
  - **Ficha de inscrição:** cada time tem um botão 📝 que gera um link da ficha. O técnico abre no navegador, sem instalar nada, preenche e me devolve um código `VOLEI1:`, que eu colo em "Importar ficha preenchida". Sem internet, a ficha também pode ir como código `FICHA1:`.
  - **PDF da ficha:** depois de importar (ou a qualquer momento, no botão 📄 PDF do time), sai a ficha em PDF com os dados do torneio, comissão, jogadores e campos de assinatura. O técnico também pode baixar o PDF da ficha que preencheu. Tudo é gerado no aparelho, sem internet.
  - **Torneio inteiro:** com o código `TORNEIO1:` eu passo o torneio do computador para o celular e vice-versa.
- Receber inscrições online (opcional, precisa de internet). O técnico preenche pelo link e toca em "Enviar inscrição". A ficha chega em 📥 Fichas recebidas, onde eu vejo o que mudou e aceito ou recuso. Também dá para encerrar e reabrir as inscrições e trocar o link de um time.
- Cobrar a inscrição por Pix (precisa da conta e da inscrição online). A ficha do técnico mostra o valor e a minha chave Pix com um botão para copiar; o técnico marca "Já paguei" e eu confirmo cada time, com aviso de quem está pendente antes do sorteio. O app não recebe dinheiro: o pagamento vai direto para quem organiza. A chave fica guardada de um jeito que só a minha conta consegue mudar: quem tiver o link de um time não consegue trocá-la.
- Mandar um link para a arbitragem (precisa da conta). É só para consulta: mostra os times, a comissão técnica e o número e o nome dos jogadores, sem data de nascimento nem posição, e dá para baixar tudo em PDF. Ele se atualiza sozinho quando eu mudo os times, e sai do ar sozinho quando o torneio termina ou quando eu apago os dados dos atletas. Também dá para encerrar o link quando quiser.
- Entrar com a conta do Google, se quiser, para ter backup automático dos torneios e usar o mesmo torneio no celular e no computador. Cada mudança vai para a conta sozinha; se o mesmo torneio mudar em dois aparelhos sem internet, o app pergunta qual versão manter (ou fica com as duas). No Windows, o login abre no navegador do sistema e volta para o app. Em computador emprestado, dá para sair e apagar os torneios do aparelho. Sem conta, nada muda.
- Usar tema claro, escuro ou automático, no botão do topo.
- Fazer backup em arquivo `.json`, imprimir e compartilhar a classificação.

## Como usar

### Windows
Baixe o `G-Torneio-x.y.z.exe` na página de [Releases](https://github.com/Willow0305/torneio-volei/releases) e abra. Não precisa instalar, e os dados ficam no próprio computador.

### Celular (Android ou iPhone)
1. Abra https://willow0305.github.io/torneio-volei/
2. No Android (Chrome): menu ⋮ → Instalar app. No iPhone (Safari): Compartilhar → Adicionar à Tela de Início.
3. Depois de aberto uma vez, funciona sem internet.

## Regras de utilização

1. **Uso gratuito.** Qualquer pessoa, clube, escola, liga ou federação pode usar o G-Torneio de graça para organizar torneios de vôlei, inclusive torneios com taxa de inscrição.
2. **Sem garantia.** Ofereço o app do jeito que ele está. Confira sorteio, tabela, placares e classificação, e mantenha um backup (⚙ Ajustes → Exportar backup).
3. **Responsabilidade de quem organiza.** Quem cria o torneio responde pelo que cadastra e pelas fichas que aceita, e define as regras da competição (categoria, limites de inscrição, critérios de desempate).
4. **Dados pessoais (LGPD).**
   - Os torneios ficam salvos no aparelho de quem organiza. Quem entra com a conta do Google também tem uma cópia de backup no Firebase (São Paulo), que só a própria conta consegue ler; ao excluir um torneio, a cópia também é apagada.
   - Na inscrição online, a ficha passa por um servidor do Google (Firebase, em São Paulo) só enquanto as inscrições estão abertas. Ela sai do servidor quando é aceita ou recusada, e tudo é apagado quando as inscrições são encerradas.
   - Peça só o necessário: nome, número, data de nascimento e posição.
   - Para atletas menores de idade, o técnico ou o clube que envia a ficha precisa da autorização dos pais ou responsáveis. Se houver algum na ficha, o técnico precisa declarar isso para enviar. A declaração fica guardada com data e hora e sai no PDF.
   - Depois do torneio, apague o que não for mais usar. Quando ele termina, o app pergunta se deve apagar os dados dos atletas; times, placares e classificação continuam.
   - O link para a arbitragem fica no mesmo servidor, sem data de nascimento nem posição, até o torneio terminar, eu apagar os dados dos atletas, encerrar o link, excluir o torneio ou apagar a conta. Mande só para a arbitragem.
   - Quem entra com a conta do Google tem um registro de uso guardado na conta: a última vez que usou, a versão do app, o tipo de aparelho e quantos torneios, times e jogos tem. Não leva nenhum dado dos atletas.
   - Na conta, há uma opção para aceitar receber e-mail pedindo sugestões. Só escrevo para quem marcou, e dá para desmarcar quando quiser.
   - O app não usa Google Analytics nem cookies, e não tem anúncios.
   - Quem tem conta pode apagá-la no botão da conta, em **Apagar minha conta**: saem do servidor os backups, as fichas online da conta, a chave Pix, os links para a arbitragem, o registro de uso, o aceite de contato e o login.
   - A página **Privacidade**, no rodapé do app, explica quais dados são guardados, onde, por quanto tempo e como pedir a exclusão.
5. **Links de inscrição.** Cada link é a chave de um time. Mande só para o técnico daquele time e não publique em grupos abertos ou redes sociais. Se o link vazar, gere outro no app: o antigo para de funcionar na hora.
6. **Uso proibido.** Tentar burlar a segurança, enviar ficha em nome de outro time, cadastrar dados falsos de terceiros ou usar a inscrição online para outra finalidade.
7. **Serviço online.** A inscrição online depende de um serviço gratuito, que pode sair do ar ou mudar. O envio por código continua funcionando sempre, mesmo sem internet.

## Licença

Distribuo o código sob a [PolyForm Noncommercial License 1.0.0](LICENSE.md). Você pode usar, estudar e adaptar para fins não comerciais.

- Organizar torneios com o app é permitido para qualquer pessoa ou organização, mesmo quando o torneio cobra inscrição ou tem patrocínio.
- Não é permitido vender o app ou cópias dele, cobrar pelo acesso, nem usar o código em produto ou serviço comercial.
- Se quiser usar comercialmente, entre em contato pelo e-mail abaixo e a gente conversa sobre uma licença.

## Contato

- Sugestões e problemas: toque em **Enviar sugestão**, no rodapé do app ou em Mais opções, ou abra um *Issue* em [github.com/Willow0305/torneio-volei/issues](https://github.com/Willow0305/torneio-volei/issues).
- E-mail: williamnascimentoacre2015@gmail.com

## O que pretendo fazer

- **Link público de acompanhamento.** Um link só de leitura, para torcida e times acompanharem chaves, jogos, classificação e mata-mata pelo celular, atualizando sozinho a cada resultado lançado. Só aparecem os times (sem nomes de jogadores, datas de nascimento ou comissão técnica), e só o aparelho de quem organiza consegue alterar o que o link mostra. A página vai "escutar" as mudanças em vez de ficar perguntando ao servidor de tempos em tempos, para caber no plano gratuito do Firebase mesmo com 200 pessoas acompanhando.
- Passar os códigos por QR Code, para não precisar copiar e colar.
- Súmula com escalação por partida, contagem de pontos ao vivo e placar em tela cheia para projetar no ginásio.
- **Ajudantes.** Outras pessoas ajudando no torneio, por exemplo lançando placares de outra quadra. Falta decidir se poderão lançar placares ou só ver.
- **Uso em vários aparelhos, mais automático.** Juntar sozinho as mudanças feitas em aparelhos diferentes e atualizar a tela enquanto ela está aberta.
