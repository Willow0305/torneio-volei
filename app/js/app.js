/* Interface do app de torneios de vôlei. Depende de window.VB (engine.js). */
(function () {
  'use strict';

  const KEY = 'volei-torneios-v1';
  const DRAFT_KEY = 'volei-inscricao-rascunho';
  const view = document.getElementById('view');
  const tabsEl = document.getElementById('tabs');
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modalBody');

  let db = load();
  let T = null; // torneio aberto (na aba Ajustes, aponta para o rascunho)
  let aj = null; // rascunho dos ajustes: { tid, draft, dirty }
  const ui = { gameFilter: 'all', pendingOnly: false, justDrawn: false };

  // ---------- armazenamento ----------
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && Array.isArray(d.tournaments)) {
        d.tournaments.forEach(VB.migrate);
        return d;
      }
    } catch (e) { /* dados corrompidos: começa vazio */ }
    return { tournaments: [] };
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      toast('Não foi possível salvar: ' + e.message);
    }
  }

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
  }

  // ---------- utilitários ----------
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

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

  function fmtDate(d) {
    if (!d) return '';
    const [y, m, dd] = d.split('-');
    return `${dd}/${m}/${y}`;
  }

  function teamName(id) {
    if (!id) return '';
    const tm = T.teams.find((x) => x.id === id);
    return tm ? tm.name : '?';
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
      team: tm.name,
      staff: tm.staff || [],
      players: tm.players || [],
      source,
    };
  }

  function teamPdf(tm, source) {
    return registrationPdfFile(tournamentPdfInfo(tm, source));
  }

  // ---------- rotas ----------
  function parseHash() {
    return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  }

  function go(h) {
    if (location.hash === h) render();
    else location.hash = h;
  }

  function tabList(t) {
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

  function render() {
    const p = parseHash();
    const title = $('#topTitle');
    if (p[0] === 't' && p[1]) {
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
      view.innerHTML = TAB_RENDER[tab]();
      updateSaveBar();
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
      document.title = 'G-Torneio';
      view.innerHTML = renderHome();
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
  const actions = {};
  const changes = {};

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

  // ---------- início ----------
  function phaseInfo(t) {
    if (t.bracket && VB.podium(t)) return ['Encerrado', 'ok'];
    if (t.phase === 'knockout') return ['Mata-mata', 'warn'];
    if (t.phase === 'groups') return [t.groups.length === 1 ? 'Em andamento' : 'Fase de chaves', 'warn'];
    return ['Inscrições', ''];
  }

  function renderHome() {
    const list = db.tournaments.slice().sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    const cards = list.map((t) => {
      const [ph, cls] = phaseInfo(t);
      return `<a class="card" href="#/t/${t.id}" style="display:block;text-decoration:none;color:inherit">
        <div class="row"><h3 style="margin:0;flex:1">${esc(t.name)}</h3><span class="badge ${cls}">${ph}</span></div>
        <div class="muted small">${[esc(t.category && t.category.label), fmtDate(t.date), esc(t.place)].filter(Boolean).join(' · ') || '&nbsp;'}</div>
        <div class="small" style="margin-top:.4rem">${plural(t.teams.length, 'time', 'times')}</div>
      </a>`;
    }).join('');
    return `
      <div class="row" style="margin-bottom:1rem">
        <h2 style="margin:0">Meus torneios</h2><span class="spacer"></span>
        <button class="btn" data-act="newTournament">+ Novo torneio</button>
      </div>
      ${list.length ? `<div class="grid">${cards}</div>` : `
        <div class="card empty">
          <p style="font-size:2.5rem;margin:0">🏐</p>
          <p>Nenhum torneio ainda. Crie o primeiro para cadastrar os times e fazer o sorteio.</p>
          <button class="btn accent" data-act="newTournament">Criar torneio</button>
        </div>`}
      <div class="card flat">
        <h3>Mais opções</h3>
        <div class="row">
          <a class="btn secondary" href="#/inscricao">Ficha de inscrição para técnicos</a>
          <button class="btn secondary" data-act="receiveTournament">Receber torneio por código</button>
          <button class="btn ghost" data-act="importBackup">Importar backup (.json)</button>
        </div>
        <p class="small muted">Tudo fica salvo neste aparelho e funciona sem internet. Para passar um torneio entre computador e celular, use <b>⚙ Ajustes → Enviar torneio por código</b> em um e <b>Receber torneio por código</b> no outro.</p>
      </div>`;
  }

  function radio(name, value, title, desc, checked) {
    return `<label><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><strong>${title}</strong><span class="small muted">${desc}</span></label>`;
  }

  actions.newTournament = () => openModal(`
    <h2>Novo torneio</h2>
    <form id="fNew">
      <div class="field"><label for="nt-name">Nome</label><input id="nt-name" name="tname" required placeholder="Ex.: Copa de Verão 2027"></div>
      <div class="fields-2">
        <div class="field"><label for="nt-date">Data</label><input id="nt-date" type="date" name="tdate"></div>
        <div class="field"><label for="nt-place">Local</label><input id="nt-place" name="tplace" placeholder="Ginásio..."></div>
      </div>
      <div class="field"><label>Formato</label>
        <div class="choice">
          ${radio('tformat', 'rr', 'Todos contra todos', 'Tabela única; quem somar mais vence.', false)}
          ${radio('tformat', 'groups', 'Chaves + mata-mata', 'Sorteio em chaves; os melhores avançam.', true)}
          ${radio('tformat', 'ko', 'Mata-mata', 'Eliminatória simples desde o início.', false)}
        </div>
        <div class="hint">Dá para mudar depois em Ajustes, até o sorteio.</div>
      </div>
      <div class="field"><label for="nt-cat">Categoria</label>
        <select id="nt-cat" name="tcat">
          <option value="0">Adulto / livre</option>
          ${[11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 23].map((n) => `<option value="${n}">Sub-${n}</option>`).join('')}
        </select>
        <div class="hint">Idade conta pelo ano de nascimento. Ajuste o nome (ex.: "Sub-17 Feminino") em Ajustes.</div>
      </div>
      <div class="field"><label for="nt-sets">Partidas</label>
        <select id="nt-sets" name="tsets">
          <option value="1">Set único</option>
          <option value="2" selected>Melhor de 3 sets</option>
          <option value="3">Melhor de 5 sets</option>
        </select>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>
        <button class="btn">Criar torneio</button>
      </div>
    </form>`, () => {
    const f = $('#fNew');
    $('#nt-name').focus();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const t = VB.newTournament(String(fd.get('tname')).trim());
      t.date = fd.get('tdate') || '';
      t.place = String(fd.get('tplace') || '').trim();
      t.settings.setsToWin = Number(fd.get('tsets'));
      const age = Number(fd.get('tcat'));
      if (age) t.category = { label: `Sub-${age}`, ageLimit: age, refYear: 0 };
      const fmt = fd.get('tformat');
      if (fmt === 'rr') Object.assign(t.format, { type: 'groups', numGroups: 1, knockout: false, qualifyPerGroup: 4 });
      if (fmt === 'ko') t.format.type = 'knockout';
      db.tournaments.push(t);
      save();
      closeModal();
      go(`#/t/${t.id}/times`);
    });
  });

  actions.importBackup = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const list = Array.isArray(data.tournaments) ? data.tournaments : [data];
        let n = 0;
        list.forEach((t) => {
          if (!t || !Array.isArray(t.teams) || !t.settings || !t.format) throw new Error('Arquivo não é um backup deste app.');
          addReceived(VB.migrate(t), 'do arquivo');
          n++;
        });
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
    const t = settledT();
    const code = await VB.packTournament(t);
    showCode(
      'Enviar torneio por código',
      'Mande este código para o outro aparelho (computador ou celular). Lá, na tela inicial, toque em <b>Receber torneio por código</b> e cole. Vai tudo: times, jogadores, chaves, jogos e resultados.',
      code,
      `Torneio "${t.name}" — no app G-Torneio, toque em "Receber torneio por código" e cole:`,
    );
  };

  // ---------- times ----------
  function renderTimes() {
    const locked = T.phase !== 'setup';
    const items = T.teams.map((tm, i) => {
      const issues = tm.players.map((p) => VB.playerEligibility(T, p.birthDate) && `${p.name}: ${VB.playerEligibility(T, p.birthDate)}`).filter(Boolean);
      return `<li>
        <span class="muted small" style="min-width:1.6rem">${i + 1}.</span>
        <span class="team-name">${esc(tm.name)}</span>
        ${tm.seed ? `<span class="badge seed" title="Cabeça de chave">CC ${tm.seed}</span>` : ''}
        ${issues.length ? `<span class="badge warn" title="${esc(issues.join('\n'))}">⚠ ${issues.length} fora da categoria</span>` : ''}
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
        ${locked ? `<div class="notice info">O sorteio já foi feito: dá para editar nomes e jogadores, mas não incluir ou remover times. Para isso use <b>⚙ Ajustes → Desfazer sorteio</b>.</div>` : `
          <div class="field">
            <label for="newTeams">Adicionar times</label>
            <textarea id="newTeams" placeholder="Um time por linha&#10;Ex.:&#10;Águias&#10;Tubarões&#10;Leões"></textarea>
            <div class="hint">Pode colar a lista inteira de uma vez. Jogadores são opcionais (botão Editar).</div>
          </div>
          <div class="row"><button class="btn" data-act="addTeams">Adicionar</button></div>`}
      </div>
      <div class="card">
        ${T.teams.length ? `<ul class="team-list">${items}</ul>` : '<div class="empty">Nenhum time cadastrado.</div>'}
      </div>
      <div class="card flat">
        <h3>Ficha de inscrição para técnicos</h3>
        <ol class="small muted" style="margin-top:0;padding-left:1.2rem">
          <li>Toque em <b>📝 Ficha de inscrição</b> no time e envie o <b>link</b> ao técnico (WhatsApp, SMS, e-mail...). Sem internet, dá para enviar como código.</li>
          <li>O técnico abre o link no navegador, <b>sem instalar nada</b>, preenche comissão técnica e jogadores e gera o <b>código de resposta</b>.</li>
          <li>Você cola o código de resposta em <b>Importar ficha preenchida</b>.</li>
          <li>Para deixar registrado, toque em <b>📄 PDF</b> no time: sai a ficha com comissão técnica, jogadores e campos de assinatura.</li>
        </ol>
        <div class="row">
          <button class="btn secondary" data-act="importReg">Importar ficha preenchida</button>
        </div>
      </div>
      ${!locked && T.teams.length >= 2 ? `<a class="btn block accent" href="#/t/${T.id}/chaves">Próximo: sorteio →</a>` : ''}`;
  }

  function findTeamByName(name, exceptId) {
    const n = name.trim().toLowerCase();
    return T.teams.find((x) => x.name.trim().toLowerCase() === n && x.id !== exceptId);
  }

  actions.addTeams = () => {
    const lines = $('#newTeams').value.split(/\r?\n/).map((s) => s.replace(/^\s*\d+[.)-]\s*/, '').trim()).filter(Boolean);
    let added = 0;
    const skipped = [];
    lines.forEach((name) => {
      if (findTeamByName(name)) { skipped.push(name); return; }
      T.teams.push(VB.newTeam(name));
      added++;
    });
    commit();
    toast(`${plural(added, 'time adicionado', 'times adicionados')}${skipped.length ? ` · ${skipped.length} repetido(s) ignorado(s)` : ''}.`);
  };

  actions.removeTeam = (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    if (!tm || !confirm(`Remover "${tm.name}"?`)) return;
    T.teams = T.teams.filter((x) => x.id !== tm.id);
    commit();
  };

  function playerRow(p) {
    p = p || {};
    return `<div class="prow">
      <input name="pnum" type="number" min="0" max="99" inputmode="numeric" placeholder="Nº" aria-label="Número da camisa" value="${p.number == null ? '' : esc(p.number)}">
      <input name="pname" placeholder="Nome do jogador" aria-label="Nome do jogador" value="${esc(p.name || '')}">
      <input name="pbirth" type="date" aria-label="Data de nascimento" title="Data de nascimento" value="${esc(p.birthDate || '')}">
      <select name="ppos" aria-label="Posição"><option value="">Posição</option>${VB.POSITIONS.map((x) => `<option ${p.position === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <button type="button" class="icon-btn" data-act="removeRow" aria-label="Remover jogador">✕</button>
    </div>`;
  }

  function staffRow(s) {
    s = s || {};
    return `<div class="srow">
      <input name="sname" placeholder="Nome" aria-label="Nome do membro da comissão" value="${esc(s.name || '')}">
      <select name="srole" aria-label="Função">${VB.STAFF_ROLES.map((x) => `<option ${(s.role || 'Técnico') === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <button type="button" class="icon-btn" data-act="removeRow" aria-label="Remover membro">✕</button>
    </div>`;
  }

  /** Bloco de comissão técnica + jogadores, usado na edição do time e na ficha do técnico. */
  function rosterHtml(staff, players, minYear) {
    return `
      <h3>Comissão técnica</h3>
      <div class="slist">${(staff && staff.length ? staff : [{ role: 'Técnico' }]).map(staffRow).join('')}</div>
      <button type="button" class="btn small secondary" data-act="addStaffRow" style="margin-top:.4rem">+ Membro da comissão</button>
      <h3 style="margin-top:1.1rem">Jogadores</h3>
      ${minYear ? `<div class="notice info small">Categoria: atletas nascidos em <b>${minYear}</b> ou depois.</div>` : ''}
      <div class="prow head" aria-hidden="true"><span>Nº</span><span>Nome</span><span>Nascimento</span><span>Posição</span><span></span></div>
      <div class="plist">${(players && players.length ? players : [{}]).map(playerRow).join('')}</div>
      <button type="button" class="btn small secondary" data-act="addPlayerRow" style="margin-top:.4rem">+ Jogador</button>`;
  }

  /** Lê comissão e jogadores; erros impedem salvar, avisos (idade) pedem confirmação. */
  function readRoster(form, minYear) {
    const players = [];
    const staff = [];
    const errors = [];
    const warnings = [];
    const nums = {};
    $$('.plist .prow', form).forEach((row) => {
      const name = $('[name=pname]', row).value.trim();
      const numRaw = $('[name=pnum]', row).value.trim();
      const birthDate = $('[name=pbirth]', row).value;
      const position = $('[name=ppos]', row).value;
      if (!name && !numRaw && !birthDate) return;
      if (!name) { errors.push(`Camisa ${numRaw || '?'}: falta o nome do jogador.`); return; }
      const number = numRaw === '' ? null : parseInt(numRaw, 10);
      if (number != null) {
        if (nums[number]) errors.push(`Camisa ${number} repetida (${nums[number]} e ${name}).`);
        nums[number] = name;
      }
      const issue = VB.eligibilityByYear(minYear, birthDate);
      if (issue) warnings.push(`${name}: ${issue}`);
      players.push({ name, number, birthDate, position });
    });
    $$('.slist .srow', form).forEach((row) => {
      const name = $('[name=sname]', row).value.trim();
      if (name) staff.push({ name, role: $('[name=srole]', row).value });
    });
    players.sort((a, b) => (a.number == null ? 999 : a.number) - (b.number == null ? 999 : b.number));
    return { players, staff, errors, warnings };
  }

  function confirmWarnings(warnings) {
    return !warnings.length || confirm(`Atenção, jogadores fora da categoria:\n\n${warnings.join('\n')}\n\nSalvar mesmo assim?`);
  }

  actions.addPlayerRow = (el) => {
    const list = $('.plist', el.closest('form'));
    list.insertAdjacentHTML('beforeend', playerRow());
    $('.prow:last-child [name=pnum]', list).focus();
  };

  actions.addStaffRow = (el) => {
    const list = $('.slist', el.closest('form'));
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
          <div class="field"><label for="tm-name">Nome</label><input id="tm-name" name="tname" required value="${esc(tm.name)}"></div>
          <div class="field">
            <label for="tm-seed">Cabeça de chave</label>
            <select id="tm-seed" name="seed" ${locked ? 'disabled' : ''}>${seedOpts}</select>
            <div class="hint">Ficam em chaves diferentes no sorteio (1º = mais forte).</div>
          </div>
        </div>
        ${rosterHtml(tm.staff, tm.players, VB.minBirthYear(T))}
        <ul class="errors" id="teamErr"></ul>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-act="closeModal">Cancelar</button>
          <button class="btn">Salvar</button>
        </div>
      </form>`, () => {
      const f = $('#fTeam');
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = $('#tm-name').value.trim();
        const { players, staff, errors, warnings } = readRoster(f, VB.minBirthYear(T));
        if (findTeamByName(name, tm.id)) errors.unshift('Já existe outro time com esse nome.');
        if (errors.length) {
          $('#teamErr').innerHTML = errors.map((x) => `<li>${esc(x)}</li>`).join('');
          return;
        }
        if (!confirmWarnings(warnings)) return;
        tm.name = name;
        tm.staff = staff;
        if (!locked) tm.seed = Number($('#tm-seed').value);
        tm.players = players;
        closeModal();
        commit();
      });
    });
  };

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
    const players = reg.players
      .filter((p) => p && p.name)
      .map((p) => ({
        name: String(p.name).slice(0, 80),
        number: Number.isInteger(p.number) ? p.number : null,
        birthDate: /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate || '') ? p.birthDate : '',
        position: VB.POSITIONS.includes(p.position) ? p.position : '',
      }));
    const staff = (Array.isArray(reg.staff) ? reg.staff : (reg.coach ? [{ name: reg.coach, role: 'Técnico' }] : []))
      .filter((s) => s && s.name)
      .map((s) => ({ name: String(s.name).slice(0, 80), role: VB.STAFF_ROLES.includes(s.role) ? s.role : 'Técnico' }));
    let tm = (reg.tid === T.id && T.teams.find((x) => x.id === reg.teamId)) || findTeamByName(reg.team);
    if (tm) {
      if (!confirm(`Atualizar "${tm.name}" com ${plural(players.length, 'jogador', 'jogadores')} e ${plural(staff.length, 'membro', 'membros')} da comissão técnica?`)) return;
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
    commit();
    const issues = players.filter((p) => VB.playerEligibility(T, p.birthDate)).length;
    const file = teamPdf(tm, 'importada pela organização');
    openModal(`
      <h2>Inscrição importada</h2>
      <p><b>${esc(tm.name)}</b>: ${plural(players.length, 'jogador', 'jogadores')} e ${plural(staff.length, 'membro', 'membros')} da comissão técnica.</p>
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
  };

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

  actions.teamForm = (el) => {
    const tm = T.teams.find((x) => x.id === el.dataset.id);
    if (!tm) return;
    const cat = VB.categoryText(T);
    const inv = VB.makeInvite(T, tm);
    const link = VB.inviteUrl(inv, publicBase());
    const code = VB.encodeInvite(inv);
    const shareMsg = `Ficha de inscrição do time ${tm.name} — ${T.name}.\nAbra o link, preencha a comissão técnica e os jogadores e me envie o código de resposta que aparecer no final (não precisa instalar nada):`;
    openModal(`
      <h2>Ficha de inscrição para técnicos · ${esc(tm.name)}</h2>
      <p class="small muted">Envie este <b>link</b> ao técnico. Ele abre a ficha no navegador do celular ou do computador, <b>sem instalar nada</b>, já com o nome do time${cat ? ` e a categoria (${esc(cat)})` : ''}${tm.players.length ? ' e os jogadores já cadastrados' : ''}. No final ele te devolve um código de resposta para colar em <b>Importar ficha preenchida</b>.</p>
      <textarea readonly class="code-box" id="linkOut" style="min-height:90px">${esc(link)}</textarea>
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
          ${pv.warn ? `<div class="notice">${esc(pv.warn)}</div>` : ''}
          <p class="small muted">Os classificados por chave e a repescagem ainda podem ser ajustados depois, na aba Classificação, antes de gerar o mata-mata. Times marcados como cabeça de chave são separados no sorteio.</p>
          <button class="btn accent block" data-act="draw" ${n < 2 ? 'disabled' : ''}>🎲 Sortear ${f.numGroups > 1 ? 'chaves' : 'tabela'}</button>
          ${n < 2 ? '<p class="small muted">Cadastre pelo menos 2 times.</p>' : ''}
        </div>`;
    }
    const locked = VB.hasResults(T.matches.filter((m) => m.stage === 'group'));
    const G = T.groups.length;
    const cards = T.groups.map((g, gi) => `
      <div class="card group-card">
        <h3>${esc(g.name)} <span class="badge">${g.teamIds.length}</span></h3>
        <ul class="team-list">${g.teamIds.map((id, pos) => {
          const tm = T.teams.find((x) => x.id === id);
          const delay = ui.justDrawn ? `style="animation-delay:${(pos * G + gi) * 0.18}s"` : '';
          const move = locked || G < 2 ? '' : `<select class="no-print" style="width:auto;min-height:32px;padding:.2rem" aria-label="Mover ${esc(tm.name)}" data-change="moveTeam" data-id="${id}">
              ${T.groups.map((x, i) => `<option value="${i}" ${i === gi ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
          return `<li ${delay}><span class="team-name">${esc(tm.name)}</span>${tm.seed ? `<span class="badge seed">CC ${tm.seed}</span>` : ''}${move}</li>`;
        }).join('')}</ul>
      </div>`).join('');
    return `
      <div class="row no-print" style="margin-bottom:1rem">
        <h2 style="margin:0">${G > 1 ? 'Chaves sorteadas' : 'Tabela'}</h2><span class="spacer"></span>
        ${locked ? '' : '<button class="btn secondary" data-act="draw">🎲 Sortear novamente</button>'}
        <button class="btn ghost" data-act="print">Imprimir</button>
        <a class="btn" href="#/t/${T.id}/jogos">Ver jogos →</a>
      </div>
      ${locked ? '' : '<p class="small muted no-print">Antes do primeiro resultado ainda dá para refazer o sorteio ou mover um time de chave (os jogos são refeitos automaticamente).</p>'}
      <div class="grid">${cards}</div>`;
  }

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
          <button class="btn accent block" data-act="draw" ${n < 2 ? 'disabled' : ''}>🎲 Sortear mata-mata</button>
        </div>`;
    }
    const locked = VB.hasResults(T.matches);
    const first = T.bracket.rounds[0].map((id) => T.matches.find((m) => m.id === id));
    return `
      <div class="row" style="margin-bottom:1rem">
        <h2 style="margin:0">Confrontos sorteados</h2><span class="spacer"></span>
        ${locked ? '' : '<button class="btn secondary" data-act="draw">🎲 Sortear novamente</button>'}
        <a class="btn" href="#/t/${T.id}/matamata">Ver chaveamento →</a>
      </div>
      <div class="card"><ul class="team-list">${first.map((m, i) => `<li ${ui.justDrawn ? `style="animation:pop .35s ease both;animation-delay:${i * 0.25}s"` : ''}>
        <span class="team-name">${m.a ? esc(teamName(m.a)) : '<i class="muted">folga</i>'}</span><b class="muted">x</b>
        <span class="team-name" style="text-align:right">${m.b ? esc(teamName(m.b)) : '<i class="muted">folga</i>'}</span></li>`).join('')}</ul></div>`;
  }

  actions.draw = () => {
    if (T.phase !== 'setup' && !confirm('Refazer o sorteio? Os confrontos atuais serão descartados.')) return;
    if (T.format.type === 'knockout') VB.startKnockoutOnly(T);
    else VB.startGroups(T);
    ui.justDrawn = true;
    commit();
    ui.justDrawn = false;
    toast('Sorteio realizado!');
  };

  changes.moveTeam = (el) => {
    VB.moveTeam(T, el.dataset.id, Number(el.value));
    commit();
    toast('Time movido e jogos refeitos.');
  };

  actions.print = () => window.print();

  // ---------- jogos ----------
  function matchCard(m) {
    const r = VB.summary(T, m);
    const nameA = m.a ? esc(teamName(m.a)) : '<span class="muted">A definir</span>';
    const nameB = m.b ? esc(teamName(m.b)) : '<span class="muted">A definir</span>';
    const scored = r.finished || r.started;
    const partials = m.wo ? `W.O. (${esc(teamName(m.wo === 'a' ? m.a : m.b))} ausente)` : (m.sets || []).map((s) => `${s[0]}-${s[1]}`).join(' · ');
    const where = [m.court && `Quadra ${esc(m.court)}`, m.time && esc(m.time)].filter(Boolean).join(' · ');
    const inner = `
      <span class="t ${r.winner === m.a && m.a ? 'win' : ''}">${nameA}</span>
      <span class="score ${scored ? '' : 'pending'}">${scored ? `${r.setsA} x ${r.setsB}` : 'x'}</span>
      <span class="t b ${r.winner === m.b && m.b ? 'win' : ''}">${nameB}</span>
      ${where || partials || (r.errors.length && r.started) ? `<span class="meta"><span>${where}</span><span>${partials}${r.started && !r.finished && !m.wo ? ' (em andamento)' : ''}</span></span>` : ''}`;
    if (m.a && m.b) return `<button class="match" data-act="score" data-id="${m.id}" title="Lançar resultado">${inner}</button>`;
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
    const keep = (m) => !ui.pendingOnly || !VB.summary(T, m).finished;
    const chips = [['all', 'Todos']];
    if (T.groups.length > 1) T.groups.forEach((g, i) => chips.push(['g' + i, g.name]));
    if (T.bracket) chips.push(['ko', 'Mata-mata']);
    const f = ui.gameFilter;
    let html = '';

    if (T.groups.length) {
      T.groups.forEach((g, gi) => {
        if (f !== 'all' && f !== 'g' + gi) return;
        const ms = T.matches.filter((m) => m.stage === 'group' && m.group === gi);
        const rounds = Array.from(new Set(ms.map((m) => m.round))).sort((a, b) => a - b);
        let block = '';
        rounds.forEach((r) => {
          const list = ms.filter((m) => m.round === r && keep(m));
          if (list.length) block += `<div class="round-title">${T.groups.length > 1 ? esc(g.name) + ' · ' : ''}Rodada ${r + 1}</div>${list.map(matchCard).join('')}`;
        });
        html += block;
      });
    }
    if (T.bracket && (f === 'all' || f === 'ko')) {
      const R = T.bracket.rounds.length;
      T.bracket.rounds.forEach((ids, ri) => {
        const list = ids.map((id) => T.matches.find((m) => m.id === id)).filter((m) => !m.bye && keep(m));
        if (list.length) html += `<div class="round-title">${VB.roundName(ri, R)}</div>${list.map(matchCard).join('')}`;
      });
      if (T.bracket.thirdId) {
        const m = T.matches.find((x) => x.id === T.bracket.thirdId);
        if (keep(m)) html += `<div class="round-title">Disputa de 3º lugar</div>${matchCard(m)}`;
      }
    }
    return `
      <div class="card no-print" style="padding:.75rem 1rem">
        <div class="row"><b>${done} de ${real.length} jogos concluídos</b><span class="spacer"></span>
          <label class="check small"><input type="checkbox" data-change="pendingOnly" ${ui.pendingOnly ? 'checked' : ''}> Só pendentes</label>
          <button class="btn small ghost" data-act="print">Imprimir</button>
        </div>
        <div class="progress"><div style="width:${pct}%"></div></div>
        ${chips.length > 1 ? `<div class="filters" style="margin:0">${chips.map(([k, l]) => `<button class="chip ${f === k ? 'active' : ''}" data-act="gameFilter" data-f="${k}">${esc(l)}</button>`).join('')}</div>` : ''}
      </div>
      ${html || '<div class="card empty">Nenhum jogo pendente aqui. 🎉</div>'}`;
  }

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
          <div class="field"><label for="sc-court">Quadra</label><input id="sc-court" value="${esc(m.court)}"></div>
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
          <tbody>${g.rows.map((r, i) => `<tr class="${qualified.has(r.id) ? 'q' : extras.has(r.id) ? 'x' : ''}"><td>${i + 1}</td><td class="name">${esc(r.name)}</td>${statsCells(r)}</tr>`).join('')}</tbody>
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
            <tbody>${show.map((r, i) => `<tr class="${extras.has(r.id) ? 'x' : ''}"><td>${i + 1}</td><td class="name">${esc(r.name)}</td><td>${r.pos}º ${esc(r.groupName.replace('Chave ', ''))}</td><td>${r.played}</td>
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
      const label = id ? tag + esc(teamName(id)) : `<span class="tbd">${m.bye ? 'folga' : 'a definir'}</span>`;
      const score = m.bye ? '' : (r.started || r.finished ? sets : '');
      return `<div class="line ${id && r.winner === id && !m.bye ? 'win' : ''}"><span>${label}</span><span>${score}</span></div>`;
    };
    const inner = line(m.a, r.setsA, m.labelA) + line(m.b, r.setsB, m.labelB);
    const meta = [m.court && `Quadra ${esc(m.court)}`, m.time].filter(Boolean).join(' · ');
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
          <div class="p2"><span class="muted small">2º lugar</span><strong>${esc(teamName(p.second))}</strong></div>
          <div class="p1"><span class="muted small">Campeão</span><strong>${esc(teamName(p.first))}</strong></div>
          ${p.third.length ? `<div class="p3"><span class="muted small">3º lugar</span><strong>${p.third.map((id) => esc(teamName(id))).join('<br>')}</strong></div>` : ''}
        </div>
      </div>` : '';
    const cols = T.bracket.rounds.map((ids, ri) => `
      <div class="col"><h3>${VB.roundName(ri, R)}</h3><div class="col-body">${ids.map((id) => kmatch(byId[id])).join('')}</div></div>`).join('');
    const third = T.bracket.thirdId ? `<div class="card" style="max-width:320px"><h3>Disputa de 3º lugar</h3>${kmatch(byId[T.bracket.thirdId])}</div>` : '';
    return `
      ${podiumHtml}
      <div class="row no-print" style="margin-bottom:.5rem"><h2 style="margin:0">Chaveamento</h2><span class="spacer"></span>
        <button class="btn small ghost" data-act="print">Imprimir</button></div>
      <p class="small muted no-print">Toque em um confronto para lançar o resultado. Os vencedores avançam automaticamente.</p>
      <div class="bracket">${cols}</div>
      ${third}`;
  }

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
        <h2>Dados do torneio</h2>
        <div class="field"><label for="a-name">Nome</label><input id="a-name" value="${esc(T.name)}" data-change="set" data-key="name"></div>
        <div class="fields-2">
          <div class="field"><label for="a-date">Data</label><input id="a-date" type="date" value="${esc(T.date)}" data-change="set" data-key="date"></div>
          <div class="field"><label for="a-place">Local</label><input id="a-place" value="${esc(T.place)}" data-change="set" data-key="place"></div>
        </div>
      </div>
      <div class="card">
        <h2>Categoria</h2>
        <div class="fields-3">
          <div class="field"><label for="a-cl">Nome da categoria</label><input id="a-cl" value="${esc(c.label)}" placeholder="Ex.: Sub-17 Feminino" data-change="set" data-obj="category" data-key="label"></div>
          <div class="field"><label for="a-ca">Idade limite (sub-)</label><input id="a-ca" type="number" min="0" max="99" value="${c.ageLimit || 0}" data-change="set" data-obj="category" data-key="ageLimit" data-num>
            <div class="hint">0 = sem limite (adulto/livre)</div></div>
          <div class="field"><label for="a-cy">Ano de referência</label><input id="a-cy" type="number" min="0" value="${c.refYear || ''}" placeholder="${VB.categoryRefYear(T)}" data-change="set" data-obj="category" data-key="refYear" data-num>
            <div class="hint">Vazio = ano da data do torneio</div></div>
        </div>
        ${minY ? `<div class="notice info">Podem jogar atletas <b>nascidos em ${minY} ou depois</b> (regra por ano de nascimento, como nas categorias de base da CBV). Jogadores fora da faixa ou sem data de nascimento aparecem com aviso em Times.</div>` : ''}
      </div>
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
        <p class="small muted" style="margin-top:0">Ex.: torneio em melhor de 3 e semifinais/final em melhor de 5.</p>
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
      <div class="card">
        <h2>Passar para outro aparelho e backup</h2>
        <p class="small muted">Os dados ficam só neste aparelho. Para continuar o torneio no celular ou no computador, envie por código (sem internet: WhatsApp, SMS, e-mail, Bluetooth...). O aparelho que receber fica com a versão mais recente: combine quem lança os resultados.</p>
        <div class="row">
          <button class="btn" data-act="sendTournament">Enviar torneio por código</button>
          <button class="btn secondary" data-act="exportBackup">Exportar backup (.json)</button>
          ${setup ? '' : '<button class="btn ghost" data-act="undoDraw">Desfazer sorteio</button>'}
          <span class="spacer"></span>
          <button class="btn danger" data-act="deleteTournament">Excluir torneio</button>
        </div>
      </div>`;
  }

  actions.exportBackup = () => {
    const t = settledT();
    const blob = new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `torneio-${slug(t.name)}-${new Date().toISOString().slice(0, 10)}.json`;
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
    db.tournaments = db.tournaments.filter((x) => x.id !== T.id);
    aj = null;
    save();
    go('#/');
    toast('Torneio excluído.');
  };

  // ---------- ficha de inscrição (técnico) ----------
  let invite = null; // dados da ficha de um time específico (código FICHA1), quando houver

  function draftKey() {
    return invite ? `${DRAFT_KEY}:${invite.tid}:${invite.teamId}` : DRAFT_KEY;
  }

  function loadDraft() {
    try { return JSON.parse(localStorage.getItem(draftKey())) || null; } catch (e) { return null; }
  }

  function renderRegistration(code) {
    invite = null;
    if (code) {
      try {
        invite = VB.decodeInvite(code);
      } catch (e) {
        return `<div class="card empty">${esc(e.message)}<br>Peça um novo código à organização.<br><br><a class="btn" href="#/inscricao">Voltar</a></div>`;
      }
    }
    const d = loadDraft() || (invite ? { team: invite.team, staff: invite.staff, players: invite.players } : {});
    const players = d.players && d.players.length ? d.players : [{}, {}, {}, {}, {}, {}];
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
        ${invite ? `<p style="margin:.2rem 0"><b>Torneio:</b> ${esc(invite.tname)}${invite.cat ? ` · <span class="badge warn">${esc(invite.cat)}</span>` : ''}</p>` : ''}
        <p class="muted small">Preencha a comissão técnica e os jogadores. No final, toque em <b>Gerar código de resposta</b> e envie o código para a organização do torneio. Funciona sem internet e o rascunho fica salvo neste aparelho.</p>
        <form id="fReg">
          <div class="field"><label for="r-team">Nome do time</label><input id="r-team" required value="${esc(team)}" ${invite ? 'readonly' : ''}></div>
          ${rosterHtml(d.staff || (d.coach ? [{ name: d.coach, role: 'Técnico' }] : []), players, invite ? invite.minYear : null)}
          <ul class="errors" id="rErr"></ul>
          <div class="row" style="margin-top:1rem"><button class="btn accent">Gerar código de resposta</button><span class="spacer"></span><button type="button" class="btn ghost small" data-act="clearDraft">Limpar ficha</button></div>
        </form>
      </div>
      <div class="card hidden" id="regOut">
        <h3>Código de resposta</h3>
        <textarea readonly class="code-box" id="regCode"></textarea>
        <div class="row" style="margin-top:.5rem">
          <button class="btn" data-act="shareReg">Enviar</button>
          <button class="btn secondary" data-act="copyReg">Copiar</button>
        </div>
        <p class="small muted">Envie o texto inteiro à organização. Ela cola em <b>Times → Importar ficha preenchida</b>.</p>
        <h3 style="margin-top:1rem">Ficha em PDF</h3>
        <p class="small muted">Guarde uma cópia da inscrição em PDF (dá para imprimir e assinar).</p>
        <div class="row">
          <button class="btn secondary" data-act="downloadRegPdf">📄 Baixar ficha em PDF</button>
          <button class="btn ghost hidden" data-act="shareRegPdf" id="shareRegPdfBtn">Enviar PDF</button>
        </div>
      </div>
      <p><a href="#/">← Voltar ao início</a></p>`;
  }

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

  function mountRegistration() {
    const f = $('#fReg');
    if (!f) return;
    const minYear = invite ? invite.minYear : null;
    const collect = () => ({ team: $('#r-team').value.trim(), ...readRoster(f, minYear) });
    const saveDraft = () => {
      const c = collect();
      localStorage.setItem(draftKey(), JSON.stringify({ team: c.team, staff: c.staff, players: c.players }));
    };
    f.addEventListener('input', saveDraft);
    f.addEventListener('change', saveDraft);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = collect();
      const errors = c.errors.slice();
      if (!c.players.length) errors.push('Inclua pelo menos um jogador.');
      $('#rErr').innerHTML = errors.map((x) => `<li>${esc(x)}</li>`).join('');
      if (errors.length || !confirmWarnings(c.warnings)) return;
      saveDraft();
      const reg = { team: c.team, staff: c.staff, players: c.players };
      if (invite) Object.assign(reg, { tid: invite.tid, teamId: invite.teamId });
      const code = VB.encodeRegistration(reg);
      lastRegPdf = () => registrationPdfFile({
        tournament: invite ? invite.tname : '',
        date: invite ? invite.date : '',
        place: invite ? invite.place : '',
        category: invite ? invite.cat : '',
        minYear,
        team: c.team,
        staff: c.staff,
        players: c.players,
        source: 'preenchida pelo técnico',
      });
      $('#shareRegPdfBtn').classList.toggle('hidden', !canShareFile(lastRegPdf()));
      $('#regCode').value = code;
      $('#regOut').classList.remove('hidden');
      $('#regOut').scrollIntoView({ behavior: 'smooth' });
    });
  }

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
