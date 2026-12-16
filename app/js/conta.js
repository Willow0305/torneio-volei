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
 */
(function (root) {
  'use strict';

  const API_KEY = 'AIzaSyDqJ7Xn9DU4_vxYDepncDIXE9H5KT6w-mg';
  const DOCS = 'https://firestore.googleapis.com/v1/projects/g-torneio/databases/(default)/documents';
  const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
  const SKEY = 'volei-conta';
  const MAX_DATA = 900000; // o Firestore aceita até ~1 MB por documento
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const UID_RE = /^[A-Za-z0-9]{1,128}$/;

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
        if (!s.base || typeof s.base !== 'object' || Array.isArray(s.base)) s.base = {};
        if (!s.uts || typeof s.uts !== 'object' || Array.isArray(s.uts)) s.uts = {};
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
      base: same ? st.base : {}, // outra conta: começa do zero
      uts: same ? st.uts : {},
      last: same ? st.last : 0,
    };
    persist();
    return info();
  }

  function stop() {
    st = null;
    persist();
  }

  const info = () => (st ? { uid: st.uid, email: st.email, name: st.name, last: st.last || 0 } : null);

  /** Token de acesso (renova quando falta menos de 2 minutos). */
  async function idToken() {
    if (!st) throw err('auth', 'Entre na conta.');
    if (st.idt && st.exp - Date.now() > 120000) return st.idt;
    const uid = st.uid;
    const res = await http(`${TOKEN_URL}?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(st.rt)}`,
    });
    const d = await res.json().catch(() => null);
    if (!st || st.uid !== uid) throw err('auth', 'A conta mudou.');
    if (!res.ok || !d || !d.id_token) {
      if (res.status === 400 || res.status === 401 || res.status === 403) { stop(); throw err('auth', 'A sessão expirou. Entre de novo na conta.'); }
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

  // `base` da sincronização: { id: u } e a hora da versão na conta (uts), para gravar só por cima
  // da versão que este aparelho conhece. Ficam junto da sessão.
  const base = () => (st ? st.base : {});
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

  const api$ = { planSync, verOf, start, stop, info, idToken, list, get, put, del, base, utOf, setBase, touched, MAX_DATA };
  if (typeof module !== 'undefined' && module.exports) module.exports = api$;
  else root.GTConta = api$;
})(typeof window !== 'undefined' ? window : globalThis);
