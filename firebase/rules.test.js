// Testes de ataque das regras do Firestore (rodam no simulador local: npm test nesta pasta).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } = require('firebase/firestore');

let env;
const KEY = 'aB3_dE5-gH7jK9mN1pQ3rS5tU7vW9xY1'; // 32 caracteres, como os gerados pelo app
const OTHER = 'Zz9_yY8-xX7wW6vV5uU4tT3sS2rR1qQ0';
const empty = { v: 1, sub: null, rev: '', at: '' };
const ficha = (n = 1) => ({ v: 1, sub: 'VOLEI1:' + 'QUJD'.repeat(n), rev: 'r1', at: '2027-01-10T12:00:00Z' });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-g-torneio',
    firestore: { rules: fs.readFileSync(path.join(__dirname, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8180 },
  });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const db = () => env.unauthenticatedContext().firestore();
const seed = (key, data) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'fichas', key), data));

test('anfitrião cria o documento vazio do time', async () => {
  await assertSucceeds(setDoc(doc(db(), 'fichas', KEY), empty));
});

test('técnico com o link envia e reenvia a ficha', async () => {
  await seed(KEY, empty);
  await assertSucceeds(updateDoc(doc(db(), 'fichas', KEY), ficha()));
  await assertSucceeds(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(2), rev: 'r2' }));
  await assertSucceeds(getDoc(doc(db(), 'fichas', KEY)));
});

test('ataque: listar a coleção para descobrir chaves', async () => {
  await seed(KEY, ficha());
  await assertFails(getDocs(collection(db(), 'fichas')));
  await assertFails(getDocs(query(collection(db(), 'fichas'), where('v', '==', 1))));
});

test('ataque: chave curta ou com caracteres estranhos', async () => {
  await assertFails(setDoc(doc(db(), 'fichas', 'abc'), empty));
  await assertFails(getDoc(doc(db(), 'fichas', 'abc')));
  await assertFails(setDoc(doc(db(), 'fichas', 'x'.repeat(31) + '!'), empty));
});

test('ataque: criar o documento já com ficha (pular o anfitrião)', async () => {
  await assertFails(setDoc(doc(db(), 'fichas', KEY), ficha()));
});

test('ataque: enviar depois que o anfitrião encerrou (documento apagado)', async () => {
  await assertFails(setDoc(doc(db(), 'fichas', KEY), ficha()));
  // Atualizar um documento que não existe também é recusado (não encontrado).
  await assert.rejects(updateDoc(doc(db(), 'fichas', KEY), ficha()), /not-found|PERMISSION_DENIED/);
});

test('ataque: ficha gigante', async () => {
  await seed(KEY, empty);
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), ficha(8000))); // ~32 mil caracteres
});

test('ataque: texto que não é ficha (script, outro formato)', async () => {
  await seed(KEY, empty);
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(), sub: '<script>alert(1)</script>' }));
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(), sub: 'VOLEI1:abc<b>' }));
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(), sub: 12345 }));
});

test('ataque: campos extras ou faltando', async () => {
  await seed(KEY, empty);
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(), admin: true }));
  await assertFails(setDoc(doc(db(), 'fichas', KEY), { v: 1, sub: null }));
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(), v: 2 }));
  await assertFails(updateDoc(doc(db(), 'fichas', KEY), { ...ficha(), rev: 'x'.repeat(41) }));
});

test('ataque: mexer em outras coleções', async () => {
  await assertFails(setDoc(doc(db(), 'torneios', 'x'), { a: 1 }));
  await assertFails(getDoc(doc(db(), 'torneios', 'x')));
  await assertFails(setDoc(doc(db(), 'fichas', KEY, 'sub', 'x'), { a: 1 }));
});

test('quem tem só o link de um time não alcança o de outro (chave diferente)', async () => {
  await seed(KEY, empty);
  await seed(OTHER, ficha());
  // Sem a chave OTHER não há como montar o caminho; e listar é proibido.
  await assertFails(getDocs(collection(db(), 'fichas')));
});

test('anfitrião encerra apagando o documento', async () => {
  await seed(KEY, ficha());
  await assertSucceeds(deleteDoc(doc(db(), 'fichas', KEY)));
});
