# 🏐 G-Torneio

**Gerenciador de torneios de vôlei.**

Organizador de torneios de **vôlei de quadra** que funciona **sem internet**, no **Windows** (executável) e no **celular** (app instalável pelo navegador).

## O que faz

- **Assistente de novo torneio** em 6 passos (dados, categoria, inscrições, formato, regras e resumo), com padrões prontos; tudo pode ser alterado depois em ⚙ Ajustes.
- **Roteiro de próximos passos** no topo do torneio: configurado → times → fichas → sorteio → jogos.
- **Torneios/eventos**: nome, data e local; vários torneios salvos no aparelho.
- **Categoria** (ex.: Sub-17) e **naipe** (masculino, feminino ou misto): idade pelo ano de nascimento, como nas categorias de base; jogadores fora da faixa aparecem com aviso.
- **Limites de inscrição por time**: máximo de jogadores, máximo de líberos e mínimo de jogadores (padrão FIVB: 14 jogadores e 2 líberos), além de prazo opcional. Valem na ficha do técnico, na edição dos times e na importação das fichas.
- **Times**: cadastro em lote (cole a lista, um por linha); **comissão técnica** (técnico, assistente, preparador físico...) e jogadores com **camisa, data de nascimento e posição**.
- **Formatos**
  - **Todos contra todos** (tabela única, com turno e returno opcional);
  - **Chaves + mata-mata**: sorteio aleatório das chaves, jogos dentro de cada chave, classificados para a fase final;
  - **Mata-mata** desde o início.
- **Sorteio**: chaves equilibradas, **cabeças de chave** separados em chaves diferentes, sorteio animado, opção de refazer ou mover um time de chave antes do primeiro resultado.
- **Tabela de jogos** organizada por rodadas (ninguém joga duas vezes na mesma rodada).
- **Placar por set**, com conferência das regras (25 pontos, tie-break de 15, 2 de diferença), W.O., quadra e horário.
- **Classificação e desempates** (sets e pontos de cada set são guardados):
  - FIVB: vitórias → pontos → sets average → pontos average → confronto direto → sorteio;
  - outras opções: pontos primeiro, saldo de sets/pontos, ou **personalizado** (escolha os critérios e a ordem, incluindo saldo de pontos).
- **Sets por fase**: ex.: chaves em melhor de 3, semifinais e final em melhor de 5.
  - Pontos: 3x0/3x1 (ou 2x0) = 3 pts; vitória no tie-break = 2 pts e o perdedor leva 1.
- **Classificados**: o organizador escolhe quantos passam por chave e quantos **"melhores entre os de fora"** entram (ex.: o melhor 3º colocado). Como as chaves podem ter tamanhos diferentes, essa comparação segue os critérios de desempate escolhidos, mas **por jogo** (ex.: saldo de pontos por jogo), para não favorecer quem jogou mais.
- **Mata-mata automático**: chaveamento por campanha (1º colocado enfrenta o pior classificado), evita times da mesma chave na 1ª rodada, folgas (byes) quando o número não é potência de 2, disputa de 3º lugar e pódio.
- **100% offline, comunicação por códigos de texto** (enviados por WhatsApp, SMS, e-mail, Bluetooth...):
  - **Ficha de inscrição para técnicos**: cada time tem o botão **📝 Ficha de inscrição**, que gera um **link** (GitHub Pages) com nome do time e categoria. O técnico abre o link no navegador, **sem instalar nada**, preenche comissão técnica e jogadores e gera um **código de resposta** `VOLEI1:`, que o organizador cola em **Importar ficha preenchida**. Sem internet, a ficha também pode ir como código `FICHA1:`, colado no app do técnico.
  - **Ficha em PDF**: depois de importar a ficha (ou a qualquer momento, no botão **📄 PDF** do time) sai a ficha de inscrição em PDF, com dados do torneio, comissão técnica, jogadores (com aviso de quem está fora da categoria) e campos de assinatura. O técnico também pode baixar o PDF da ficha que preencheu. O PDF é gerado no próprio aparelho, sem internet.
  - **Enviar/receber torneio por código** (`TORNEIO1:`, compactado): leva o torneio inteiro do computador para o celular e vice-versa.
- **Backup** em arquivo `.json`, impressão e compartilhamento da classificação.

## Como usar

### Windows
Baixe o `G-Torneio-x.y.z.exe` na página de **Releases** do repositório e execute (não precisa instalar). Os dados ficam salvos no próprio computador.

### Celular (Android/iPhone)
1. Abra o link do GitHub Pages do repositório (ex.: `https://SEU-USUARIO.github.io/torneio-volei/`).
2. No Android (Chrome): menu ⋮ → **Instalar app**. No iPhone (Safari): Compartilhar → **Adicionar à Tela de Início**.
3. Depois de aberto uma vez, funciona **sem internet**.

## Desenvolvimento

Requer [Node.js](https://nodejs.org) 20+.

```bash
npm install          # instala Electron (só para o .exe)
npm test             # testes das regras do torneio
node tools/serve.js  # abre o app em http://localhost:8080
npm start            # abre a versão Windows (Electron)
npm run dist         # gera dist/G-Torneio-x.y.z.exe
```

Estrutura:

| Pasta | Conteúdo |
|---|---|
| `app/js/engine.js` | Regras: sorteio, tabela, placar, classificação, desempates, mata-mata (sem interface, testável) |
| `app/js/app.js` | Interface |
| `app/js/pdf.js` | Gerador de PDF (sem bibliotecas) e layout da ficha de inscrição |
| `app/` | App web/PWA (`index.html`, CSS, `sw.js` para funcionar offline) |
| `electron/` | Janela do Windows |
| `tests/` | Testes automáticos |
| `.github/workflows/` | Publica no GitHub Pages a cada push na `main`; gera o `.exe` ao criar uma tag `v*` |

## Publicar no GitHub

1. Crie um repositório vazio no GitHub (ex.: `torneio-volei`) e envie este código para a branch `main`.
2. Em **Settings → Pages**, escolha **Source: GitHub Actions**. O app fica no ar no link do Pages.
3. Para gerar o executável: crie uma tag (`git tag v0.1.0 && git push --tags`); o `.exe` aparece em **Releases**.

## Próximos passos (ideias)

- Passar códigos por **QR Code** (câmera do celular), para não precisar copiar e colar.
- Juntar resultados lançados em dois aparelhos ao mesmo tempo (hoje o código substitui o torneio inteiro).
- Súmula com escalação por partida, contagem de pontos ao vivo (rally a rally) e placar em tela cheia para projetar no ginásio.
- Agenda automática de quadras e horários.
