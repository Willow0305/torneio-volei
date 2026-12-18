/* Interface do app de torneios de vôlei. Depende de window.VB (engine.js). */
(function () {
  'use strict';

  const KEY = 'volei-torneios-v1';
  const DRAFT_KEY = 'volei-inscricao-rascunho';
  const view = document.getElementById('view');
  const tabsEl = document.getElementById('tabs');
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modalBody');

  const HOME_TITLE = document.title; // o título do index.html é o que o Google mostra
  let cloudReady = false; // a conta só começa depois de o app montar (ver cloudSoon)
  let synced = new Map(); // ver save()
  let lastRaw = null;
  let db = load();
  if (db.tournaments.length) save(); // grava já a versão conferida e limpa dos dados
  else markSynced(localStorage.getItem(KEY));
  let T = null; // torneio aberto (na aba Ajustes, aponta para o rascunho)
  let aj = null; // rascunho dos ajustes: { tid, draft, dirty }
  const ui = { gameFilter: 'all', pendingOnly: false, justDrawn: false, roadmapOpen: false, reorder: false, koRound: null };

  // ---------- armazenamento ----------
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && Array.isArray(d.tournaments)) {
        // um torneio corrompido não derruba os outros
        d.tournaments = d.tournaments.filter((t) => { try { VB.migrate(t); return true; } catch (e) { return false; } });
        return d;
      }
    } catch (e) {
      // dados corrompidos: começa vazio, mas guarda uma cópia do que havia (para recuperar à mão)
      try {
        const raw = localStorage.getItem(KEY);
        if (raw && !localStorage.getItem(KEY + '-corrompido')) localStorage.setItem(KEY + '-corrompido', raw);
      } catch (e2) { /* sem espaço */ }
    }
    return { tournaments: [] };
  }

  // Duas abas/janelas abertas ao mesmo tempo: cada torneio guarda a versão de quem o mudou por
  // último, sem uma aba apagar o que a outra gravou. `synced` = como cada torneio estava na última
  // leitura/gravação desta aba.
  function markSynced(raw) {
    lastRaw = raw;
    synced = new Map(db.tournaments.map((t) => [t.id, JSON.stringify(t)]));
  }

  function mergeOtherTab() {
    const fresh = load().tournaments;
    const freshIds = new Set(fresh.map((t) => t.id));
    const mine = new Map(db.tournaments.map((t) => [t.id, t]));
    const changedHere = (t) => JSON.stringify(t) !== synced.get(t.id);
    const out = [];
    fresh.forEach((f) => {
      const m = mine.get(f.id);
      if (m) out.push(changedHere(m) ? m : f);
      else if (!synced.has(f.id)) out.push(f); // criado na outra aba
      // senão: excluído nesta aba
    });
    db.tournaments.forEach((m) => {
      if (freshIds.has(m.id)) return;
      if (!synced.has(m.id) || changedHere(m)) out.push(m); // criado aqui (ou mudado aqui e excluído lá)
    });
    db.tournaments = out;
  }

  function save() {
    try {
      const now = localStorage.getItem(KEY);
      if (lastRaw !== null && now !== null && now !== lastRaw) mergeOtherTab();
      const raw = JSON.stringify(db);
      localStorage.setItem(KEY, raw);
      markSynced(raw);
      saveAlert('');
      if (cloudReady) { cloudSoon(); arbSoon(); }
    } catch (e) {
      const full = e && (e.name === 'QuotaExceededError' || e.code === 22);
      saveAlert(full ? 'O armazenamento do navegador está cheio. Exclua torneios antigos (faça backup antes) ou remova escudos.' : String(e && e.message));
    }
  }

  /** Aviso fixo quando a última gravação falhou (um toast de sucesso logo depois o esconderia). */
  function saveAlert(msg) {
    let el = document.getElementById('saveAlert');
    if (!msg) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'saveAlert';
      el.className = 'notice warn save-alert';
      el.setAttribute('role', 'alert');
      document.body.prepend(el);
    }
    el.textContent = '⚠ As últimas mudanças NÃO foram salvas neste aparelho. ' + msg;
  }

  // Outra aba gravou: se esta não está no meio de uma edição, atualiza a tela na hora.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || e.storageArea !== localStorage || e.newValue === lastRaw) return;
    if (modal.open || (aj && aj.dirty)) return; // termina a edição; o save() junta as versões
    mergeOtherTab();
    markSynced(localStorage.getItem(KEY));
    aj = null;
    render();
  });

  function commit() {
    if (aj && T === aj.draft) {
      // Ajustes: muda só o rascunho; grava quando o usuário tocar em Salvar.
      aj.dirty = true;
      const y = window.scrollY;
      view.innerHTML = renderAjustes(); // não redesenha as abas (o toque nelas não se perde)
      window.scrollTo(0, y);
      updateSaveBar();
      return;
    }
    if (T) T.updatedAt = Date.now();
    save();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    refreshPanel(); // janela da inscrição online ou da arbitragem aberta: mostra o estado novo
  }

  // ---------- utilitários ----------
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // ---------- versão, aparelho e sugestões ----------
  /** Versão do app. A cada versão nova, trocar aqui e no package.json (um teste confere os dois). */
  const APP_VERSION = '0.8.1';
  /** 'windows' (app do Windows), 'celular' (celular ou tablet) ou 'computador' (navegador no computador). */
  function platform() {
    if (window.gtDesktop && typeof window.gtDesktop.login === 'function') return 'windows';
    const ua = navigator.userAgent || '';
    const uad = navigator.userAgentData;
    const mobile = uad && typeof uad.mobile === 'boolean' && uad.mobile ? true : /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    return mobile ? 'celular' : 'computador';
  }
  const PLAT_LABEL = { celular: 'Celular ou tablet', computador: 'Computador (navegador)', windows: 'App do Windows (.exe)' };

  /**
   * Formulário do Google para sugestões e problemas. Em FEEDBACK.form vai o endereço do formulário
   * (o que termina em /viewform); em ver e dev, os códigos entry.NNN das perguntas "Versão do app" e
   * "Aparelho", que o app preenche sozinho. Vazio = o botão não aparece.
   */
  const FEEDBACK = {
    form: 'https://docs.google.com/forms/d/e/1FAIpQLScshwn57sml1M6pScwlHrCmX8uUQfeHDxD4gLVFIHFRLPAyvg/viewform',
    // "Descreva a sugestão ou problema": sem perguntas próprias para versão e aparelho, eles vão no começo dela
    msg: 'entry.1920526747',
    ver: '',
    dev: '',
  };
  function feedbackUrl() {
    if (!/^https:\/\/docs\.google\.com\/forms\/d\/e\/[A-Za-z0-9_-]+\/viewform$/.test(FEEDBACK.form)) return '';
    const q = [['usp', 'pp_url']];
    if (FEEDBACK.ver) q.push([FEEDBACK.ver, APP_VERSION]);
    if (FEEDBACK.dev) q.push([FEEDBACK.dev, PLAT_LABEL[platform()]]);
    if (FEEDBACK.msg && !(FEEDBACK.ver && FEEDBACK.dev)) q.push([FEEDBACK.msg, `(G-Torneio ${APP_VERSION} · ${PLAT_LABEL[platform()]})\n\n`]);
    return `${FEEDBACK.form}?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function fmtRatio(v) {
    if (v === Infinity) return 'MAX';
    return v.toFixed(3).replace('.', ',');
  }

  function todayIso() {
    return localDay(Date.now());
  }

  /** Dia (AAAA-MM-DD) no fuso deste aparelho. Horas em ISO vêm em UTC: às 22h no Brasil já é o dia seguinte. */
  function localDay(when) {
    const d = new Date(when);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function fmtDate(d) {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    const [y, m, dd] = d.split('-');
    return `${dd}/${m}/${y}`;
  }

  function teamName(id) {
    if (!id) return '';
    const tm = T.teams.find((x) => x.id === id);
    return tm ? tm.name : '?';
  }

  function teamById(id) {
    return id ? T.teams.find((x) => x.id === id) : null;
  }

  /** Escudos aparecem só quando algum time do torneio tem imagem (os demais mostram as iniciais). */
  function useLogos(t) {
    return (t || T).teams.some((tm) => tm.logo);
  }

  function logoHtml(tm, cls) {
    if (!tm) return '';
    return tm.logo ? `<img class="logo ${cls || ''}" src="${tm.logo}" alt="">`
      : `<span class="logo ini ${cls || ''}" aria-hidden="true">${esc(VB.initials(tm.name))}</span>`;
  }

  /** Nome do time (HTML) com o escudo, quando o torneio usa escudos. */
  function tn(id, after) {
    const tm = teamById(id);
    if (!tm) return esc(teamName(id));
    if (!useLogos()) return esc(tm.name);
    return `<span class="tn ${after ? 'tn-r' : ''}">${after ? `<span>${esc(tm.name)}</span>${logoHtml(tm)}` : `${logoHtml(tm)}<span>${esc(tm.name)}</span>`}</span>`;
  }

  function slug(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'torneio';
  }

  function openModal(html, mount) {
    modalBody.innerHTML = html;
    if (!modal.open) modal.showModal();
    if (mount) mount();
  }

  function closeModal() {
    if (modal.open) modal.close();
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg || 'Copiado!');
    } catch (e) {
      openModal(`<h2>Copie o texto</h2><textarea readonly class="code-box" style="min-height:220px">${esc(text)}</textarea>
        <div class="modal-actions"><button class="btn" data-act="closeModal">Fechar</button></div>`, () => $('#modalBody textarea').select());
    }
  }

  async function shareText(text, title) {
    if (navigator.share) {
      try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    copyText(text);
  }

  // ---------- inscrição online (Firebase Firestore, via REST) ----------
  const FB = {
    apiKey: 'AIzaSyDqJ7Xn9DU4_vxYDepncDIXE9H5KT6w-mg',
    base: 'https://firestore.googleapis.com/v1/projects/g-torneio/databases/(default)/documents/fichas',
  };

  /** Erro do envio online: kind = 'offline' | 'closed' | 'server'. */
  function fbError(kind, msg, status) {
    const e = new Error(msg);
    e.kind = kind;
    e.status = status || 0;
    return e;
  }

  /** Token da conta do organizador, se ele entrou (documentos online com dono). */
  async function fbAuth() {
    const Cx = window.GTConta;
    if (!Cx || !Cx.info()) return null;
    try { return { tok: await Cx.idToken(), uid: Cx.info().uid }; } catch (e) { return null; }
  }

  async function fbFetch(url, opts, tok) {
    let res;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl && setTimeout(() => ctrl.abort(), 20000); // internet fraca: não fica girando para sempre
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (tok) headers.Authorization = `Bearer ${tok}`;
      res = await fetch(url, Object.assign({ headers, signal: ctrl ? ctrl.signal : undefined }, opts));
    } catch (e) {
      throw fbError('offline', ctrl && ctrl.signal.aborted ? 'A internet está muito lenta agora.' : 'Sem conexão com a internet.');
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.status === 429) throw fbError('server', 'O serviço de inscrição online atingiu o limite de uso de hoje. Tente de novo amanhã.');
    if (res.ok) return res.status === 204 ? null : res.json().catch(() => null);
    if (res.status === 409) throw fbError('exists', 'Já existe.');
    if (res.status === 404 || res.status === 403 || res.status === 400) throw fbError('closed', 'Inscrição online indisponível para este time.', res.status);
    throw fbError('server', `O servidor não respondeu (erro ${res.status}). Tente de novo em instantes.`);
  }

  const fbStr = (v) => ({ stringValue: String(v) });
  function fbFields(sub, rev, at, inv, own) {
    const f = { v: { integerValue: '1' }, sub: sub ? fbStr(sub) : { nullValue: null }, rev: fbStr(rev || ''), at: fbStr(at || '') };
    if (inv) f.inv = fbStr(inv);
    if (own) f.own = fbStr(own);
    return { fields: f };
  }

  /** Anota no time (no salvo e no rascunho dos ajustes) dados do documento online: dono, validade. */
  function noteOnline(key, fields) {
    let hit = false;
    const apply = (tm, count) => {
      if (!tm.online || tm.online.key !== key) return;
      Object.keys(fields).forEach((k) => { if (tm.online[k] !== fields[k]) { tm.online[k] = fields[k]; if (count) hit = true; } });
    };
    db.tournaments.forEach((t) => t.teams.forEach((tm) => apply(tm, true)));
    if (aj && aj.draft) aj.draft.teams.forEach((tm) => apply(tm, false));
    if (hit) save();
  }

  const LOGIN_ONLINE = 'Para usar a inscrição online, entre na sua conta do Google (botão 👤 no topo).';

  /** Carimbo da conta (16 caracteres do SHA-256 do uid): o começo das chaves que ela cria. */
  const stamps = new Map();
  async function myStamp() {
    const me = window.GTConta && window.GTConta.info();
    if (!me) return null;
    if (!stamps.has(me.uid)) stamps.set(me.uid, await VB.ownerStamp(me.uid));
    return stamps.get(me.uid);
  }

  // ---------- validade dos documentos no servidor (TTL) ----------
  // Cada link guarda uma validade (exp): 30 dias depois da data do torneio, ou de hoje se já passou.
  // Enquanto o organizador usa o torneio, a validade é renovada (no máximo uma vez por semana). Quando ele
  // para, o Firestore apaga o documento sozinho (política de TTL no campo exp).
  const EXP_DAYS = 30;
  function addDays(day, n) {
    const d = new Date(day + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const expDay = (t) => addDays([todayIso(), (t && t.date) || ''].sort().pop(), EXP_DAYS);
  /** A validade gravada ainda serve? (no máximo 7 dias atrás da que valeria hoje) */
  const expFresh = (stored, t) => !!stored && stored >= addDays(expDay(t), -7);
  const fbTs = (day) => ({ timestampValue: `${day}T23:59:59Z` });

  /**
   * Cria o documento do time com os dados que abrem a ficha (inv = código FICHA1), em nome da conta.
   * Se já existir, atualiza esses dados (nome, categoria, limites, Pix...) e a validade, e o reabre.
   */
  // Gravações em andamento por chave: apagar espera por elas. Sem isso, uma criação lenta que chega ao
  // servidor depois do apagar ressuscitaria um link desativado (novo link / inscrições encerradas).
  const fbBusy = new Map();
  function fbCreate(key, inv, exp) {
    const job = fbCreateNow(key, inv, exp);
    fbBusy.set(key, job);
    const done = () => { if (fbBusy.get(key) === job) fbBusy.delete(key); };
    job.then(done, done);
    return job;
  }

  async function fbCreateNow(key, inv, exp) {
    // Desde a 0.8 só cria com conta: o documento nasce com dono, e só essa conta muda a ficha (e o Pix).
    const auth = await fbAuth();
    if (!auth) throw fbError('auth', LOGIN_ONLINE);
    const body = fbFields(null, '', '', inv, auth.uid);
    if (exp) body.fields.exp = fbTs(exp);
    try {
      await fbFetch(`${FB.base}?documentId=${key}&key=${FB.apiKey}`, { method: 'POST', body: JSON.stringify(body) }, auth.tok);
      noteOnline(key, exp ? { own: auth.uid, exp } : { own: auth.uid });
    } catch (e) {
      if (e.kind !== 'exists') throw e;
      // Já existe: atualiza os dados e a validade; closed fica de fora do corpo, então sai (reabre).
      const fields = { inv: fbStr(inv) };
      if (exp) fields.exp = fbTs(exp);
      const mask = Object.keys(fields).concat('closed').map((f) => `&updateMask.fieldPaths=${f}`).join('');
      await fbFetch(`${FB.base}/${key}?key=${FB.apiKey}&currentDocument.exists=true${mask}`, { method: 'PATCH', body: JSON.stringify({ fields }) }, auth.tok);
      if (exp) noteOnline(key, { exp });
    }
  }

  /**
   * Garante o documento online do time, criando a chave se faltar. Chave antiga (sem o carimbo desta
   * conta) cujo documento não existe mais: o servidor não deixa recriar nela, então o time ganha uma
   * chave nova. Devolve true se a chave mudou (o link enviado antes deixa de valer).
   */
  async function openTeamDoc(t, tm) {
    const stamp = await myStamp();
    if (!stamp) throw fbError('auth', LOGIN_ONLINE);
    const fresh = () => { tm.online = { key: VB.newKey(stamp), rev: (tm.online && tm.online.rev) || '', acceptedAt: (tm.online && tm.online.acceptedAt) || '' }; };
    if (!tm.online || !tm.online.key) { fresh(); await fbCreate(tm.online.key, teamInv(t, tm), expDay(t)); return true; }
    try {
      await fbCreate(tm.online.key, teamInv(t, tm), expDay(t));
      return false;
    } catch (e) {
      if (e.kind !== 'closed' || tm.online.key.startsWith(stamp)) throw e;
      // Chave antiga: documento sem dono (ninguém muda os dados dele) ou de outra conta. O time ganha uma
      // chave desta conta, e o documento antigo sem dono sai do servidor, para o link velho não receber
      // mais fichas (o de outra conta só a dona apaga: a recusa é ignorada).
      const old = tm.online.key;
      fresh();
      await fbCreate(tm.online.key, teamInv(t, tm), expDay(t));
      fbDelete(old).catch(() => {});
      return true;
    }
  }

  /**
   * Encerra o link do time. Documento desta conta: fica no servidor marcado como encerrado e sem os
   * dados (a chave não fica livre e o técnico não envia mais). Documento antigo sem dono: é apagado.
   */
  async function fbEnd(tm) {
    const key = tm.online.key;
    const me = window.GTConta && window.GTConta.info();
    if (!(me && tm.online.own === me.uid)) return fbDelete(key);
    const busy = fbBusy.get(key);
    if (busy) await busy.catch(() => {});
    const auth = await fbAuth();
    if (!auth) throw fbError('auth', LOGIN_ONLINE);
    const mask = ['sub', 'rev', 'at', 'inv', 'closed'].map((f) => `&updateMask.fieldPaths=${f}`).join('');
    const body = fbFields(null, '', '');
    body.fields.closed = { booleanValue: true };
    try {
      await fbFetch(`${FB.base}/${key}?key=${FB.apiKey}&currentDocument.exists=true${mask}`, { method: 'PATCH', body: JSON.stringify(body) }, auth.tok);
    } catch (e) {
      if (!(e.kind === 'closed' && e.status === 404)) throw e; // 404: já não existe
    }
  }

  /** Renova a validade dos links desta conta que estão perto de vencer (torneio em uso). */
  async function expFlush(me) {
    for (const t of db.tournaments.filter((x) => VB.onlineOpen(x))) {
      for (const tm of t.teams.filter((x) => x.online && x.online.key && x.online.own === me.uid && !expFresh(x.online.exp, t))) {
        const auth = await fbAuth();
        if (!auth) return;
        const exp = expDay(t);
        try {
          await fbFetch(`${FB.base}/${tm.online.key}?key=${FB.apiKey}&currentDocument.exists=true&updateMask.fieldPaths=exp`, { method: 'PATCH', body: JSON.stringify({ fields: { exp: fbTs(exp) } }) }, auth.tok);
          noteOnline(tm.online.key, { exp });
        } catch (e) { if (e.kind === 'offline') return; } // tenta de novo na próxima gravação
      }
    }
  }

  /** Lê o documento do time: { sub, rev, at } ou null (não existe). */
  async function fbGet(key) {
    try {
      const d = await fbFetch(`${FB.base}/${key}?key=${FB.apiKey}`);
      const f = (d && d.fields) || {};
      return { sub: f.sub && f.sub.stringValue || '', rev: f.rev && f.rev.stringValue || '', at: f.at && f.at.stringValue || '', inv: f.inv && f.inv.stringValue || '', own: f.own && f.own.stringValue || '', ut: typeof d.updateTime === 'string' ? d.updateTime : '' };
    } catch (e) {
      if (e.kind === 'closed') return null;
      throw e;
    }
  }

  /** Grava (técnico: envia a ficha) ou limpa (anfitrião: sub vazio) o documento existente. */
  function fbPut(key, sub, rev, at) {
    const mask = ['v', 'sub', 'rev', 'at'].map((f) => `&updateMask.fieldPaths=${f}`).join('');
    return fbFetch(`${FB.base}/${key}?key=${FB.apiKey}&currentDocument.exists=true${mask}`, { method: 'PATCH', body: JSON.stringify(fbFields(sub, rev, at)) });
  }

  /**
   * Anfitrião tira do servidor a ficha que já tratou — só se ela ainda for a mesma que ele leu
   * (ut = hora da última alteração). Se o técnico reenviou nesse meio-tempo, a ficha nova fica.
   */
  function fbClear(key, ut) {
    const mask = ['v', 'sub', 'rev', 'at'].map((f) => `&updateMask.fieldPaths=${f}`).join('');
    const cond = ut ? `currentDocument.updateTime=${encodeURIComponent(ut)}` : 'currentDocument.exists=true';
    return fbAuth().then((auth) => fbFetch(`${FB.base}/${key}?key=${FB.apiKey}&${cond}${mask}`, { method: 'PATCH', body: JSON.stringify(fbFields(null, '', '')) }, auth && auth.tok)).catch(() => {});
  }

  async function fbDelete(key) {
    const busy = fbBusy.get(key);
    if (busy) await busy.catch(() => {});
    const auth = await fbAuth();
    try {
      await fbFetch(`${FB.base}/${key}?key=${FB.apiKey}`, { method: 'DELETE' }, auth && auth.tok);
    } catch (e) {
      // 403: o documento tem dono (link com Pix) e só a conta dona pode encerrar.
      if (e.kind === 'closed' && e.status === 403) throw fbError('server', 'Este link foi criado com uma conta do Google: entre nela para encerrá-lo.');
      if (e.kind !== 'closed') throw e;
    }
  }

  // ---------- link para a arbitragem (só leitura, no Firestore) ----------
  // O documento arbitragem/{chave} é da conta que o criou: só ela atualiza e apaga. Ele se atualiza
  // sozinho depois de cada gravação do torneio (save), quando o conteúdo muda.
  const ARB_BASE = FB.base.replace(/\/fichas$/, '/arbitragem');
  const arb = { sent: new Map(), busy: new Map(), timer: null, error: '' };

  /** Grava o conteúdo atual do link (cria o documento se não existir). */
  function arbPut(t) {
    const key = t.arb && t.arb.key;
    if (!key) return Promise.resolve(false);
    const prev = arb.busy.get(key) || Promise.resolve();
    const job = prev.catch(() => {}).then(async () => {
      const auth = await fbAuth();
      if (!auth || !t.arb || t.arb.key !== key || t.arb.own !== auth.uid || t.arb.closePending) return false;
      const data = VB.encodeReferee(VB.makeReferee(t));
      const exp = expFresh(t.arb.exp, t) ? t.arb.exp : expDay(t); // validade (renovada no máximo 1x por semana)
      if (arb.sent.get(key) === data + '|' + exp) return true;
      const body = { fields: { v: { integerValue: '1' }, data: fbStr(data), own: fbStr(auth.uid), upd: { integerValue: String(Date.now()) }, exp: fbTs(exp) } };
      await fbFetch(`${ARB_BASE}/${key}?key=${FB.apiKey}`, { method: 'PATCH', body: JSON.stringify(body) }, auth.tok);
      arb.sent.set(key, data + '|' + exp);
      if (t.arb && t.arb.exp !== exp) {
        db.tournaments.concat(aj && aj.tid === t.id ? [aj.draft] : []).forEach((x) => { if (x.id === t.id && x.arb && x.arb.key === key) x.arb.exp = exp; });
        save();
      }
      return true;
    });
    arb.busy.set(key, job);
    const done = () => { if (arb.busy.get(key) === job) arb.busy.delete(key); };
    job.then(done, done);
    return job;
  }

  async function arbDelete(key) {
    const busy = arb.busy.get(key);
    if (busy) await busy.catch(() => {});
    const auth = await fbAuth();
    try {
      await fbFetch(`${ARB_BASE}/${key}?key=${FB.apiKey}`, { method: 'DELETE' }, auth && auth.tok);
    } catch (e) {
      if (e.kind === 'closed' && e.status === 403) throw fbError('server', 'Este link foi criado com outra conta: entre nela para encerrá-lo.');
      if (e.kind !== 'closed') throw e;
    }
    arb.sent.delete(key);
  }

  /** Encerra o link da arbitragem do torneio (no servidor e no aparelho). Sem internet, lança o erro: tenta de novo na próxima gravação. */
  async function arbEnd(t, msg) {
    if (!t.arb) return;
    await arbDelete(t.arb.key);
    db.tournaments.concat(aj && aj.tid === t.id ? [aj.draft] : []).forEach((x) => { if (x.id === t.id) delete x.arb; });
    save();
    if (T && T.id === t.id && !aj) render();
    refreshPanel();
    if (msg) toast(msg);
  }

  /** Atualiza, logo depois de gravar, os links desta conta que mudaram. */
  function arbSoon() {
    clearTimeout(arb.timer);
    arb.timer = setTimeout(arbFlush, 1500);
  }

  async function arbFlush() {
    const me = window.GTConta && window.GTConta.info();
    if (!me) return;
    let err = '';
    for (const t of db.tournaments.filter((x) => x.arb && x.arb.own === me.uid)) {
      try {
        // Torneio terminou: o link da arbitragem sai do ar sozinho.
        if (tournamentEnded(t)) await arbEnd(t, 'Torneio encerrado: o link da arbitragem saiu do ar.');
        // Dados dos atletas apagados quando o link era de outra conta: sai do ar agora que ela entrou.
        else if (t.arb.closePending) await arbEnd(t, 'O link da arbitragem saiu do ar (os dados dos atletas tinham sido apagados).');
        else await arbPut(t);
      } catch (e) { err = e.kind === 'offline' ? 'offline' : e.message; }
    }
    await expFlush(me);
    if (err === arb.error) return;
    arb.error = err;
    const st = $('#arbStatus');
    if (st && T) st.innerHTML = arbStatusText(T);
  }

  function arbStatusText(t) {
    const me = window.GTConta && window.GTConta.info();
    if (!t.arb || !me || me.uid !== t.arb.own) return '';
    if (arb.error === 'offline') return '⚠ Sem internet: o link atualiza quando a conexão voltar.';
    if (arb.error) return `⚠ ${esc(arb.error)}`;
    return 'Atualiza sozinho quando você muda os times.';
  }

  function fmtWhen(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  // ---------- ficha em PDF ----------
  function shortIssue(issue) {
    if (!issue) return '';
    if (/acima/.test(issue)) return 'Acima da idade';
    if (/sem data/.test(issue)) return 'Sem data de nasc.';
    return 'Data inválida';
  }

  function pdfFileName(team) {
    return `ficha-inscricao-${slug(team)}.pdf`;
  }

  /** Monta o PDF da ficha. info: { tournament, date, place, category, minYear, team, staff, players, source }. */
  function registrationPdfFile(info) {
    const bytes = VBPDF.registrationPdf({
      ...info,
      players: (info.players || []).map((p) => ({ ...p, issue: shortIssue(VB.eligibilityByYear(info.minYear, p.birthDate)) })),
      generatedAt: Date.now(),
    });
    return new File([bytes], pdfFileName(info.team), { type: 'application/pdf' });
  }

  function downloadFile(file) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function canShareFile(file) {
    try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { return false; }
  }

  /** Envia o PDF pelo celular (WhatsApp, e-mail...) quando o aparelho permite; senão, baixa o arquivo. */
  async function sharePdf(file, title) {
    if (canShareFile(file)) {
      try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    downloadFile(file);
  }

  function tournamentPdfInfo(tm, source) {
    return {
      tournament: T.name,
      date: T.date,
      place: T.place,
      category: VB.categoryText(T),
      minYear: VB.minBirthYear(T),
      fields: VB.fieldsOf(T),
      event: T.kind === 'fichas',
      team: tm.name,
      staff: tm.staff || [],
      players: tm.players || [],
      consentAt: tm.consent ? tm.consent.at : '',
      source,
      logo: tm.logo ? logoJpeg(tm.logo) : null,
    };
  }

  /** Escudo em JPEG (fundo branco) para o PDF: { data (bytes como texto), w, h }. Preparado com antecedência. */
  const logoJpegCache = new Map();
  function warmLogos(t) {
    t.teams.forEach((tm) => {
      if (!tm.logo || logoJpegCache.has(tm.logo)) return;
      const src = tm.logo;
      logoJpegCache.set(src, null);
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0);
          logoJpegCache.set(src, { data: atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]), w: c.width, h: c.height });
        } catch (e) { /* sem escudo no PDF */ }
      };
      img.src = src;
    });
  }

  function logoJpeg(dataUrl) {
    return logoJpegCache.get(dataUrl) || null;
  }

  function teamPdf(tm, source) {
    return registrationPdfFile(tournamentPdfInfo(tm, source));
  }

  // ---------- rotas ----------
  const actions = {}; // toques (data-act)
  const changes = {}; // campos (data-change)

  function parseHash() {
    return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  }

  function go(h) {
    if (location.hash === h) render();
    else location.hash = h;
  }

  function tabList(t) {
    if (t.kind === 'fichas') return [['times', 'Fichas']];
    const ko = t.format.type === 'knockout';
    const list = [['times', 'Times'], ['chaves', ko ? 'Sorteio' : 'Chaves'], ['jogos', 'Jogos']];
    if (!ko) list.push(['classificacao', 'Classificação']);
    if (ko || t.format.knockout || t.bracket) list.push(['matamata', 'Mata-mata']);
    return list;
  }

  const ICON_HOME = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h5v-6h4v6h5V9"/></svg>';
  const ICON_GEAR = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

  const TAB_RENDER = {
    times: renderTimes,
    chaves: renderChaves,
    jogos: renderJogos,
    classificacao: renderClassificacao,
    matamata: renderMataMata,
    ajustes: renderAjustes,
  };

  /** Textos fixos do index.html: só aparecem nas próprias páginas, Sobre e Privacidade (links no rodapé). */
  function showStaticPage(route) {
    const own = route === 'sobre' || route === 'privacidade';
    $$('.static-page').forEach((el) => el.classList.toggle('hidden', el.dataset.page !== route));
    document.documentElement.classList.remove('abrindo'); // ver boot.js
    $$('.static-back').forEach((el) => el.classList.toggle('hidden', !own));
    view.classList.toggle('hidden', own);
    return own;
  }
  actions.back = () => { if (history.length > 1) history.back(); else go('#/'); };

  function render() {
    if (cloudReady) cloudState(cloud.state, cloud.msg);
    const p = parseHash();
    const fixed = showStaticPage(p[0]);
    const title = $('#topTitle');
    if (p[0] === 't' && p[1]) {
      if (p[2] !== 'jogos') ui.reorder = false; // a edição da sequência termina ao sair da aba
      if (!T || T.id !== p[1]) ui.koRound = null; // outro torneio: volta à fase em andamento
      T = db.tournaments.find((x) => x.id === p[1]);
      if (!T) { go('#/'); return; }
      const tabs = tabList(T);
      let tab = p[2];
      if (tab !== 'ajustes' && !tabs.some(([k]) => k === tab)) tab = 'times';
      if (tab === 'ajustes') {
        if (!aj || aj.tid !== T.id) aj = { tid: T.id, draft: JSON.parse(JSON.stringify(T)), dirty: false };
        T = aj.draft;
      } else aj = null;
      tabsEl.innerHTML = `
        <a href="#/" class="tab-icon" title="Início (meus torneios)" aria-label="Início (meus torneios)">${ICON_HOME}</a>
        <a href="#/t/${T.id}/ajustes" class="tab-icon ${tab === 'ajustes' ? 'active' : ''}" title="Ajustes do torneio" aria-label="Ajustes do torneio">${ICON_GEAR}</a>
        <span class="tab-sep" aria-hidden="true"></span>
        ${tabs.map(([k, l]) => `<a href="#/t/${T.id}/${k}" class="${k === tab ? 'active' : ''}">${l}</a>`).join('')}`;
      tabsEl.classList.remove('hidden');
      title.textContent = T.name;
      document.title = T.name + ' · G-Torneio';
      view.innerHTML = (tab === 'ajustes' ? '' : (privacyNudge(T) || supportNudge(T)) + roadmapHtml(T)) + TAB_RENDER[tab]();
      updateSaveBar();
      if (tab === 'times' && VB.onlineOpen(T) && Date.now() - (inbox.tid === T.id ? inbox.at : 0) > 5000) refreshInbox();
    } else if (p[0] === 'f' && p[1]) {
      T = null;
      aj = null;
      updateSaveBar();
      tabsEl.classList.add('hidden');
      title.textContent = 'Ficha de inscrição';
      document.title = 'Ficha de inscrição · G-Torneio';
      openShortLink(p[1]);
    } else if (p[0] === 'a' && p[1]) {
      T = null;
      aj = null;
      updateSaveBar();
      tabsEl.classList.add('hidden');
      title.textContent = 'Times e jogadores';
      document.title = 'Times e jogadores · G-Torneio';
      openRefereeLink(p[1]);
    } else if (p[0] && p[0].split('?')[0] === 'entrar-pc') {
      T = null;
      aj = null;
      updateSaveBar();
      tabsEl.classList.add('hidden');
      title.textContent = 'Entrar';
      document.title = 'Entrar · G-Torneio';
      view.innerHTML = renderDesktopLogin();
    } else if (p[0] === 'inscricao') {
      T = null;
      aj = null;
      updateSaveBar();
      tabsEl.classList.add('hidden');
      title.textContent = 'Ficha de inscrição';
      document.title = 'Ficha de inscrição · G-Torneio';
      view.innerHTML = renderRegistration(p[1]);
      mountRegistration();
    } else {
      T = null;
      aj = null;
      updateSaveBar();
      tabsEl.classList.add('hidden');
      title.textContent = 'G-Torneio';
      document.title = fixed ? `${p[0] === 'sobre' ? 'Sobre' : 'Privacidade'} · G-Torneio` : HOME_TITLE;
      view.innerHTML = fixed ? '' : renderHome();
    }
  }

  let currentHash = location.hash;
  window.addEventListener('hashchange', () => {
    if (aj && aj.dirty && !location.hash.startsWith(`#/t/${aj.tid}/ajustes`)) {
      const target = location.hash || '#/';
      history.replaceState(null, '', currentHash || '#/');
      askUnsaved(target);
      return;
    }
    currentHash = location.hash;
    closeModal();
    ui.gameFilter = 'all';
    render();
    window.scrollTo(0, 0);
  });

  // ---------- eventos ----------

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || !actions[el.dataset.act]) return;
    ev.preventDefault();
    try {
      actions[el.dataset.act](el, ev);
    } catch (e) {
      toast(e.message);
    }
  });

  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-change]');
    if (!el || !changes[el.dataset.change]) return;
    try {
      changes[el.dataset.change](el, ev);
    } catch (e) {
      toast(e.message);
    }
  });

  actions.closeModal = closeModal;

  // ---------- salvar ajustes ----------
  const saveBar = document.createElement('div');
  saveBar.id = 'saveBar';
  saveBar.className = 'save-bar hidden';
  saveBar.setAttribute('role', 'region');
  saveBar.setAttribute('aria-label', 'Salvar ajustes');
  saveBar.innerHTML = `
    <span class="save-status" id="saveStatus" aria-live="polite"></span>
    <button type="button" class="btn ghost" data-act="discardSettings" id="discardBtn">Descartar</button>
    <button type="button" class="btn" data-act="saveSettings" id="saveBtn">Salvar ajustes</button>`;
  document.body.appendChild(saveBar);

  function updateSaveBar() {
    const on = !!aj;
    saveBar.classList.toggle('hidden', !on);
    document.body.classList.toggle('has-savebar', on);
    if (!on) return;
    saveBar.classList.toggle('dirty', aj.dirty);
    $('#saveStatus').textContent = aj.dirty ? '● Alterações não salvas' : '✓ Tudo salvo';
    $('#saveBtn').disabled = !aj.dirty;
    $('#discardBtn').classList.toggle('hidden', !aj.dirty);
  }

  /** O campo em edição só confirma o valor ao perder o foco: força isso antes de salvar. */
  function flushField() {
    const el = document.activeElement;
    if (el && view.contains(el) && el.blur) el.blur();
  }

  function savedT() {
    return aj ? db.tournaments.find((x) => x.id === aj.tid) : T;
  }

  actions.saveSettings = () => {
    if (!aj) return;
    flushField();
    const i = db.tournaments.findIndex((x) => x.id === aj.tid);
    if (i < 0) return;
    aj.draft.updatedAt = Date.now();
    db.tournaments[i] = aj.draft;
    save();
    refreshOnlineInvs(db.tournaments[i]);
    aj = { tid: aj.tid, draft: JSON.parse(JSON.stringify(aj.draft)), dirty: false };
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    toast('Ajustes salvos.');
  };

  actions.discardSettings = () => {
    if (!aj || !confirm('Descartar as alterações feitas nos ajustes?')) return;
    aj = null;
    render();
    toast('Alterações descartadas.');
  };

  function askUnsaved(target) {
    openModal(`
      <h2>Ajustes não salvos</h2>
      <p>Você alterou os ajustes do torneio e ainda não salvou. O que deseja fazer?</p>
      <div class="modal-actions">
        <button class="btn ghost" data-act="closeModal">Continuar editando</button>
        <button class="btn secondary" data-act="leaveDiscard">Sair sem salvar</button>
        <button class="btn" data-act="leaveSave">Salvar e sair</button>
      </div>`, () => {
      actions.leaveDiscard = () => { aj = null; closeModal(); location.hash = target; };
      actions.leaveSave = () => { actions.saveSettings(); aj = null; closeModal(); location.hash = target; };
    });
  }

  // Digitar já conta como alteração (o valor é aplicado ao sair do campo).
  view.addEventListener('input', (ev) => {
    if (aj && !aj.dirty && ev.target.closest('[data-change]')) {
      aj.dirty = true;
      updateSaveBar();
    }
  });

  // Fechar/recarregar a página com alterações pendentes. No app do Windows (Electron) isso
  // impediria fechar a janela sem aviso, então lá não é usado.
  if (!/Electron/.test(navigator.userAgent)) {
    window.addEventListener('beforeunload', (e) => {
      if (aj && aj.dirty) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /** Alteração genérica de campo: data-obj = settings | format | (vazio = torneio). */
  changes.set = (el) => {
    const objs = { format: T.format, settings: T.settings, stageSets: T.settings.stageSets, category: T.category };
    const obj = objs[el.dataset.obj] || T;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if ('num' in el.dataset) {
      v = parseInt(v, 10);
      if (Number.isNaN(v)) v = 0;
      // Só campos <input type="number"> têm mínimo/máximo; em <select> isso virava NaN e o valor se perdia.
      const min = el.getAttribute('min');
      const max = el.getAttribute('max');
      if (min !== null && min !== '') v = Math.max(Number(min), v);
      if (max !== null && max !== '') v = Math.min(Number(max), v);
    }
    if (el.dataset.key === 'name' && !String(v).trim()) { toast('O nome não pode ficar vazio.'); render(); return; }
    obj[el.dataset.key] = v;
    commit();
  };

  const moneyInput = (n) => (n === null || n === undefined ? '' : n.toFixed(2).replace('.', ','));

  /**
   * Times cujo link não mostra o Pix: criado sem conta, com outra conta, ou antes da 0.8 (chave sem o
   * carimbo da conta). A ficha do técnico só mostra o Pix quando o carimbo da chave confere com o dono.
   */
  function linksWithoutOwner(t) {
    const me = window.GTConta && window.GTConta.info();
    return t.teams.filter((tm) => tm.online && tm.online.key && (!me || tm.online.own !== me.uid || tm.online.key.length !== 48));
  }

  /** Times com link criado por outra conta (só ela muda o Pix desses links). */
  function linksOfOtherAccount(t) {
    const me = window.GTConta && window.GTConta.info();
    return t.teams.filter((tm) => tm.online && tm.online.key && tm.online.own && (!me || tm.online.own !== me.uid));
  }

  /** O Pix pode ser mudado aqui? Só com a conta dona dos links (senão o link ficaria com o Pix antigo). */
  function payLockReason(t) {
    const me = window.GTConta && window.GTConta.info();
    if (!me) return 'Você está fora da conta. Para mudar o valor ou a chave Pix, entre com a conta que criou os links.';
    if (linksOfOtherAccount(t).length) return 'Os links deste torneio foram criados com outra conta do Google. Para mudar o valor ou a chave Pix, entre com essa conta.';
    return '';
  }

  function payCardHtml() {
    const p = T.payment;
    const me = window.GTConta && window.GTConta.info();
    const missing = p.enabled ? [p.amount === null && 'o valor', !p.pixKey && 'a chave Pix'].filter(Boolean) : [];
    const old = me && p.enabled ? linksWithoutOwner(T) : [];
    if (!me && !p.enabled) {
      return `<div class="card">
      <h2>Inscrição paga</h2>
      <p class="small muted" style="margin-top:0">Para mostrar o valor e a sua chave Pix na ficha do técnico, entre na sua conta do Google. Assim só você consegue definir a chave: ninguém com o link de um time consegue trocá-la.</p>
      <button class="btn secondary" data-act="login">Entrar com Google</button>
    </div>`;
    }
    const lock = payLockReason(T);
    const dis = lock ? 'disabled' : '';
    return `<div class="card">
      <h2>Inscrição paga</h2>
      ${lock ? `<div class="notice warn small">🔒 ${esc(lock)} Os links continuam mostrando o Pix que já estava neles. ${!me ? '<button class="btn small secondary" data-act="login">Entrar com Google</button>' : ''}</div>` : ''}
      <label class="check"><input type="checkbox" data-change="pay" data-key="enabled" ${p.enabled ? 'checked' : ''} ${dis}> <span><b>Cobrar inscrição dos times</b></span></label>
      ${p.enabled && !(T.online && T.online.enabled) ? '<div class="notice warn small">O Pix aparece só na <b>inscrição online</b> (link). Ative em <b>Times → Inscrição online</b>.</div>' : ''}
      ${old.length && !lock ? `<div class="notice warn small">${plural(old.length, 'link não mostra', 'links não mostram')} o Pix (${esc(old.map((tm) => tm.name).join(', '))}): ${old.length === 1 ? 'foi criado' : 'foram criados'} sem a sua conta ou numa versão anterior do app. <button class="btn small secondary" data-act="relinkPix">Gerar links novos com Pix</button></div>` : ''}
      <p class="small muted">O app não recebe pagamentos. Ele mostra o valor e a sua chave Pix na ficha do técnico; o técnico marca <b>Já paguei</b> e manda o comprovante para você (WhatsApp, por exemplo). Você confirma o pagamento de cada time no selo 💰 da lista de times. Antes do sorteio, o app avisa quem ainda está pendente.</p>
      ${p.enabled ? `
      <div class="fields-3">
        <div class="field"><label for="a-pv">Valor por time (R$)</label><input id="a-pv" inputmode="decimal" placeholder="Ex.: 150,00" value="${moneyInput(p.amount)}" data-change="pay" data-key="amount" ${dis}></div>
        <div class="field"><label for="a-pk">Chave Pix</label><input id="a-pk" maxlength="140" placeholder="CPF, celular, e-mail ou chave aleatória" value="${esc(p.pixKey)}" data-change="pay" data-key="pixKey" ${dis}></div>
        <div class="field"><label for="a-pr">Nome de quem recebe</label><input id="a-pr" maxlength="80" value="${esc(p.receiver)}" data-change="pay" data-key="receiver" ${dis}></div>
      </div>
      <div class="field"><label for="a-pn">Recado para o técnico (opcional)</label><input id="a-pn" maxlength="200" placeholder="Ex.: mande o comprovante para (68) 99999-9999" value="${esc(p.note)}" data-change="pay" data-key="note" ${dis}></div>
      ${missing.length ? `<div class="notice warn small">Falta informar ${missing.join(' e ')}.</div>` : ''}` : ''}
    </div>`;
  }

  actions.relinkPix = async () => {
    const live = savedT(); // a versão salva (fora do rascunho dos ajustes)
    const old = linksWithoutOwner(live);
    if (!old.length) return;
    if (!confirm(`Gerar links novos para ${old.map((tm) => tm.name).join(', ')}?\n\nOs links já enviados a esses técnicos param de funcionar: envie os novos (em Times → 📝 Ficha de inscrição).`)) return;
    const stamp = await myStamp();
    if (!stamp) { toast(LOGIN_ONLINE); return; }
    let fails = 0;
    for (const tm of old) {
      // Link de outra conta: não dá para apagar daqui (só ela), mas o novo substitui o antigo no torneio.
      try { await fbDelete(tm.online.key); } catch (e) { if (e.kind === 'offline') { fails++; continue; } }
      tm.online = { key: VB.newKey(stamp), rev: tm.online.rev, acceptedAt: tm.online.acceptedAt };
      const draftTm = aj && aj.draft && aj.draft.teams.find((x) => x.id === tm.id);
      if (draftTm) draftTm.online = { ...tm.online };
      try { await fbCreate(tm.online.key, teamInv(live, tm), expDay(live)); } catch (e) { fails++; }
    }
    live.updatedAt = Date.now();
    save();
    render();
    toast(fails ? 'Alguns links não foram trocados (sem internet?). Tente de novo.' : 'Links novos gerados. Envie aos técnicos.');
  };

  changes.pay = (el) => {
    const lock = payLockReason(T);
    if (lock) { toast(lock); render(); return; } // o campo já vem travado; isto é a segunda trava
    const p = Object.assign({}, T.payment);
    const k = el.dataset.key;
    if (k === 'enabled') p.enabled = el.checked;
    else if (k === 'amount') {
      const n = VB.parseMoney(el.value);
      if (el.value.trim() && n === null) toast('Valor inválido. Use, por exemplo, 150,00.');
      else p.amount = n;
    } else p[k] = el.value;
    T.payment = VB.normalizePayment(p);
    commit();
  };

  /** Máximo/mínimo de jogadores digitado: vazio ou de 1 a MAX_PLAYERS. Antes, 150 virava "sem limite" calado. */
  function limitError(raw, what) {
    const v = String(raw == null ? '' : raw).trim();
    if (v === '') return '';
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= MAX_PLAYERS ? '' : `O ${what} de jogadores deve ser de 1 a ${MAX_PLAYERS} (ou vazio).`;
  }

  /** Limites de inscrição: campo vazio = sem limite. */
  changes.limit = (el) => {
    const bad = el.dataset.key === 'deadline' ? '' : limitError(el.value, el.dataset.key === 'maxPlayers' ? 'máximo' : 'mínimo');
    if (bad) { toast(bad); render(); return; }
    const r =Object.assign({}, T.roster, { [el.dataset.key]: el.value === '' ? null : el.value });
    if (el.dataset.key === 'deadline') r.deadline = el.value;
    const n = VB.normalizeLimits(r);
    if (n.maxPlayers !== null && n.minPlayers !== null && n.minPlayers > n.maxPlayers) { toast('O mínimo de jogadores ficou maior que o máximo.'); render(); return; }
    T.roster = n;
    commit();
  };

  changes.field = (el) => {
    T.fields = Object.assign(VB.normalizeFields(T.fields), { [el.dataset.field]: el.checked });
    commit();
  };

  actions.toTournament = () => {
    if (!confirm('Transformar esta coleta em torneio? Os times e as fichas continuam; aparecem as abas de chaves e jogos e as regras das partidas em ⚙ Ajustes.')) return;
    VB.toTournament(T);
    commit();
    go(`#/t/${T.id}/times`);
    toast('Agora é um torneio. Confira as regras em ⚙ Ajustes antes do sorteio.');
  };

  /** Times que estão fora dos limites atuais (aviso em Ajustes). */
  function rosterAlerts(t) {
    const bad = t.teams.map((tm) => [tm.name, VB.rosterCheck(t.roster, tm.players).filter((x) => x.kind !== 'min')]).filter(([, l]) => l.length);
    if (!bad.length) return '';
    return `<div class="notice warn small">⚠ Fora dos limites: ${bad.map(([n, l]) => `<b>${esc(n)}</b> (${esc(l.map((x) => x.msg).join(' '))})`).join('; ')}</div>`;
  }

  changes.criteria = (el) => {
    if (el.value === 'custom' && T.settings.criteria !== 'custom') {
      T.settings.customOrder = VB.criteriaOrder(T.settings).slice(); // começa da ordem atual
    }
    T.settings.criteria = el.value;
    commit();
  };

  actions.critMove = (el) => {
    const o = T.settings.customOrder;
    const i = Number(el.dataset.i);
    const j = i + Number(el.dataset.d);
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    commit();
  };

  actions.critRemove = (el) => {
    if (T.settings.customOrder.length > 1) T.settings.customOrder.splice(Number(el.dataset.i), 1);
    commit();
  };

  changes.critAdd = (el) => {
    if (el.value) T.settings.customOrder.push(el.value);
    commit();
  };

  // ---------- roteiro (próximos passos) ----------
  const STEP_NEXT = { teams: 'cadastrar os times', forms: 'receber as fichas', draw: 'fazer o sorteio', games: 'lançar os resultados' };

  function progressOf(t) {
    const steps = VB.nextSteps(t);
    const i = steps.findIndex((x) => !x.done);
    return { steps, done: steps.filter((x) => x.done).length, total: steps.length, nextI: i, next: i < 0 ? null : steps[i] };
  }

  /** Linha fina abaixo das abas com o próximo passo; some quando os jogos começam. */
  function roadmapHtml(t) {
    const p = progressOf(t);
    if (!p.next || VB.hasResults(t.matches)) return '';
    const tabs = tabList(t).map(([k]) => k).concat('ajustes');
    const tabOf = (x) => (tabs.includes(x.tab) ? x.tab : 'times');
    const list = p.steps.map((x, i) => `<li class="${x.done ? 'done' : ''} ${i === p.nextI ? 'next' : ''}"><a href="#/t/${t.id}/${tabOf(x)}">
        <span class="dot" aria-hidden="true">${x.done ? '✓' : i + 1}</span><span>${x.label}${x.detail ? ` <span class="muted">· ${x.detail}</span>` : ''}</span>
        <span class="sr-only">${x.done ? '(concluído)' : i === p.nextI ? '(próximo passo)' : ''}</span></a></li>`).join('');
    return `<div class="roadmap-line no-print">
      <a class="rm-next" href="#/t/${t.id}/${tabOf(p.next)}">Próximo: <b>${STEP_NEXT[p.next.key] || p.next.label.toLowerCase()}</b>${p.next.detail ? ` <span class="muted">· ${p.next.detail}</span>` : ''} →</a>
      <button type="button" class="rm-toggle" data-act="roadmapToggle" aria-expanded="${ui.roadmapOpen ? 'true' : 'false'}" aria-controls="rmList">${p.done} de ${p.total} <span aria-hidden="true">${ui.roadmapOpen ? '▴' : '▾'}</span><span class="sr-only"> etapas. Ver todas</span></button>
    </div>
    <ol class="roadmap no-print ${ui.roadmapOpen ? '' : 'hidden'}" id="rmList" aria-label="Etapas do torneio">${list}</ol>`;
  }

  actions.roadmapToggle = () => { ui.roadmapOpen = !ui.roadmapOpen; render(); };

  // ---------- início ----------
  function phaseInfo(t) {
    if (t.bracket && VB.podium(t)) return ['Encerrado', 'ok'];
    if (t.phase === 'knockout') return ['Mata-mata', 'warn'];
    if (t.phase === 'groups') return [t.groups.length === 1 ? 'Em andamento' : 'Fase de chaves', 'warn'];
    return ['Inscrições', ''];
  }

  function homeProgress(t) {
    const p = progressOf(t);
    // Com resultados lançados, uma ficha que faltou não é mais o próximo passo: o que importa são os jogos.
    if (p.next && t.kind !== 'fichas' && VB.hasResults(t.matches)) {
      const games = p.steps.find((x) => x.key === 'games');
      p.next = games && !games.done ? games : null;
    }
    if (!p.next) return '';
    return `<div class="home-progress"><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${p.total}" aria-valuenow="${p.done}" aria-label="Etapas concluídas"><div style="width:${Math.round((p.done / p.total) * 100)}%"></div></div>
      <div class="small muted">${p.done} de ${p.total} etapas · próximo: ${STEP_NEXT[p.next.key] || p.next.label.toLowerCase()}${p.next.key === 'games' ? ` (${p.next.detail})` : ''}</div></div>`;
  }

  // "Mais opções" começa aberto; depois vale a última escolha da pessoa.
  const MORE_KEY = 'gt-mais-opcoes';
  function moreOpen() {
    try { return localStorage.getItem(MORE_KEY) !== '0'; } catch (e) { return true; }
  }
  // 'toggle' não sobe até a página: escuta na descida (capture).
  view.addEventListener('toggle', (ev) => {
    if (!ev.target.matches('.more-opts')) return;
    try { localStorage.setItem(MORE_KEY, ev.target.open ? '1' : '0'); } catch (e) { /* sem armazenamento */ }
  }, true);

  function renderHome() {
    const list = db.tournaments.slice().sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    const cards = list.map((t) => {
      const [ph, cls] = phaseInfo(t);
      return `<a class="card home-card" href="#/t/${t.id}">
        <div class="row"><h3 style="margin:0;flex:1">${esc(t.name)}</h3>${t.kind === 'fichas' ? '<span class="badge">Coleta de fichas</span>' : `<span class="badge ${cls}">${ph}</span>`}</div>
        <div class="muted small home-meta">${[t.kind === 'fichas' ? `${plural(t.teams.length, 'time', 'times')} · ${t.teams.filter((x) => x.players.length).length} com ficha` : plural(t.teams.length, 'time', 'times'), VB.modalityOf(t) === 'quadra' ? '' : VB.MODALITIES[VB.modalityOf(t)].label, esc(t.category && t.category.label), fmtDate(t.date), esc(t.place)].filter(Boolean).join(' · ')}</div>
        ${homeProgress(t)}
      </a>`;
    }).join('');
    const me = window.GTConta && window.GTConta.info();
    return `
      <div class="home-head">
        <h2>Meus torneios</h2>
        <button class="btn" data-act="newChoice">+ Novo</button>
      </div>
      ${list.length ? `<div class="grid">${cards}</div>` : `
        <div class="card empty">
          <p style="font-size:2.5rem;margin:0">🏐</p>
          <p>Nenhum torneio ainda.</p>
          <button class="btn accent" data-act="newChoice">Começar</button>
        </div>`}
      <details class="more-opts" ${moreOpen() ? 'open' : ''}>
        <summary>Mais opções</summary>
        <div class="more-list">
          <a href="#/inscricao"><b>Ficha de inscrição para técnicos</b><span>Abrir uma ficha recebida ou preencher uma em branco</span></a>
          <button type="button" data-act="receiveTournament"><b>Receber torneio por código</b><span>Trazer um torneio de outro aparelho, sem internet</span></button>
          <button type="button" data-act="importBackup"><b>Importar backup</b><span>Arquivo .json salvo antes</span></button>
          ${feedbackUrl() ? `<a href="${esc(feedbackUrl())}" target="_blank" rel="noopener"><b>Enviar sugestão ou problema</b><span>Conte o que achou, peça uma função ou avise de um erro</span></a>` : ''}
        </div>
        <button type="button" class="support-link" data-act="support">💛 Gostou do G-Torneio? Apoie com um Pix</button>
        <p class="small muted">${me ? 'Seus torneios ficam neste aparelho e na sua conta.' : 'Tudo fica salvo neste aparelho e funciona sem internet. Para usar em mais de um aparelho, entre na conta no botão 👤 do topo.'}</p>
      </details>`;
  }

  // ---------- apoio ao projeto (doação por Pix) ----------
  const SUPPORT_PIX = 'd0610072-8b7f-472e-92ad-417bf4e1ab61';
  const SUPPORT_KEY = 'gt-apoio'; // { ids: [torneios em que o aviso já apareceu], at: quando apareceu por último }

  actions.support = () => openModal(`
    <h2>💛 Apoie o G-Torneio</h2>
    <p style="margin-top:0">O G-Torneio é gratuito e sem anúncios. Se ele ajudou no seu torneio, você pode apoiar o projeto com um Pix de qualquer valor. Isso ajuda a manter o app e a criar novas funções.</p>
    <div class="field"><label for="supPix">Chave Pix (aleatória)</label>
      <div class="row"><code class="pix-key" id="supPix">${SUPPORT_PIX}</code></div></div>
    <p class="small muted">No app do seu banco: Pix → Pagar com chave → cole a chave. Confira o nome de quem recebe antes de confirmar.</p>
    <div class="modal-actions">
      <button class="btn ghost" data-act="closeModal">Fechar</button>
      <button class="btn accent" data-act="copySupportPix">Copiar chave Pix</button>
    </div>`);
  actions.copySupportPix = () => copyText(SUPPORT_PIX, 'Chave Pix copiada. Obrigado pelo apoio! 💛');

  function supportSeen() {
    try { const v = JSON.parse(localStorage.getItem(SUPPORT_KEY)); if (v && Array.isArray(v.ids)) return v; } catch (e) { /* nada */ }
    return { ids: [], at: 0 };
  }

  // ---------- dados dos atletas depois do torneio (LGPD) ----------
  const tournamentEnded = (t) => {
    const games = t.kind !== 'fichas' && VB.nextSteps(t).find((x) => x.key === 'games');
    return !!(games && games.done);
  };

  /** Torneio encerrado: pergunta uma única vez se apaga os dados dos atletas. */
  function privacyNudge(t) {
    if (!t || t.privacyAsked || !VB.hasAthletes(t) || !tournamentEnded(t)) return '';
    return `<div class="notice info privacy-nudge no-print">🔒 Torneio encerrado. Quer apagar os dados dos atletas (nomes, números, datas de nascimento e posições)? Times, placares e classificação continuam.
      <span class="row" style="margin-top:.4rem"><button class="btn small" data-act="clearAthletes">Apagar dados dos atletas</button><button class="btn small ghost" data-act="keepAthletes">Manter</button></span></div>`;
  }

  actions.keepAthletes = () => {
    T.privacyAsked = true;
    commit();
    toast('Dados mantidos. Para apagar depois: ⚙ Ajustes → Dados dos atletas.');
  };

  actions.clearAthletes = async () => {
    const t = savedT();
    if (!t) return;
    const online = VB.onlineOpen(t);
    const me = window.GTConta && window.GTConta.info();
    // Link da arbitragem de outra conta (ou fora da conta): só ela tira do ar. Fica pendente até ela entrar.
    const arbElse = !!t.arb && !(me && me.uid === t.arb.own);
    if (!confirm(`Apagar os dados dos atletas de "${t.name}"?\n\nSaem nomes, números, datas de nascimento e posições de todos os jogadores. Times, comissão técnica, placares e classificação continuam.${online ? '\n\nAs inscrições online serão encerradas, e as fichas recebidas que você ainda não aceitou serão descartadas.' : ''}${arbElse ? '\n\n⚠ O link da arbitragem foi criado com outra conta do Google (ou você está fora dela) e continua mostrando os nomes até você entrar nessa conta: aí ele sai do ar sozinho.' : ''}\n\nIsso não pode ser desfeito. Os PDFs e backups (.json) que você já baixou não são apagados.`)) return;
    const both = () => [t, aj && aj.tid === t.id && aj.draft].filter(Boolean); // o salvo e o rascunho dos ajustes
    both().forEach(VB.clearAthletes);
    if (arbElse) both().forEach((x) => { if (x.arb) x.arb.closePending = true; });
    t.updatedAt = Date.now();
    save();
    render();
    // O link da arbitragem sai do ar junto.
    let arbMsg = arbElse ? ' ⚠ O link da arbitragem sai do ar quando você entrar na conta que o criou.' : '';
    if (t.arb && !arbElse) {
      try { await arbEnd(t); arbMsg = ' O link da arbitragem saiu do ar.'; } catch (e) { arbMsg = ' Não deu para encerrar o link da arbitragem agora: ele sai do ar quando a conexão voltar.'; }
    }
    if (!online) { toast('Dados dos atletas apagados.' + arbMsg); return; }
    // O documento de cada link também guarda os jogadores: sai do servidor.
    const res = await Promise.allSettled(t.teams.filter((tm) => tm.online && tm.online.key).map((tm) => fbDelete(tm.online.key)));
    const bad = res.find((r) => r.status === 'rejected');
    if (bad) { toast(`Apagados deste aparelho, mas não da inscrição online. ${bad.reason.message} Depois, em Times, toque em 📥 Fichas recebidas → Encerrar inscrições online.`); return; }
    both().forEach((x) => { x.online.open = false; });
    inbox.items = Object.create(null);
    t.updatedAt = Date.now();
    save();
    render();
    toast('Dados dos atletas apagados e inscrições online encerradas.' + arbMsg);
  };

  /** Um aviso pequeno quando um torneio termina: uma vez por torneio, no máximo uma vez a cada 30 dias. */
  function supportNudge(t) {
    if (!t || !tournamentEnded(t)) return '';
    const seen = supportSeen();
    if (seen.ids.includes(t.id) || Date.now() - seen.at < 30 * 86400000) return '';
    return `<div class="notice info support-nudge">🏆 Torneio encerrado! Se o G-Torneio ajudou, considere apoiar o projeto.
      <span class="row" style="margin-top:.4rem"><button class="btn small accent" data-act="supportFromNudge">Apoiar</button><button class="btn small ghost" data-act="supportDismiss">Agora não</button></span></div>`;
  }

  function supportMark() {
    const seen = supportSeen();
    if (T && !seen.ids.includes(T.id)) seen.ids = seen.ids.concat(T.id).slice(-200);
    seen.at = Date.now();
    try { localStorage.setItem(SUPPORT_KEY, JSON.stringify(seen)); } catch (e) { /* sem espaço */ }
  }
  actions.supportDismiss = () => { supportMark(); const n = $('.support-nudge'); if (n) n.remove(); };
  actions.supportFromNudge = () => { supportMark(); const n = $('.support-nudge'); if (n) n.remove(); actions.support(); };

  actions.newChoice = () => openModal(`
    <h2>O que você quer criar?</h2>
    <div class="new-choice">
      <button type="button" data-act="newTournament"><span class="nc-ico">🏆</span><b>Torneio</b><span>Times, sorteio das chaves, jogos, classificação e mata-mata.</span></button>
      <button type="button" data-act="newFichas"><span class="nc-ico">📝</span><b>Coleta de fichas</b><span>Só recolher as fichas de inscrição dos times (escola, liga, amistoso). Vira torneio depois, se quiser.</span></button>
    </div>
    <div class="modal-actions"><button class="btn ghost" data-act="closeModal">Cancelar</button></div>`);

  function radio(name, value, title, desc, checked) {
    return `<label><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><strong>${title}</strong><span class="small muted">${desc}</span></label>`;
  }

  // ---------- assistente de novo torneio ----------
  const WZ_STEPS = ['Dados', 'Categoria', 'Inscrições', 'Formato', 'Regras', 'Resumo'];
  let wz = null; // { step, t, fmt } — rascunho do torneio em criação

  /** Passos do assistente: a coleta de fichas pula formato e regras. */
  const wzSeq = () => (wz.t.kind === 'fichas' ? [0, 1, 2, 5] : [0, 1, 2, 3, 4, 5]);
  const wzNoun = () => (wz.t.kind === 'fichas' ? 'evento' : 'torneio');

  /** Caixas para escolher o que a ficha pede (o nome é sempre pedido). */
  function fieldsChecks(t, prefix, attrs) {
    const f = VB.fieldsOf(t);
    const forced = !!VB.minBirthYear(t);
    return `<fieldset class="field fields-pick"><legend>O que a ficha pede</legend>
      <label class="check"><input type="checkbox" checked disabled> Nome do jogador <span class="muted small">(sempre)</span></label>
      ${Object.entries(VB.FIELDS).map(([k, l]) => {
    const lock = k === 'birthDate' && forced;
    return `<label class="check"><input type="checkbox" id="${prefix}-${k}" data-field="${k}" ${attrs || ''} ${f[k] ? 'checked' : ''} ${lock ? 'disabled' : ''}> ${l}${lock ? ' <span class="muted small">(obrigatória na categoria por idade)</span>' : ''}</label>`;
  }).join('')}
    </fieldset>`;
  }

  function readFieldsChecks(prefix, cur) {
    const out = VB.normalizeFields(cur);
    Object.keys(VB.FIELDS).forEach((k) => { const el = $(`#${prefix}-${k}`); if (el && !el.disabled) out[k] = el.checked; });
    return out;
  }

  function wzDraft(kind) {
    const t = VB.newTournament('');
    t.name = '';
    if (kind === 'fichas') t.kind = 'fichas';
    t.settings.stageSets = { ko: 0, semi: 2, final: 2 }; // semifinais e final em melhor de 3
    t.online = { enabled: true, open: true };
    return { step: 0, t, fmt: 'groups' };
  }

  const limitOpt = (v, cur) => `<option value="${v}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>`;

  function wzStepHtml() {
    const t = wz.t;
    const c = t.category;
    const r = t.roster;
    const f = t.format;
    const s = t.settings;
    const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    const setOpts = (cur, same) => `${same ? opt(0, 'Igual às chaves', cur) : ''}${opt(1, 'Set único', cur)}${opt(2, 'Melhor de 3', cur)}${opt(3, 'Melhor de 5', cur)}`;
    switch (wz.step) {
      case 0: return `
        <div class="field"><label for="wz-name">${t.kind === 'fichas' ? 'Nome do evento' : 'Nome do torneio'}</label><input id="wz-name" maxlength="120" required value="${esc(t.name)}" placeholder="${t.kind === 'fichas' ? 'Ex.: Jogos Escolares 2027' : 'Ex.: Copa de Verão 2027'}"></div>
        <div class="fields-2">
          <div class="field"><label for="wz-date">Data</label><input id="wz-date" type="date" value="${esc(t.date)}"></div>
          <div class="field"><label for="wz-place">Local</label><input id="wz-place" maxlength="120" value="${esc(t.place)}" placeholder="Ginásio..."></div>
        </div>`;
      case 1: return `
        <div class="field"><label>Modalidade</label>
          <div class="choice">${Object.entries(VB.MODALITIES).map(([k, m]) => radio('wzm', k, m.label, m.desc, VB.modalityOf(t) === k)).join('')}</div>
          <div class="hint">O app sugere o número de jogadores e os pontos de cada modalidade. Dá para mudar nos próximos passos.</div></div>
        <div class="field"><label for="wz-age">Idade</label>
          <select id="wz-age">
            ${opt(0, 'Adulto / livre', c.ageLimit)}
            ${[11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23].map((n) => opt(n, `Sub-${n}`, c.ageLimit)).join('')}
          </select></div>
        <div class="field"><label>Naipe</label>
          <div class="choice">${Object.entries(VB.GENDERS).map(([k, l]) => radio('wzg', k, l, '', c.gender === k)).join('')}</div></div>`;
      case 2: return `
        <div class="fields-3">
          <div class="field"><label for="wz-max">Máximo de jogadores</label><input id="wz-max" type="number" min="1" max="25" inputmode="numeric" value="${r.maxPlayers ?? ''}" placeholder="Sem limite"></div>
          <div class="field"><label for="wz-lib">Máximo de líberos</label>
            <select id="wz-lib">${limitOpt('', r.maxLiberos)}Sem limite</option>${limitOpt(0, r.maxLiberos)}Nenhum</option>${limitOpt(1, r.maxLiberos)}1</option>${limitOpt(2, r.maxLiberos)}2</option></select></div>
          <div class="field"><label for="wz-min">Mínimo de jogadores</label><input id="wz-min" type="number" min="1" max="25" inputmode="numeric" value="${r.minPlayers ?? ''}" placeholder="Sem mínimo"></div>
        </div>
        ${fieldsChecks(t, 'wz-f')}
        <div class="field" style="max-width:260px"><label for="wz-dl">Prazo das inscrições (opcional)</label><input id="wz-dl" type="date" value="${esc(r.deadline)}"></div>
        ${window.GTConta && window.GTConta.info() ? '' : '<p class="small muted">Para cobrar inscrição por Pix, entre na sua conta do Google (tela inicial).</p>'}
        <label class="check ${window.GTConta && window.GTConta.info() ? '' : 'hidden'}"><input type="checkbox" id="wz-pay" ${t.payment.enabled ? 'checked' : ''}> <span><b>Inscrição paga</b>: o app mostra o valor e a sua chave Pix na ficha do técnico (inscrição online). <span class="muted">Ele não recebe pagamentos; você confirma cada time.</span></span></label>
        <div id="wz-paybox" class="${t.payment.enabled ? '' : 'hidden'}">
          <div class="fields-2">
            <div class="field"><label for="wz-pv">Valor por time (R$)</label><input id="wz-pv" inputmode="decimal" placeholder="Ex.: 150,00" value="${moneyInput(t.payment.amount)}"></div>
            <div class="field"><label for="wz-pk">Chave Pix</label><input id="wz-pk" maxlength="140" placeholder="CPF, celular, e-mail..." value="${esc(t.payment.pixKey)}"></div>
          </div>
          <div class="fields-2">
            <div class="field"><label for="wz-pr">Nome de quem recebe</label><input id="wz-pr" maxlength="80" value="${esc(t.payment.receiver)}"></div>
            <div class="field"><label for="wz-pn">Recado (opcional)</label><input id="wz-pn" maxlength="200" placeholder="Ex.: comprovante para (68) 9..." value="${esc(t.payment.note)}"></div>
          </div>
        </div>
        ${window.GTConta && window.GTConta.info() ? '' : '<p class="small muted">Para receber as fichas online (pelo link), entre na sua conta do Google (botão 👤 no topo). Sem conta, o técnico devolve um código de resposta.</p>'}
        <label class="check ${window.GTConta && window.GTConta.info() ? '' : 'hidden'}"><input type="checkbox" id="wz-online" ${t.online && t.online.enabled ? 'checked' : ''}> <span><b>Inscrição online</b>: o técnico envia a ficha pelo link direto para o ${t.kind === 'fichas' ? 'evento' : 'torneio'} e você aceita. <span class="muted">Precisa de internet para enviar e receber; sem internet, continua valendo o código de resposta.</span></span></label>`;
      case 3: return `
        <div class="field"><label>Tipo de disputa</label>
          <div class="choice">
            ${radio('wzf', 'rr', 'Todos contra todos', 'Tabela única; quem somar mais vence.', wz.fmt === 'rr')}
            ${radio('wzf', 'groups', 'Chaves + mata-mata', 'Sorteio em chaves; os melhores avançam.', wz.fmt === 'groups')}
            ${radio('wzf', 'ko', 'Mata-mata', 'Eliminatória simples desde o início.', wz.fmt === 'ko')}
          </div></div>
        <label class="check ${wz.fmt === 'rr' ? '' : 'hidden'}" id="wz-dr-l"><input type="checkbox" id="wz-dr" ${s.doubleRound ? 'checked' : ''}> Turno e returno (cada confronto acontece 2 vezes)</label>
        <label class="check ${wz.fmt === 'rr' ? 'hidden' : ''}" id="wz-3p-l"><input type="checkbox" id="wz-3p" ${f.thirdPlace ? 'checked' : ''}> Disputa de 3º lugar</label>`;
      case 4: return `
        <div class="fields-3">
          <div class="field"><label for="wz-sets">${wz.fmt === 'ko' ? 'Partidas' : 'Partidas (chaves)'}</label><select id="wz-sets">${setOpts(s.setsToWin)}</select></div>
          ${wz.fmt === 'rr' ? '' : `
          <div class="field"><label for="wz-semi">Semifinais</label><select id="wz-semi">${setOpts(s.stageSets.semi, true)}</select></div>
          <div class="field"><label for="wz-final">Final e 3º lugar</label><select id="wz-final">${setOpts(s.stageSets.final, true)}</select></div>`}
        </div>
        <div class="fields-2">
          <div class="field"><label for="wz-sp">Pontos por set</label><input id="wz-sp" type="number" min="1" value="${s.setPoints}"></div>
          <div class="field"><label for="wz-tb">Pontos no tie-break</label><input id="wz-tb" type="number" min="1" value="${s.tiebreakPoints}"></div>
        </div>
        <div class="field"><label for="wz-crit">Critérios de desempate</label>
          <select id="wz-crit">${Object.entries(VB.CRITERIA_PRESETS).map(([k, p]) => opt(k, esc(p.label), s.criteria)).join('')}</select>
          <div class="hint">Dá para montar uma ordem personalizada em ⚙ Ajustes.</div></div>`;
      default: return wzSummaryHtml();
    }
  }

  function wzSummaryHtml() {
    const t = wz.t;
    const s = t.settings;
    const f = t.format;
    const setTxt = (n) => (n ? VB.setsLabel(n) : 'igual às chaves');
    const fmtTxt = { rr: 'Todos contra todos', groups: 'Chaves + mata-mata', ko: 'Mata-mata' }[wz.fmt];
    const rows = [
      [t.kind === 'fichas' ? 'Evento' : 'Torneio', [esc(t.name), fmtDate(t.date), esc(t.place)].filter(Boolean).join(' · '), 0],
      ['Modalidade', esc(VB.MODALITIES[VB.modalityOf(t)].label), 1],
      ['Categoria', esc(VB.categoryText(t, true)) || 'Adulto / livre', 1],
      ['Inscrições', [esc(VB.limitsText(t.roster)) || 'sem limites', t.roster.deadline ? `até ${fmtDate(t.roster.deadline)}` : '', t.online.enabled ? 'envio online pelo link' : 'por código de resposta',
        t.payment.enabled ? `inscrição de ${VB.fmtMoney(t.payment.amount)} por Pix` : ''].filter(Boolean).join(' · '), 2],
      ['Ficha pede', fieldsText(t), 2],
      ['Formato', fmtTxt + (wz.fmt === 'groups' ? ' · chaves definidas antes do sorteio' : '')
        + (wz.fmt === 'rr' ? (s.doubleRound ? ' · turno e returno' : '') : (f.thirdPlace ? ' · com 3º lugar' : '')), 3],
      ['Partidas', VB.setsLabel(s.setsToWin) + (wz.fmt === 'rr' ? '' : ` · semifinais: ${setTxt(s.stageSets.semi)} · final: ${setTxt(s.stageSets.final)}`)
        + ` · ${s.setPoints} pontos (tie-break ${s.tiebreakPoints})`, 4],
      ['Desempate', esc(VB.criteriaLabel(s)), 4],
    ].filter((r) => t.kind !== 'fichas' || r[2] <= 2);
    return `<dl class="wz-summary">${rows.map(([k, v, st]) => `
      <div><dt>${k}</dt><dd>${v}</dd><button type="button" class="btn small ghost" data-act="wzGo" data-step="${st}">Alterar</button></div>`).join('')}</dl>
      <p class="small muted">Tudo pode ser alterado depois em <b>⚙ Ajustes</b>.</p>`;
  }

  function fieldsText(t) {
    const f = VB.fieldsOf(t);
    return ['nome'].concat(Object.keys(VB.FIELDS).filter((k) => f[k]).map((k) => VB.FIELDS[k].toLowerCase())).join(', ');
  }

  const numOrNull = (id) => { const v = $(id).value.trim(); return v === '' ? null : parseInt(v, 10); };
  const numOr = (id, d) => { const n = parseInt($(id).value, 10); return Number.isFinite(n) ? n : d; };

  /** Lê os campos do passo atual para o rascunho. Devolve uma mensagem de erro, se houver. */
  function wzRead() {
    const t = wz.t;
    switch (wz.step) {
      case 0: {
        t.name = $('#wz-name').value.trim();
        t.date = $('#wz-date').value;
        t.place = $('#wz-place').value.trim();
        if (!t.name) return `Dê um nome ao ${wzNoun()}.`;
        break;
      }
      case 1: {
        const age = Number($('#wz-age').value);
        const g = ($('input[name=wzg]:checked') || {}).value || '';
        t.category = { label: age ? `Sub-${age}` : '', ageLimit: age, refYear: 0, gender: g };
        // Outra modalidade: preenche os padrões dela (jogadores, líbero, o que a ficha pede e pontos).
        const mod = ($('input[name=wzm]:checked') || {}).value || 'quadra';
        if (mod !== VB.modalityOf(t)) VB.applyModality(t, mod);
        break;
      }
      case 2: {
        const lib = $('#wz-lib').value;
        const badLimit = limitError($('#wz-max').value, 'máximo') || limitError($('#wz-min').value, 'mínimo');
        if (badLimit) return badLimit;
        // Inscrição online só com conta (desde a 0.8): os links ficam ligados a ela.
        t.online = $('#wz-online').checked && window.GTConta && window.GTConta.info() ? { enabled: true, open: true } : { enabled: false, open: false };
        t.roster = VB.normalizeLimits({ maxPlayers: numOrNull('#wz-max'), maxLiberos: lib === '' ? null : Number(lib), minPlayers: numOrNull('#wz-min'), deadline: $('#wz-dl').value, maxStaff: t.roster.maxStaff });
        t.fields = readFieldsChecks('wz-f', t.fields);
        const r = t.roster;
        if (r.maxPlayers !== null && r.minPlayers !== null && r.minPlayers > r.maxPlayers) return 'O mínimo de jogadores é maior que o máximo.';
        if (r.maxPlayers !== null && r.maxLiberos !== null && r.maxLiberos > r.maxPlayers) return 'Há mais líberos permitidos que jogadores.';
        const amount = VB.parseMoney($('#wz-pv').value);
        t.payment = VB.normalizePayment({ enabled: $('#wz-pay').checked, amount, pixKey: $('#wz-pk').value, receiver: $('#wz-pr').value, note: $('#wz-pn').value });
        if (t.payment.enabled && $('#wz-pv').value.trim() && amount === null) return 'Valor da inscrição inválido. Use, por exemplo, 150,00.';
        if (t.payment.enabled && t.payment.amount === null) return 'Informe o valor da inscrição.';
        if (t.payment.enabled && !t.payment.pixKey) return 'Informe a chave Pix.';
        break;
      }
      case 3: {
        wz.fmt = ($('input[name=wzf]:checked') || {}).value || 'groups';
        const f = t.format;
        if (wz.fmt === 'rr') Object.assign(f, { type: 'groups', numGroups: 1, knockout: false });
        else if (wz.fmt === 'ko') Object.assign(f, { type: 'knockout', knockout: true });
        else Object.assign(f, { type: 'groups', knockout: true, numGroups: Math.max(2, f.numGroups) });
        if (wz.fmt === 'rr') t.settings.doubleRound = $('#wz-dr').checked;
        else f.thirdPlace = $('#wz-3p').checked;
        break;
      }
      case 4: {
        const s = t.settings;
        s.setsToWin = Number($('#wz-sets').value);
        if ($('#wz-semi')) { s.stageSets.semi = Number($('#wz-semi').value); s.stageSets.final = Number($('#wz-final').value); }
        s.setPoints = Math.max(1, numOr('#wz-sp', 25));
        s.tiebreakPoints = Math.max(1, numOr('#wz-tb', 15));
        s.criteria = $('#wz-crit').value;
        s.customOrder = VB.criteriaOrder(s).slice();
        break;
      }
      default:
    }
    return '';
  }

  function wzRender() {
    const last = WZ_STEPS.length - 1;
    const seq = wzSeq();
    const pos = seq.indexOf(wz.step);
    openModal(`
      <h2>${wz.t.kind === 'fichas' ? 'Nova coleta de fichas' : 'Novo torneio'}</h2>
      <ol class="wz-steps" aria-label="Etapas">${seq.map((st, i) => `<li class="${i === pos ? 'on' : i < pos ? 'done' : ''}" ${i === pos ? 'aria-current="step"' : ''}><span>${i + 1}</span>${WZ_STEPS[st]}</li>`).join('')}</ol>
      <h3 class="wz-title">${WZ_STEPS[wz.step]}</h3>
      <form id="fWz" novalidate>
        ${wzStepHtml()}
        <ul class="errors" id="wzErr"></ul>
        <div class="modal-actions">
          ${wz.step === 0 ? '<button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>' : '<button type="button" class="btn ghost" data-act="wzBack">← Voltar</button>'}
          ${pos < seq.length - 2 ? '<button type="button" class="btn secondary" data-act="wzGo" data-step="5">Ir para o resumo</button>' : ''}
          <button class="btn ${wz.step === last ? 'accent' : ''}">${wz.step === last ? (wz.t.kind === 'fichas' ? 'Criar coleta' : 'Criar torneio') : 'Próximo →'}</button>
        </div>
      </form>`, () => {
      const f = $('#fWz');
      const first = $('input:not([type=radio]):not([type=checkbox]), select', f);
      if (first && wz.step < last) first.focus();
      $$('input[name=wzf]', f).forEach((el) => el.addEventListener('change', () => {
        $('#wz-dr-l').classList.toggle('hidden', el.value !== 'rr');
        $('#wz-3p-l').classList.toggle('hidden', el.value === 'rr');
      }));
      if ($('#wz-pay')) $('#wz-pay').addEventListener('change', (e) => $('#wz-paybox').classList.toggle('hidden', !e.target.checked));
      f.addEventListener('input', () => { $('#wzErr').innerHTML = ''; });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        if (wz.step === last) { wzCreate(); return; }
        wzMove(seq[pos + 1]);
      });
    });
  }

  function wzMove(step) {
    const err = wzRead();
    if (err && step > wz.step) { $('#wzErr').innerHTML = `<li>${esc(err)}</li>`; return; }
    // Para ir ao resumo, o nome é obrigatório.
    if (step === WZ_STEPS.length - 1 && !wz.t.name.trim()) { wz.step = 0; wzRender(); $('#wzErr').innerHTML = `<li>Dê um nome ao ${wzNoun()}.</li>`; return; }
    wz.step = step;
    wzRender();
  }

  function wzCreate() {
    const t = wz.t;
    if (wz.fmt === 'rr') t.settings.stageSets = { ko: 0, semi: 0, final: 0 };
    t.createdAt = Date.now();
    db.tournaments.push(t);
    save();
    wz = null;
    closeModal();
    go(`#/t/${t.id}/times`);
    toast(t.kind === 'fichas' ? 'Coleta criada. Cadastre os times e envie o link da ficha para cada técnico.' : 'Torneio criado. Agora cadastre os times.');
  }

  actions.newTournament = () => { wz = wzDraft(); wzRender(); };
  actions.newFichas = () => { wz = wzDraft('fichas'); wzRender(); };
  actions.wzBack = () => { wzRead(); const seq = wzSeq(); wz.step = seq[Math.max(0, seq.indexOf(wz.step) - 1)]; wzRender(); };
  actions.wzGo = (el) => wzMove(Number(el.dataset.step));

  actions.importBackup = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        if (file.size > 3 * VB.MAX_TOURNAMENT_JSON) throw new Error('arquivo grande demais para ser um backup deste app.');
        let data;
        try { data = JSON.parse(await file.text()); } catch (e) { throw new Error('arquivo não é um backup deste app.'); }
        const list = data && Array.isArray(data.tournaments) ? data.tournaments : [data];
        if (list.length > 500) throw new Error('arquivo com torneios demais.');
        // confere tudo antes de guardar: ou importa o arquivo inteiro, ou nada
        const clean = list.map((t) => {
          if (!t || typeof t !== 'object' || !Array.isArray(t.teams) || !t.settings || !t.format) throw new Error('arquivo não é um backup deste app.');
          return VB.migrate(t);
        });
        let n = 0;
        clean.forEach((t) => { addReceived(t, 'do arquivo'); n++; });
        save();
        render();
        toast(`${plural(n, 'torneio importado', 'torneios importados')}.`);
      } catch (e) {
        toast('Falha ao importar: ' + e.message);
      }
    };
    input.click();
  };

  /** Guarda um torneio recebido (arquivo ou código); se já existe, substitui ou cria cópia. */
  function addReceived(t, origin) {
    const i = db.tournaments.findIndex((x) => x.id === t.id);
    if (i < 0) {
      db.tournaments.push(t);
      return t;
    }
    if (confirm(`"${t.name}" já existe neste aparelho. Substituir pela versão ${origin}?\n\n(OK = substituir · Cancelar = guardar como cópia)`)) {
      const old = db.tournaments[i];
      t.teams.forEach((tm) => {
        const o = !tm.logo && old.teams.find((x) => x.id === tm.id);
        if (o && o.logo) tm.logo = o.logo;
      });
      db.tournaments[i] = t;
    } else {
      t.id = VB.uid();
      t.name += ' (cópia)';
      db.tournaments.push(t);
    }
    return t;
  }

  actions.receiveTournament = () => openModal(`
    <h2>Receber torneio por código</h2>
    <p class="small muted">No outro aparelho (computador ou celular), abra o torneio em <b>⚙ Ajustes → Enviar torneio por código</b> e mande o código para cá. Cole o texto inteiro abaixo.</p>
    <textarea id="tCodeIn" class="code-box" placeholder="TORNEIO1:..." style="min-height:140px"></textarea>
    <ul class="errors" id="tCodeErr"></ul>
    <div class="modal-actions">
      <button class="btn ghost" data-act="closeModal">Cancelar</button>
      <button class="btn" data-act="doReceiveTournament">Receber</button>
    </div>`, () => $('#tCodeIn').focus());

  actions.doReceiveTournament = async () => {
    try {
      const t = addReceived(await VB.unpackTournament($('#tCodeIn').value), 'recebida');
      save();
      closeModal();
      go(`#/t/${t.id}`);
      toast(`Torneio "${t.name}" recebido.`);
    } catch (e) {
      $('#tCodeErr').innerHTML = `<li>${esc(e.message)}</li>`;
    }
  };

  /** Na aba Ajustes, pergunta se salva o rascunho antes de enviar/exportar. */
  function settledT() {
    if (aj && aj.dirty && confirm('Há alterações não salvas nos ajustes. Salvar antes?\n\n(OK = salvar · Cancelar = usar a versão já salva)')) actions.saveSettings();
    return savedT();
  }

  actions.sendTournament = async () => {
    const t = JSON.parse(JSON.stringify(settledT()));
    const logos = t.teams.filter((tm) => tm.logo).length;
    t.teams.forEach((tm) => { delete tm.logo; }); // imagens deixariam o código enorme
    const code = await VB.packTournament(t);
    showCode(
      'Enviar torneio por código',
      'Mande este código para o outro aparelho (computador ou celular). Lá, na tela inicial, toque em <b>Receber torneio por código</b> e cole. Vai tudo: times, jogadores, chaves, jogos e resultados.'
        + (logos ? ' Os escudos não vão no código, para ele não ficar enorme: se o outro aparelho já tiver este torneio, os escudos dele são mantidos; para levar os escudos, use o backup (.json).' : ''),
      code,
      `Torneio "${t.name}" — no app G-Torneio, toque em "Receber torneio por código" e cole:`,
    );
  };

  // ---------- times ----------
  function renderTimes() {
    warmLogos(T);
    const locked = T.phase !== 'setup';
    const items = T.teams.map((tm, i) => {
      const issues = tm.players.map((p) => VB.playerEligibility(T, p.birthDate) && `${p.name}: ${VB.playerEligibility(T, p.birthDate)}`).filter(Boolean);
      return `<li>
        <span class="muted small" style="min-width:1.6rem">${i + 1}.</span>
        <span class="team-name">${tn(tm.id)}</span>
        ${payBadge(tm)}
        ${tm.seed ? `<span class="badge seed" title="Cabeça de chave">CC ${tm.seed}</span>` : ''}
        ${issues.length ? `<span class="badge warn" title="${esc(issues.join('\n'))}">⚠ ${issues.length} fora da categoria</span>` : ''}
        ${limitIssues(tm)}
        <span class="badge">${plural(tm.players.length, 'jogador', 'jogadores')}</span>
        <button class="btn small ghost" data-act="teamForm" data-id="${tm.id}" title="Gerar a ficha de inscrição para o técnico deste time">📝 Ficha de inscrição</button>
        <button class="btn small ghost" data-act="teamPdf" data-id="${tm.id}" title="Baixar a ficha de inscrição deste time em PDF, para deixar registrado">📄 PDF</button>
        <button class="btn small ghost" data-act="editTeam" data-id="${tm.id}">Editar</button>
        ${locked ? '' : `<button class="icon-btn" title="Remover" aria-label="Remover ${esc(tm.name)}" data-act="removeTeam" data-id="${tm.id}">✕</button>`}
      </li>`;
    }).join('');
    const cat = VB.categoryText(T);
    return `
      <div class="card">
        <h2>Times <span class="badge">${T.teams.length}</span>${cat ? ` <span class="badge warn">${esc(cat)}</span>` : ''}</h2>
        ${locked ? `<p class="small muted" style="margin:.2rem 0 0">Sorteio feito · para incluir ou remover times: <b>⚙ Ajustes → Desfazer sorteio</b></p>` : `
          <div class="field">
            <label for="newTeams">Adicionar times</label>
            <textarea id="newTeams" placeholder="Um time por linha&#10;Ex.:&#10;Águias&#10;Tubarões&#10;Leões"></textarea>
            <div class="hint">Pode colar a lista inteira de uma vez. Jogadores são opcionais (botão Editar).</div>
          </div>
          <div class="row"><button class="btn" data-act="addTeams">Adicionar</button></div>`}
        <div class="row team-tools">${inboxBtnHtml()}${T.kind === 'fichas' ? '' : `<button class="btn small secondary" data-act="openArb">🧑‍⚖️ Arbitragem${T.arb ? ' <span class="badge ok">link ativo</span>' : ''}</button>`}</div>
      </div>
      <div class="card">
        ${T.teams.length ? `<ul class="team-list">${items}</ul>` : '<div class="empty">Nenhum time cadastrado.</div>'}
      </div>
      <div class="card flat">
        <h3>Ficha de inscrição para técnicos</h3>
        <ol class="small muted" style="margin-top:0;padding-left:1.2rem">
          <li>Toque em <b>📝 Ficha de inscrição</b> no time e envie o <b>link</b> ao técnico (WhatsApp, SMS, e-mail...). Sem internet, dá para enviar como código.</li>
          ${VB.onlineOpen(T) ? `
          <li>O técnico abre o link no navegador, <b>sem instalar nada</b>, preenche comissão técnica e jogadores e toca em <b>Enviar inscrição</b> (precisa de internet).</li>
          <li>A ficha aparece em <b>📥 Fichas recebidas</b>: você confere e aceita. Se ele estiver sem internet, manda o código de resposta, que você cola em <b>Importar ficha preenchida</b>.</li>` : `
          <li>O técnico abre o link no navegador, <b>sem instalar nada</b>, preenche comissão técnica e jogadores e gera o <b>código de resposta</b>.</li>
          <li>Você cola o código de resposta em <b>Importar ficha preenchida</b>.</li>`}
          <li>Para deixar registrado, toque em <b>📄 PDF</b> no time: sai a ficha com comissão técnica, jogadores e campos de assinatura.</li>
        </ol>
        <div class="row">
          <button class="btn secondary" data-act="importReg">Importar ficha preenchida</button>
        </div>
      </div>
      ${T.kind === 'fichas' ? `<div class="card flat">
        <h3>Virar torneio</h3>
        <p class="small muted" style="margin-top:0">Se estes times forem jogar entre si, transforme a coleta em torneio: os times e as fichas continuam, e aparecem as abas de chaves e jogos.</p>
        <button class="btn secondary" data-act="toTournament">Transformar em torneio</button>
      </div>` : !locked && T.teams.length >= 2 ? `<a class="btn block accent" href="#/t/${T.id}/chaves">Próximo: sorteio →</a>` : ''}`;
  }

  function payBadge(tm) {
    const st = VB.paymentStatus(T, tm);
    if (!st) return '';
    const p = tm.payment || {};
    const txt = { paid: '✓ Pago', claimed: '💰 Informou pagamento', pending: '💰 Pagamento pendente' }[st];
    const title = st === 'paid' ? `Pagamento confirmado${p.confirmedAt ? ' em ' + fmtWhen(p.confirmedAt) : ''}. Tocar para desfazer.`
      : st === 'claimed' ? `O técnico informou que pagou${p.claimedAt ? ' (' + fmtWhen(p.claimedAt) + ')' : ''}. Confira o comprovante e toque para confirmar.`
        : 'Tocar quando o pagamento for confirmado.';
    return `<button type="button" class="badge ${st === 'paid' ? 'ok' : 'warn'} badge-btn" data-act="togglePaid" data-id="${tm.id}" title="${esc(title)}">${txt}</button>`;
  }

  function setPaid(tm, on) {
    tm.payment = Object.assign({}, tm.payment, { confirmed: !!on, confirmedAt: on ? new Date().toISOString() : '' });
  }

  actions.togglePaid = (el) => {
    const tm = teamById(el.dataset.id);
    if (!tm) return;
    const paid = VB.paymentStatus(T, tm) === 'paid';
    if (!confirm(paid ? `Voltar o pagamento de "${tm.name}" para pendente?` : `Confirmar o pagamento de "${tm.name}"?\n\nConfira antes o comprovante que o técnico enviou.`)) return;
    setPaid(tm, !paid);
    commit();
    toast(paid ? 'Pagamento marcado como pendente.' : 'Pagamento confirmado.');
  };

  /**
   * "Já paguei" da ficha aceita: vale o que veio por último. Desmarcou e o organizador ainda não
   * confirmou: volta a pendente. Pagamento confirmado pelo organizador não muda.
   */
  function markClaim(tm, reg) {
    if (!reg || typeof reg.paid !== 'boolean') return; // ficha sem a pergunta do pagamento
    const p = tm.payment || {};
    if (reg.paid && !p.claimedAt) tm.payment = Object.assign({}, p, { claimedAt: new Date().toISOString() });
    else if (!reg.paid && p.claimedAt && !p.confirmed) {
      tm.payment = Object.assign({}, p);
      delete tm.payment.claimedAt;
    }
  }

  /** Texto do pagamento na ficha recebida. */
  function claimText(tm, reg) {
    if (!VB.paymentOn(T)) return '';
    const p = tm.payment || {};
    if (reg.paid === true) return '💰 O técnico informou que <b>já pagou</b> a inscrição. Confira o comprovante antes de confirmar o pagamento (no selo do time).';
    if (reg.paid === false && p.claimedAt && !p.confirmed) return '💰 O técnico <b>desmarcou</b> o "Já paguei" que tinha marcado antes. Ao aceitar, o pagamento volta para pendente.';
    return '💰 O técnico <b>não marcou</b> que pagou a inscrição.';
  }

  const NO_CONSENT = 'Há atletas menores de idade, e a ficha veio sem a declaração de autorização dos pais ou responsáveis. Confirme com o técnico.';
  const lacksConsent = (reg, players) => !VB.consentOf(reg) && VB.hasMinors(players, todayIso(), VB.minBirthYear(T));
  /** Guarda no time a declaração que veio na ficha (e quando foi feita). */
  function setConsent(tm, reg) {
    const at = VB.consentOf(reg);
    if (at) tm.consent = { at }; else delete tm.consent;
  }

  function limitIssues(tm) {
    const l = VB.rosterCheck(T.roster, tm.players).filter((x) => x.kind !== 'min' || tm.players.length > 0);
    return l.length ? `<span class="badge warn" title="${esc(l.map((x) => x.msg).join('\n'))}">⚠ ${l.some((x) => x.kind === 'min') && l.length === 1 ? 'abaixo do mínimo' : 'fora do limite'}</span>` : '';
  }

  // ---------- inscrição online: lado do anfitrião ----------
  // items: por id do time; sem protótipo, para um id como "constructor" não achar nada herdado.
  const inbox = { tid: null, items: Object.create(null), at: 0, error: '', busy: false };

  /** Botão da tela Times que abre a janela da inscrição online. Fica amarelo quando há ficha nova. */
  function inboxBtnHtml() {
    const o = T.online || {};
    if (!o.enabled) return '<button class="btn small secondary" id="inboxBtn" data-act="openFichas">📶 Inscrição online</button>';
    if (!o.open) return '<button class="btn small secondary" id="inboxBtn" data-act="openFichas">📶 Inscrição online <span class="badge">encerrada</span></button>';
    const n = pendingOnline().length;
    return `<button class="btn small ${n ? 'accent' : 'secondary'}" id="inboxBtn" data-act="openFichas">📥 Fichas recebidas <span class="badge">${n}</span></button>`;
  }

  /** Conteúdo da janela da inscrição online. */
  function onlinePanelHtml() {
    const o = T.online || {};
    const close = '<button class="btn ghost" data-act="closeModal">Fechar</button>';
    if (!o.enabled) {
      return `<div data-panel="fichas">
        <h2>📶 Inscrição online</h2>
        <p class="small muted">O técnico preenche pelo link e envia a ficha <b>direto para este torneio</b>; você só confere e aceita. Precisa de internet para enviar e para receber. Quem não tiver o link não consegue ver nem alterar nada.</p>
        ${window.GTConta && window.GTConta.info() ? '' : '<p class="small">Para ativar, entre na sua conta do Google: os links ficam ligados a ela, e só ela muda os dados da ficha. Sem conta, continua valendo o código de resposta.</p>'}
        <div class="modal-actions">${close}${window.GTConta && window.GTConta.info() ? '<button class="btn" data-act="onlineEnable">Ativar inscrição online</button>' : '<button class="btn" data-act="login">Entrar com Google</button>'}</div>
      </div>`;
    }
    if (!o.open) {
      return `<div data-panel="fichas">
        <h2>📶 Inscrição online encerrada</h2>
        <p class="small muted">Os links não aceitam mais envios. Os técnicos ainda podem mandar o código de resposta.</p>
        <div class="modal-actions"><button class="btn ghost left" data-act="onlineDisable">Desativar</button>${close}<button class="btn" data-act="onlineReopen">Reabrir inscrições online</button></div>
      </div>`;
    }
    return `<div data-panel="fichas">
      <h2>📥 Fichas recebidas</h2>
      <div id="inboxBox" aria-live="polite">${inboxHtml()}</div>
      <p class="small muted">Atualiza sozinho enquanto a tela Times estiver aberta e com internet. Nada entra no torneio sem o seu aceite.</p>
      <div class="modal-actions">
        <button class="btn ghost left" data-act="onlineClose">Encerrar inscrições online</button>
        ${close}
        <button class="btn secondary" data-act="inboxRefresh">Atualizar</button>
      </div>
    </div>`;
  }

  /** Se a janela da inscrição online ou da arbitragem estiver aberta, redesenha com os dados atuais. */
  function refreshPanel() {
    const p = modal.open && $('[data-panel]', modalBody);
    if (!p || !T) return;
    modalBody.innerHTML = p.dataset.panel === 'arb' ? arbPanelHtml() : onlinePanelHtml();
  }

  actions.openFichas = () => { openModal(onlinePanelHtml()); if (VB.onlineOpen(T)) refreshInbox(); };
  actions.openArb = () => openModal(arbPanelHtml());

  function pendingOnline() {
    if (inbox.tid !== T.id) return [];
    return T.teams.filter((tm) => {
      const it = inbox.items[tm.id];
      return it && it.sub && tm.online && it.rev !== tm.online.rev;
    });
  }

  function inboxHtml() {
    if (inbox.tid !== T.id) return '<p class="small muted">Verificando…</p>';
    const list = pendingOnline();
    const err = inbox.error ? `<div class="notice warn small">${esc(inbox.error)}</div>` : '';
    if (!list.length) return `${err}<p class="small muted" style="margin:.2rem 0">Nenhuma ficha nova${inbox.at ? ` · conferido às ${new Date(inbox.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}.</p>`;
    return `${err}<ul class="team-list">${list.map((tm) => {
      const it = inbox.items[tm.id];
      return `<li><span class="team-name">${esc(tm.name)}</span>
        ${tm.online.acceptedAt ? '<span class="badge warn">🔄 Atualizada pelo técnico</span>' : '<span class="badge ok">Nova</span>'}
        <span class="small muted">${esc(fmtWhen(it.at))}</span><span class="spacer"></span>
        <button class="btn small" data-act="inboxView" data-id="${tm.id}">Ver</button></li>`;
    }).join('')}</ul>`;
  }

  function paintInbox() {
    if (!T || inbox.tid !== T.id) return;
    const box = $('#inboxBox');
    if (box) box.innerHTML = inboxHtml();
    const btn = $('#inboxBtn');
    if (btn) btn.outerHTML = inboxBtnHtml();
  }

  function refreshInbox() {
    const t = T;
    if (!t || !VB.onlineOpen(t)) return Promise.resolve();
    // Se já está buscando (pela atualização automática), espera essa mesma busca.
    if (!inbox.busy) inbox.busy = loadInbox(t).finally(() => { inbox.busy = null; });
    return inbox.busy;
  }

  async function loadInbox(t) {
    const teams = t.teams.filter((tm) => tm.online && tm.online.key);
    const res = await Promise.allSettled(teams.map((tm) => fbGet(tm.online.key)));
    if (inbox.tid !== t.id) inbox.items = Object.create(null);
    inbox.tid = t.id;
    inbox.error = '';
    res.forEach((r, i) => {
      const tm = teams[i];
      if (r.status === 'rejected') { inbox.error = r.reason.kind === 'offline' ? 'Sem internet: não deu para conferir as fichas agora.' : r.reason.message; return; }
      const d = r.value;
      inbox.items[tm.id] = d;
      // Ficha já tratada que ficou no servidor: apaga (só fica lá o tempo necessário).
      if (d && d.sub && d.rev === tm.online.rev) fbClear(tm.online.key, d.ut);
    });
    inbox.at = Date.now();
    if (T === t) paintInbox();
  }

  setInterval(() => {
    if (T && !aj && document.visibilityState === 'visible' && /\/times$/.test(location.hash)) refreshInbox();
  }, 30000);

  /** Dados que abrem a ficha do time pelo link curto (a chave não vai junto: ela está no link). */
  function teamInv(t, tm) {
    const inv = VB.makeInvite(t, tm);
    delete inv.k;
    return VB.encodeInvite(inv);
  }

  /** Mensagem do primeiro erro de uma lista de Promise.allSettled ('' = tudo certo). */
  function firstError(res) {
    const bad = res.find((r) => r.status === 'rejected');
    if (!bad) return '';
    return bad.reason && bad.reason.kind === 'offline' ? 'Sem internet agora. Tente de novo com conexão.' : (bad.reason && bad.reason.message) || 'Erro desconhecido.';
  }

  /**
   * Atualiza no servidor os dados que abrem as fichas (limites, Pix...). Não cria chaves novas.
   * Se não der (sem conta, outra conta, sem internet), avisa: o link continuaria com os dados antigos.
   */
  async function refreshOnlineInvs(t) {
    if (!VB.onlineOpen(t)) return;
    const teams = t.teams.filter((tm) => tm.online && tm.online.key);
    if (!teams.length) return;
    const res = await Promise.allSettled(teams.map((tm) => fbCreate(tm.online.key, teamInv(t, tm), expDay(t))));
    const err = firstError(res);
    if (err) toast(`⚠ Os links online não foram atualizados e ainda mostram os dados antigos. ${err}`);
  }

  /** Cria ou reabre os documentos online dos times. Devolve { err, renewed: [nomes com link novo] }. */
  async function createOnlineDocs(t) {
    const renewed = [];
    const res = await Promise.allSettled(t.teams.map(async (tm) => { if (await openTeamDoc(t, tm)) renewed.push(tm.name); }));
    return { err: firstError(res), renewed };
  }

  const renewedMsg = (names) => (names.length ? ` ${plural(names.length, 'time ganhou', 'times ganharam')} link novo (${names.join(', ')}): envie o novo.` : '');

  actions.onlineEnable = async (el) => {
    if (!(window.GTConta && window.GTConta.info())) { toast(LOGIN_ONLINE); actions.login(el); return; }
    if (!confirm('Ativar a inscrição online?\n\nOs técnicos enviam a ficha pelo link direto para este torneio e você aceita aqui. Precisa de internet para enviar e para receber.')) return;
    const t = T;
    t.online = { enabled: true, open: true };
    const stamp = await myStamp();
    t.teams.forEach((tm) => VB.ensureTeamKey(tm, stamp));
    commit();
    const { err, renewed } = await createOnlineDocs(t);
    save();
    toast(err ? `Inscrição online ativada, mas os links ainda não funcionam: ${err} Eles passam a funcionar quando você abrir a ficha de cada time com conexão.` : 'Inscrição online ativada. Envie o link de cada time.' + renewedMsg(renewed));
    refreshInbox();
  };

  actions.onlineClose = async () => {
    const pend = pendingOnline().length;
    if (!confirm(`Encerrar as inscrições online?\n\nOs links deixam de aceitar envios.${pend ? `\n\n⚠ ${pend} ficha(s) recebida(s) ainda não foram aceitas e serão descartadas.` : ''}`)) return;
    const t = T;
    // O link fica no servidor marcado como encerrado (sem os dados), para ninguém ocupar a chave.
    const res = await Promise.allSettled(t.teams.filter((tm) => tm.online && tm.online.key).map(fbEnd));
    const err = firstError(res);
    if (err) { toast(`Não deu para encerrar. ${err}`); return; }
    t.online.open = false;
    inbox.items = Object.create(null);
    commit();
    toast('Inscrições online encerradas.');
  };

  actions.onlineReopen = async (el) => {
    if (!(window.GTConta && window.GTConta.info())) { toast(LOGIN_ONLINE); actions.login(el); return; }
    const t = T;
    const { err, renewed } = await createOnlineDocs(t);
    if (err) { save(); toast(`Não deu para reabrir. ${err}`); return; }
    t.online.open = true;
    commit();
    toast('Inscrições online reabertas. Os links enviados voltam a funcionar.' + renewedMsg(renewed));
    refreshInbox();
  };

  actions.onlineDisable = () => {
    T.online = { enabled: false, open: false };
    commit();
  };

  // ---------- link para a arbitragem: lado do organizador ----------
  /** Conteúdo da janela do link para a arbitragem. */
  function arbPanelHtml() {
    const me = window.GTConta && window.GTConta.info();
    const a = T.arb;
    const head = '<h2>🧑‍⚖️ Link para a arbitragem</h2>';
    const close = '<button class="btn ghost" data-act="closeModal">Fechar</button>';
    if (!a && tournamentEnded(T)) {
      return `<div data-panel="arb">${head}
        <p class="small muted">O torneio terminou: o link da arbitragem sai do ar sozinho e não dá para criar outro.</p>
        <div class="modal-actions">${close}</div>
      </div>`;
    }
    if (!a) {
      return `<div data-panel="arb">${head}
        <p class="small muted">Um link só para consulta, com os times, a comissão técnica e o número e o nome dos jogadores. Não mostra data de nascimento. Atualiza sozinho quando você muda os times.</p>
        ${me ? '' : '<p class="small muted">Para criar o link, entre na sua conta do Google.</p>'}
        <div class="modal-actions">${close}${me ? '<button class="btn" data-act="arbCreate">Criar link</button>' : '<button class="btn" data-act="login">Entrar com Google</button>'}</div>
      </div>`;
    }
    const mine = me && me.uid === a.own;
    if (a.closePending && !mine) {
      return `<div data-panel="arb">${head}
        <div class="notice warn small">⚠ Os dados dos atletas foram apagados, mas este link foi criado com outra conta do Google (ou você está fora dela) e <b>continua no ar</b>, com os nomes de antes. Ele sai do ar sozinho quando você entrar com a conta que o criou.${me ? '' : ' <button class="btn small secondary" data-act="login">Entrar com Google</button>'}</div>
        <div class="modal-actions">${close}</div>
      </div>`;
    }
    return `<div data-panel="arb">${head}
      ${mine ? '' : `<div class="notice warn small">${me ? 'Este link foi criado com outra conta. Ele continua no ar, mas não atualiza por aqui.' : 'Você saiu da conta. O link continua no ar, mas só atualiza quando você entrar de novo.'}${me ? '' : ' <button class="btn small secondary" data-act="login">Entrar com Google</button>'}</div>`}
      <textarea readonly class="code-box" id="arbLink" style="min-height:56px">${esc(VB.refereeUrl(a.key, publicBase()))}</textarea>
      <p class="small muted" id="arbStatus" aria-live="polite">${arbStatusText(T)}</p>
      <div class="modal-actions">
        <button class="btn ghost left" data-act="arbClose">Encerrar link</button>
        ${close}
        <button class="btn secondary" data-act="arbCopy">Copiar link</button>
        <button class="btn" data-act="arbShare">Enviar link</button>
      </div>
    </div>`;
  }

  actions.arbCreate = async (el) => {
    const me = window.GTConta && window.GTConta.info();
    if (!me) { actions.login(el); return; }
    const t = T;
    if (t.arb || tournamentEnded(t)) return;
    // A chave leva o carimbo da conta: se o link for encerrado, ninguém mais o recria.
    t.arb = { key: VB.newKey(await myStamp()), own: me.uid };
    commit();
    try {
      await arbPut(t);
      arb.error = '';
      toast('Link criado. Envie aos árbitros.');
    } catch (e) {
      arb.error = e.kind === 'offline' ? 'offline' : e.message;
      toast(e.kind === 'offline' ? 'Sem internet agora: o link passa a funcionar quando a conexão voltar.' : e.message);
    }
    const st = $('#arbStatus');
    if (st && T === t) st.innerHTML = arbStatusText(t);
  };

  const arbMsg = (t) => `Times e jogadores de ${t.name} (só para consulta):`;
  actions.arbCopy = () => { if (T.arb) copyText(VB.refereeUrl(T.arb.key, publicBase()), 'Link copiado!'); };
  actions.arbShare = () => { if (T.arb) shareText(`${arbMsg(T)}\n\n${VB.refereeUrl(T.arb.key, publicBase())}`, `Arbitragem · ${T.name}`); };

  actions.arbClose = async () => {
    const t = T;
    if (!t.arb || !confirm('Encerrar o link da arbitragem?\n\nQuem tiver o link não vê mais os times e os jogadores. Se precisar, você cria outro depois.')) return;
    try {
      await arbDelete(t.arb.key);
    } catch (e) {
      toast(e.kind === 'offline' ? 'Sem internet: não deu para encerrar. Tente de novo com conexão.' : e.message);
      return;
    }
    delete t.arb;
    arb.error = '';
    commit();
    toast('Link da arbitragem encerrado.');
  };

  // Botão Atualizar: mostra que está buscando e só deixa buscar de novo depois de 15 s (poupa a cota gratuita).
  const INBOX_WAIT = 15000;
  actions.inboxRefresh = async (el) => {
    if (el.disabled) return;
    const label = el.innerHTML;
    el.disabled = true;
    el.innerHTML = '<span class="spin" aria-hidden="true"></span> Atualizando…';
    const t0 = Date.now();
    await refreshInbox();
    // Fica girando pelo menos um instante, para a pessoa ver que buscou.
    await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
    if (!el.isConnected) return;
    el.innerHTML = inbox.error ? 'Tentar de novo' : '✓ Atualizado';
    setTimeout(() => { if (el.isConnected) { el.disabled = false; el.innerHTML = inbox.error ? 'Tentar de novo' : label; } }, inbox.error ? 3000 : INBOX_WAIT);
  };

  actions.inboxView = (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    const it = tm && inbox.items[tm.id];
    if (!it || !it.sub) return;
    let reg;
    try { reg = VB.decodeRegistration(it.sub); } catch (e) { reg = null; }
    const reject = async () => {
      tm.online.rev = it.rev;
      commit();
      closeModal();
      fbClear(tm.online.key, it.ut);
      toast('Ficha recusada. O técnico pode corrigir e enviar de novo.');
    };
    if (!reg) {
      openModal(`<h2>Ficha de ${esc(tm.name)}</h2><div class="notice warn">A ficha recebida está incompleta ou corrompida.</div>
        <div class="modal-actions"><button class="btn ghost" data-act="closeModal">Fechar</button><button class="btn danger" data-act="inboxReject">Recusar</button></div>`, () => { actions.inboxReject = reject; });
      return;
    }
    const { players, staff } = cleanRegistration(reg);
    const checks = VB.rosterCheck(T.roster, players);
    // Confere de novo a ficha crua: um código montado à mão pode ter pulado a conferência do técnico.
    const hard = VB.rosterProblems(reg.players, reg.staff, todayIso()).concat(checks.filter((x) => x.kind !== 'min').map((x) => x.msg));
    const soft = checks.filter((x) => x.kind === 'min').map((x) => x.msg)
      .concat(players.filter((p) => VB.playerEligibility(T, p.birthDate)).map((p) => `${p.name}: ${VB.playerEligibility(T, p.birthDate)}`));
    // Hora do servidor (ut): o campo "at" é escrito pelo próprio técnico e pode ser falsificado.
    if (VB.deadlinePassed(T.roster, localDay(it.ut || it.at))) soft.push(`Enviada depois do prazo (${fmtDate(T.roster.deadline)}).`);
    if (lacksConsent(reg, players)) soft.push(NO_CONSENT);
    const diff = VB.rosterDiff(tm.players, players);
    const changes = tm.players.length ? [
      diff.added.length ? `<li>➕ Entram: ${esc(diff.added.join(', '))}</li>` : '',
      diff.removed.length ? `<li>➖ Saem: ${esc(diff.removed.join(', '))}</li>` : '',
      ...diff.changed.map((x) => `<li>✏️ ${esc(x)}</li>`),
    ].join('') || '<li>Nenhuma mudança nos jogadores.</li>' : '';
    openModal(`
      <h2>Ficha de ${esc(tm.name)}</h2>
      <p class="small muted" style="margin-top:0">${tm.online.acceptedAt ? '🔄 <b>Atualizada pelo técnico</b> · ' : ''}enviada ${esc(fmtWhen(it.at))}</p>
      ${changes ? `<h3>O que muda</h3><ul class="small diff-list">${changes}</ul>` : ''}
      ${VB.paymentOn(T) ? `<p class="small">${claimText(tm, reg)}</p>` : ''}
      ${hard.length ? `<div class="notice warn small">⛔ ${hard.map(esc).join('<br>')}<br>Recuse e peça a correção ao técnico, ou mude os limites em ⚙ Ajustes → Inscrições.</div>` : ''}
      ${soft.length ? `<div class="notice warn small">⚠ ${soft.map(esc).join('<br>')}</div>` : ''}
      ${VB.consentOf(reg) ? `<p class="small">✓ O técnico declarou ter autorização dos pais ou responsáveis pelos atletas menores (${esc(fmtWhen(VB.consentOf(reg)))}).</p>` : ''}
      <h3>Comissão técnica</h3>
      <p class="small" style="margin-top:0">${staff.length ? staff.map((x) => `${esc(x.name)} <span class="muted">(${esc(x.role)})</span>`).join(' · ') : '<span class="muted">Ninguém informado.</span>'}</p>
      <h3>Jogadores <span class="badge">${players.length}</span></h3>
      <div class="table-wrap"><table class="small inbox-table"><thead><tr><th>Nº</th><th>Nome</th><th>Nasc.</th><th>Posição</th></tr></thead><tbody>
        ${players.map((p) => `<tr><td>${p.number ?? ''}</td><td>${esc(p.name)}</td><td>${fmtDate(p.birthDate)}</td><td>${esc(p.position)}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="modal-actions">
        <button class="btn ghost" data-act="closeModal">Fechar</button>
        <button class="btn danger" data-act="inboxReject">Recusar</button>
        <button class="btn" data-act="inboxAccept" ${hard.length ? 'disabled' : ''}>Aceitar</button>
      </div>`, () => {
      actions.inboxReject = () => { if (confirm(`Recusar a ficha de ${tm.name}?`)) reject(); };
      actions.inboxAccept = () => {
        if (hard.length) return;
        tm.players = players;
        tm.staff = staff;
        tm.online.rev = it.rev;
        tm.online.acceptedAt = it.at || new Date().toISOString();
        markClaim(tm, reg);
        setConsent(tm, reg);
        commit();
        fbClear(tm.online.key, it.ut); // a ficha sai do servidor
        showImportedPdf(tm);
      };
    });
  };

  function findTeamByName(name, exceptId) {
    const n = name.trim().toLowerCase();
    return T.teams.find((x) => x.name.trim().toLowerCase() === n && x.id !== exceptId);
  }

  actions.addTeams = () => {
    // Nome até 80 letras e no máximo 256 times: acima disso o app cortaria ao abrir de novo, sem avisar.
    const lines = $('#newTeams').value.split(/\r?\n/).map((s) => s.replace(/^\s*\d+[.)-]\s*/, '').trim().slice(0, 80).trim()).filter(Boolean);
    let added = 0;
    const skipped = [];
    let full = 0;
    lines.forEach((name) => {
      if (T.teams.length >= MAX_TEAMS) { full++; return; }
      if (findTeamByName(name)) { skipped.push(name); return; }
      T.teams.push(VB.newTeam(name));
      added++;
    });
    commit();
    toast(`${plural(added, 'time adicionado', 'times adicionados')}${skipped.length ? ` · ${skipped.length} repetido(s) ignorado(s)` : ''}${full ? ` · ${full} não ${full === 1 ? 'entrou' : 'entraram'} (máximo de ${MAX_TEAMS} times)` : ''}.`);
  };
  const MAX_TEAMS = 256; // o mesmo limite do engine.js (sanitizeTournament)

  actions.removeTeam = (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    if (!tm || !confirm(`Remover "${tm.name}"?`)) return;
    if (tm.online && tm.online.key) fbDelete(tm.online.key).catch((e) => { if (e.status !== 0 || /conta/.test(e.message)) toast(e.message); });
    T.teams = T.teams.filter((x) => x.id !== tm.id);
    commit();
  };

  /** Linha de jogador. Campo que a ficha não pede vira oculto (guarda o que já havia). */
  function playerRow(p, f) {
    p = p || {};
    f = f || VB.defaultFields();
    const num = p.number == null ? '' : esc(p.number);
    return `<div class="prow">
      ${f.number ? `<input name="pnum" type="number" min="0" max="99" inputmode="numeric" placeholder="Nº" aria-label="Número da camisa" value="${num}">` : `<input name="pnum" type="hidden" value="${num}">`}
      <input name="pname" maxlength="80" placeholder="Nome do jogador" aria-label="Nome do jogador" value="${esc(p.name || '')}">
      ${f.birthDate ? `<input name="pbirth" type="date" aria-label="Data de nascimento" title="Data de nascimento" value="${esc(p.birthDate || '')}">` : `<input name="pbirth" type="hidden" value="${esc(p.birthDate || '')}">`}
      ${f.position ? `<select name="ppos" aria-label="Posição"><option value="">Posição</option>${VB.POSITIONS.map((x) => `<option ${p.position === x ? 'selected' : ''}>${x}</option>`).join('')}</select>` : `<input name="ppos" type="hidden" value="${esc(p.position || '')}">`}
      <button type="button" class="icon-btn" data-act="removeRow" aria-label="Remover jogador">✕</button>
    </div>`;
  }

  function staffRow(s) {
    s = s || {};
    return `<div class="srow">
      <input name="sname" maxlength="80" placeholder="Nome" aria-label="Nome do membro da comissão" value="${esc(s.name || '')}">
      <select name="srole" aria-label="Função">${VB.STAFF_ROLES.map((x) => `<option ${(s.role || 'Técnico') === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <button type="button" class="icon-btn" data-act="removeRow" aria-label="Remover membro">✕</button>
    </div>`;
  }

  /** Colunas da linha de jogador conforme os campos pedidos (computador e celular). */
  function rowGrid(f) {
    const cols = [f.number && '64px', '1fr', f.birthDate && '150px', f.position && '130px', '32px'].filter(Boolean).join(' ');
    const top = `${f.number ? 'num name' : 'name name'} name del`;
    const bottom = f.birthDate && f.position ? 'birth birth pos pos' : f.birthDate ? 'birth birth birth birth' : f.position ? 'pos pos pos pos' : '';
    return `--pcols:${cols};--pareas:'${top}'${bottom ? ` '${bottom}'` : ''}`;
  }

  /** Bloco de comissão técnica + jogadores, usado na edição do time e na ficha do técnico. */
  function rosterHtml(staff, players, minYear, limits, fields) {
    const f = VB.normalizeFields(fields);
    if (minYear) f.birthDate = true;
    const lt = limits ? VB.limitsText(limits) : '';
    const maxStaff = limits ? VB.normalizeLimits(limits).maxStaff : null;
    const staffList = staff && staff.length ? staff : [{ role: 'Técnico' }];
    return `
      <div class="${f.staff ? '' : 'hidden'}">
        <h3>Comissão técnica</h3>
        <div class="slist" data-max="${maxStaff || ''}">${(f.staff ? staffList : staff || []).map(staffRow).join('')}</div>
        <button type="button" class="btn small secondary" data-act="addStaffRow" style="margin-top:.4rem">+ Membro da comissão</button>
      </div>
      <h3 style="margin-top:${f.staff ? '1.1rem' : '0'}">Jogadores</h3>
      ${minYear || lt ? `<div class="notice info small">${[minYear ? `Categoria: atletas nascidos em <b>${minYear}</b> ou depois.` : '', lt ? `Inscrição: <b>${esc(lt)}</b>.` : ''].filter(Boolean).join('<br>')}</div>` : ''}
      <div class="roster-grid" style="${rowGrid(f)}">
        <div class="prow head" aria-hidden="true">${f.number ? '<span>Nº</span>' : ''}<span>Nome</span>${f.birthDate ? '<span>Nascimento</span>' : ''}${f.position ? '<span>Posição</span>' : ''}<span></span></div>
        <div class="plist" data-fields="${esc(JSON.stringify(f))}" data-max="${limits && VB.normalizeLimits(limits).maxPlayers !== null ? VB.normalizeLimits(limits).maxPlayers : ''}">${(players && players.length ? players : [{}]).map((p) => playerRow(p, f)).join('')}</div>
      </div>
      <button type="button" class="btn small secondary" data-act="addPlayerRow" style="margin-top:.4rem">+ Jogador</button>`;
  }

  /** Lê comissão e jogadores; erros impedem salvar, avisos (idade) pedem confirmação. */
  function readRoster(form, minYear) {
    const players = [];
    const staff = [];
    const errors = [];
    const warnings = [];
    $$('.plist .prow', form).forEach((row) => {
      const name = $('[name=pname]', row).value.trim();
      const numRaw = $('[name=pnum]', row).value.trim();
      const birthDate = $('[name=pbirth]', row).value;
      const position = $('[name=ppos]', row).value;
      if (!name && !numRaw && !birthDate) return;
      if (!name) { errors.push(`Camisa ${numRaw || '?'}: falta o nome do jogador.`); return; }
      const number = numRaw === '' ? null : Number(numRaw);
      const issue = VB.eligibilityByYear(minYear, birthDate);
      if (issue) warnings.push(`${name}: ${issue}`);
      players.push({ name, number, birthDate, position });
    });
    $$('.slist .srow', form).forEach((row) => {
      const name = $('[name=sname]', row).value.trim();
      if (name) staff.push({ name, role: $('[name=srole]', row).value });
    });
    // A mesma conferência que o organizador faz ao receber (camisa, datas, quantidades, nomes).
    errors.push(...VB.rosterProblems(players, staff, todayIso()));
    players.sort((a, b) => (a.number == null ? 999 : a.number) - (b.number == null ? 999 : b.number));
    return { players, staff, errors, warnings };
  }

  function confirmWarnings(warnings) {
    return !warnings.length || confirm(`Atenção:\n\n${warnings.join('\n')}\n\nSalvar mesmo assim?`);
  }

  // Limites da ficha (decisão do dono, 17/12/2026): ficam no engine.js, junto da conferência.
  const MAX_PLAYERS = VB.FORM_MAX_PLAYERS;
  const MAX_STAFF = VB.FORM_MAX_STAFF;
  actions.addPlayerRow = (el) => {
    const list = $('.plist', el.closest('form'));
    // Não abre mais linhas que o máximo do torneio (ou o do app), contando as que já existem.
    const max = Math.min(MAX_PLAYERS, list.dataset.max === '' || list.dataset.max == null ? MAX_PLAYERS : Number(list.dataset.max));
    if ($$('.prow', list).length >= max) { toast(`O máximo é de ${max} ${max === 1 ? 'jogador' : 'jogadores'}.`); return; }
    let f = null;
    try { f = VB.normalizeFields(JSON.parse(list.dataset.fields || 'null')); } catch (e) { f = null; }
    list.insertAdjacentHTML('beforeend', playerRow({}, f));
    const row = $('.prow:last-child', list);
    ($('[name=pnum]:not([type=hidden])', row) || $('[name=pname]', row)).focus();
  };

  actions.addStaffRow = (el) => {
    const list = $('.slist', el.closest('form'));
    const max = Number(list.dataset.max) || MAX_STAFF; // praia: só o técnico
    if ($$('.srow', list).length >= max) { toast(max === 1 ? 'Neste torneio, a comissão técnica é só o técnico.' : `O máximo é de ${max} pessoas na comissão técnica.`); return; }
    list.insertAdjacentHTML('beforeend', staffRow({ role: 'Assistente técnico' }));
    $('.srow:last-child [name=sname]', list).focus();
  };

  actions.removeRow = (el) => el.closest('.prow, .srow').remove();

  actions.editTeam = (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    if (!tm) return;
    const locked = T.phase !== 'setup';
    const seedOpts = ['<option value="0">Não</option>']
      .concat(T.teams.map((_, i) => `<option value="${i + 1}" ${tm.seed === i + 1 ? 'selected' : ''}>${i + 1}º</option>`)).join('');
    openModal(`
      <h2>Editar time</h2>
      <form id="fTeam">
        <div class="fields-2">
          <div class="field"><label for="tm-name">Nome</label><input id="tm-name" name="tname" maxlength="80" required value="${esc(tm.name)}"></div>
          <div class="field ${T.kind === 'fichas' ? 'hidden' : ''}">
            <label for="tm-seed">Cabeça de chave</label>
            <select id="tm-seed" name="seed" ${locked ? 'disabled' : ''}>${seedOpts}</select>
            <div class="hint">Ficam em chaves diferentes no sorteio (1º = mais forte).</div>
          </div>
        </div>
        <div class="field"><label for="tm-logo-in">Escudo (opcional)</label>
          <div class="row logo-edit">
            <span id="tm-logo-prev">${logoHtml(tm, 'big')}</span>
            <label class="btn small secondary">Escolher imagem<input type="file" accept="image/*" id="tm-logo-in" class="sr-only"></label>
            <button type="button" class="btn small ghost ${tm.logo ? '' : 'hidden'}" id="tm-logo-rm">Remover</button>
          </div></div>
        ${VB.paymentOn(T) ? `<label class="check"><input type="checkbox" id="tm-paid" ${VB.paymentStatus(T, tm) === 'paid' ? 'checked' : ''}> <span><b>Pagamento confirmado</b> (${esc(VB.fmtMoney(T.payment.amount)) || 'inscrição paga'})${tm.payment && tm.payment.claimedAt && VB.paymentStatus(T, tm) !== 'paid' ? ' <span class="muted">· o técnico informou que pagou</span>' : ''}</span></label>` : ''}
        ${rosterHtml(tm.staff, tm.players, VB.minBirthYear(T), T.roster, VB.fieldsOf(T))}
        <ul class="errors" id="teamErr"></ul>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>
          <button class="btn">Salvar</button>
        </div>
      </form>`, () => {
      const f = $('#fTeam');
      let logo = tm.logo || '';
      const paintLogo = () => {
        $('#tm-logo-prev').innerHTML = logoHtml({ name: $('#tm-name').value || tm.name, logo }, 'big');
        $('#tm-logo-rm').classList.toggle('hidden', !logo);
      };
      $('#tm-logo-in').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try { logo = await resizeLogo(file); paintLogo(); } catch (err) { toast(err.message); }
      });
      $('#tm-logo-rm').addEventListener('click', () => { logo = ''; paintLogo(); });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('#tm-name').value.trim();
        const { players, staff, errors, warnings } = readRoster(f, VB.minBirthYear(T));
        if (findTeamByName(name, tm.id)) errors.unshift('Já existe outro time com esse nome.');
        // Máximos bloqueiam; o mínimo só avisa (o anfitrião pode estar cadastrando aos poucos).
        VB.rosterCheck(T.roster, players).forEach((x) => (x.kind === 'min' ? warnings : errors).push(x.msg));
        if (errors.length) {
          $('#teamErr').innerHTML = errors.map((x) => `<li>${esc(x)}</li>`).join('');
          return;
        }
        if (!confirmWarnings(warnings)) return;
        tm.name = name;
        tm.staff = staff;
        if (logo) tm.logo = logo; else delete tm.logo;
        if ($('#tm-paid') && $('#tm-paid').checked !== (VB.paymentStatus(T, tm) === 'paid')) setPaid(tm, $('#tm-paid').checked);
        if (!locked) tm.seed = Number($('#tm-seed').value);
        tm.players = players;
        closeModal();
        commit();
      });
    });
  };

  /** Reduz a imagem para um escudo pequeno (até 128 px), guardado dentro do torneio. */
  function resizeLogo(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\//.test(file.type)) { reject(new Error('Escolha um arquivo de imagem.')); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const make = (S, type, q) => {
          const c = document.createElement('canvas');
          c.width = S;
          c.height = S;
          const k = Math.min(S / img.naturalWidth, S / img.naturalHeight);
          const w = img.naturalWidth * k;
          const h = img.naturalHeight * k;
          c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
          return c.toDataURL(type, q);
        };
        let out = make(128, 'image/webp', 0.85);
        if (!out.startsWith('data:image/webp')) out = make(128, 'image/png'); // aparelhos sem WebP
        if (!VB.isLogo(out)) out = make(96, 'image/png');
        if (!VB.isLogo(out)) out = make(64, 'image/png');
        if (VB.isLogo(out)) resolve(out); else reject(new Error('Não deu para usar esta imagem. Tente outra.'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não deu para abrir esta imagem. Tente PNG ou JPG.')); };
      img.src = url;
    });
  }

  actions.teamPdf = (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    if (!tm) return;
    downloadFile(teamPdf(tm, 'emitida pela organização'));
    toast('Ficha em PDF gerada.');
  };

  actions.importReg = () => openModal(`
    <h2>Importar ficha preenchida</h2>
    <p class="small muted">Cole abaixo o código de resposta que o técnico enviou (começa com <code>VOLEI1:</code>). Se o time já existir, a comissão técnica e os jogadores serão atualizados.</p>
    <textarea id="regIn" class="code-box" placeholder="VOLEI1:..."></textarea>
    <ul class="errors" id="regErr"></ul>
    <div class="modal-actions">
      <button class="btn ghost" data-act="closeModal">Cancelar</button>
      <button class="btn" data-act="doImportReg">Importar</button>
    </div>`, () => $('#regIn').focus());

  actions.doImportReg = () => {
    let reg;
    try {
      if ($('#regIn').value.includes('FICHA1:')) throw new Error('Esse é o código que você envia ao técnico. Cole aqui o código de resposta que ele gerar (começa com VOLEI1:).');
      reg = VB.decodeRegistration($('#regIn').value);
    } catch (e) {
      $('#regErr').innerHTML = `<li>${esc(e.message)}</li>`;
      return;
    }
    const { players, staff } = cleanRegistration(reg);
    const over = VB.rosterCheck(T.roster, players);
    const hard = VB.rosterProblems(reg.players, reg.staff, todayIso()).concat(over.filter((x) => x.kind !== 'min').map((x) => x.msg));
    if (hard.length) {
      $('#regErr').innerHTML = hard.map((x) => `<li>${esc(x)}</li>`).join('') + '<li>Peça ao técnico para corrigir a ficha ou mude os limites em ⚙ Ajustes → Inscrições.</li>';
      return;
    }
    const soft = over.map((x) => x.msg);
    // Ficha feita pelo link de outro torneio (ex.: Sub-15 colada no Sub-17, com time de mesmo nome).
    if (reg.tid && reg.tid !== T.id) {
      const other = db.tournaments.find((x) => x.id === reg.tid);
      soft.unshift(`⚠ Esta ficha foi feita para ${other ? `o torneio "${other.name}"` : 'outro torneio'}, não para "${T.name}". Confira se colou no torneio certo.`);
    }
    if (VB.deadlinePassed(T.roster, todayIso())) soft.push(`A ficha chegou depois do prazo (${fmtDate(T.roster.deadline)}).`);
    if (lacksConsent(reg, players)) soft.push(NO_CONSENT);
    if (soft.length && !confirm(`Atenção:\n\n${soft.join('\n')}\n\nImportar mesmo assim?`)) return;
    let tm = (reg.tid === T.id && T.teams.find((x) => x.id === reg.teamId)) || (reg.team.trim() ? findTeamByName(reg.team) : null);
    if (!tm && !reg.team.trim()) {
      $('#regErr').innerHTML = '<li>A ficha veio sem o nome do time. Peça ao técnico para preencher e gerar o código de novo.</li>';
      return;
    }
    if (tm) {
      if (!confirm(`Atualizar "${tm.name}" com ${plural(players.length, 'jogador', 'jogadores')}${VB.fieldsOf(T).staff ? ` e ${plural(staff.length, 'membro', 'membros')} da comissão técnica` : ''}?`)) return;
    } else {
      if (T.phase !== 'setup') {
        $('#regErr').innerHTML = `<li>O time "${esc(reg.team)}" não está cadastrado e o sorteio já foi feito.</li>`;
        return;
      }
      tm = VB.newTeam(reg.team.slice(0, 80));
      T.teams.push(tm);
    }
    tm.players = players;
    tm.staff = staff;
    markClaim(tm, reg);
    setConsent(tm, reg);
    commit();
    showImportedPdf(tm);
  };

  /** Dados da ficha recebida, limpos (tamanhos, posições e funções válidas). */
  function cleanRegistration(reg) {
    return VB.cleanRoster(reg);
  }

  function showImportedPdf(tm) {
    const players = tm.players;
    const staff = tm.staff;
    const issues = players.filter((p) => VB.playerEligibility(T, p.birthDate)).length;
    const file = teamPdf(tm, 'importada pela organização');
    openModal(`
      <h2>Inscrição importada</h2>
      <p><b>${esc(tm.name)}</b>: ${plural(players.length, 'jogador', 'jogadores')}${VB.fieldsOf(T).staff ? ` e ${plural(staff.length, 'membro', 'membros')} da comissão técnica` : ''}.</p>
      ${issues ? `<div class="notice warn small">⚠ ${plural(issues, 'jogador fora', 'jogadores fora')} da categoria.</div>` : ''}
      <p class="small muted">Baixe a ficha em PDF para deixar a inscrição registrada (dá para imprimir e colher as assinaturas). Ela também fica disponível depois, no botão <b>📄 PDF</b> do time.</p>
      <div class="modal-actions">
        <button class="btn ghost" data-act="closeModal">Fechar</button>
        ${canShareFile(file) ? '<button class="btn secondary" data-act="shareImportedPdf">Enviar PDF</button>' : ''}
        <button class="btn" data-act="downloadImportedPdf">📄 Baixar ficha em PDF</button>
      </div>`, () => {
      actions.downloadImportedPdf = () => downloadFile(file);
      actions.shareImportedPdf = () => sharePdf(file, `Ficha de inscrição · ${tm.name}`);
    });
  }

  /** Modal genérico para mostrar um código e enviá-lo (copiar / compartilhar). */
  function showCode(title, intro, code, shareMsg) {
    openModal(`
      <h2>${title}</h2>
      <p class="small muted">${intro}</p>
      <textarea readonly class="code-box" id="codeOut" style="min-height:140px">${esc(code)}</textarea>
      <p class="small muted">${code.length.toLocaleString('pt-BR')} caracteres. Envie o texto inteiro, sem cortar.</p>
      <div class="modal-actions">
        <button class="btn ghost" data-act="closeModal">Fechar</button>
        <button class="btn secondary" data-act="copyCode">Copiar</button>
        <button class="btn" data-act="shareCode">Enviar</button>
      </div>`, () => {
      $('#codeOut').addEventListener('focus', (e) => e.target.select());
      actions.copyCode = () => copyText(code, 'Código copiado!');
      actions.shareCode = () => shareText(`${shareMsg}\n\n${code}`, title);
    });
  }

  /** Base dos links de ficha: o próprio site quando o app roda publicado; senão, o GitHub Pages. */
  function publicBase() {
    const local = /^(localhost|127\.|192\.168\.|10\.|\[::1\])/.test(location.hostname);
    return location.protocol === 'https:' && !local ? location.href : VB.PUBLIC_URL;
  }

  actions.teamForm = async (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    if (!tm) return;
    const cat = VB.categoryText(T);
    // Inscrição online sem conta (torneio de antes da 0.8, ou saiu da conta): fica o link completo.
    const online = VB.onlineOpen(T) && !!(window.GTConta && window.GTConta.info());
    if (online && VB.ensureTeamKey(tm, await myStamp())) commit();
    const inv = VB.makeInvite(T, tm);
    const longLink = VB.inviteUrl(inv, publicBase());
    let link = online ? VB.shortUrl(tm.online.key, publicBase()) : longLink;
    let code = VB.encodeInvite(inv);
    const shareMsg = online
      ? `Ficha de inscrição do time ${tm.name} — ${T.name}.\nAbra o link, preencha a comissão técnica e os jogadores e toque em "Enviar inscrição" (não precisa instalar nada):`
      : `Ficha de inscrição do time ${tm.name} — ${T.name}.\nAbra o link, preencha a comissão técnica e os jogadores e me envie o código de resposta que aparecer no final (não precisa instalar nada):`;
    openModal(`
      <h2>Ficha de inscrição para técnicos · ${esc(tm.name)}</h2>
      <p class="small muted">Envie este <b>link</b> ao técnico. Ele abre a ficha no navegador do celular ou do computador, <b>sem instalar nada</b>, já com o nome do time${cat ? ` e a categoria (${esc(cat)})` : ''}${tm.players.length ? ' e os jogadores já cadastrados' : ''}. ${online
        ? 'No final ele toca em <b>Enviar inscrição</b> e a ficha chega em <b>📥 Fichas recebidas</b> para você aceitar.'
        : 'No final ele te devolve um código de resposta para colar em <b>Importar ficha preenchida</b>.'}</p>
      ${online ? '<p class="small" id="onlineStatus" aria-live="polite">⏳ Ativando o envio online deste time…</p>' : ''}
      ${!online && VB.onlineOpen(T) ? '<div class="notice warn small">Você está fora da conta: este é o link comprido, sem o Pix. Para o link curto com envio online, entre na conta do Google. <button class="btn small secondary" data-act="login">Entrar com Google</button></div>' : ''}
      <textarea readonly class="code-box" id="linkOut" style="min-height:90px">${esc(link)}</textarea>
      ${online ? '<p class="small muted">Este link é a chave do time: só quem tiver o link consegue enviar a ficha. Se ele cair em mãos erradas, <a href="#" data-act="newTeamLink">gere um novo link</a> (o antigo para de funcionar).</p>' : ''}
      <div class="modal-actions">
        <button class="btn ghost" data-act="closeModal">Fechar</button>
        <button class="btn secondary" data-act="copyFormLink">Copiar link</button>
        <button class="btn" data-act="shareFormLink">Enviar link</button>
      </div>
      <details style="margin-top:1rem">
        <summary class="small">Sem internet? Enviar como código</summary>
        <p class="small muted">Se o técnico já tem o app instalado e está sem internet, envie o código: em <b>Ficha de inscrição para técnicos</b> ele cola e a ficha abre.</p>
        <textarea readonly class="code-box" id="codeOut" style="min-height:90px">${esc(code)}</textarea>
        <div class="row" style="margin-top:.5rem">
          <button class="btn secondary small" data-act="copyCode">Copiar código</button>
          <button class="btn small" data-act="shareCode">Enviar código</button>
        </div>
      </details>`, () => {
      $('#linkOut').addEventListener('focus', (e) => e.target.select());
      $('#codeOut').addEventListener('focus', (e) => e.target.select());
      if (online) {
        const t = T;
        openTeamDoc(t, tm).then((renewed) => {
          if (renewed) {
            // A chave antiga não valia mais no servidor: o time ganhou um link novo.
            save();
            link = VB.shortUrl(tm.online.key, publicBase());
            code = VB.encodeInvite(VB.makeInvite(t, tm)); // o código leva a chave nova
            const out = $('#linkOut');
            if (out) out.value = link;
            const co = $('#codeOut');
            if (co) co.value = code;
          }
          const st = $('#onlineStatus');
          if (st) st.innerHTML = renewed ? '✅ Envio online ativo, com um <b>link novo</b> (o antigo não funciona mais): envie este.' : '✅ Envio online ativo para este time.';
        }).catch((e) => {
          // Sem o documento no servidor o link curto não abre: usa o link completo (funciona sem servidor).
          link = longLink;
          const out = $('#linkOut');
          if (out) out.value = link;
          const st = $('#onlineStatus');
          if (st) st.innerHTML = `⚠ ${e.kind === 'offline' ? 'Sem internet agora' : esc(e.message)}: este é o link completo, que abre a ficha mesmo assim. O envio online só passa a funcionar depois que você abrir esta tela com conexão; até lá o técnico pode mandar o código de resposta.`;
        });
        actions.newTeamLink = async () => {
          if (!confirm(`Gerar um novo link para ${tm.name}?\n\nO link antigo para de funcionar; envie o novo ao técnico.`)) return;
          const old = tm.online.key;
          const stamp = await myStamp();
          if (!stamp) { toast(LOGIN_ONLINE); return; }
          try { await fbDelete(old); } catch (e) { toast(e.kind === 'offline' ? 'Sem internet: não deu para desativar o link antigo. Tente de novo com conexão.' : e.message); return; }
          tm.online = { key: VB.newKey(stamp), rev: tm.online.rev, acceptedAt: tm.online.acceptedAt };
          commit();
          actions.teamForm(el);
          toast('Novo link gerado. O antigo não funciona mais.');
        };
      }
      actions.copyFormLink = () => copyText(link, 'Link copiado!');
      actions.shareFormLink = () => shareText(`${shareMsg}\n\n${link}`, `Ficha de inscrição · ${tm.name}`);
      actions.copyCode = () => copyText(code, 'Código copiado!');
      actions.shareCode = () => shareText(`Ficha de inscrição do time ${tm.name} — ${T.name}. Abra o app G-Torneio > Ficha de inscrição para técnicos e cole o código abaixo:\n\n${code}`, `Ficha de inscrição · ${tm.name}`);
    });
  };

  // ---------- sorteio / chaves ----------
  function groupSizes(n, G) {
    const base = Math.floor(n / G);
    const extra = n % G;
    return Array.from({ length: G }, (_, i) => base + (i < extra ? 1 : 0));
  }

  function formatPreview() {
    const n = T.teams.length;
    const f = T.format;
    const G = Math.max(1, Math.min(f.numGroups, Math.floor(n / 2) || 1));
    const sizes = groupSizes(n, G);
    const games = sizes.reduce((s, k) => s + (k * (k - 1)) / 2, 0) * (T.settings.doubleRound ? 2 : 1);
    const parts = [];
    if (G === 1) parts.push(`${n} times em tabela única (todos contra todos)`);
    else {
      const distinct = Array.from(new Set(sizes)).sort((a, b) => b - a).map((k) => `${sizes.filter((x) => x === k).length} de ${k}`).join(' e ');
      parts.push(`${n} times → ${G} chaves (${distinct} times)`);
    }
    parts.push(`${games} jogos nessa fase`);
    let warn = '';
    if (f.knockout) {
      const Q = Math.min(n, G * f.qualifyPerGroup + f.extraQualifiers);
      if (Q < 2) warn = 'Para ter mata-mata, classifique pelo menos 2 times.';
      else {
        let P = 1;
        while (P < Q) P *= 2;
        const R = Math.log2(P);
        const rn = VB.roundName(0, R).toLowerCase();
        const prep = /^(quartas|oitavas)/.test(rn) ? 'nas' : 'na';
        parts.push(`${Q} classificados → mata-mata começa ${prep} ${rn}${P > Q ? ` (${P - Q} com folga na 1ª fase)` : ''}`);
      }
      if (f.extraQualifiers > 0 && G === 1) warn = 'Com uma única chave, "melhores de fora" não se aplica: aumente os classificados por chave.';
    }
    return { text: parts.join(' · '), warn };
  }

  function renderChaves() {
    if (T.format.type === 'knockout') return renderKoDraw();
    const n = T.teams.length;
    const f = T.format;
    if (T.phase === 'setup') {
      const pv = formatPreview();
      return `
        <div class="card">
          <h2>Formato e sorteio</h2>
          <div class="fields-3">
            <div class="field"><label for="f-g">Número de chaves</label>
              <input id="f-g" type="number" min="1" max="${Math.max(1, Math.floor(n / 2))}" value="${f.numGroups}" data-change="set" data-obj="format" data-key="numGroups" data-num>
              <div class="hint">1 = todos contra todos</div></div>
            <div class="field"><label for="f-q">Classificados por chave</label>
              <input id="f-q" type="number" min="0" value="${f.qualifyPerGroup}" data-change="set" data-obj="format" data-key="qualifyPerGroup" data-num ${f.knockout ? '' : 'disabled'}></div>
            <div class="field"><label for="f-e">Melhores entre os de fora</label>
              <input id="f-e" type="number" min="0" value="${f.extraQualifiers}" data-change="set" data-obj="format" data-key="extraQualifiers" data-num ${f.knockout ? '' : 'disabled'}>
              <div class="hint">Ex.: 1 = o melhor 3º colocado de todas as chaves também passa.</div></div>
          </div>
          <label class="check"><input type="checkbox" ${f.knockout ? 'checked' : ''} data-change="set" data-obj="format" data-key="knockout"> Fase final em mata-mata</label>
          <label class="check"><input type="checkbox" ${T.settings.doubleRound ? 'checked' : ''} data-change="set" data-obj="settings" data-key="doubleRound"> Turno e returno (cada confronto acontece 2 vezes)</label>
          <div class="notice info" style="margin-top:1rem">${esc(pv.text)}</div>
          ${VB.unpaidTeams(T).length ? `<div class="notice warn small">💰 ${plural(VB.unpaidTeams(T).length, 'time ainda não tem', 'times ainda não têm')} pagamento confirmado: ${esc(VB.unpaidTeams(T).map((x) => x.name).join(', '))}. Dá para sortear assim mesmo.</div>` : ''}
          ${pv.warn ? `<div class="notice">${esc(pv.warn)}</div>` : ''}
          <p class="small muted">Os classificados por chave e a repescagem ainda podem ser ajustados depois, na aba Classificação, antes de gerar o mata-mata. Times marcados como cabeça de chave são separados no sorteio.</p>
          <button class="btn accent block" data-act="draw" ${n < 2 ? 'disabled' : ''}>🎲 Sortear ${f.numGroups > 1 ? 'chaves' : 'tabela'}</button>
          ${n >= 2 && f.numGroups > 1 ? '<button class="btn secondary block" style="margin-top:.5rem" data-act="manualKeys">✋ Montar as chaves eu mesmo</button>' : ''}
          ${n < 2 ? '<p class="small muted">Cadastre pelo menos 2 times.</p>' : ''}
        </div>`;
    }
    const locked = VB.hasResults(T.matches.filter((m) => m.stage === 'group'));
    const editing = !locked && keysEditing();
    const G = T.groups.length;
    const cards = T.groups.map((g, gi) => `
      <div class="card group-card">
        <h3>${esc(g.name)} <span class="badge">${g.teamIds.length}</span></h3>
        <ul class="team-list">${g.teamIds.map((id, pos) => {
          const tm = T.teams.find((x) => x.id === id);
          const delay = ui.justDrawn ? `style="animation-delay:${(pos * G + gi) * 0.18}s"` : '';
          const move = !editing || G < 2 ? '' : `<select class="no-print" style="width:auto;min-height:32px;padding:.2rem" aria-label="Mover ${esc(tm.name)}" data-change="moveTeam" data-id="${id}">
              ${T.groups.map((x, i) => `<option value="${i}" ${i === gi ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
          return `<li ${delay}><span class="team-name">${tn(tm.id)}</span>${tm.seed ? `<span class="badge seed">CC ${tm.seed}</span>` : ''}${move}</li>`;
        }).join('')}</ul>
      </div>`).join('');
    return `
      <div class="row no-print" style="margin-bottom:1rem">
        <h2 style="margin:0">${G > 1 ? 'Chaves' : 'Tabela'}</h2><span class="spacer"></span>
        ${keysButtons(locked, editing)}
        ${editing ? '' : `<button class="btn ghost" data-act="print">Imprimir</button>
        <a class="btn" href="#/t/${T.id}/jogos">Ver jogos →</a>`}
      </div>
      ${keysNotice(locked, editing, G > 1 ? 'Mova os times entre as chaves ou sorteie de novo. Os jogos são refeitos a cada mudança.' : 'Dá para sortear a tabela de novo.')}
      <div class="grid">${cards}</div>`;
  }

  // ---------- chaves bloqueadas depois do sorteio ----------
  // Depois do sorteio as chaves ficam bloqueadas. Para mudar: Editar chaves (com confirmação) → Salvar ou Cancelar.
  const keysEditing = () => !!(ui.keysEdit && ui.keysEdit.tid === T.id);
  const keysSnap = (t) => JSON.stringify({ phase: t.phase, groups: t.groups, matches: t.matches, bracket: t.bracket, manualOrder: t.settings.manualOrder });

  function keysButtons(locked, editing) {
    if (locked) return '';
    if (!editing) return '<button class="btn secondary" data-act="keysEdit">✏️ Editar chaves</button>';
    return `<button class="btn secondary" data-act="draw">🎲 Sortear novamente</button>
      <button class="btn ghost" data-act="keysCancel">Cancelar</button>
      <button class="btn" data-act="keysSave">✓ Salvar chaves</button>`;
  }

  function keysNotice(locked, editing, how) {
    if (locked) return '<p class="small muted no-print">Já há resultados lançados: as chaves não mudam mais.</p>';
    if (editing) return `<div class="notice warn no-print">✏️ <b>Editando as chaves.</b> ${how} No fim, toque em <b>Salvar chaves</b>; para voltar como estava, <b>Cancelar</b>.</div>`;
    return '<p class="small muted no-print">🔒 Chaves salvas e bloqueadas. Para mudar antes do primeiro resultado, toque em <b>Editar chaves</b>.</p>';
  }

  actions.keysEdit = () => {
    if (!confirm('Editar as chaves?\n\nVocê poderá mover times entre as chaves ou sortear de novo, e os jogos serão refeitos. No fim, toque em Salvar chaves.')) return;
    ui.keysEdit = { tid: T.id, snap: keysSnap(T) };
    render();
  };

  actions.keysSave = () => {
    if (!confirm('Salvar as chaves assim?\n\nDepois de salvar, a edição fica bloqueada até você tocar em Editar chaves de novo.')) return;
    ui.keysEdit = null;
    commit();
    toast('Chaves salvas.');
  };

  actions.keysCancel = () => {
    const k = ui.keysEdit;
    if (!k) return;
    const changed = keysSnap(T) !== k.snap;
    if (changed && !confirm('Descartar as mudanças nas chaves?\n\nAs chaves voltam a ficar como estavam antes de você tocar em Editar.')) return;
    if (changed) {
      const s = JSON.parse(k.snap);
      T.phase = s.phase; T.groups = s.groups; T.matches = s.matches; T.bracket = s.bracket; T.settings.manualOrder = s.manualOrder;
    }
    ui.keysEdit = null;
    commit();
    if (changed) toast('Mudanças descartadas.');
  };

  actions.manualKeys = () => {
    const snap = keysSnap(T);
    VB.startGroups(T, null, true);
    ui.keysEdit = { tid: T.id, snap };
    commit();
    toast('Os times foram colocados nas chaves na ordem da lista. Mova cada um para a chave certa e salve.');
  };

  function renderKoDraw() {
    const n = T.teams.length;
    if (!T.bracket) {
      let P = 1;
      while (P < n) P *= 2;
      return `
        <div class="card">
          <h2>Sorteio do mata-mata</h2>
          <p>${n} times → chave de ${P}${P > n ? ` (${P - n} time(s) com folga na 1ª fase — os cabeças de chave primeiro)` : ''}.</p>
          <label class="check"><input type="checkbox" ${T.format.thirdPlace ? 'checked' : ''} data-change="set" data-obj="format" data-key="thirdPlace"> Disputa de 3º lugar</label>
          <p class="small muted">Os cabeças de chave (marcados em Times → Editar) são posicionados para só se enfrentarem nas fases finais. Os demais são sorteados.</p>
          ${VB.unpaidTeams(T).length ? `<div class="notice warn small">💰 ${plural(VB.unpaidTeams(T).length, 'time ainda não tem', 'times ainda não têm')} pagamento confirmado: ${esc(VB.unpaidTeams(T).map((x) => x.name).join(', '))}. Dá para sortear assim mesmo.</div>` : ''}
          <button class="btn accent block" data-act="draw" ${n < 2 ? 'disabled' : ''}>🎲 Sortear mata-mata</button>
        </div>`;
    }
    const locked = VB.hasResults(T.matches);
    const editing = !locked && keysEditing();
    const first = T.bracket.rounds[0].map((id) => T.matches.find((m) => m.id === id));
    return `
      <div class="row" style="margin-bottom:1rem">
        <h2 style="margin:0">Confrontos sorteados</h2><span class="spacer"></span>
        ${keysButtons(locked, editing)}
        ${editing ? '' : `<a class="btn" href="#/t/${T.id}/matamata">Ver chaveamento →</a>`}
      </div>
      ${keysNotice(locked, editing, 'Dá para sortear os confrontos de novo.')}
      <div class="card"><ul class="team-list">${first.map((m, i) => `<li ${ui.justDrawn ? `style="animation:pop .35s ease both;animation-delay:${i * 0.25}s"` : ''}>
        <span class="team-name">${m.a ? tn(m.a) : '<i class="muted">folga</i>'}</span><b class="muted">x</b>
        <span class="team-name" style="text-align:right">${m.b ? tn(m.b, true) : '<i class="muted">folga</i>'}</span></li>`).join('')}</ul></div>`;
  }

  actions.draw = () => {
    const unpaid = T.phase === 'setup' ? VB.unpaidTeams(T) : [];
    if (unpaid.length && !confirm(`${plural(unpaid.length, 'time está', 'times estão')} sem pagamento confirmado:\n\n${unpaid.map((x) => '• ' + x.name).join('\n')}\n\nSortear mesmo assim?`)) return;
    if (T.phase !== 'setup' && !keysEditing()) return; // depois do sorteio, só com Editar chaves
    if (T.phase !== 'setup' && !confirm('Refazer o sorteio? Os confrontos atuais serão descartados.')) return;
    if (T.phase === 'setup') ui.keysEdit = null; // primeiro sorteio: as chaves já nascem bloqueadas
    if (T.format.type === 'knockout') VB.startKnockoutOnly(T);
    else VB.startGroups(T);
    ui.justDrawn = true;
    commit();
    ui.justDrawn = false;
    toast('Sorteio realizado!');
  };

  changes.moveTeam = (el) => {
    if (!keysEditing()) return;
    VB.moveTeam(T, el.dataset.id, Number(el.value));
    commit();
    toast('Time movido e jogos refeitos.');
  };

  actions.print = () => window.print();

  // ---------- jogos ----------
  function matchCard(m, label, flag, still) {
    const r = VB.summary(T, m);
    const nameA = m.a ? tn(m.a) : '<span class="muted">A definir</span>';
    const nameB = m.b ? tn(m.b, true) : '<span class="muted">A definir</span>';
    const scored = r.finished || r.started;
    const partials = m.wo ? `W.O. (${esc(teamName(m.wo === 'a' ? m.a : m.b))} ausente)` : (m.sets || []).map((s) => `${esc(s[0])}-${esc(s[1])}`).join(' · ');
    const where = [m.court && `Quadra ${esc(m.court)}`, m.time && esc(m.time)].filter(Boolean).join(' · ');
    const inner = `${label ? `<span class="mlabel">${label}${flag ? ` <span class="b2b">⚠ ${esc(flag)}</span>` : ''}</span>` : ''}
      <span class="t ${r.winner === m.a && m.a ? 'win' : ''}">${nameA}</span>
      <span class="score ${scored ? '' : 'pending'}">${scored ? `${r.setsA} x ${r.setsB}` : 'x'}</span>
      <span class="t b ${r.winner === m.b && m.b ? 'win' : ''}">${nameB}</span>
      ${where || partials || (r.errors.length && r.started) ? `<span class="meta"><span>${where}</span><span>${partials}${r.started && !r.finished && !m.wo ? ' (em andamento)' : ''}</span></span>` : ''}`;
    if (m.a && m.b && !still) return `<button class="match" data-act="score" data-id="${m.id}" title="Lançar resultado">${inner}</button>`;
    return `<div class="match" style="cursor:default">${inner}</div>`;
  }

  function renderJogos() {
    if (T.phase === 'setup') {
      return `<div class="card empty">Os jogos aparecem depois do sorteio.<br><br><a class="btn" href="#/t/${T.id}/chaves">Ir para o sorteio</a></div>`;
    }
    const s = T.settings;
    const real = T.matches.filter((m) => !m.bye && (m.a || m.b || m.stage === 'ko'));
    const done = real.filter((m) => VB.summary(T, m).finished).length;
    const pct = real.length ? Math.round((done / real.length) * 100) : 0;
    const keep = (m) => ui.reorder || !ui.pendingOnly || !VB.summary(T, m).finished;
    const chips = [['all', 'Todos']];
    if (T.groups.length > 1) T.groups.forEach((g, i) => chips.push(['g' + i, g.name]));
    if (T.bracket) chips.push(['ko', 'Mata-mata']);
    const f = ui.gameFilter;
    let html = '';

    const mixed = T.settings.gameOrder === 'mixed' && T.groups.length;
    let b2bNote = '';
    if (mixed) {
      const { order, backToBack, manual } = VB.orderGroupMatches(T);
      const prevOf = new Map(order.map((m, i) => [m.id, order[i - 1]]));
      const reorder = ui.reorder;
      // Mudando a ordem, mostra todos os jogos (os filtros esconderiam vizinhos).
      const list = order.map((m, i) => [m, i + 1]).filter(([m]) => reorder || ((f === 'all' || f === 'g' + m.group) && keep(m)));
      const N = order.length;
      const card = ([m, n]) => {
        let flag = '';
        if (backToBack.has(m.id)) {
          const p = prevOf.get(m.id);
          const same = [m.a, m.b].filter((id) => p && (p.a === id || p.b === id)).map(teamName);
          flag = `${same.join(' e ')} joga${same.length > 1 ? 'm' : ''} em seguida`;
        }
        const c = matchCard(m, `Jogo ${n} · ${T.groups.length > 1 ? esc(T.groups[m.group].name) + ' · ' : ''}Rodada ${m.round + 1}`, flag, reorder);
        if (!reorder) return c;
        const nm = `${teamName(m.a)} x ${teamName(m.b)}`;
        return `<div class="ro-item">${c}<div class="ro-ctrl">
          <button type="button" class="icon-btn" data-act="gameMove" data-id="${m.id}" data-to="${n - 2}" ${n === 1 ? 'disabled' : ''} aria-label="Subir ${esc(nm)} (jogo ${n})" title="Subir">↑</button>
          <button type="button" class="icon-btn" data-act="gameMove" data-id="${m.id}" data-to="${n}" ${n === N ? 'disabled' : ''} aria-label="Descer ${esc(nm)}" title="Descer">↓</button>
        </div></div>`;
      };
      if (list.length) html += `<div class="round-title">Ordem dos jogos</div>` + list.map(card).join('');
      if (reorder) {
        b2bNote = `${manual ? '<p class="small muted" style="margin:.2rem 0">Sequência ajustada à mão. <button class="link-btn" data-act="gameOrderAuto">Voltar à automática</button></p>' : ''}
          ${backToBack.size ? `<p class="small" style="margin:.2rem 0;color:var(--warn)">⚠ ${plural(backToBack.size, 'jogo tem', 'jogos têm')} um time jogando duas vezes seguidas.</p>` : ''}`;
      }
    }
    if (T.groups.length && !mixed) {
      T.groups.forEach((g, gi) => {
        if (!ui.reorder && f !== 'all' && f !== 'g' + gi) return;
        const ms = T.matches.filter((m) => m.stage === 'group' && m.group === gi);
        const rounds = Array.from(new Set(ms.map((m) => m.round))).sort((a, b) => a - b);
        let block = '';
        rounds.forEach((r) => {
          const list = ms.filter((m) => m.round === r && keep(m));
          if (list.length) block += `<div class="round-title">${T.groups.length > 1 ? esc(g.name) + ' · ' : ''}Rodada ${r + 1}</div>${list.map((m) => matchCard(m)).join('')}`;
        });
        html += block;
      });
    }
    if (T.bracket && (f === 'all' || f === 'ko')) {
      const R = T.bracket.rounds.length;
      T.bracket.rounds.forEach((ids, ri) => {
        const list = ids.map((id) => T.matches.find((m) => m.id === id)).filter((m) => !m.bye && keep(m));
        if (list.length) html += `<div class="round-title">${VB.roundName(ri, R)}</div>${list.map((m) => matchCard(m)).join('')}`;
      });
      if (T.bracket.thirdId) {
        const m = T.matches.find((x) => x.id === T.bracket.thirdId);
        if (keep(m)) html += `<div class="round-title">Disputa de 3º lugar</div>${matchCard(m)}`;
      }
    }
    return `
      ${T.settings.startTime ? `<p class="print-only"><b>Início dos jogos: ${esc(T.settings.startTime)}</b></p>` : ''}
      <div class="card no-print" style="padding:.75rem 1rem">
        <div class="row"><b>${done} de ${real.length} jogos concluídos</b>${T.settings.startTime ? `<span class="badge">Início ${esc(T.settings.startTime)}</span>` : ''}<span class="spacer"></span>
          ${ui.reorder ? '<button class="btn small" data-act="gameReorder">Concluir</button>' : `
          <label class="check small"><input type="checkbox" data-change="pendingOnly" ${ui.pendingOnly ? 'checked' : ''}> Só pendentes</label>
          <button class="btn small ghost" data-act="print">Imprimir</button>
          ${T.groups.length ? '<button class="btn small secondary" data-act="gameReorder">✏️ Editar sequência</button>' : ''}`}
        </div>
        <div class="progress"><div style="width:${pct}%"></div></div>
        ${T.groups.length && ui.reorder ? `<div class="row order-row">
          <span class="og"><label class="small" for="g-order">Ordem</label>
          <select id="g-order" data-change="set" data-obj="settings" data-key="gameOrder" style="width:auto">
            <option value="group" ${T.settings.gameOrder !== 'mixed' ? 'selected' : ''}>${T.groups.length > 1 ? 'Por chave e rodada' : 'Por rodada'}</option>
            <option value="mixed" ${T.settings.gameOrder === 'mixed' ? 'selected' : ''}>${T.groups.length > 1 ? 'Intercalada (jogo 1, 2, 3…)' : 'Numerada (jogo 1, 2, 3…)'}</option>
          </select></span>
          <span class="og"><label class="small" for="g-start">Início</label>
          <input id="g-start" type="time" value="${esc(T.settings.startTime)}" data-change="set" data-obj="settings" data-key="startTime" style="width:auto" aria-describedby="g-start-h">
          <span class="small muted" id="g-start-h">opcional</span></span>
        </div>
        ${T.settings.gameOrder === 'mixed' ? '<p class="small muted" style="margin:.2rem 0">Use ↑ ↓ nos jogos para mudar a sequência.</p>' : '<p class="small muted" style="margin:.2rem 0">Para mudar a sequência jogo a jogo, escolha a ordem numerada.</p>'}
        ${b2bNote}` : ''}
        ${chips.length > 1 && !ui.reorder ? `<div class="filters" style="margin:0">${chips.map(([k, l]) => `<button class="chip ${f === k ? 'active' : ''}" data-act="gameFilter" data-f="${k}">${esc(l)}</button>`).join('')}</div>` : ''}
      </div>
      ${html || '<div class="card empty">Nenhum jogo pendente aqui. 🎉</div>'}`;
  }

  actions.gameReorder = () => { ui.reorder = !ui.reorder; render(); };
  actions.gameOrderAuto = () => {
    if (!confirm('Voltar à ordem automática? A ordem que você montou será descartada.')) return;
    T.settings.manualOrder = null;
    commit();
    toast('Ordem automática restaurada.');
  };

  /** Move o jogo e devolve o foco à mesma seta (ou à outra, se esta ficou desativada). */
  actions.gameMove = (el) => {
    const id = el.dataset.id;
    const up = /^Subir/.test(el.getAttribute('aria-label') || '');
    if (!VB.moveGame(T, id, Number(el.dataset.to))) return;
    commit();
    const btns = $$(`[data-act="gameMove"][data-id="${id}"]`);
    const target = btns[up ? 0 : 1];
    (target && !target.disabled ? target : btns.find((b) => !b.disabled) || null)?.focus();
  };

  actions.gameFilter = (el) => { ui.gameFilter = el.dataset.f; render(); };
  changes.pendingOnly = (el) => { ui.pendingOnly = el.checked; render(); };

  // ---------- placar ----------
  actions.score = (el) => {
    const m = T.matches.find((x) => x.id === el.dataset.id);
    if (!m || !m.a || !m.b) return;
    const s = VB.rulesFor(T, m);
    const N = VB.maxSets(s);
    const A = esc(teamName(m.a));
    const B = esc(teamName(m.b));
    let rows = '';
    for (let i = 0; i < N; i++) {
      const v = (m.sets || [])[i] || ['', ''];
      rows += `<span class="small muted">${i + 1}º set${VB.isTiebreakSet(i, s) ? '<br>(tie-break)' : ''}</span>
        <input type="number" min="0" inputmode="numeric" data-set="${i}" data-side="0" value="${esc(v[0])}" aria-label="${A}, ${i + 1}º set">
        <input type="number" min="0" inputmode="numeric" data-set="${i}" data-side="1" value="${esc(v[1])}" aria-label="${B}, ${i + 1}º set">`;
    }
    const target = s.setsToWin === 1 ? `set único de ${s.setPoints}` : `melhor de ${N} sets (${s.setPoints} pontos${s.setsToWin > 1 ? `, tie-break de ${s.tiebreakPoints}` : ''})`;
    openModal(`
      <h2 style="text-align:center">${A} <span class="muted">x</span> ${B}</h2>
      <p class="small muted" style="text-align:center;margin-top:0">${target}</p>
      <div class="score-grid">
        <span></span><span class="hdr">${A}</span><span class="hdr">${B}</span>
        ${rows}
      </div>
      <div class="score-summary" id="scSum"></div>
      <ul class="errors" id="scErr"></ul>
      <details style="margin-top:.75rem" ${m.wo || m.court || m.time ? 'open' : ''}>
        <summary class="small" style="cursor:pointer">W.O., quadra e horário</summary>
        <div class="fields-3" style="margin-top:.5rem">
          <div class="field"><label for="sc-wo">W.O.</label><select id="sc-wo">
            <option value="">Não</option>
            <option value="a" ${m.wo === 'a' ? 'selected' : ''}>${A} não compareceu</option>
            <option value="b" ${m.wo === 'b' ? 'selected' : ''}>${B} não compareceu</option></select></div>
          <div class="field"><label for="sc-court">Quadra</label><input id="sc-court" maxlength="40" value="${esc(m.court)}"></div>
          <div class="field"><label for="sc-time">Horário</label><input id="sc-time" type="time" value="${esc(m.time)}"></div>
        </div>
      </details>
      <div class="modal-actions">
        ${VB.summary(T, m).started ? '<button class="btn ghost" data-act="clearScore" style="margin-right:auto">Limpar resultado</button>' : ''}
        <button class="btn ghost" data-act="closeModal">Cancelar</button>
        <button class="btn" data-act="saveScore">Salvar</button>
      </div>`, () => {
      const update = () => {
        const tmp = readScore(m);
        const r = VB.matchSummary(tmp, s);
        $('#scSum').innerHTML = `${r.setsA} <span class="muted">x</span> ${r.setsB}` +
          (r.finished ? `<div class="small" style="color:var(--ok)">Vitória de ${esc(teamName(r.winner))}${tmp.wo ? ' por W.O.' : ''}</div>` : (r.started ? '<div class="small muted">em andamento</div>' : ''));
        $('#scErr').innerHTML = r.errors.map((x) => `<li>${esc(x)}</li>`).join('');
        $$('.score-grid input').forEach((inp) => { inp.disabled = !!tmp.wo; });
      };
      $('.score-grid').addEventListener('input', update);
      $('#sc-wo').addEventListener('change', update);
      update();
      const firstEmpty = $$('.score-grid input').find((x) => x.value === '');
      if (firstEmpty && !m.wo) firstEmpty.focus();
      actions.saveScore = () => saveScore(m);
      actions.clearScore = () => clearScore(m);
    });
  };

  function readScore(m) {
    const sets = [];
    $$('.score-grid input').forEach((inp) => {
      const i = Number(inp.dataset.set);
      sets[i] = sets[i] || ['', ''];
      sets[i][Number(inp.dataset.side)] = inp.value === '' ? '' : Number(inp.value);
    });
    while (sets.length && sets[sets.length - 1][0] === '' && sets[sets.length - 1][1] === '') sets.pop();
    return { a: m.a, b: m.b, sets, wo: $('#sc-wo').value || null };
  }

  /** Jogos do mata-mata que dependem deste e já têm resultado. */
  function downstreamWithResults(m) {
    if (m.stage !== 'ko') return [];
    return T.matches.filter((x) => x.stage === 'ko' && x.round > m.round && VB.hasResults([x]) && (x.srcA && x.srcA.m === m.id || x.srcB && x.srcB.m === m.id));
  }

  function saveScore(m) {
    const s = VB.rulesFor(T, m);
    const tmp = readScore(m);
    const r = VB.matchSummary(tmp, s);
    if (r.errors.length && !tmp.wo) {
      toast('Corrija o placar antes de salvar.');
      return;
    }
    const old = VB.summary(T, m);
    if (old.winner && old.winner !== r.winner && downstreamWithResults(m).length &&
      !confirm('Mudar o vencedor vai apagar o resultado do jogo seguinte no mata-mata. Continuar?')) return;
    m.sets = tmp.wo ? [] : tmp.sets;
    m.wo = tmp.wo;
    m.court = $('#sc-court').value.trim();
    m.time = $('#sc-time').value;
    VB.propagate(T);
    closeModal();
    commit();
    toast(r.finished ? 'Resultado salvo.' : 'Placar parcial salvo.');
  }

  function clearScore(m) {
    if (downstreamWithResults(m).length && !confirm('Limpar este resultado também apaga o jogo seguinte no mata-mata. Continuar?')) return;
    if (!confirm('Apagar o resultado deste jogo?')) return;
    m.sets = [];
    m.wo = null;
    VB.propagate(T);
    closeModal();
    commit();
    toast('Resultado apagado.');
  }

  // ---------- classificação ----------
  function statsCells(r) {
    return `<td>${r.played}</td><td>${r.wins}</td><td>${r.losses}</td><td class="pts">${r.matchPoints}</td>
      <td>${r.setsWon}:${r.setsLost}</td><td>${fmtRatio(r.setRatio)}</td><td>${r.pointsWon}:${r.pointsLost}</td><td>${fmtRatio(r.pointRatio)}</td><td>${r.pointDiff > 0 ? '+' : ''}${r.pointDiff}</td>`;
  }

  const CROSS_ABBR = { winPct: '%V', mpPerMatch: 'P/J', setRatio: 'SA', pointRatio: 'PA', setDiffPerMatch: 'SS/J', pointDiffPerMatch: 'SP/J' };

  function fmtCross(k, v) {
    if (k === 'winPct') return Math.round(v * 100) + '%';
    if (k === 'setRatio' || k === 'pointRatio') return fmtRatio(v);
    const t = v.toFixed(2).replace('.', ',');
    return (k.endsWith('DiffPerMatch') && v > 0 ? '+' : '') + t;
  }

  const STATS_HEAD = '<th title="Jogos">J</th><th title="Vitórias">V</th><th title="Derrotas">D</th><th title="Pontos na tabela">Pts</th><th title="Sets ganhos:perdidos">Sets</th><th title="Sets average">SA</th><th title="Pontos ganhos:perdidos">Pontos</th><th title="Pontos average">PA</th><th title="Saldo de pontos">SP</th>';

  function renderClassificacao() {
    if (T.phase === 'setup' || !T.groups.length) {
      return `<div class="card empty">A classificação aparece depois do sorteio.<br><br><a class="btn" href="#/t/${T.id}/chaves">Ir para o sorteio</a></div>`;
    }
    const f = T.format;
    const q = VB.qualification(T);
    const ko = f.knockout;
    const qualified = new Set(ko ? q.direct.map((r) => r.id) : []);
    const extras = new Set(ko ? q.extras.map((r) => r.id) : []);
    const groupMatches = T.matches.filter((m) => m.stage === 'group');
    const pending = groupMatches.filter((m) => !VB.summary(T, m).finished).length;
    const koLocked = T.bracket && VB.hasResults(T.matches.filter((m) => m.stage === 'ko'));

    const tables = q.groups.map((g) => `
      <div class="card">
        ${q.groups.length > 1 ? `<h3>${esc(g.name)}</h3>` : ''}
        <div class="table-wrap"><table class="standings">
          <thead><tr><th>#</th><th class="name">Time</th>${STATS_HEAD}</tr></thead>
          <tbody>${g.rows.map((r, i) => `<tr class="${qualified.has(r.id) ? 'q' : extras.has(r.id) ? 'x' : ''}"><td>${i + 1}</td><td class="name">${tn(r.id)}</td>${statsCells(r)}</tr>`).join('')}</tbody>
        </table></div>
      </div>`).join('');

    let poolHtml = '';
    if (ko && f.extraQualifiers > 0 && q.pool.length && q.groups.length > 1) {
      const show = q.pool.slice(0, Math.max(f.extraQualifiers + 2, q.groups.length));
      const cross = VB.crossOrder(T.settings);
      const crossCols = cross.slice(0, 4);
      poolHtml = `
        <div class="card">
          <h3>Melhores entre os não classificados</h3>
          <p class="small muted">Chaves com mais times fazem mais jogos, então os times de chaves diferentes são comparados <b>por jogo</b>, na ordem dos critérios de desempate escolhidos: ${esc(cross.map((k) => VB.CROSS_LABELS[k]).join(', '))}.</p>
          <div class="table-wrap"><table class="standings">
            <thead><tr><th>#</th><th class="name">Time</th><th>Chave</th><th title="Jogos">J</th>${crossCols.map((k) => `<th title="${esc(VB.CROSS_LABELS[k])}">${CROSS_ABBR[k]}</th>`).join('')}</tr></thead>
            <tbody>${show.map((r, i) => `<tr class="${extras.has(r.id) ? 'x' : ''}"><td>${i + 1}</td><td class="name">${tn(r.id)}</td><td>${r.pos}º ${esc(r.groupName.replace('Chave ', ''))}</td><td>${r.played}</td>
              ${crossCols.map((k) => `<td>${fmtCross(k, r[k])}</td>`).join('')}</tr>`).join('')}</tbody>
          </table></div>
        </div>`;
    }

    let champion = '';
    if (!ko && !pending && q.groups.length === 1 && q.groups[0].rows.length) {
      champion = `<div class="card" style="text-align:center"><p style="font-size:2rem;margin:0">🏆</p><h2>Campeão: ${esc(q.groups[0].rows[0].name)}</h2></div>`;
    }

    const controls = ko && T.phase === 'groups' ? `
      <div class="fields-2 no-print">
        <div class="field"><label for="c-q">Classificados por chave</label><input id="c-q" type="number" min="0" value="${f.qualifyPerGroup}" data-change="set" data-obj="format" data-key="qualifyPerGroup" data-num></div>
        <div class="field"><label for="c-e">Melhores entre os de fora</label><input id="c-e" type="number" min="0" value="${f.extraQualifiers}" data-change="set" data-obj="format" data-key="extraQualifiers" data-num></div>
      </div>` : '';

    let koBtn = '';
    if (ko && T.phase === 'groups') koBtn = `<button class="btn accent" data-act="genKo">Gerar mata-mata com ${q.seeds.length} times →</button>`;
    else if (ko && T.phase === 'knockout' && !koLocked) koBtn = '<button class="btn secondary" data-act="genKo">Refazer mata-mata com a classificação atual</button>';

    return `
      ${champion}
      <div class="card">
        <div class="row"><h2 style="margin:0">Classificação</h2><span class="spacer"></span>
          <button class="btn small ghost no-print" data-act="shareStandings">Compartilhar</button>
          <button class="btn small ghost no-print" data-act="print">Imprimir</button>
        </div>
        <p class="small muted">Desempate: ${esc(VB.criteriaLabel(T.settings))}; por último, sorteio. ${pending ? `<b>${plural(pending, 'jogo pendente', 'jogos pendentes')}.</b>` : 'Todos os jogos concluídos.'}</p>
        ${T.phase === 'knockout' ? '<div class="notice info">O mata-mata já foi gerado. Mudanças em resultados das chaves não alteram o mata-mata automaticamente.</div>' : ''}
        ${controls}
        ${koBtn ? `<div class="row no-print">${koBtn}</div>` : ''}
        ${ko ? '<div class="legend"><span><i style="background:var(--ok)"></i>Classificado</span><span><i style="background:var(--warn)"></i>Classificado entre os melhores de fora</span></div>' : ''}
      </div>
      ${tables}
      ${poolHtml}
      <p class="small muted">J jogos · V vitórias · D derrotas · Pts pontos (3 por vitória; no tie-break 2 para quem vence e 1 para quem perde) · Sets ganhos:perdidos · SA sets average (ganhos ÷ perdidos) · Pontos ganhos:perdidos · PA pontos average (ganhos ÷ perdidos) · SP saldo de pontos (ganhos − perdidos) · MAX = não perdeu nenhum set ou ponto.<br>
        <b>Ordem de desempate:</b> ${esc(VB.criteriaOrder(T.settings).map((c) => VB.CRITERIA[c]).join(' → '))} → sorteio. Para mudar: ⚙ Ajustes → Critérios de desempate.</p>`;
  }

  actions.genKo = () => {
    const pending = T.matches.filter((m) => m.stage === 'group' && !VB.summary(T, m).finished).length;
    if (pending && !confirm(`Ainda há ${plural(pending, 'jogo', 'jogos')} sem resultado nas chaves. Gerar o mata-mata mesmo assim?`)) return;
    if (T.bracket && !confirm('Refazer o mata-mata? O chaveamento atual será substituído.')) return;
    VB.startKnockoutFromGroups(T);
    save();
    go(`#/t/${T.id}/matamata`);
    toast('Mata-mata gerado!');
  };

  actions.shareStandings = () => {
    const q = VB.qualification(T);
    const lines = [`🏐 ${T.name}`];
    q.groups.forEach((g) => {
      lines.push('', q.groups.length > 1 ? `*${g.name}*` : '*Classificação*');
      g.rows.forEach((r, i) => lines.push(`${i + 1}. ${r.name} — ${r.matchPoints} pts (${r.wins}V ${r.losses}D, sets ${r.setsWon}:${r.setsLost})`));
    });
    shareText(lines.join('\n'), T.name);
  };

  // ---------- mata-mata ----------
  function kmatch(m) {
    const r = VB.summary(T, m);
    const line = (id, sets, origin) => {
      const tag = origin ? `<span class="muted small" style="font-weight:400">${esc(origin)}</span> ` : '';
      const label = id ? tag + tn(id) : `<span class="tbd">${m.bye ? 'folga' : 'a definir'}</span>`;
      const score = m.bye ? '' : (r.started || r.finished ? sets : '');
      return `<div class="line ${id && r.winner === id && !m.bye ? 'win' : ''}"><span>${label}</span><span>${score}</span></div>`;
    };
    const inner = line(m.a, r.setsA, m.labelA) + line(m.b, r.setsB, m.labelB);
    const meta = [m.court && `Quadra ${esc(m.court)}`, m.time && esc(m.time)].filter(Boolean).join(' · ');
    const metaHtml = meta ? `<div class="line small muted">${meta}</div>` : '';
    if (m.bye) return `<div class="kmatch bye">${inner}</div>`;
    if (m.a && m.b) return `<button class="kmatch" data-act="score" data-id="${m.id}">${inner}${metaHtml}</button>`;
    return `<div class="kmatch" style="cursor:default">${inner}${metaHtml}</div>`;
  }

  function renderMataMata() {
    if (!T.bracket) {
      if (T.format.type === 'knockout') return `<div class="card empty">Faça o sorteio para montar o chaveamento.<br><br><a class="btn" href="#/t/${T.id}/chaves">Ir para o sorteio</a></div>`;
      return `<div class="card empty">O mata-mata é gerado a partir da classificação das chaves.<br><br><a class="btn" href="#/t/${T.id}/classificacao">Ver classificação</a></div>`;
    }
    const R = T.bracket.rounds.length;
    const byId = {};
    T.matches.forEach((m) => { byId[m.id] = m; });
    const p = VB.podium(T);
    const podiumHtml = p ? `
      <div class="card" style="text-align:center">
        <p style="font-size:2rem;margin:0">🏆</p>
        <div class="podium">
          <div class="p2"><span class="muted small">2º lugar</span><strong>${tn(p.second)}</strong></div>
          <div class="p1"><span class="muted small">Campeão</span><strong>${tn(p.first)}</strong></div>
          ${p.third.length ? `<div class="p3"><span class="muted small">3º lugar</span><strong>${p.third.map((id) => tn(id)).join('<br>')}</strong></div>` : ''}
        </div>
      </div>` : '';
    // No celular aparece uma fase por vez; começa na fase em andamento.
    const playing = T.bracket.rounds.findIndex((ids) => ids.some((id) => { const m = byId[id]; return m && m.a && m.b && !m.bye && !VB.summary(T, m).finished; }));
    const cur = ui.koRound !== null && ui.koRound < R ? ui.koRound : (playing < 0 ? R - 1 : playing);
    const cols = T.bracket.rounds.map((ids, ri) => `
      <div class="col ${ri === cur ? 'on' : ''}" id="ko-r${ri}"><h3>${VB.roundName(ri, R)}</h3><div class="col-body">${ids.map((id) => kmatch(byId[id])).join('')}</div></div>`).join('');
    const switcher = R > 1 ? `<div class="filters ko-switch no-print" role="group" aria-label="Fase do mata-mata">${T.bracket.rounds.map((_, ri) =>
      `<button class="chip ${ri === cur ? 'active' : ''}" data-act="koRound" data-r="${ri}" aria-pressed="${ri === cur}">${VB.roundName(ri, R)}</button>`).join('')}</div>` : '';
    const third = T.bracket.thirdId ? `<div class="card" style="max-width:320px"><h3>Disputa de 3º lugar</h3>${kmatch(byId[T.bracket.thirdId])}</div>` : '';
    return `
      ${podiumHtml}
      <div class="row no-print" style="margin-bottom:.5rem"><h2 style="margin:0">Chaveamento</h2><span class="spacer"></span>
        <button class="btn small ghost" data-act="print">Imprimir</button></div>
      <p class="small muted no-print">Toque em um confronto para lançar o resultado. Os vencedores avançam automaticamente.</p>
      ${switcher}
      <div class="bracket">${cols}</div>
      ${third}`;
  }

  actions.koRound = (el) => {
    ui.koRound = Number(el.dataset.r);
    $$('.ko-switch .chip').forEach((b) => { const on = b === el; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    $$('.bracket .col').forEach((c, i) => c.classList.toggle('on', i === ui.koRound));
  };

  // ---------- ajustes ----------
  function renderAjustes() {
    const s = T.settings;
    const f = T.format;
    const setup = T.phase === 'setup';
    const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    const stageRes = (stages) => T.matches.some((m) => stages.includes(VB.stageOf(T, m)) && VB.hasResults([m]));
    const ko = f.type === 'knockout';
    const baseLocked = stageRes(ko ? ['group', 'ko', 'semi', 'final'] : ['group']);
    const setOpts = (cur) => `${opt(1, 'Set único', cur)}${opt(2, 'Melhor de 3', cur)}${opt(3, 'Melhor de 5', cur)}`;
    const stageSel = (key, label, stages) => {
      const locked = stageRes(stages);
      return `<div class="field"><label for="a-st-${key}">${label}</label>
        <select id="a-st-${key}" data-change="set" data-obj="stageSets" data-key="${key}" data-num ${locked ? 'disabled' : ''}>
          ${opt(0, 'Igual à fase anterior', s.stageSets[key])}${setOpts(s.stageSets[key])}
        </select>${locked ? '<div class="hint">Bloqueado: já há resultados.</div>' : ''}</div>`;
    };
    const hasKo = ko || f.knockout;
    const c = T.category;
    const minY = VB.minBirthYear(T);
    const order = VB.criteriaOrder(s);
    const unused = Object.keys(VB.CRITERIA).filter((k) => !order.includes(k));
    return `
      <div class="card">
        <h2>${T.kind === 'fichas' ? 'Dados do evento' : 'Dados do torneio'}</h2>
        <div class="field"><label for="a-name">Nome</label><input id="a-name" maxlength="120" value="${esc(T.name)}" data-change="set" data-key="name"></div>
        <div class="fields-2">
          <div class="field"><label for="a-date">Data</label><input id="a-date" type="date" value="${esc(T.date)}" data-change="set" data-key="date"></div>
          <div class="field"><label for="a-place">Local</label><input id="a-place" maxlength="120" value="${esc(T.place)}" data-change="set" data-key="place"></div>
        </div>
      </div>
      <div class="card">
        <h2>Categoria</h2>
        <div class="field" style="max-width:260px"><label for="a-mod">Modalidade</label>
          <select id="a-mod" data-change="set" data-key="modality">${Object.entries(VB.MODALITIES).map(([k, m]) => opt(k, esc(m.label), VB.modalityOf(T))).join('')}</select>
          <div class="hint">Muda só o nome que aparece na ficha e nos PDFs. Os limites de jogadores e os pontos continuam como estão aqui embaixo.</div></div>
        <div class="fields-3">
          <div class="field"><label for="a-cl">Nome da categoria</label><input id="a-cl" maxlength="60" value="${esc(c.label)}" placeholder="Ex.: Sub-17 Feminino" data-change="set" data-obj="category" data-key="label"></div>
          <div class="field"><label for="a-ca">Idade limite (sub-)</label><input id="a-ca" type="number" min="0" max="99" value="${c.ageLimit || 0}" data-change="set" data-obj="category" data-key="ageLimit" data-num>
            <div class="hint">0 = sem limite (adulto/livre)</div></div>
          <div class="field"><label for="a-cy">Ano de referência</label><input id="a-cy" type="number" min="0" value="${c.refYear || ''}" placeholder="${VB.categoryRefYear(T)}" data-change="set" data-obj="category" data-key="refYear" data-num></div>
        </div>
        <div class="field" style="max-width:260px"><label for="a-cg">Naipe</label>
          <select id="a-cg" data-change="set" data-obj="category" data-key="gender">${Object.entries(VB.GENDERS).map(([k, l]) => opt(k, l, c.gender)).join('')}</select></div>
        ${minY ? `<div class="notice info">Podem jogar atletas <b>nascidos em ${minY} ou depois</b> (regra por ano de nascimento, como nas categorias de base da CBV).</div>` : ''}
      </div>
      <div class="card">
        <h2>Inscrições</h2>
        <div class="fields-3">
          <div class="field"><label for="a-rmax">Máximo de jogadores</label><input id="a-rmax" type="number" min="1" max="25" inputmode="numeric" value="${T.roster.maxPlayers ?? ''}" placeholder="Sem limite" data-change="limit" data-key="maxPlayers"></div>
          <div class="field"><label for="a-rlib">Máximo de líberos</label>
            <select id="a-rlib" data-change="limit" data-key="maxLiberos">${limitOpt('', T.roster.maxLiberos)}Sem limite</option>${limitOpt(0, T.roster.maxLiberos)}Nenhum</option>${limitOpt(1, T.roster.maxLiberos)}1</option>${limitOpt(2, T.roster.maxLiberos)}2</option></select></div>
          <div class="field"><label for="a-rmin">Mínimo de jogadores</label><input id="a-rmin" type="number" min="1" max="25" inputmode="numeric" value="${T.roster.minPlayers ?? ''}" placeholder="Sem mínimo" data-change="limit" data-key="minPlayers"></div>
        </div>
        <div class="field" style="max-width:260px"><label for="a-rdl">Prazo das inscrições</label><input id="a-rdl" type="date" value="${esc(T.roster.deadline)}" data-change="limit" data-key="deadline"></div>
        ${fieldsChecks(T, 'a-f', 'data-change="field"')}
        ${rosterAlerts(T)}
      </div>
      ${payCardHtml()}
${T.kind === 'fichas' ? '' : `
      <div class="card">
        <h2>Regras das partidas</h2>
        <div class="fields-3">
          <div class="field"><label for="a-sets">${ko ? 'Partidas' : 'Partidas (fase de chaves)'}</label>
            <select id="a-sets" data-change="set" data-obj="settings" data-key="setsToWin" data-num ${baseLocked ? 'disabled' : ''}>
              ${setOpts(s.setsToWin)}
            </select>${baseLocked ? '<div class="hint">Bloqueado: já há resultados.</div>' : ''}</div>
          <div class="field"><label for="a-sp">Pontos por set</label><input id="a-sp" type="number" min="1" value="${s.setPoints}" data-change="set" data-obj="settings" data-key="setPoints" data-num></div>
          <div class="field"><label for="a-tb">Pontos no tie-break</label><input id="a-tb" type="number" min="1" value="${s.tiebreakPoints}" data-change="set" data-obj="settings" data-key="tiebreakPoints" data-num ${s.setsToWin === 1 ? 'disabled' : ''}></div>
        </div>
        ${hasKo ? `
        <h3 style="margin-top:.5rem">Sets no mata-mata</h3>
        <div class="fields-3">
          ${ko ? '' : stageSel('ko', 'Mata-mata (fases iniciais)', ['ko', 'semi', 'final'])}
          ${stageSel('semi', 'Semifinais', ['semi', 'final'])}
          ${stageSel('final', 'Final e 3º lugar', ['final'])}
        </div>` : ''}
        <label class="check"><input type="checkbox" ${s.validate ? 'checked' : ''} data-change="set" data-obj="settings" data-key="validate"> Conferir placares (mínimo de pontos e 2 de diferença)</label>
      </div>
      <div class="card">
        <h2>Critérios de desempate</h2>
        <div class="field"><label for="a-crit">Modelo</label>
          <select id="a-crit" data-change="criteria">
            ${Object.entries(VB.CRITERIA_PRESETS).map(([k, p]) => opt(k, esc(p.label), s.criteria)).join('')}
            ${opt('custom', 'Personalizado (escolher critérios e ordem)', s.criteria)}
          </select>
        </div>
        ${s.criteria === 'custom' ? `
          <ol class="crit-list">${order.map((k, i) => `<li>
            <span>${esc(VB.CRITERIA[k])}</span>
            <button class="icon-btn" data-act="critMove" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Subir ${esc(VB.CRITERIA[k])}">↑</button>
            <button class="icon-btn" data-act="critMove" data-i="${i}" data-d="1" ${i === order.length - 1 ? 'disabled' : ''} aria-label="Descer ${esc(VB.CRITERIA[k])}">↓</button>
            <button class="icon-btn" data-act="critRemove" data-i="${i}" ${order.length === 1 ? 'disabled' : ''} aria-label="Remover ${esc(VB.CRITERIA[k])}">✕</button>
          </li>`).join('')}</ol>
          ${unused.length ? `<select data-change="critAdd" style="max-width:280px"><option value="">+ Adicionar critério</option>${unused.map((k) => `<option value="${k}">${esc(VB.CRITERIA[k])}</option>`).join('')}</select>` : ''}` : ''}
        <div class="hint" style="margin-top:.5rem">Se tudo empatar, o último critério é sorteio. Saldo = ganhos − perdidos; average = ganhos ÷ perdidos.<br>
          Para escolher os melhores de fora (times de chaves diferentes) valem os mesmos critérios, calculados <b>por jogo</b> (ex.: saldo de pontos por jogo), porque chaves com mais times fazem mais jogos.<br>
          Pontos na tabela: vitória por 3x0/3x1 (ou 2x0) = 3 pts; vitória no tie-break = 2 pts e o perdedor leva 1; W.O. = 3 pts e 0.</div>
      </div>
      <div class="card">
        <h2>Formato</h2>
        <div class="field"><label for="a-type">Tipo</label>
          <select id="a-type" data-change="set" data-obj="format" data-key="type" ${setup ? '' : 'disabled'}>
            ${opt('groups', 'Chaves / todos contra todos', f.type)}${opt('knockout', 'Mata-mata desde o início', f.type)}
          </select>${setup ? '' : '<div class="hint">Para mudar, desfaça o sorteio.</div>'}</div>
        ${f.type === 'groups' ? `<label class="check"><input type="checkbox" ${f.knockout ? 'checked' : ''} data-change="set" data-obj="format" data-key="knockout" ${T.phase === 'knockout' ? 'disabled' : ''}> Fase final em mata-mata</label>` : ''}
        <label class="check"><input type="checkbox" ${f.thirdPlace ? 'checked' : ''} data-change="set" data-obj="format" data-key="thirdPlace" ${T.bracket ? 'disabled' : ''}> Disputa de 3º lugar no mata-mata</label>
      </div>
      `}
      ${VB.hasAthletes(T) ? `<div class="card">
        <h2>Dados dos atletas</h2>
        <p class="small muted">Quando não precisar mais deles, apague nomes, números, datas de nascimento e posições dos jogadores. Times, placares e classificação continuam. <a href="#/privacidade">Privacidade</a></p>
        <button class="btn ghost" data-act="clearAthletes">Apagar dados dos atletas</button>
      </div>` : ''}
      <div class="card">
        <h2>Passar para outro aparelho e backup</h2>
        <p class="small muted">Os dados ficam só neste aparelho. Para continuar o torneio no celular ou no computador, envie por código (sem internet: WhatsApp, SMS, e-mail, Bluetooth...). O aparelho que receber fica com a versão mais recente: combine quem lança os resultados.</p>
        <div class="row">
          <button class="btn" data-act="sendTournament">Enviar torneio por código</button>
          <button class="btn secondary" data-act="exportBackup">Exportar backup (.json)</button>
          ${setup ? '' : '<button class="btn ghost" data-act="undoDraw">Desfazer sorteio</button>'}
          <span class="spacer"></span>
          <button class="btn danger" data-act="deleteTournament">${T.kind === 'fichas' ? 'Excluir coleta' : 'Excluir torneio'}</button>
        </div>
      </div>`;
  }

  actions.exportBackup = () => {
    const t = settledT();
    const blob = new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `torneio-${slug(t.name)}-${todayIso()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  actions.undoDraw = () => {
    if (!confirm('Desfazer o sorteio? Todos os jogos e resultados deste torneio serão apagados (os times continuam).')) return;
    // Vale na hora (no torneio salvo e também no rascunho dos ajustes, se houver).
    [savedT(), aj && aj.draft].filter(Boolean).forEach((t) => {
      t.groups = [];
      t.matches = [];
      t.bracket = null;
      t.phase = 'setup';
    });
    savedT().updatedAt = Date.now();
    save();
    render();
    toast('Sorteio desfeito.');
  };

  actions.deleteTournament = () => {
    if (!confirm(`Excluir "${T.name}" deste aparelho? Isso não pode ser desfeito (a não ser que você tenha um backup).`)) return;
    const what = T.kind === 'fichas' ? 'Coleta excluída.' : 'Torneio excluído.';
    // Apaga também as fichas online (sem internet, ficam lá; sem o link ninguém as acha).
    T.teams.forEach((tm) => { if (tm.online && tm.online.key) fbDelete(tm.online.key).catch(() => {}); });
    if (T.arb) arbDelete(T.arb.key).catch(() => {}); // o link da arbitragem também sai
    // Na conta também (sem internet, a próxima conferência apaga).
    const gone = T.id;
    if (C && C.info() && C.base()[gone] !== undefined) C.del(gone).then(() => C.setBase(gone, null)).catch(() => {});
    db.tournaments = db.tournaments.filter((x) => x.id !== T.id);
    aj = null;
    save();
    go('#/');
    toast(what);
  };

  // ---------- ficha de inscrição (técnico) ----------
  let invite = null; // dados da ficha de um time específico (código FICHA1), quando houver

  function draftKey() {
    return invite ? `${DRAFT_KEY}:${invite.tid}:${invite.teamId}` : DRAFT_KEY;
  }

  function loadDraft() {
    try { return JSON.parse(localStorage.getItem(draftKey())) || null; } catch (e) { return null; }
  }

  // Ficha em branco: o técnico escolhe a modalidade, que define o que a ficha pede e os limites
  // (a ficha que vem da organização já traz isso do torneio).
  let blankMod = null;
  /** Limites e campos da ficha em branco fora da quadra. Quadra, ou ficha da organização: null. */
  function blankSpec() {
    if (invite || !blankMod || blankMod === 'quadra') return null;
    const m = VB.MODALITIES[blankMod];
    return { lim: VB.normalizeLimits(m.roster), f: VB.normalizeFields(m.fields), label: m.label, rows: m.roster.maxPlayers };
  }
  const BLANK_MOD_DESC = { quadra: '6 em quadra, com líbero', quarteto: '4 em quadra, até 6 na ficha', praia: 'Dupla e o técnico' };

  function renderRegistration(code, key, owned) {
    invite = null;
    if (code) {
      try {
        invite = VB.decodeInvite(code);
        // O código colado (ou o link comprido) pode trazer o endereço de envio: antes de enviar, o app
        // confere no servidor se esse endereço é mesmo do organizador deste torneio (ver sendOnline).
        invite.fromCode = !key;
        if (key) invite.k = key;
        // O Pix só aparece quando vem do documento online com dono: só a conta do organizador
        // consegue mudar esses dados. Em código colado ou link sem dono, não aparece.
        if (!(key && owned)) delete invite.pay;
      } catch (e) {
        return `<div class="card empty">${esc(e.message)}<br>Peça um novo código à organização.<br><br><a class="btn" href="#/inscricao">Voltar</a></div>`;
      }
    }
    const d = loadDraft() || (invite ? { team: invite.team, staff: invite.staff, players: invite.players } : {});
    blankMod = invite ? null : (VB.MODALITIES[d.mod] ? d.mod : 'quadra');
    const bs = blankSpec();
    const players = d.players && d.players.length ? d.players : Array.from({ length: bs ? bs.rows : 6 }, () => ({}));
    const team = invite ? invite.team : (d.team || '');
    const pasteCard = invite ? '' : `
      <div class="card">
        <h2>Ficha de inscrição para técnicos</h2>
        <p class="small muted">Recebeu um código da organização do torneio? Cole aqui para abrir a ficha do seu time.</p>
        <textarea id="formCodeIn" class="code-box" placeholder="FICHA1:..." style="min-height:80px"></textarea>
        <ul class="errors" id="formCodeErr"></ul>
        <div class="row" style="margin-top:.5rem"><button class="btn accent" data-act="openFormCode">Abrir ficha</button></div>
        <p class="small muted">Não recebeu código? Preencha a ficha em branco abaixo.</p>
      </div>`;
    return `
      ${pasteCard}
      <div class="card">
        <h2>${invite ? `Ficha de inscrição · ${esc(invite.team)}` : 'Ficha em branco'}</h2>
        ${invite ? `<p style="margin:.2rem 0"><b>${invite.ev ? 'Evento' : 'Torneio'}:</b> ${esc(invite.tname)}${invite.cat ? ` · <span class="badge warn">${esc(invite.cat)}</span>` : ''}</p>` : ''}
        ${invite && invite.lim && invite.lim.deadline ? `<div class="notice ${VB.deadlinePassed(invite.lim, todayIso()) ? 'warn' : 'info'} small">${VB.deadlinePassed(invite.lim, todayIso()) ? '⚠ O prazo das inscrições terminou em' : 'Inscrições até'} <b>${fmtDate(invite.lim.deadline)}</b>.</div>` : ''}
        ${invite && invite.k ? `<p class="muted small">Preencha ${invite.f && !invite.f.staff ? 'os jogadores' : 'a comissão técnica e os jogadores'} e toque em <b>Enviar inscrição</b>: a ficha vai direto para a organização, que confere e confirma. <b>Para enviar é preciso internet</b>; o rascunho fica salvo neste aparelho enquanto você preenche.</p>
          <p class="small">🔒 A ficha vai direto para quem criou este link. Confira se ele veio da organização do torneio (e não de um repasse de outra pessoa).</p>`
        : `<p class="muted small">Preencha ${invite && invite.f && !invite.f.staff ? 'os jogadores' : 'a comissão técnica e os jogadores'}. No final, toque em <b>Gerar código de resposta</b> e envie o código para a organização${invite && invite.ev ? '' : ' do torneio'}. Funciona sem internet e o rascunho fica salvo neste aparelho.</p>`}
        ${invite && invite.pay ? payBoxHtml(invite.pay) : ''}
        <form id="fReg">
          ${invite ? '' : `<div class="field"><label>Modalidade</label>
            <div class="choice">${Object.entries(VB.MODALITIES).map(([k, m]) => radio('rmod', k, m.label, BLANK_MOD_DESC[k], blankMod === k)).join('')}</div>
            <div class="hint">Escolha a do torneio: a ficha muda o que pede.</div></div>`}
          <div class="field"><label for="r-team">Nome do time</label><input id="r-team" maxlength="80" required value="${esc(team)}" ${invite ? 'readonly' : ''}></div>
          ${rosterHtml(d.staff || (d.coach ? [{ name: d.coach, role: 'Técnico' }] : []), players, invite ? invite.minYear : null, invite ? invite.lim : bs && bs.lim, invite ? invite.f : bs && bs.f)}
          ${invite && invite.pay ? `<label class="check"><input type="checkbox" id="r-paid" ${d.paid ? 'checked' : ''}> <span><b>Já paguei a inscrição</b> <span class="muted">(mande o comprovante para a organização)</span></span></label>` : ''}
          <div class="notice info hidden" id="r-minors" style="margin:1rem 0 0"><label class="check" style="margin:0"><input type="checkbox" id="r-consent"> <span>Declaro que tenho autorização dos pais ou responsáveis para enviar os dados dos atletas menores de idade.</span></label></div>
          <ul class="errors" id="rErr"></ul>
          <p class="small muted" style="margin:.8rem 0 0">Os dados da ficha vão só para a organização. <a href="#/privacidade">Como o G-Torneio trata os dados</a></p>
          <div class="row" style="margin-top:1rem">
            ${invite && invite.k ? '<button class="btn accent" id="regSendBtn">📤 Enviar inscrição</button><button type="button" class="btn ghost small" data-act="regCodeOnly">Sem internet? Gerar código</button>'
              : '<button class="btn accent">Gerar código de resposta</button>'}
            <span class="spacer"></span><button type="button" class="btn ghost small" data-act="clearDraft">Limpar ficha</button></div>
        </form>
      </div>
      <div class="card hidden" id="regOut">
        <div id="regSent" class="hidden">
          <h3>✅ Inscrição enviada!</h3>
          <p class="small" id="regSentMsg"></p>
          <p class="small muted">Precisa corrigir algo? Altere a ficha acima e toque em <b>Enviar inscrição</b> de novo: a organização recebe a versão atualizada para confirmar.</p>
        </div>
        <div id="regCodeWrap">
          <div id="regCodeMsg"></div>
          <h3>Código de resposta</h3>
          <textarea readonly class="code-box" id="regCode"></textarea>
          <div class="row" style="margin-top:.5rem">
            <button class="btn" data-act="shareReg">Enviar</button>
            <button class="btn secondary" data-act="copyReg">Copiar</button>
          </div>
          <p class="small muted">Envie o texto inteiro à organização. Ela cola em <b>Times → Importar ficha preenchida</b>.</p>
        </div>
        <h3 style="margin-top:1rem">Ficha em PDF</h3>
        <p class="small muted">Guarde uma cópia da inscrição em PDF (dá para imprimir e assinar).</p>
        <div class="row">
          <button class="btn secondary" data-act="downloadRegPdf">📄 Baixar ficha em PDF</button>
          <button class="btn ghost hidden" data-act="shareRegPdf" id="shareRegPdfBtn">Enviar PDF</button>
        </div>
      </div>
      <p><a href="#/">← Voltar ao início</a></p>`;
  }

  function payBoxHtml(pay) {
    const amount = VB.fmtMoney(VB.parseMoney(pay.amount));
    return `<div class="pay-box">
      <div><b>💰 Inscrição${amount ? `: ${esc(amount)}` : ' paga'}</b></div>
      ${pay.pixKey ? `<div class="row pix-row"><span class="small">Chave Pix:</span> <code class="pix-key">${esc(String(pay.pixKey).slice(0, 140))}</code>
        <button type="button" class="btn small secondary" data-act="copyPix">Copiar chave</button></div>` : ''}
      ${pay.receiver ? `<div class="small">Quem recebe: <b>${esc(String(pay.receiver).slice(0, 80))}</b></div>` : ''}
      ${pay.note ? `<div class="small">${esc(String(pay.note).slice(0, 200))}</div>` : ''}
      <div class="small muted">O pagamento é feito direto para a organização, pelo app do seu banco. Este app não recebe pagamentos.</div>
    </div>`;
  }

  actions.copyPix = () => { if (invite && invite.pay) copyText(String(invite.pay.pixKey), 'Chave Pix copiada!'); };

  actions.openFormCode = () => {
    const raw = $('#formCodeIn').value;
    try {
      if (/VOLEI1:/.test(raw)) throw new Error('Esse é um código de resposta. Ele deve ser importado pela organização, em Times → Importar ficha preenchida.');
      VB.decodeInvite(raw);
      go('#/inscricao/' + VB.inviteBody(raw));
    } catch (e) {
      $('#formCodeErr').innerHTML = `<li>${esc(e.message)}</li>`;
    }
  };

  // ---------- link para a arbitragem: quem abre (só leitura) ----------
  let refView = null; // o que a tela da arbitragem está mostrando: { o, ut } (para o PDF)

  function renderReferee(o, ut, offline) {
    const meta = [fmtDate(o.date), o.place, o.cat].filter(Boolean).map(esc).join(' · ');
    // Cada time num cartão fechado; um toque abre os jogadores.
    const teams = o.teams.map((tm) => `
      <details class="card ref-team">
        <summary><span class="ref-name">${esc(tm.name)}</span><span class="badge">${plural(tm.players.length, 'jogador', 'jogadores')}</span></summary>
        ${tm.staff.length ? `<p class="small">${tm.staff.map((s) => `${esc(s.role)}: <b>${esc(s.name)}</b>`).join(' · ')}</p>` : ''}
        ${tm.players.length ? `<table class="ref-table">
          <thead><tr><th scope="col">Nº</th><th scope="col">Nome</th></tr></thead>
          <tbody>${tm.players.map((p) => `<tr><td>${p.number === null ? '–' : p.number}</td><td>${esc(p.name)}</td></tr>`).join('')}</tbody>
        </table>` : '<p class="small muted">Sem jogadores cadastrados.</p>'}
      </details>`).join('');
    return `
      <div class="card">
        <h2 style="margin-top:0">${esc(o.name)}</h2>
        ${meta ? `<p class="small muted">${meta}</p>` : ''}
        <p class="small muted">Só para consulta. Quem atualiza é a organização${ut ? ` · atualizado em ${esc(fmtWhen(ut))}` : ''}.</p>
        ${offline ? '<div class="notice warn small">Sem internet: esta é a última versão aberta neste aparelho.</div>' : ''}
        <div class="row no-print">
          <button class="btn small" data-act="refPdf">📄 Baixar PDF com todos os times</button>
          ${o.teams.length ? '<button class="btn small ghost" data-act="refToggle">Abrir todos</button>' : ''}
        </div>
      </div>
      ${teams || '<div class="card empty">Nenhum time cadastrado ainda.</div>'}`;
  }

  actions.refToggle = (el) => {
    const all = $$('details.ref-team');
    const open = !all.every((d) => d.open);
    all.forEach((d) => { d.open = open; });
    el.textContent = open ? 'Fechar todos' : 'Abrir todos';
  };

  actions.refPdf = () => {
    if (!refView) return;
    const { o, ut } = refView;
    const bytes = VBPDF.refereePdf({ tournament: o.name, date: o.date, place: o.place, category: o.cat, teams: o.teams, updatedAt: ut, generatedAt: Date.now() });
    downloadFile(new File([bytes], `times-e-jogadores-${slug(o.name)}.pdf`, { type: 'application/pdf' }));
  };

  /** Busca o link no servidor. Guarda uma cópia para abrir sem internet; apaga a cópia se o link foi encerrado. */
  async function openRefereeLink(key) {
    const cacheKey = 'gt-arb:' + key;
    const here = () => location.hash === '#/a/' + key;
    const show = (data, ut, offline) => {
      if (!here()) return;
      let o;
      try { o = VB.decodeReferee(data); } catch (e) { refView = null; view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
      // Ao atualizar, os cartões que a pessoa abriu continuam abertos.
      const opened = new Set($$('details.ref-team[open] .ref-name').map((x) => x.textContent));
      refView = { o, ut };
      view.innerHTML = renderReferee(o, ut, offline);
      $$('details.ref-team').forEach((d) => { if (opened.has($('.ref-name', d).textContent)) d.open = true; });
    };
    const fail = (msg) => { if (here()) { refView = null; view.innerHTML = `<div class="card empty">${msg}</div>`; } };
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(key)) { fail('Link inválido. Confira se ele foi copiado inteiro.'); return; }
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(cacheKey)); } catch (e) { /* sem cópia */ }
    if (cached && cached.d) show(cached.d, cached.ut);
    else view.innerHTML = '<div class="card empty">Abrindo…</div>';
    try {
      const d = await fbFetch(`${ARB_BASE}/${key}?key=${FB.apiKey}`);
      const f = (d && d.fields) || {};
      const data = f.data && f.data.stringValue;
      if (!data) throw fbError('closed', '');
      const ut = typeof d.updateTime === 'string' ? d.updateTime : '';
      try { localStorage.setItem(cacheKey, JSON.stringify({ d: data, ut })); } catch (e) { /* sem espaço */ }
      show(data, ut);
    } catch (e) {
      if (e.kind === 'closed') {
        try { localStorage.removeItem(cacheKey); } catch (e2) { /* nada */ }
        fail('Este link não está mais disponível: a organização encerrou o link.');
      } else if (cached && cached.d) show(cached.d, cached.ut, true);
      else fail(e.kind === 'offline' ? 'Sem internet. Conecte-se para abrir o link.' : esc(e.message));
    }
  }

  /** Link curto: busca os dados da ficha no servidor (guarda uma cópia para abrir sem internet depois). */
  async function openShortLink(key) {
    const cacheKey = 'gt-ficha:' + key;
    const ownKey = 'gt-ficha-own:' + key;
    const show = (inv, owned) => {
      if (!/^#\/f\//.test(location.hash)) return; // saiu da tela enquanto carregava
      view.innerHTML = renderRegistration(inv, key, owned);
      mountRegistration();
    };
    const fail = (msg) => {
      view.innerHTML = `<div class="card empty">${msg}<br><br><a class="btn" href="#/">Ir para o início</a></div>`;
    };
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(key)) { fail('Link de ficha inválido. Confira se ele foi copiado inteiro.'); return; }
    let cached = null;
    try { cached = localStorage.getItem(cacheKey); } catch (e) { /* sem armazenamento */ }
    let cachedOwn = false;
    try { cachedOwn = localStorage.getItem(ownKey) === '1'; } catch (e) { /* sem armazenamento */ }
    if (cached) show(cached, cachedOwn);
    else view.innerHTML = '<div class="card empty">Abrindo a ficha…</div>';
    try {
      const d = await fbGet(key);
      if (!d || !d.inv) {
        if (!cached) fail('Esta ficha não está mais disponível: as inscrições online foram encerradas ou o link foi trocado.<br>Fale com a organização do torneio.');
        return;
      }
      // O Pix só aparece se a chave do link tem o carimbo da conta dona: assim ninguém recria um link
      // encerrado (ou inventa um) com o próprio Pix.
      const owned = !!d.own && await VB.keyOwnedBy(key, d.own);
      try { localStorage.setItem(cacheKey, d.inv); localStorage.setItem(ownKey, owned ? '1' : '0'); } catch (e) { /* sem armazenamento */ }
      if (d.inv !== cached || owned !== cachedOwn) show(d.inv, owned);
    } catch (e) {
      if (!cached) fail(e.kind === 'offline' ? '📶 Sem internet: este link precisa de conexão para abrir a ficha pela primeira vez.<br>Conecte-se e tente de novo.' : esc(e.message));
    }
  }

  let forceCode = false; // "Sem internet? Gerar código": não tenta o envio online
  function mountRegistration() {
    const f = $('#fReg');
    if (!f) return;
    const minYear = invite ? invite.minYear : null;
    const collect = () => ({ team: $('#r-team').value.trim(), paid: !!($('#r-paid') && $('#r-paid').checked), ...readRoster(f, minYear) });
    const saveDraft = () => {
      const c = collect();
      const mod = invite ? undefined : (($('input[name=rmod]:checked', f) || {}).value || 'quadra');
      localStorage.setItem(draftKey(), JSON.stringify({ team: c.team, staff: c.staff, players: c.players, paid: c.paid, mod }));
    };
    // Ficha em branco: trocar a modalidade guarda o que já foi digitado e remonta a ficha.
    $$('input[name=rmod]', f).forEach((el) => el.addEventListener('change', () => { saveDraft(); setTimeout(render); }));
    // Atleta menor de idade: a declaração aparece e passa a ser obrigatória.
    const anyMinor = (players) => VB.hasMinors(players, todayIso(), minYear);
    const paintMinors = () => $('#r-minors').classList.toggle('hidden', !anyMinor(collect().players));
    f.addEventListener('input', () => { saveDraft(); paintMinors(); });
    f.addEventListener('change', () => { saveDraft(); paintMinors(); });
    f.addEventListener('click', () => setTimeout(() => { if (f.isConnected) paintMinors(); })); // linha removida
    paintMinors();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const codeOnly = forceCode;
      forceCode = false;
      const c = collect();
      const errors = c.errors.slice();
      if (!c.players.length) errors.push('Inclua pelo menos um jogador.');
      else if (invite ? invite.lim : blankSpec()) VB.rosterCheck(invite ? invite.lim : blankSpec().lim, c.players).forEach((x) => errors.push(x.msg));
      const minors = anyMinor(c.players);
      paintMinors();
      const noConsent = minors && !$('#r-consent').checked;
      if (noConsent) errors.push('Há atletas menores de idade: marque a declaração de autorização dos pais ou responsáveis.');
      $('#rErr').innerHTML = errors.map((x) => `<li>${esc(x)}</li>`).join('');
      if (noConsent && errors.length === 1) $('#r-consent').focus();
      if (errors.length || !confirmWarnings(c.warnings)) return;
      saveDraft();
      const reg = { team: c.team, staff: c.staff, players: c.players };
      if (minors) Object.assign(reg, { minorsOk: true, minorsAt: new Date().toISOString() });
      if (invite) Object.assign(reg, { tid: invite.tid, teamId: invite.teamId });
      if (invite && invite.pay) reg.paid = c.paid;
      const code = VB.encodeRegistration(reg);
      lastRegPdf = () => registrationPdfFile({
        tournament: invite ? invite.tname : '',
        date: invite ? invite.date : '',
        place: invite ? invite.place : '',
        category: invite ? invite.cat : ((blankSpec() || {}).label || ''),
        minYear,
        fields: invite ? invite.f : ((blankSpec() || {}).f || null),
        event: !!(invite && invite.ev),
        team: c.team,
        staff: c.staff,
        players: c.players,
        consentAt: reg.minorsAt || '',
        source: 'preenchida pelo técnico',
      });
      $('#shareRegPdfBtn').classList.toggle('hidden', !canShareFile(lastRegPdf()));
      $('#regCode').value = code;
      const show = (sent, msg) => {
        $('#regSent').classList.toggle('hidden', !sent);
        $('#regCodeWrap').classList.toggle('hidden', sent);
        $('#regCodeMsg').innerHTML = msg ? `<div class="notice warn small">${msg}</div>` : '';
        $('#regOut').classList.remove('hidden');
        $('#regOut').scrollIntoView({ behavior: 'smooth' });
      };
      if (!invite || !invite.k || codeOnly) { show(false, ''); return; }
      const btn = $('#regSendBtn');
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      const k = invite.k;
      codeTargetOk(invite).then((ok) => {
        if (!ok) throw fbError('unverified', '');
        return fbPut(k, code, VB.newKey().slice(0, 12), new Date().toISOString());
      }).then(() => {
        $('#regSentMsg').textContent = `A ficha de ${c.team} chegou à organização em ${fmtWhen(new Date().toISOString())}. Ela vai conferir e confirmar a inscrição.`;
        show(true, '');
      }).catch((e) => {
        const why = e.kind === 'offline' ? 'Sem internet agora. Tente enviar de novo quando tiver conexão, ou mande o código abaixo à organização (WhatsApp, SMS...).'
          : e.kind === 'closed' ? 'As inscrições online deste time foram encerradas ou o link foi trocado. Mande o código abaixo à organização ou peça um novo link.'
            : e.kind === 'unverified' ? 'Não deu para confirmar que este código leva à organização do torneio, então a ficha <b>não foi enviada</b>. Mande o código abaixo direto para a organização, ou peça a ela o link da ficha.'
              : `${esc(e.message)} Se preferir, mande o código abaixo à organização.`;
        show(false, why);
      }).finally(() => {
        btn.disabled = false;
        btn.textContent = '📤 Enviar inscrição';
      });
    });
  }

  /**
   * O endereço de envio veio de um código colado (ou link comprido), que qualquer um pode montar.
   * Só envia se o documento existe, tem dono, a chave tem o carimbo desse dono e o convite guardado
   * nele é do mesmo torneio e do mesmo time. No link curto o técnico já abriu a ficha pelo próprio documento.
   */
  async function codeTargetOk(inv) {
    if (!inv.fromCode) return true;
    const d = await fbGet(inv.k); // sem internet: o erro segue para a mensagem de sempre
    if (!d || !d.own || !d.inv || !(await VB.keyOwnedBy(inv.k, d.own))) return false;
    try {
      const real = VB.decodeInvite(d.inv);
      return real.tid === inv.tid && real.teamId === inv.teamId;
    } catch (e) { return false; }
  }

  actions.regCodeOnly = () => { forceCode = true; $('#fReg').requestSubmit(); };

  let lastRegPdf = null;
  actions.downloadRegPdf = () => { if (lastRegPdf) downloadFile(lastRegPdf()); };
  actions.shareRegPdf = () => { if (lastRegPdf) sharePdf(lastRegPdf(), `Ficha de inscrição · ${$('#r-team').value.trim()}`); };
  actions.copyReg = () => copyText($('#regCode').value, 'Código copiado!');
  actions.shareReg = () => shareText(`Inscrição do time ${$('#r-team').value.trim()}:\n${$('#regCode').value}`, 'Inscrição');
  actions.clearDraft = () => {
    if (!confirm('Limpar todos os dados da ficha?')) return;
    localStorage.removeItem(draftKey());
    render();
  };

  // ---------- tema claro / escuro ----------
  const THEMES = {
    auto: { label: 'Automático (segue o aparelho)', next: 'light', icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>' },
    light: { label: 'Claro', next: 'dark', icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' },
    dark: { label: 'Escuro', next: 'auto', icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>' },
  };

  function currentTheme() {
    try { const m = localStorage.getItem('gt-tema'); return THEMES[m] ? m : 'auto'; } catch (e) { return 'auto'; }
  }

  function applyTheme(mode) {
    if (mode === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = mode;
    const btn = $('#themeBtn');
    const next = THEMES[THEMES[mode].next];
    btn.innerHTML = THEMES[mode].icon;
    btn.title = `Tema: ${THEMES[mode].label}. Tocar muda para ${next.label.split(' (')[0].toLowerCase()}.`;
    btn.setAttribute('aria-label', btn.title);
  }

  $('#themeBtn').addEventListener('click', () => {
    const mode = THEMES[currentTheme()].next;
    try { if (mode === 'auto') localStorage.removeItem('gt-tema'); else localStorage.setItem('gt-tema', mode); } catch (e) { /* sem armazenamento */ }
    applyTheme(mode);
    toast(`Tema: ${THEMES[mode].label}`);
  });
  applyTheme(currentTheme());

  // ---------- conta (opcional): login com Google e backup dos torneios ----------
  const C = window.GTConta;
  const cloud = { busy: false, again: false, timer: null, later: false, laterTimer: null, lastFull: 0, conflicts: [], big: new Set(), state: '', msg: '' };
  const DEL_PENDING = 'A exclusão da conta não terminou. Toque para continuar.';
  const isDesktop = () => !!(window.gtDesktop && typeof window.gtDesktop.login === 'function');

  const ICON_USER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
  const ICON_CLOUD = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18z"/></svg>';
  /** O botão da conta não aparece para o técnico (ficha) nem na página de entrada do Windows. */
  const coachRoute = () => /^#\/(f\/|inscricao|entrar-pc)/.test(location.hash);

  function cloudState(state, msg) {
    cloud.state = state;
    cloud.msg = msg || '';
    const b = $('#cloudBtn');
    if (!b) return;
    const me = C && C.info();
    b.classList.toggle('hidden', !C || coachRoute());
    if (!me) {
      b.innerHTML = ICON_USER;
      b.dataset.state = 'out';
      b.title = 'Entrar na conta (opcional): backup e uso em mais de um aparelho';
      b.setAttribute('aria-label', b.title);
      return;
    }
    b.innerHTML = ICON_CLOUD;
    const label = { sync: 'Enviando para a conta…', ok: 'Tudo guardado na conta', off: 'Sem internet: guarda na conta quando voltar', err: cloud.msg || 'Erro ao guardar na conta', conflict: 'Há torneio alterado em dois aparelhos' }[state] || 'Conta';
    b.dataset.state = state || 'ok';
    b.title = `${me.email} · ${label}`;
    b.setAttribute('aria-label', b.title);
  }

  /** Envia um torneio para a conta. ut: versão da conta sobre a qual grava. */
  async function cloudUpload(t, ut) {
    const data = await VB.packTournament(t);
    const u = C.verOf(t);
    try {
      const nut = await C.put(t.id, data, u, t.name, ut);
      C.setBase(t.id, u, nut);
      cloud.big.delete(t.id);
    } catch (e) {
      if (e.kind === 'big') { cloud.big.add(t.id); return; }
      throw e;
    }
  }

  /** Troca o torneio local pela versão da conta. */
  async function cloudDownload(id) {
    const r = await C.get(id);
    if (!r) return false;
    const t = await VB.unpackTournament(r.data);
    t.id = id;
    t.updatedAt = r.u;
    const i = db.tournaments.findIndex((x) => x.id === id);
    if (i >= 0) db.tournaments[i] = t; else db.tournaments.push(t);
    C.setBase(id, r.u, r.ut);
    return true;
  }

  const editingNow = (id) => (aj && aj.tid === id && aj.dirty) || (modal.open && T && T.id === id);

  /** Sincronização completa: compara com a conta e envia, baixa ou pergunta. */
  async function cloudSync() {
    if (!C || !C.info()) return;
    if (C.deleting()) { cloud.again = false; cloudState('err', DEL_PENDING); return; }
    if (cloud.busy) { cloud.again = true; return; }
    cloud.busy = true;
    cloud.again = false;
    cloud.later = false;
    cloudState('sync');
    let changed = false;
    const bad = []; // documentos da conta que não abrem (danificados)
    try {
      const remote = await C.list();
      const rmap = new Map(remote.map((r) => [r.id, r]));
      const byId = (id) => db.tournaments.find((x) => x.id === id);
      const plan = C.planSync(db.tournaments.map((t) => ({ id: t.id, u: C.verOf(t) })), remote, C.base());
      // A conta ficou vazia de repente: se ela foi apagada em outro aparelho, a renovação da sessão falha
      // aqui e os torneios deste aparelho continuam (em vez de sumirem como "excluídos em outro aparelho").
      if (!remote.length && plan.removeLocal.length) await C.idToken(true);
      plan.same.forEach((id) => C.setBase(id, rmap.get(id).u, rmap.get(id).ut));
      plan.forget.forEach((id) => C.setBase(id, null));
      for (const id of plan.download) {
        // Em edição aqui: tenta de novo mais tarde (não a cada 2 s, para não gastar leituras da conta).
        if (editingNow(id)) { cloud.later = true; continue; }
        try {
          if (await cloudDownload(id)) changed = true;
        } catch (e) {
          if (e.kind) throw e; // sem internet, sessão, etc.
          // Um torneio danificado na conta não pode travar o backup dos outros. Se ele existe aqui,
          // a versão deste aparelho conserta o da conta; senão, só avisa.
          const t = byId(id);
          if (t) plan.upload.push(id); else bad.push(id);
        }
      }
      for (const id of plan.removeLocal) {
        if (editingNow(id)) { cloud.later = true; continue; }
        db.tournaments = db.tournaments.filter((x) => x.id !== id);
        C.setBase(id, null);
        changed = true;
      }
      for (const id of plan.deleteRemote) {
        await C.del(id);
        C.setBase(id, null);
      }
      for (const id of plan.upload) {
        const r = rmap.get(id);
        await cloudUpload(byId(id), r ? r.ut : '');
      }
      cloud.conflicts = plan.conflicts.map((id) => ({ id, lu: C.verOf(byId(id)), ru: rmap.get(id).u, ut: rmap.get(id).ut, nome: rmap.get(id).nome }));
      cloud.lastFull = Date.now();
      C.touched();
      await usageTick();
      await linkSweep();
      if (bad.length) cloudState('err', `${bad.length === 1 ? 'Um torneio guardado na conta está danificado' : `${bad.length} torneios guardados na conta estão danificados`} e não pôde ser aberto. Os outros foram guardados normalmente.`);
      else cloudState(cloud.conflicts.length ? 'conflict' : 'ok');
    } catch (e) {
      if (e.kind === 'changed') cloud.again = true;
      cloudState(e.kind === 'offline' ? 'off' : 'err', e.message);
      if (e.kind === 'auth' || e.kind === 'gone') { toast(e.message); cloudState(''); if (!modal.open) render(); }
    } finally {
      cloud.busy = false;
      if (changed) {
        save();
        if (!modal.open) render();
      }
      if (cloud.conflicts.length && !modal.open) showConflicts();
      if (cloud.again) setTimeout(cloudSync, 2000);
      else if (cloud.later) {
        clearTimeout(cloud.laterTimer);
        cloud.laterTimer = setTimeout(cloudSync, 30000);
      }
    }
  }

  /**
   * Faxina dos links vencidos (no lugar da TTL do Firestore, que exige faturamento): depois da sincronização,
   * no máximo uma vez por dia, apaga do servidor os links desta conta cuja validade já passou. Os links em uso
   * neste aparelho ficam (inscrição online aberta, link da arbitragem ativo): a validade deles é renovada aqui.
   * Nunca atrapalha o backup.
   */
  async function linkSweep() {
    if (!C || !C.info() || C.deleting()) return;
    const keep = new Set();
    db.tournaments.forEach((t) => {
      if (VB.onlineOpen(t)) t.teams.forEach((tm) => { if (tm.online && tm.online.key) keep.add(tm.online.key); });
      if (t.arb && t.arb.key) keep.add(t.arb.key);
    });
    try { await C.sweepExpired(keep); } catch (e) { /* tenta de novo na próxima sincronização */ }
  }

  /**
   * Registro de uso na conta, a cada sincronização completa (no máximo uma gravação por hora):
   * versão, aparelho e quantos torneios, times e jogos há aqui. Nunca atrapalha o backup.
   */
  async function usageTick() {
    if (!C || !C.info() || C.deleting()) return;
    try {
      await C.putUsage(Object.assign({ ver: APP_VERSION, plat: platform() }, VB.usageCounts(db.tournaments)));
    } catch (e) { /* sem internet ou servidor recusou: tenta na próxima sincronização */ }
  }

  /** Depois de salvar: envia só o que mudou aqui (sem ler a lista da conta). */
  function cloudSoon() {
    if (!C || !C.info() || C.deleting()) return;
    clearTimeout(cloud.timer);
    cloud.timer = setTimeout(cloudPush, 4000);
  }

  async function cloudPush() {
    if (!C || !C.info() || C.deleting()) return;
    if (cloud.busy) { cloud.again = true; return; }
    const base = C.base();
    const todo = db.tournaments.filter((t) => base[t.id] !== C.verOf(t) && !cloud.big.has(t.id) && !cloud.conflicts.some((c) => c.id === t.id));
    if (!todo.length) return;
    cloud.busy = true;
    cloudState('sync');
    let full = false;
    try {
      for (const t of todo) {
        // Novo (sem base): só grava se ainda não existir na conta. Senão: só por cima da versão que conhecemos.
        await cloudUpload(t, base[t.id] === undefined ? '' : C.utOf(t.id));
      }
      C.touched();
      cloudState('ok');
    } catch (e) {
      if (e.kind === 'changed') full = true; // outro aparelho mexeu: compara tudo
      else cloudState(e.kind === 'offline' ? 'off' : 'err', e.message);
      if (e.kind === 'auth' || e.kind === 'gone') { toast(e.message); cloudState(''); if (!modal.open) render(); }
    } finally {
      cloud.busy = false;
      if (full || cloud.again) cloudSync();
    }
  }

  function showConflicts() {
    const list = cloud.conflicts;
    if (!list.length) { closeModal(); return; }
    const when = (u) => (u ? new Date(u).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '?');
    openModal(`
      <h2>Torneio alterado em dois aparelhos</h2>
      <p class="small muted" style="margin-top:0">Estes torneios mudaram aqui e em outro aparelho desde a última vez que foram guardados na conta. Escolha qual versão fica. A outra é descartada, a não ser que você escolha ficar com as duas.</p>
      ${list.map((c) => {
    const t = db.tournaments.find((x) => x.id === c.id);
    return `<div class="card flat conflict">
        <h3 style="margin:0 0 .3rem">${esc(t ? t.name : c.nome)}</h3>
        <div class="small">Neste aparelho: alterado em <b>${when(c.lu)}</b>${t ? ` · ${plural(t.teams.length, 'time', 'times')}` : ''}</div>
        <div class="small">Na conta (outro aparelho): alterado em <b>${when(c.ru)}</b>${c.nome && t && c.nome !== t.name ? ` · nome: ${esc(c.nome)}` : ''}</div>
        <div class="row" style="margin-top:.5rem">
          <button class="btn small" data-act="conflictKeep" data-id="${c.id}" data-how="here">Ficar com a deste aparelho</button>
          <button class="btn small secondary" data-act="conflictKeep" data-id="${c.id}" data-how="cloud">Ficar com a da conta</button>
          <button class="btn small ghost" data-act="conflictKeep" data-id="${c.id}" data-how="both">Ficar com as duas</button>
        </div>
      </div>`;
  }).join('')}
      <div class="modal-actions"><button class="btn ghost" data-act="closeModal">Decidir depois</button></div>`);
  }

  actions.conflictKeep = async (el) => {
    const c = cloud.conflicts.find((x) => x.id === el.dataset.id);
    if (!c) return;
    const how = el.dataset.how;
    $$('#modalBody button').forEach((b) => { b.disabled = true; });
    try {
      const t = db.tournaments.find((x) => x.id === c.id);
      if (how === 'here') {
        if (t) await cloudUpload(t, c.ut); // grava por cima da versão da conta que foi mostrada
      } else {
        if (how === 'both' && t) {
          const copy = JSON.parse(JSON.stringify(t));
          copy.id = VB.newKey().slice(0, 16).replace(/[^A-Za-z0-9_-]/g, 'x');
          copy.name = `${t.name} (cópia deste aparelho)`.slice(0, 120);
          copy.teams.forEach((tm) => { delete tm.online; }); // o link online fica com o original
          copy.updatedAt = Date.now();
          db.tournaments.push(copy);
        }
        await cloudDownload(c.id);
      }
      cloud.conflicts = cloud.conflicts.filter((x) => x.id !== c.id);
      save();
      toast(how === 'here' ? 'Ficou a versão deste aparelho.' : how === 'cloud' ? 'Ficou a versão da conta.' : 'As duas versões ficaram.');
    } catch (e) {
      toast(e.kind === 'changed' ? 'Mudou de novo no outro aparelho. Confira outra vez.' : e.message);
      if (e.kind === 'changed') { closeModal(); cloudSync(); return; }
    }
    if (cloud.conflicts.length) showConflicts(); else { closeModal(); cloudState('ok'); }
    render();
  };

  // ---------- entrar e sair ----------
  let loginLib = null;
  /** Carrega o pacote do login do Google (só no site; uma vez). */
  function loadLogin() {
    if (window.GTLogin) return Promise.resolve();
    if (!loginLib) {
      loginLib = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = 'js/vendor/login.js';
        s.onload = () => (window.GTLogin ? ok() : fail(new Error('login')));
        s.onerror = () => { loginLib = null; fail(new Error('Sem conexão com a internet.')); };
        document.head.appendChild(s);
      });
    }
    return loginLib;
  }

  function loginError(e) {
    const code = (e && e.code) || '';
    if (/popup-closed|cancelled-popup|user-cancelled/.test(code)) return '';
    if (/popup-blocked/.test(code)) return 'O navegador bloqueou a janela do Google. Permita janelas (pop-ups) para este site e tente de novo.';
    if (/unauthorized-domain/.test(code)) return 'Este endereço não está autorizado para o login. Use o site oficial do G-Torneio.';
    if (/network/.test(code) || (e && /internet/.test(e.message))) return 'Sem conexão com a internet.';
    if (/operation-not-allowed/.test(code)) return 'O login com Google ainda não foi ativado no servidor.';
    return 'Não deu para entrar agora. ' + ((e && e.message) || '');
  }

  /** No site: abre a janela do Google. No Windows: abre o navegador do sistema. */
  async function signIn() {
    if (isDesktop()) {
      toast('Abrimos o navegador: entre com o Google lá e depois volte aqui.');
      return window.gtDesktop.login();
    }
    await loadLogin();
    return window.GTLogin.signIn();
  }

  const signInMsg = (e) => (isDesktop() ? ((e && e.message) || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : loginError(e));

  actions.login = async (el) => {
    if (el) el.disabled = true;
    try {
      const r = await signIn();
      const me = C.start(r);
      mustRelogin = false;
      if (C.deleting()) { render(); actions.deleteAccount(); return; } // voltou para terminar a exclusão
      const n = db.tournaments.length;
      toast(`Conectado como ${me.email}.${n ? ' Guardando os torneios na conta…' : ''}`);
      render();
      await cloudSync();
    } catch (e) {
      const msg = signInMsg(e);
      if (msg) toast(msg);
    } finally {
      if (el) el.disabled = false;
    }
  };

  actions.account = () => {
    const me = C && C.info();
    if (C && C.deleting()) { actions.deleteAccount(); return; }
    if (!me) {
      if (!isDesktop() && navigator.onLine) loadLogin().catch(() => {}); // a janela do Google precisa abrir logo no toque
      openModal(`
        <h2>Conta (opcional)</h2>
        <p style="margin-top:0">Entre com o Google para:</p>
        <ul class="small">
          <li><b>backup automático</b> dos torneios;</li>
          <li>usar o mesmo torneio <b>no celular e no computador</b>;</li>
          <li><b>cobrar a inscrição por Pix</b> com segurança.</li>
        </ul>
        <p class="small muted">Sem conta, tudo continua funcionando só neste aparelho.${isDesktop() ? ' No Windows, o login abre no navegador do computador.' : ''}</p>
        <p class="small muted">Com a conta, o app também guarda um registro de uso, sem nenhum dado dos atletas. <a href="#/privacidade">Saiba mais</a></p>
        <div class="modal-actions">
          <button class="btn ghost" data-act="closeModal">Agora não</button>
          <button class="btn accent" data-act="loginModal">Entrar com Google</button>
        </div>`);
      return;
    }
    const pending = db.tournaments.filter((t) => C.base()[t.id] !== C.verOf(t)).length;
    openModal(`
      <h2>Conta</h2>
      <p style="margin-top:0">Conectado como <b>${esc(me.email)}</b>${me.name ? ` (${esc(me.name)})` : ''}.</p>
      <p class="small muted">Os torneios deste aparelho ficam guardados na sua conta e aparecem nos outros aparelhos em que você entrar com ela. ${me.last ? `Última vez que conferiu com a conta: <b>${fmtWhen(new Date(me.last).toISOString())}</b>.` : ''}</p>
      ${pending ? `<div class="notice warn small">${plural(pending, 'torneio ainda não foi guardado', 'torneios ainda não foram guardados')} na conta${cloud.state === 'off' ? ' (sem internet)' : ''}.</div>` : '<div class="notice info small">✓ Tudo guardado na conta.</div>'}
      ${cloud.big.size ? `<div class="notice warn small">${plural(cloud.big.size, 'torneio é grande demais', 'torneios são grandes demais')} para a conta (escudos muito pesados). Ele continua salvo neste aparelho.</div>` : ''}
      <div class="row">
        <button class="btn secondary" data-act="cloudNow">Conferir com a conta agora</button>
        ${cloud.conflicts.length ? '<button class="btn" data-act="cloudConflicts">Resolver versões diferentes</button>' : ''}
      </div>
      <h3 style="margin-top:1.2rem">Sugestões</h3>
      <label class="check"><input type="checkbox" id="contactOk" ${C.contact() === true ? 'checked' : ''}> <span>Aceito receber e-mail do G-Torneio pedindo a minha opinião e sugestões (opcional). Dá para desmarcar quando quiser.</span></label>
      <p class="small muted">A conta guarda um registro de uso: a última vez que você usou, a versão do app, o tipo de aparelho e quantos torneios, times e jogos você tem. Nenhum dado dos atletas. <a href="#/privacidade">Privacidade</a></p>
      <h3 style="margin-top:1.2rem">Sair</h3>
      <p class="small muted" style="margin-top:0">Em computador emprestado ou compartilhado, use <b>Sair e apagar deste aparelho</b>: os torneios continuam na sua conta.</p>
      <div class="modal-actions">
        <button class="btn ghost" data-act="closeModal">Fechar</button>
        <button class="btn secondary" data-act="logout">Sair</button>
        <button class="btn danger" data-act="logout" data-wipe="1">Sair e apagar deste aparelho</button>
      </div>
      <hr class="sep">
      <p class="small muted" style="margin:0">Não quer mais a conta? <button type="button" class="link-btn" data-act="deleteAccount">Apagar minha conta</button></p>`, () => {
      const box = $('#contactOk');
      // A escolha pode ter mudado em outro aparelho: confere na conta (sem internet, fica a deste aparelho).
      C.getContact().then((on) => { if (box.isConnected && !box.disabled) box.checked = on; }).catch(() => {});
      box.addEventListener('change', async () => {
        const on = box.checked;
        box.disabled = true;
        try {
          await C.setContact(on);
          toast(on ? 'Combinado: podemos escrever para você pedindo sugestões.' : 'Pronto: não vamos escrever para você.');
        } catch (e) {
          box.checked = !on;
          toast(`Não deu para guardar a escolha agora. ${e.message}`);
        } finally {
          box.disabled = false;
        }
      });
    });
  };

  // ---------- apagar a conta ----------
  let erasing = false; // exclusão em andamento nesta aba
  let mustRelogin = false; // o servidor pediu login novo (o relógio do aparelho pode estar errado)

  /** Janela da exclusão. Se um pedido anterior parou no meio, oferece continuar ou desistir. */
  function deleteModal(error) {
    const me = C.info();
    const pend = C.deleting();
    if (!isDesktop() && navigator.onLine) loadLogin().catch(() => {}); // a janela do Google precisa abrir logo no toque
    const fresh = me && !mustRelogin && C.recentLogin();
    const why = error ? `<div class="notice warn small" role="alert">${esc(error)}</div>` : '';
    if (pend) {
      openModal(`
        <h2>Terminar de apagar a conta</h2>
        ${why}
        <p style="margin-top:0">A exclusão da conta começou e não terminou. Parte dos dados pode ainda estar no servidor. Enquanto isso, o backup na conta está parado. Os torneios deste aparelho continuam aqui${pend.wipe ? ' e serão apagados só no final, como você pediu' : ''}.</p>
        ${me ? `<p class="small muted">Conta: <b>${esc(me.email)}</b>${fresh ? '' : '. Vamos pedir que você entre de novo com o Google.'}</p>` : '<p class="small muted">Entre de novo com a mesma conta do Google para continuar.</p>'}
        <p class="small" id="delOut" aria-live="polite"></p>
        <div class="modal-actions">
          <button class="btn ghost" data-act="closeModal">Depois</button>
          <button class="btn secondary" data-act="cancelDelete">Desistir e manter a conta</button>
          <button class="btn danger" data-act="${me ? 'runDelete' : 'loginModal'}">${me ? 'Continuar apagando' : 'Entrar com Google'}</button>
        </div>`);
      return;
    }
    openModal(`
      <h2>Apagar minha conta</h2>
      ${why}
      <p style="margin-top:0">Vamos apagar do servidor, de vez, tudo o que é da conta <b>${esc(me.email)}</b>:</p>
      <ul class="small">
        <li>os backups dos torneios;</li>
        <li>as fichas online e a chave Pix (os links enviados aos técnicos param de funcionar);</li>
        <li>os links da arbitragem;</li>
        <li>o seu login no G-Torneio. A sua conta do Google continua normal.</li>
      </ul>
      <p class="small muted">Isso não pode ser desfeito. Se você usa esta conta em outros aparelhos, saia dela neles antes: assim os torneios de lá não somem.</p>
      <form id="fDel">
        <label class="check"><input type="checkbox" id="delWipe"> <span>Apagar também os torneios deste aparelho${db.tournaments.length ? ` (${db.tournaments.length})` : ''}</span></label>
        <div class="field"><label for="delWord">Para confirmar, digite APAGAR</label><input id="delWord" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>
        ${fresh ? '' : '<p class="small muted">Por segurança, o Google vai pedir que você entre de novo.</p>'}
        <p class="small" id="delOut" aria-live="polite"></p>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>
          <button class="btn danger" id="delBtn" disabled>${fresh ? 'Apagar minha conta' : 'Entrar de novo e apagar'}</button>
        </div>
      </form>`, () => {
      const ok = () => $('#delWord').value.trim().toUpperCase() === 'APAGAR';
      $('#delWord').addEventListener('input', () => { $('#delBtn').disabled = !ok(); });
      $('#fDel').addEventListener('submit', (e) => {
        e.preventDefault();
        if (ok()) runDelete($('#delWipe').checked);
      });
    });
  }

  actions.deleteAccount = () => { if (C && (C.info() || C.deleting())) deleteModal(''); else actions.account(); };
  actions.runDelete = () => { const d = C.deleting(); if (d) runDelete(d.wipe); };

  actions.cancelDelete = () => {
    if (erasing) return;
    C.endDelete();
    closeModal();
    cloudState(C.info() ? 'ok' : '');
    toast(C.info() ? 'A conta foi mantida. Guardando os torneios de novo…' : 'A exclusão foi cancelada.');
    if (!C.info()) return;
    db.tournaments.forEach(refreshOnlineInvs); // recria as fichas online que já tinham saído
    cloudSync();
  };

  /** Os links online da conta apagada não existem mais: os times voltam a ficar sem link. */
  function forgetOwnedLinks(uid) {
    db.tournaments.forEach((t) => {
      if (t.arb && t.arb.own === uid) { delete t.arb; t.updatedAt = Date.now(); } // o link saiu do servidor com a conta
      const mine = t.teams.filter((tm) => tm.online && tm.online.own === uid);
      if (!mine.length) return;
      mine.forEach((tm) => { delete tm.online; });
      if (t.online && !t.teams.some((tm) => tm.online && tm.online.key)) t.online = { enabled: false, open: false };
      t.updatedAt = Date.now();
    });
  }

  async function runDelete(wipe) {
    const me = C.info();
    if (erasing || !me) return;
    erasing = true;
    $$('#modalBody button, #modalBody input').forEach((b) => { b.disabled = true; });
    const say = (m) => { const o = $('#delOut'); if (o) o.textContent = m; };
    let fail = null;
    try {
      // 1. Login recente, antes de apagar qualquer coisa.
      if (mustRelogin || !C.recentLogin()) {
        say('Entre de novo com o Google para confirmar que é você…');
        let r;
        try { r = await signIn(); } catch (e) { throw new Error(signInMsg(e) || 'Você fechou a janela do Google antes de entrar.'); }
        if (r.uid !== me.uid) throw new Error(`Você entrou com outra conta (${r.email}). Para apagar esta, entre com ${me.email}.`);
        C.start(r);
        mustRelogin = false;
      }
      // 2. Para o backup e espera o que estiver no meio do caminho.
      C.beginDelete(wipe);
      clearTimeout(cloud.timer);
      for (let i = 0; cloud.busy && i < 150; i++) await new Promise((ok) => { setTimeout(ok, 200); });
      await Promise.allSettled([...fbBusy.values()]);
      clearTimeout(arb.timer);
      await Promise.allSettled([...arb.busy.values()]);
      // 3. Links criados antes de entrar na conta: só saem se os torneios daqui também saírem.
      if (wipe) {
        const keys = db.tournaments.flatMap((t) => t.teams).filter((tm) => tm.online && tm.online.key && tm.online.own !== me.uid).map((tm) => tm.online.key);
        const res = await Promise.allSettled(keys.map(fbDelete));
        const off = res.find((x) => x.status === 'rejected' && x.reason.kind === 'offline');
        if (off) throw off.reason;
      }
      await C.deleteAccount(say);
    } catch (e) {
      fail = e;
      if (e.kind === 'relogin') mustRelogin = true;
    } finally {
      erasing = false;
    }
    if (fail) {
      cloudState(C.deleting() ? 'err' : C.info() ? 'ok' : '', C.deleting() ? DEL_PENDING : '');
      if (C.info() || C.deleting()) deleteModal(fail.message); else { closeModal(); toast(fail.message); }
      return;
    }
    aj = null;
    inbox.tid = null;
    inbox.items = Object.create(null);
    cloud.conflicts = [];
    cloud.big.clear();
    if (wipe) {
      db.tournaments = [];
      try { localStorage.removeItem(KEY + '-corrompido'); } catch (e) { /* sem armazenamento */ }
    } else forgetOwnedLinks(me.uid);
    save();
    closeModal();
    cloudState('');
    go('#/');
    toast(wipe ? 'Conta e torneios apagados.' : 'Conta apagada. Os torneios continuam neste aparelho.');
  }

  actions.cloudNow = () => { closeModal(); cloudSync(); };
  actions.loginModal = (el) => { closeModal(); actions.login(el); };
  actions.cloudConflicts = () => showConflicts();

  actions.logout = (el) => {
    const wipe = !!el.dataset.wipe;
    if (wipe) {
      const pending = db.tournaments.filter((t) => C.base()[t.id] !== C.verOf(t));
      if (pending.length && !confirm(`Atenção: ${pending.map((t) => t.name).join(', ')} ainda não ${pending.length === 1 ? 'foi guardado' : 'foram guardados'} na conta e ${pending.length === 1 ? 'será perdido' : 'serão perdidos'}. Apagar mesmo assim?`)) return;
      if (!pending.length && !confirm('Sair e apagar os torneios deste aparelho? Eles continuam na sua conta.')) return;
      db.tournaments = [];
      save();
    }
    clearTimeout(cloud.timer);
    cloud.conflicts = [];
    C.stop();
    closeModal();
    cloudState('');
    go('#/');
    toast(wipe ? 'Você saiu e os torneios foram apagados deste aparelho.' : 'Você saiu da conta. Os torneios continuam neste aparelho.');
  };

  // ---------- login do G-Torneio do Windows (página aberta no navegador do sistema) ----------
  const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  function desktopLoginParams() {
    const q = new URLSearchParams((location.hash.split('?')[1] || ''));
    const p = Number(q.get('p'));
    const s = q.get('s') || '';
    const k = q.get('k') || '';
    if (!Number.isInteger(p) || p < 1024 || p > 65535 || !/^[A-Za-z0-9_-]{16,64}$/.test(s) || !/^[A-Za-z0-9_-]{80,100}$/.test(k)) return null;
    return { p, s, k };
  }

  function renderDesktopLogin() {
    const ok = desktopLoginParams();
    if (ok && navigator.onLine) setTimeout(() => loadLogin().catch(() => {}), 100);
    return `<div class="card" style="max-width:560px;margin:1rem auto">
      <h2>Entrar no G-Torneio do Windows</h2>
      ${ok ? `<p>Toque no botão e escolha a sua conta do Google. Depois, volte para o G-Torneio no computador: ele já vai estar conectado.</p>
      <button class="btn accent" data-act="desktopLogin">Entrar com Google</button>
      <p class="small muted">A conta é enviada criptografada só para o G-Torneio aberto neste computador.</p>
      <div id="dlOut"></div>` : '<div class="notice warn">Link de entrada inválido ou incompleto. Volte ao G-Torneio no computador e toque em <b>Entrar com Google</b> de novo.</div>'}
    </div>`;
  }

  actions.desktopLogin = async (el) => {
    const prm = desktopLoginParams();
    if (!prm) return;
    el.disabled = true;
    try {
      await loadLogin();
      const r = await window.GTLogin.signIn();
      const subtle = crypto.subtle;
      const appKey = await subtle.importKey('raw', unb64u(prm.k), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const eph = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
      const key = await subtle.deriveKey({ name: 'ECDH', public: appKey }, eph.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = new TextEncoder().encode(JSON.stringify({ uid: r.uid, email: r.email, name: r.name, refreshToken: r.refreshToken }));
      const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(prm.s) }, key, body);
      const e = b64u(await subtle.exportKey('raw', eph.publicKey));
      $('#dlOut').innerHTML = '<div class="notice info">✓ Pronto. Voltando para o G-Torneio do computador…</div>';
      location.href = `http://127.0.0.1:${prm.p}/cb?s=${prm.s}&e=${e}&iv=${b64u(iv)}&c=${b64u(ct)}`;
    } catch (e) {
      const msg = loginError(e);
      if (msg) toast(msg);
      el.disabled = false;
    }
  };

  cloudReady = true;
  // Quando conferir com a conta: ao abrir, ao voltar a internet e ao voltar para o app (no máximo a cada minuto).
  if (C && C.info()) setTimeout(cloudSync, 800);
  // Links da arbitragem: confere ao abrir (uma mudança feita sem internet ainda pode estar pendente).
  if (C && C.info() && db.tournaments.some((t) => t.arb)) setTimeout(arbFlush, 3000);
  window.addEventListener('online', () => { if (C && C.info()) { cloudSync(); arbSoon(); } });
  document.addEventListener('visibilitychange', () => {
    if (!C || !C.info()) return;
    if (document.visibilityState === 'visible' && Date.now() - cloud.lastFull > 60000) cloudSync();
    if (document.visibilityState === 'hidden' && cloud.timer) { clearTimeout(cloud.timer); cloud.timer = null; cloudPush(); }
  });

  $('#cloudBtn').addEventListener('click', () => actions.account());

  // Rodapé: "Enviar sugestão" (só quando o formulário está configurado).
  if (feedbackUrl()) {
    $('#feedbackLink').href = feedbackUrl();
    $('#feedbackFoot').classList.remove('hidden');
  }
  cloudState(C && C.info() ? 'ok' : '');

  // ---------- PWA ----------
  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    $('#installBtn').classList.remove('hidden');
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    $('#installBtn').classList.add('hidden');
  });

  render();
})();
