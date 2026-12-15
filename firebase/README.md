# Inscrição online (Firebase)

O app usa o **Cloud Firestore** do projeto `g-torneio` só para a inscrição online: o técnico envia a
ficha pelo link e o anfitrião confere e aceita no app. Os torneios continuam salvos só no aparelho.

## Regras de segurança

As regras ficam em [`firestore.rules`](firestore.rules). Para publicar:
Firebase Console → Firestore Database → **Regras** → colar o conteúdo do arquivo → **Publicar**.

Resumo do que elas garantem:

- cada time tem uma chave aleatória de 192 bits, que só existe no link do técnico e no torneio do anfitrião;
- sem a chave não se lê nem se altera nada, e ninguém consegue listar a coleção;
- o documento só nasce vazio (criado pelo anfitrião); encerrar as inscrições ou trocar o link apaga o documento,
  e o link antigo deixa de aceitar envios;
- a ficha é o mesmo código `VOLEI1:` do modo sem internet, com formato e tamanho limitados;
- o app do anfitrião confere tudo de novo (limites de jogadores e líberos, categoria) e nada entra no torneio sem aceite;
- a ficha sai do servidor assim que é aceita ou recusada.

## Testes de ataque

Rodam no simulador local do Firebase (precisa de Java):

```
cd firebase
npm install
npm test
```
