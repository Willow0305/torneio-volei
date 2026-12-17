/*
 * Conta do organizador (opcional): login com Google e backup dos torneios na conta, para usar
 * em mais de um aparelho. Sem conta, nada muda: tudo continua só neste aparelho.
 *
 * - O login usa o Firebase Auth (janela do Google no site; no Windows, o navegador do sistema).
 * - Depois do login, o app fala com o Firebase direto (REST), com o token da conta.
 * - Cada torneio vira um documento contas/{uid}/torneios/{id} com o código TORNEIO1 (compactado).
 *   As regras do servidor só deixam cada conta ler e gravar os próprios torneios.
 * - Vários aparelhos: cada lado guarda em `base` a versão (updatedAt) da última sincronização.
 *   Mudou só aqui: envia. Mudou só lá: baixa. Mudou nos dois: pergunta qual manter.
 * - Registro de uso (desde a 0.8): o documento contas/{uid} guarda a última vez que usou, a versão, o
 *   aparelho e quantos torneios, times e jogos há, e se a pessoa aceitou receber e-mail pedindo sugestões.
 *   Nada dos atletas.
 * - Apagar a conta: apaga os backups, as fichas online da conta, o registro de uso e, por último, o usuário do Firebase.
 *   O pedido fica anotado em DKEY até terminar; enquanto isso, nada é sincronizado.
 */
(function (root) {
  'use strict';

  const API_KEY = 'AIzaSyDqJ7Xn9DU4_vxYDepncDIXE9H5KT6w-mg';
  const DOCS = 'https://firestore.googleapis.com/v1/projects/g-torneio/databases/(default)/documents';
  const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
  const DELETE_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:delete';
  const SKEY = 'volei-conta';
  const DKEY = 'volei-conta-apagar'; // { uid, wipe }: exclusão pedida e ainda não terminada
  const MAX_DATA = 900000; // o Firestore aceita até ~1 MB por documento
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/; // o mesmo das regras do servidor (para achar e apagar tudo)
  const UID_RE = /^[A-Za-z0-9]{1,128}$/;
  /** Objeto por id de torneio, sem protótipo: um id como "__proto__" ou "toString" é só mais um id. */
  const dict = (o) => Object.assign(Object.create(null), o && typeof o === 'object' && !Array.isArray(o) ? o : {});

  /** Versão do torneio para a sincronização: muda a cada alteração salva. */
  const verOf = (t) => Number(t.updatedAt || t.createdAt || 0);

  /**
   * Decide o que fazer com cada torneio (pura, testada no node).
   * local: [{ id, u }] · remote: [{ id, u }] · base: { id: u da última sincronização }
   * Devolve { upload, download, removeLocal, deleteRemote, conflicts, same, forget } (listas de id).
   */
  function planSync(local, remote, base) {
    const out = { upload: [], download: [], removeLocal: [], deleteRemote: [], conflicts: [], same: [], forget: [] };
    const L = new Map(local.map((x) => [x.id, x.u]));
    const R = new Map(remote.map((x) => [x.id, x.u]));
    const ids = new Set([...L.keys(), ...R.keys(), ...Object.keys(base || {})]);
    ids.forEach((id) => {
      const hasL = L.has(id);
      const hasR = R.has(id);
      const hasB = !!base && Object.prototype.hasOwnProperty.call(base, id);
      const b = hasB ? base[id] : null;
      const lu = L.get(id);
      const ru = R.get(id);
      if (hasL && hasR) {
        if (lu === ru) out.same.push(id);
        else if (!hasB) out.conflicts.push(id); // o mesmo torneio já estava nos dois (ex.: passado por código)
        else if (lu !== b && ru !== b) out.conflicts.push(id);
        else if (lu !== b) out.upload.push(id);
        else out.download.push(id);
      } else if (hasL) {
        // Só aqui: novo (envia) ou excluído em outro aparelho (some daqui, se não mudou aqui depois).
        if (hasB && lu === b) out.removeLocal.push(id);
        else out.upload.push(id);
      } else if (hasR) {
        // Só na conta: novo de outro aparelho (baixa) ou excluído aqui (apaga lá, se não mudou lá depois).
        if (hasB && ru === b) out.deleteRemote.push(id);
        else out.download.push(id);
      } else out.forget.push(id);
    });
    return out;
  }

  // ---------- sessão ----------
  function readState() {
    try {
      const s = JSON.parse(localStorage.getItem(SKEY));
      if (s && typeof s === 'object' && UID_RE.test(s.uid || '') && typeof s.rt === 'string' && s.rt) {
        s.base = dict(s.base);
        s.uts = dict(s.uts);
        return s;
      }
    } catch (e) { /* nada guardado */ }
    return null;
  }
  let st = readState();
  const persist = () => { try { if (st) localStorage.setItem(SKEY, JSON.stringify(st)); else localStorage.removeItem(SKEY); } catch (e) { /* sem espaço */ } };

  // Outra aba entrou ou saiu da conta.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => { if (e.key === SKEY) st = readState(); });
  }

  function err(kind, msg) {
    const e = new Error(msg);
    e.kind = kind;
    return e;
  }

  async function http(url, opts) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      return await fetch(url, Object.assign({ signal: ctrl.signal }, opts));
    } catch (e) {
      throw err('offline', ctrl.signal.aborted ? 'A internet está muito lenta agora.' : 'Sem conexão com a internet.');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Começa a sessão com o resultado do login ({ uid, email, name, refreshToken, idToken, exp }). */
  function start(r) {
    if (!r || !UID_RE.test(r.uid || '') || typeof r.refreshToken !== 'string' || !r.refreshToken) throw err('login', 'O login não devolveu uma conta válida.');
    const same = st && st.uid === r.uid;
    st = {
      uid: r.uid,
      email: String(r.email || '').slice(0, 200),
      name: String(r.name || '').slice(0, 200),
      rt: r.refreshToken,
      idt: typeof r.idToken === 'string' ? r.idToken : '',
      exp: Number(r.exp) || 0,
      base: same ? st.base : dict(), // outra conta: começa do zero
      uts: same ? st.uts : dict(),
      last: same ? st.last : 0,
      uso: same ? st.uso : null, // último registro de uso gravado
      contato: same ? st.contato : undefined, // aceitou receber e-mail pedindo sugestões (undefined = ainda não leu)
    };
    persist();
    return info();
  }

  function stop() {
    st = null;
    persist();
  }

  const info = () => (st ? { uid: st.uid, email: st.email, name: st.name, last: st.last || 0 } : null);

  /** Token de acesso (renova quando falta menos de 2 minutos, ou sempre com force). */
  async function idToken(force) {
    if (!st) throw err('auth', 'Entre na conta.');
    if (!force && st.idt && st.exp - Date.now() > 120000) return st.idt;
    const uid = st.uid;
    const res = await http(`${TOKEN_URL}?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(st.rt)}`,
    });
    const d = await res.json().catch(() => null);
    if (!st || st.uid !== uid) throw err('auth', 'A conta mudou.');
    if (!res.ok || !d || !d.id_token) {
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        stop();
        if (d && d.error && /USER_NOT_FOUND/.test(d.error.message || '')) throw err('gone', 'Esta conta foi apagada. Os torneios deste aparelho continuam aqui.');
        throw err('auth', 'A sessão expirou. Entre de novo na conta.');
      }
      throw err('server', `O servidor da conta não respondeu (erro ${res.status}).`);
    }
    if (d.user_id && d.user_id !== st.uid) { stop(); throw err('auth', 'A sessão não confere. Entre de novo.'); }
    st.idt = d.id_token;
    st.rt = d.refresh_token || st.rt;
    st.exp = Date.now() + (Number(d.expires_in) || 3600) * 1000;
    persist();
    return st.idt;
  }

  async function api(path, opts, root) {
    const tok = await idToken();
    const res = await http(root ? `${DOCS}${path}` : `${DOCS}/contas/${st.uid}/torneios${path}`, Object.assign({}, opts, {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
    }));
    if (res.status === 429) throw err('server', 'O serviço da conta atingiu o limite de uso de hoje. Os torneios continuam salvos neste aparelho.');
    if (res.status === 401 || res.status === 403) throw err('server', 'O servidor recusou o acesso à conta.');
    if (res.status === 404) return null;
    if (res.status === 409 || (res.status === 400 && /FAILED_PRECONDITION/.test(await res.clone().text().catch(() => '')))) throw err('changed', 'Mudou em outro aparelho.');
    if (!res.ok) throw err('server', `O servidor da conta não respondeu (erro ${res.status}).`);
    return res.status === 204 ? {} : res.json().catch(() => ({}));
  }

  const intOf = (f) => (f && f.integerValue != null ? Number(f.integerValue) : f && f.doubleValue != null ? Number(f.doubleValue) : 0);
  const strOf = (f) => (f && typeof f.stringValue === 'string' ? f.stringValue : '');

  /** Lista os torneios da conta: [{ id, u, ut, nome }] (sem o conteúdo). */
  async function list() {
    const out = [];
    let page = '';
    for (let i = 0; i < 20; i++) {
      const d = await api(`?pageSize=300&mask.fieldPaths=upd&mask.fieldPaths=nome${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
      ((d && d.documents) || []).forEach((doc) => {
        const id = String(doc.name || '').split('/').pop();
        if (ID_RE.test(id)) out.push({ id, u: intOf(doc.fields && doc.fields.upd), ut: doc.updateTime || '', nome: strOf(doc.fields && doc.fields.nome) });
      });
      page = d && d.nextPageToken;
      if (!page) break;
    }
    return out;
  }

  /** Lê um torneio da conta: { data, u, ut } ou null. */
  async function get(id) {
    const d = await api(`/${id}`);
    if (!d || !d.fields) return null;
    return { data: strOf(d.fields.data), u: intOf(d.fields.upd), ut: d.updateTime || '', nome: strOf(d.fields.nome) };
  }

  /**
   * Grava um torneio. ut = hora da versão que este aparelho conhece na conta ('' = não deve existir;
   * null = grava por cima de qualquer versão). Se outro aparelho gravou antes, dá erro 'changed'.
   */
  async function put(id, data, u, nome, ut) {
    if (data.length > MAX_DATA) throw err('big', 'Torneio grande demais para o backup na conta (escudos muito pesados?).');
    // Gravação com condição (endpoint commit, condição no corpo): só cria se não existir, ou só grava
    // por cima da versão que este aparelho conhece.
    const name = `projects/g-torneio/databases/(default)/documents/contas/${st.uid}/torneios/${id}`;
    const write = { update: { name, fields: { v: { integerValue: '1' }, data: { stringValue: data }, upd: { integerValue: String(u) }, nome: { stringValue: String(nome || '').slice(0, 200) } } } };
    if (ut === '') write.currentDocument = { exists: false };
    else if (ut) write.currentDocument = { updateTime: ut };
    const d = await api(':commit', { method: 'POST', body: JSON.stringify({ writes: [write] }) }, true);
    if (!d) throw err('changed', 'Mudou em outro aparelho.'); // 404: foi apagado em outro aparelho
    return (d.writeResults && d.writeResults[0] && d.writeResults[0].updateTime) || d.commitTime || '';
  }

  async function del(id) {
    await api(`/${id}`, { method: 'DELETE' });
  }

  // ---------- registro de uso e contato (documento contas/{uid}) ----------
  // Só números e a escolha de contato: nada dos atletas. O responsável vê no console do Firebase.
  const PLATS = ['celular', 'computador', 'windows'];
  const USAGE_EVERY = 3600000; // no máximo uma gravação por hora (a não ser que a versão ou o aparelho mudem)
  const VER_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
  const count = (n) => { const v = Math.floor(Number(n)); return Number.isFinite(v) ? Math.min(100000, Math.max(0, v)) : 0; };

  /** Registro com valores válidos (os mesmos que as regras do servidor aceitam). */
  function cleanUsage(u) {
    u = u || {};
    return { ver: VER_RE.test(u.ver || '') ? u.ver : '0.0.0', plat: PLATS.includes(u.plat) ? u.plat : 'computador', tor: count(u.tor), times: count(u.times), jogos: count(u.jogos) };
  }

  /** Grava agora? Sim na primeira vez, se a versão ou o aparelho mudaram, ou depois de uma hora (pura). */
  function usageDue(u, last, now) {
    if (!last || typeof last !== 'object') return true;
    if (last.ver !== u.ver || last.plat !== u.plat) return true;
    return now - (Number(last.at) || 0) >= USAGE_EVERY;
  }

  /** Grava só os campos da lista (os outros ficam como estão) e a hora do servidor em stamp. */
  function writeAccount(fields, stamp) {
    const name = `projects/g-torneio/databases/(default)/documents/contas/${st.uid}`;
    const write = {
      update: { name, fields: Object.assign({ v: { integerValue: '1' } }, fields) },
      updateMask: { fieldPaths: ['v'].concat(Object.keys(fields)) },
      updateTransforms: [{ fieldPath: stamp, setToServerValue: 'REQUEST_TIME' }],
    };
    return api(':commit', { method: 'POST', body: JSON.stringify({ writes: [write] }) }, true);
  }

  /** Registro de uso: última vez que usou (hora do servidor), versão, aparelho e quantidades. */
  async function putUsage(u, force) {
    if (!st) return false;
    const c = cleanUsage(u);
    if (!force && !usageDue(c, st.uso, Date.now())) return false;
    const uid = st.uid;
    const int = (n) => ({ integerValue: String(n) });
    await writeAccount({ ver: { stringValue: c.ver }, plat: { stringValue: c.plat }, tor: int(c.tor), times: int(c.times), jogos: int(c.jogos) }, 'ult');
    if (!st || st.uid !== uid) return false;
    st.uso = { ver: c.ver, plat: c.plat, at: Date.now() };
    persist();
    return true;
  }

  /** Lê na conta se a pessoa aceitou ser contatada. */
  async function getContact() {
    if (!st) throw err('auth', 'Entre na conta.');
    const uid = st.uid;
    const d = await api(`/contas/${uid}?mask.fieldPaths=contato`, undefined, true);
    const on = !!(d && d.fields && d.fields.contato && d.fields.contato.booleanValue === true);
    if (st && st.uid === uid) { st.contato = on; persist(); }
    return on;
  }

  /** Aceita (ou deixa de aceitar) receber e-mail pedindo sugestões. Guarda a escolha e a hora. */
  async function setContact(on) {
    if (!st) throw err('auth', 'Entre na conta.');
    await writeAccount({ contato: { booleanValue: !!on } }, 'contatoEm');
    st.contato = !!on;
    persist();
  }

  const contact = () => (st ? st.contato : undefined);

  // ---------- apagar a conta ----------
  /** Quando a pessoa entrou com o Google (ms), lido do token. 0 = não dá para saber. */
  function authTime(token) {
    try {
      const b = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return Number(JSON.parse(atob(b)).auth_time) * 1000 || 0;
    } catch (e) { return 0; }
  }
  /** O Google só apaga o usuário com login de menos de 5 minutos; aqui vale 4, para dar tempo de terminar. */
  const recentLogin = () => !!st && Date.now() - authTime(st.idt) < 4 * 60000;

  /** Exclusão pedida e não terminada ({ uid, wipe }), se for da conta atual (ou se ninguém entrou). */
  function deleting() {
    try {
      const d = JSON.parse(localStorage.getItem(DKEY));
      if (d && UID_RE.test(d.uid || '') && (!st || st.uid === d.uid)) return { uid: d.uid, wipe: d.wipe === true };
    } catch (e) { /* nada pedido */ }
    return null;
  }
  /** Anota o pedido. O histórico da sincronização zera: se a pessoa desistir no meio, nada some do aparelho. */
  function beginDelete(wipe) {
    if (!st) throw err('auth', 'Entre na conta.');
    localStorage.setItem(DKEY, JSON.stringify({ uid: st.uid, wipe: !!wipe }));
    st.base = dict();
    st.uts = dict();
    persist();
  }
  function endDelete() {
    try { localStorage.removeItem(DKEY); } catch (e) { /* sem armazenamento */ }
  }

  /** Chaves dos documentos desta conta numa coleção com dono (fichas ou arbitragem). */
  async function listOwn(col) {
    if (!st) throw err('auth', 'Entre na conta.');
    const body = { structuredQuery: {
      select: { fields: [{ fieldPath: '__name__' }] },
      from: [{ collectionId: col }],
      where: { fieldFilter: { field: { fieldPath: 'own' }, op: 'EQUAL', value: { stringValue: st.uid } } },
      limit: 300,
    } };
    const d = await api(':runQuery', { method: 'POST', body: JSON.stringify(body) }, true);
    return (Array.isArray(d) ? d : []).map((r) => r && r.document && String(r.document.name || '').split('/').pop()).filter(Boolean);
  }

  /** Apaga em grupos pequenos, para não abrir centenas de conexões de uma vez. */
  async function eachFew(items, fn) {
    for (let i = 0; i < items.length; i += 8) await Promise.all(items.slice(i, i + 8).map(fn));
  }

  /** Apaga o usuário do Firebase. 'relogin' = o Google quer um login mais recente. */
  async function deleteUser() {
    const tok = await idToken();
    const res = await http(`${DELETE_URL}?key=${API_KEY}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: tok }) });
    if (res.ok) return;
    const d = await res.json().catch(() => null);
    const why = (d && d.error && d.error.message) || '';
    if (/USER_NOT_FOUND/.test(why)) return; // já tinha sido apagado (a resposta anterior se perdeu)
    if (/CREDENTIAL_TOO_OLD|TOKEN_EXPIRED|INVALID_ID_TOKEN/.test(why)) throw err('relogin', 'O Google pede que você entre de novo para apagar a conta.');
    if (/ADMIN_ONLY|OPERATION_NOT_ALLOWED/.test(why)) throw err('server', 'O servidor não permite apagar o login por aqui. Fale com o responsável pelo G-Torneio (veja Privacidade).');
    throw err('server', `O servidor da conta não respondeu (erro ${res.status}).`);
  }

  const listFichas = () => listOwn('fichas');
  const listArb = () => listOwn('arbitragem');

  // ---------- faxina dos links vencidos ----------
  // A TTL do Firestore só funciona com faturamento ativado; no plano gratuito, o próprio app apaga os links
  // desta conta (ficha online e arbitragem) cuja validade (exp) já passou. No máximo uma vez por dia.
  const SWEEP_KEY = 'gt-faxina'; // { uid, at }
  const SWEEP_EVERY = 24 * 3600000;

  /** Links da conta em col, com a validade: [{ key, exp }] (exp em ms; 0 = sem validade). */
  async function listOwnExp(col) {
    const body = { structuredQuery: {
      select: { fields: [{ fieldPath: 'exp' }] },
      from: [{ collectionId: col }],
      where: { fieldFilter: { field: { fieldPath: 'own' }, op: 'EQUAL', value: { stringValue: st.uid } } },
      limit: 300,
    } };
    const d = await api(':runQuery', { method: 'POST', body: JSON.stringify(body) }, true);
    return (Array.isArray(d) ? d : []).filter((r) => r && r.document).map((r) => {
      const f = r.document.fields || {};
      const exp = f.exp && typeof f.exp.timestampValue === 'string' ? Date.parse(f.exp.timestampValue) : NaN;
      return { key: String(r.document.name || '').split('/').pop(), exp: Number.isFinite(exp) ? exp : 0 };
    }).filter((x) => /^[A-Za-z0-9_-]{32,64}$/.test(x.key));
  }

  /** A faxina está para fazer? (uma vez por dia, por aparelho e conta) */
  function sweepDue(now) {
    try {
      const s = JSON.parse(localStorage.getItem(SWEEP_KEY));
      return !(s && s.uid === st.uid && Number(s.at) <= now && now - Number(s.at) < SWEEP_EVERY);
    } catch (e) { return true; }
  }

  /**
   * Apaga os links desta conta cuja validade já passou, menos os das chaves em keep (em uso neste aparelho:
   * a validade deles é renovada aqui). Devolve quantos apagou. Links sem validade (antigos) ficam.
   */
  async function sweepExpired(keep, now) {
    const t = now || Date.now();
    if (!st || !sweepDue(t)) return 0;
    let n = 0;
    for (const col of ['fichas', 'arbitragem']) {
      const old = (await listOwnExp(col)).filter((x) => x.exp && x.exp < t && !(keep && keep.has(x.key)));
      await eachFew(old, (x) => api(`/${col}/${x.key}`, { method: 'DELETE' }, true));
      n += old.length;
    }
    try { localStorage.setItem(SWEEP_KEY, JSON.stringify({ uid: st.uid, at: t })); } catch (e) { /* sem espaço */ }
    return n;
  }

  /**
   * Apaga tudo da conta no servidor: backups, fichas online, links da arbitragem e, por último, o usuário.
   * Pode ser chamada de novo depois de uma falha: continua do que ainda existir.
   * onStep(texto) avisa a etapa.
   */
  async function deleteAccount(onStep) {
    const step = onStep || (() => {});
    try {
      step('Conferindo o que está guardado…');
      // Lê tudo antes: se o servidor recusar alguma consulta, para aqui, sem apagar nada.
      let fichas = await listFichas();
      let arbs = await listArb();
      let backups = await list();
      // Repete até não sobrar nada (listas longas, ou outro aparelho que gravou no meio).
      for (let i = 0; i < 20 && (fichas.length || arbs.length || backups.length); i++) {
        if (backups.length) { step('Apagando os backups dos torneios…'); await eachFew(backups, (t) => del(t.id)); }
        if (fichas.length) { step('Apagando as fichas online e a chave Pix…'); await eachFew(fichas, (k) => api(`/fichas/${k}`, { method: 'DELETE' }, true)); }
        if (arbs.length) { step('Apagando os links da arbitragem…'); await eachFew(arbs, (k) => api(`/arbitragem/${k}`, { method: 'DELETE' }, true)); }
        backups = await list();
        fichas = await listFichas();
        arbs = await listArb();
      }
      if (fichas.length || arbs.length || backups.length) throw err('server', 'Ainda há dados na conta. Feche o G-Torneio nos outros aparelhos e tente de novo.');
      step('Apagando o registro de uso…');
      await api(`/contas/${st.uid}`, { method: 'DELETE' }, true);
      step('Apagando o login…');
      await deleteUser();
    } catch (e) {
      if (e.kind !== 'gone') throw e; // gone = o usuário já não existe: terminou
    }
    stop();
    endDelete();
  }

  // `base` da sincronização: { id: u } e a hora da versão na conta (uts), para gravar só por cima
  // da versão que este aparelho conhece. Ficam junto da sessão.
  const base = () => (st ? st.base : dict());
  const utOf = (id) => (st && st.uts[id]) || '';
  function setBase(id, u, ut) {
    if (!st) return;
    if (u == null) { delete st.base[id]; delete st.uts[id]; } else { st.base[id] = u; st.uts[id] = ut || ''; }
    persist();
  }
  function touched() {
    if (!st) return;
    st.last = Date.now();
    persist();
  }

  const api$ = { planSync, verOf, start, stop, info, idToken, list, get, put, del, base, utOf, setBase, touched, recentLogin, deleting, beginDelete, endDelete, deleteAccount, MAX_DATA,
    cleanUsage, usageDue, putUsage, getContact, setContact, contact, sweepExpired };
  if (typeof module !== 'undefined' && module.exports) module.exports = api$;
  else root.GTConta = api$;
})(typeof window !== 'undefined' ? window : globalThis);
