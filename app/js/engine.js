/*
 * Motor do torneio de vôlei: regras, sorteio, tabela, classificação e mata-mata.
 * Sem dependências e sem acesso à interface — pode ser testado no Node.
 */
(function (global) {
  'use strict';

  // ---------- utilitários ----------
  function uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function ratio(won, lost) {
    if (lost === 0) return won > 0 ? Infinity : 0;
    return won / lost;
  }

  const POSITIONS = ['Levantador', 'Oposto', 'Ponteiro', 'Central', 'Líbero'];

  const STAFF_ROLES = ['Técnico', 'Assistente técnico', 'Preparador físico', 'Fisioterapeuta', 'Médico', 'Supervisor', 'Estatístico', 'Massagista'];

  const CRITERIA = {
    wins: 'Vitórias',
    matchPoints: 'Pontos',
    setRatio: 'Sets average',
    pointRatio: 'Pontos average',
    setDiff: 'Saldo de sets',
    pointDiff: 'Saldo de pontos',
    h2h: 'Confronto direto',
  };

  const CRITERIA_PRESETS = {
    fivb: {
      label: 'FIVB: vitórias, pontos, sets average, pontos average, confronto direto',
      order: ['wins', 'matchPoints', 'setRatio', 'pointRatio', 'h2h'],
    },
    pontos: {
      label: 'Pontos primeiro: pontos, vitórias, sets average, pontos average, confronto direto',
      order: ['matchPoints', 'wins', 'setRatio', 'pointRatio', 'h2h'],
    },
    saldo: {
      label: 'Saldos: vitórias, saldo de sets, saldo de pontos, confronto direto',
      order: ['wins', 'setDiff', 'pointDiff', 'h2h'],
    },
    pontosSaldo: {
      label: 'Pontos e saldos: pontos, vitórias, saldo de sets, saldo de pontos, confronto direto',
      order: ['matchPoints', 'wins', 'setDiff', 'pointDiff', 'h2h'],
    },
  };

  /** Ordem de critérios em uso: um modelo pronto ou a lista personalizada. */
  function criteriaOrder(s) {
    if (s.criteria === 'custom' && Array.isArray(s.customOrder) && s.customOrder.length) {
      return s.customOrder.filter((c) => CRITERIA[c]);
    }
    return (CRITERIA_PRESETS[s.criteria] || CRITERIA_PRESETS.fivb).order;
  }

  function criteriaLabel(s) {
    if (s.criteria === 'custom') return 'Personalizado: ' + criteriaOrder(s).map((c) => CRITERIA[c].toLowerCase()).join(', ');
    return (CRITERIA_PRESETS[s.criteria] || CRITERIA_PRESETS.fivb).label;
  }

  // Usado para comparar times de chaves diferentes (que podem ter tamanhos diferentes):
  // tudo é normalizado por jogo ou por razão.
  const CROSS_ORDER = ['winPct', 'mpPerMatch', 'setRatio', 'pointRatio'];
  // Cada critério da chave e o equivalente "por jogo" (chaves maiores fazem mais jogos).
  const CROSS_OF = {
    wins: 'winPct',
    matchPoints: 'mpPerMatch',
    setRatio: 'setRatio',
    pointRatio: 'pointRatio',
    setDiff: 'setDiffPerMatch',
    pointDiff: 'pointDiffPerMatch',
  };
  const CROSS_LABELS = {
    winPct: '% de vitórias',
    mpPerMatch: 'pontos por jogo',
    setRatio: 'sets average',
    pointRatio: 'pontos average',
    setDiffPerMatch: 'saldo de sets por jogo',
    pointDiffPerMatch: 'saldo de pontos por jogo',
  };

  /**
   * Ordem para comparar times de chaves diferentes (melhores de fora e ordem dos classificados):
   * segue os critérios escolhidos, convertidos para "por jogo"; confronto direto não se aplica.
   */
  function crossOrder(s) {
    const out = [];
    criteriaOrder(s).forEach((c) => {
      const k = CROSS_OF[c];
      if (k && !out.includes(k)) out.push(k);
    });
    CROSS_ORDER.forEach((k) => { if (!out.includes(k)) out.push(k); });
    return out;
  }

  // ---------- campos da ficha de inscrição ----------
  /** O nome do jogador é sempre pedido; estes o organizador escolhe. */
  const FIELDS = {
    number: 'Número da camisa',
    birthDate: 'Data de nascimento',
    position: 'Posição',
    staff: 'Comissão técnica',
  };

  function defaultFields() {
    return { number: true, birthDate: true, position: true, staff: true };
  }

  function normalizeFields(f) {
    const out = defaultFields();
    if (f && typeof f === 'object' && !Array.isArray(f)) Object.keys(out).forEach((k) => { if (f[k] === false) out[k] = false; });
    return out;
  }

  /** Campos que valem de fato: com categoria por idade, a data de nascimento é obrigatória. */
  function fieldsOf(t) {
    const f = normalizeFields(t && t.fields);
    if (t && minBirthYear(t)) f.birthDate = true;
    return f;
  }

  // ---------- modalidade ----------
  /**
   * Quadra (6 em quadra), quarteto (4 em quadra) e praia (duplas). Ao escolher a modalidade no
   * assistente, o app preenche os limites da ficha, o que ela pede e os pontos das partidas.
   * Depois, tudo pode ser mudado em Ajustes.
   */
  const MODALITIES = {
    quadra: {
      label: 'Vôlei de quadra', short: 'Quadra', desc: '6 em quadra, com líbero. Sets de 25 pontos.',
      roster: { maxPlayers: 14, maxLiberos: 2, minPlayers: 6, maxStaff: null },
      fields: { position: true, staff: true },
      settings: { setsToWin: 2, setPoints: 25, tiebreakPoints: 15, stageSets: { ko: 0, semi: 2, final: 2 } },
    },
    quarteto: {
      label: 'Quarteto', short: 'Quarteto', desc: '4 em quadra, sem líbero, com até 2 reservas. Sets de 25 pontos.',
      roster: { maxPlayers: 6, maxLiberos: 0, minPlayers: 4, maxStaff: null },
      fields: { position: false, staff: true },
      settings: { setsToWin: 2, setPoints: 25, tiebreakPoints: 15, stageSets: { ko: 0, semi: 2, final: 2 } },
    },
    praia: {
      label: 'Vôlei de praia', short: 'Praia', desc: 'Duplas com técnico. Melhor de 3 sets de 21 pontos, tie-break de 15.',
      roster: { maxPlayers: 2, maxLiberos: 0, minPlayers: 2, maxStaff: 1 }, // comissão técnica: só o técnico
      fields: { position: false, staff: true },
      settings: { setsToWin: 2, setPoints: 21, tiebreakPoints: 15, stageSets: { ko: 0, semi: 0, final: 0 } },
    },
  };

  const modalityOf = (t) => (t && MODALITIES[t.modality] ? t.modality : 'quadra');

  /** Troca a modalidade e preenche os padrões dela (o prazo das inscrições e o resto ficam). */
  function applyModality(t, mod) {
    const m = MODALITIES[mod] || MODALITIES.quadra;
    t.modality = MODALITIES[mod] ? mod : 'quadra';
    t.roster = Object.assign({}, t.roster || {}, m.roster);
    t.fields = Object.assign(normalizeFields(t.fields), m.fields);
    t.settings = Object.assign({}, t.settings || {}, m.settings, { stageSets: Object.assign({}, m.settings.stageSets) });
    return t;
  }

  // ---------- registro de uso (conta) ----------
  /** Quantos torneios, times e jogos há no aparelho. Só números: nada dos atletas. */
  function usageCounts(list) {
    const ts = Array.isArray(list) ? list : [];
    return {
      tor: ts.length,
      times: ts.reduce((n, t) => n + ((t && t.teams) || []).length, 0),
      jogos: ts.reduce((n, t) => n + ((t && t.matches) || []).filter((m) => m && !m.bye).length, 0),
    };
  }

  /** Coleta de fichas vira torneio (os times e as fichas continuam). */
  function toTournament(t) {
    t.kind = 'torneio';
    return t;
  }

  // ---------- criação ----------
  function newTournament(name) {
    return {
      id: uid(),
      name: name || 'Novo torneio',
      kind: 'torneio', // 'torneio' | 'fichas' (só coleta de fichas de inscrição, sem jogos)
      modality: 'quadra', // 'quadra' | 'quarteto' | 'praia'
      date: '',
      place: '',
      createdAt: Date.now(),
      version: 1,
      fields: defaultFields(), // campos pedidos na ficha de inscrição
      settings: {
        setsToWin: 2, // 1 = set único, 2 = melhor de 3, 3 = melhor de 5
        setPoints: 25,
        tiebreakPoints: 15,
        minLead: 2,
        validate: true,
        criteria: 'fivb',
        customOrder: CRITERIA_PRESETS.fivb.order.slice(),
        doubleRound: false,
        // sets para vencer em cada fase do mata-mata; 0 = igual à fase anterior
        stageSets: { ko: 0, semi: 0, final: 0 },
        // ordem dos jogos da fase de chaves: 'group' (por chave e rodada) | 'mixed' (intercalada, numerada)
        gameOrder: 'mixed',
        startTime: '', // horário de início dos jogos (opcional, HH:MM)
        manualOrder: null, // ordem numerada mudada à mão pelo anfitrião (ids dos jogos) ou null = automática
      },
      category: { label: '', ageLimit: 0, refYear: 0, gender: '' },
      // limites de inscrição por time (null = sem limite) e prazo (AAAA-MM-DD, opcional)
      roster: { maxPlayers: 14, maxLiberos: 2, minPlayers: 6, deadline: '' },
      // inscrição paga: o app só informa o Pix; quem confirma o pagamento é o anfitrião
      payment: { enabled: false, amount: null, pixKey: '', receiver: '', note: '' },
      format: {
        type: 'groups', // 'groups' (todos contra todos = 1 chave) | 'knockout'
        numGroups: 2,
        qualifyPerGroup: 2,
        extraQualifiers: 0,
        knockout: true,
        thirdPlace: true,
      },
      teams: [],
      groups: [],
      matches: [],
      bracket: null,
      phase: 'setup', // setup | groups | knockout
    };
  }

  function newTeam(name) {
    return { id: uid(), name: String(name || '').trim(), seed: 0, drawOrder: Math.random(), staff: [], players: [] };
  }

  // ---------- limpeza de dados vindos de fora (backup, código, link) ----------
  // Tudo o que chega por importação é tratado como não confiável: cada campo volta com tipo e
  // formato garantidos. Ids só podem ter letras, números, "_" e "-" (vão para atributos HTML), e não
  // podem ser nomes especiais de objetos do JavaScript (viram outro id ao importar).
  const ID_RE = /^(?!(?:__proto__|constructor|prototype)$)[A-Za-z0-9_-]{1,64}$/;
  const KEY_RE = /^[A-Za-z0-9_-]{32,64}$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TIME_RE = /^\d{2}:\d{2}$/;
  const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n || 200) : '');
  const intIn = (v, lo, hi, d) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
  const numOr = (v, d) => { const n = Number(v); return typeof v !== 'boolean' && v !== null && v !== '' && Number.isFinite(n) ? n : d; };
  const pat = (v, re) => (typeof v === 'string' && re.test(v) ? v : '');

  function cleanStaff(list) {
    return (Array.isArray(list) ? list : []).filter((x) => isObj(x) && str(x.name).trim()).slice(0, 30)
      .map((x) => ({ name: str(x.name, 80), role: STAFF_ROLES.includes(x.role) ? x.role : 'Técnico' }));
  }

  function cleanPlayers(list) {
    return (Array.isArray(list) ? list : []).filter((x) => isObj(x) && str(x.name).trim()).slice(0, 60)
      .map((x) => ({
        name: str(x.name, 80),
        number: intIn(x.number, 0, 999, null),
        birthDate: pat(x.birthDate, DATE_RE),
        position: POSITIONS.includes(x.position) ? x.position : '',
      }));
  }

  // ---------- atletas menores de idade (LGPD) ----------
  /** Menor de 18 anos na data today (AAAA-MM-DD). Sem data de nascimento: false. */
  function isMinor(birthDate, today) {
    if (!DATE_RE.test(birthDate || '') || !DATE_RE.test(today || '')) return false;
    return birthDate > `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`;
  }

  /**
   * Há menores na lista? Em categoria de base (minYear), quem está sem data também conta se a
   * categoria for de menores: deixar a data em branco não dispensa a autorização.
   */
  function hasMinors(players, today, minYear) {
    const young = !!minYear && minYear > Number(String(today).slice(0, 4)) - 18;
    return (players || []).some((p) => (DATE_RE.test(p.birthDate || '') ? isMinor(p.birthDate, today) : young));
  }

  /** Momento em que o técnico declarou ter a autorização dos pais ('' = não declarou). */
  function consentOf(reg) {
    return isObj(reg) && reg.minorsOk === true ? pat(reg.minorsAt, ISO_RE).slice(0, 30) : '';
  }

  const hasAthletes = (t) => t.teams.some((tm) => (tm.players || []).length > 0);

  /** Apaga os dados dos atletas. Times, comissão técnica, jogos, placares e classificação ficam. */
  function clearAthletes(t) {
    t.teams.forEach((tm) => { tm.players = []; });
    t.privacyAsked = true;
    return t;
  }

  /** Comissão técnica e jogadores de uma ficha recebida (código, link ou servidor). */
  function cleanRoster(reg) {
    reg = isObj(reg) ? reg : {};
    const staff = Array.isArray(reg.staff) ? reg.staff : (reg.coach ? [{ name: reg.coach, role: 'Técnico' }] : []);
    return { staff: cleanStaff(staff), players: cleanPlayers(reg.players) };
  }

  function sanitizeTournament(t) {
    if (!isObj(t)) throw new Error('O arquivo não contém um torneio.');
    const remap = new Map();
    const used = new Set();
    const newId = (old) => {
      if (typeof old === 'string' && ID_RE.test(old) && !used.has(old)) { used.add(old); remap.set(old, old); return old; }
      let id;
      do { id = uid(); } while (used.has(id));
      used.add(id);
      if (typeof old === 'string') remap.set(old, id);
      return id;
    };
    const ref = (old) => (typeof old === 'string' && remap.has(old) ? remap.get(old) : null);
    const out = {
      id: (typeof t.id === 'string' && ID_RE.test(t.id)) ? t.id : uid(),
      name: str(t.name, 120).trim() || 'Torneio',
      date: pat(t.date, DATE_RE),
      place: str(t.place, 120),
      createdAt: numOr(t.createdAt, Date.now()),
      version: 1,
      kind: t.kind === 'fichas' ? 'fichas' : 'torneio',
      modality: modalityOf(t), // torneios de antes da 0.8 são de quadra
      fields: normalizeFields(t.fields),
    };
    if (t.updatedAt !== undefined) out.updatedAt = numOr(t.updatedAt, out.createdAt);
    const s = isObj(t.settings) ? t.settings : {};
    out.settings = {
      setsToWin: s.setsToWin, setPoints: intIn(s.setPoints, 1, 99, 25), tiebreakPoints: intIn(s.tiebreakPoints, 1, 99, 15),
      minLead: intIn(s.minLead, 1, 10, 2), validate: s.validate !== false,
      criteria: CRITERIA_PRESETS[s.criteria] || s.criteria === 'custom' ? s.criteria : 'fivb',
      customOrder: Array.isArray(s.customOrder) ? s.customOrder.filter((k) => Object.prototype.hasOwnProperty.call(CRITERIA, k)) : undefined,
      doubleRound: s.doubleRound === true,
      stageSets: isObj(s.stageSets) ? { ko: s.stageSets.ko, semi: s.stageSets.semi, final: s.stageSets.final } : undefined,
      gameOrder: s.gameOrder, startTime: s.startTime,
      manualOrder: s.manualOrder, // remapeado abaixo
    };
    const c = isObj(t.category) ? t.category : {};
    out.category = { label: str(c.label, 60), ageLimit: intIn(c.ageLimit, 0, 99, 0), refYear: intIn(c.refYear, 0, 2200, 0), gender: c.gender };
    out.roster = isObj(t.roster) ? t.roster : undefined;
    out.payment = t.payment;
    const f = isObj(t.format) ? t.format : {};
    out.format = {
      type: f.type === 'knockout' ? 'knockout' : 'groups',
      numGroups: intIn(f.numGroups, 1, 64, 2), qualifyPerGroup: intIn(f.qualifyPerGroup, 0, 64, 2),
      extraQualifiers: intIn(f.extraQualifiers, 0, 64, 0), knockout: f.knockout !== false, thirdPlace: f.thirdPlace !== false,
    };
    if (isObj(t.online)) out.online = { enabled: t.online.enabled === true, open: t.online.open === true };
    if (t.privacyAsked === true) out.privacyAsked = true; // já respondeu se apaga os dados dos atletas
    // link para a arbitragem: a chave e a conta dona (só ela atualiza e encerra)
    if (isObj(t.arb) && KEY_RE.test(t.arb.key || '') && /^[A-Za-z0-9]{1,128}$/.test(t.arb.own || '')) {
      out.arb = { key: t.arb.key, own: t.arb.own };
      if (pat(t.arb.exp, DATE_RE)) out.arb.exp = t.arb.exp; // validade gravada no servidor
      // dados dos atletas apagados com o link de outra conta: sai do ar quando ela entrar
      if (t.arb.closePending === true) out.arb.closePending = true;
    }
    out.phase = ['setup', 'groups', 'knockout'].includes(t.phase) ? t.phase : 'setup';
    // times
    out.teams = (Array.isArray(t.teams) ? t.teams : []).filter(isObj).slice(0, 256).map((tm) => {
      const x = { id: newId(tm.id), name: str(tm.name, 80).trim() || 'Time', seed: intIn(tm.seed, 0, 999, 0), drawOrder: numOr(tm.drawOrder, Math.random()) };
      const r = cleanRoster(tm);
      x.staff = r.staff;
      x.players = r.players;
      if (tm.logo !== undefined) x.logo = tm.logo; // conferido no migrate (isLogo)
      if (isObj(tm.payment)) x.payment = { confirmed: tm.payment.confirmed === true, confirmedAt: pat(tm.payment.confirmedAt, ISO_RE), claimedAt: pat(tm.payment.claimedAt, ISO_RE) };
      if (isObj(tm.consent) && pat(tm.consent.at, ISO_RE)) x.consent = { at: tm.consent.at.slice(0, 30) };
      if (isObj(tm.online) && KEY_RE.test(tm.online.key || '')) {
        x.online = { key: tm.online.key, rev: str(tm.online.rev, 40), acceptedAt: pat(tm.online.acceptedAt, ISO_RE) };
        // conta dona do documento online (só ela muda os dados da ficha, como a chave Pix)
        if (/^[A-Za-z0-9]{1,128}$/.test(tm.online.own || '')) x.online.own = tm.online.own;
        if (pat(tm.online.exp, DATE_RE)) x.online.exp = tm.online.exp; // validade gravada no servidor
      }
      return x;
    });
    // jogos (ids primeiro, para as referências entre jogos)
    const rawMatches = (Array.isArray(t.matches) ? t.matches : []).filter(isObj).slice(0, 4096);
    const mIds = rawMatches.map((m) => newId(m.id));
    const teamIds = new Set(out.teams.map((x) => x.id));
    const teamRef = (v) => { const id = ref(v); return id && teamIds.has(id) ? id : null; };
    const mRef = (v) => { const id = ref(v); return id && mIds.includes(id) ? id : null; };
    const score = (v) => (v === '' || v === null || v === undefined ? '' : intIn(v, 0, 999, ''));
    const src = (v) => (isObj(v) && mRef(v.m) ? { m: mRef(v.m), take: v.take === 'L' ? 'L' : 'W' } : undefined);
    out.matches = rawMatches.map((m, i) => {
      const x = {
        id: mIds[i], stage: m.stage === 'ko' ? 'ko' : 'group', a: teamRef(m.a), b: teamRef(m.b),
        sets: Array.from(Array.isArray(m.sets) ? m.sets.slice(0, 5) : []).map((p) => (Array.isArray(p) ? [score(p[0]), score(p[1])] : ['', ''])),
        wo: m.wo === 'a' || m.wo === 'b' ? m.wo : null,
        court: str(m.court, 40), time: pat(m.time, TIME_RE), bye: m.bye === true,
        round: intIn(m.round, 0, 999, 0),
      };
      if (x.stage === 'group') x.group = intIn(m.group, 0, 63, 0);
      if (str(m.labelA, 20)) x.labelA = str(m.labelA, 20);
      if (str(m.labelB, 20)) x.labelB = str(m.labelB, 20);
      if (m.third === true) x.third = true;
      const sa = src(m.srcA);
      const sb = src(m.srcB);
      if (sa) x.srcA = sa;
      if (sb) x.srcB = sb;
      return x;
    });
    out.groups = (Array.isArray(t.groups) ? t.groups : []).filter(isObj).slice(0, 64).map((g) => ({
      name: str(g.name, 40) || 'Chave',
      teamIds: (Array.isArray(g.teamIds) ? g.teamIds : []).map(teamRef).filter(Boolean),
    }));
    out.matches = out.matches.filter((m) => m.stage !== 'group' || m.group < out.groups.length || !out.groups.length);
    // referências só para jogos que sobraram (e sem repetir)
    const kept = new Set(out.matches.map((m) => m.id));
    const keptRef = (v) => { const id = ref(v); return id && kept.has(id) ? id : null; };
    out.matches.forEach((m) => {
      if (m.srcA && !kept.has(m.srcA.m)) delete m.srcA;
      if (m.srcB && !kept.has(m.srcB.m)) delete m.srcB;
    });
    out.bracket = null;
    if (isObj(t.bracket) && Array.isArray(t.bracket.rounds)) {
      const seen = new Set();
      const once = (id) => { if (!id || seen.has(id)) return null; seen.add(id); return id; };
      const rounds = t.bracket.rounds.filter(Array.isArray).slice(0, 12).map((r) => Array.from(r).map(keptRef).map(once).filter(Boolean));
      if (rounds.length && rounds.every((r) => r.length)) out.bracket = { rounds, thirdId: once(keptRef(t.bracket.thirdId)) };
    }
    if (Array.isArray(out.settings.manualOrder)) out.settings.manualOrder = [...new Set(out.settings.manualOrder.map(keptRef).filter(Boolean))];
    return out;
  }

  /** Atualiza torneios salvos por versões anteriores do app (e limpa dados importados). */
  function migrate(t) {
    const clean = sanitizeTournament(t);
    Object.keys(t).forEach((k) => { delete t[k]; }); // o mesmo objeto, só com os campos limpos
    Object.assign(t, clean);
    const base = newTournament();
    t.settings = Object.assign({}, base.settings, t.settings || {});
    t.settings.stageSets = Object.assign({}, base.settings.stageSets, t.settings.stageSets || {});
    // Conserta valores perdidos por um erro antigo em Ajustes (ficavam null).
    if (![1, 2, 3].includes(t.settings.setsToWin)) t.settings.setsToWin = base.settings.setsToWin;
    Object.keys(base.settings.stageSets).forEach((k) => {
      if (![0, 1, 2, 3].includes(t.settings.stageSets[k])) t.settings.stageSets[k] = 0;
    });
    ['setPoints', 'tiebreakPoints'].forEach((k) => {
      if (!(Number(t.settings[k]) > 0)) t.settings[k] = base.settings[k];
    });
    if (!Array.isArray(t.settings.customOrder)) t.settings.customOrder = criteriaOrder(t.settings).slice();
    t.category = Object.assign({}, base.category, t.category || {});
    if (!GENDERS[t.category.gender]) t.category.gender = '';
    // Torneios de versões anteriores não tinham limites: continuam sem limite.
    t.roster = Object.assign({ maxPlayers: null, maxLiberos: null, minPlayers: null, deadline: '' }, t.roster || {});
    t.roster = normalizeLimits(t.roster);
    t.payment = normalizePayment(t.payment);
    if (!['group', 'mixed'].includes(t.settings.gameOrder)) t.settings.gameOrder = 'group';
    if (!/^\d{2}:\d{2}$/.test(t.settings.startTime || '')) t.settings.startTime = '';
    if (!Array.isArray(t.settings.manualOrder) || !t.settings.manualOrder.every((x) => typeof x === 'string')) t.settings.manualOrder = null;
    (t.teams || []).forEach((tm) => {
      if (!Array.isArray(tm.staff)) tm.staff = tm.coach ? [{ name: tm.coach, role: 'Técnico' }] : [];
      delete tm.coach;
      (tm.players || []).forEach((p) => {
        if (!POSITIONS.includes(p.position)) p.position = '';
        if (p.birthDate === undefined) p.birthDate = '';
      });
      if (tm.logo !== undefined && !isLogo(tm.logo)) delete tm.logo;
    });
    // Até a 0.8.0, com 3 no mata-mata nascia uma disputa de 3º impossível (uma semifinal é folga): sai.
    if (t.bracket && t.bracket.thirdId && semisHaveBye(t, t.bracket.rounds)) {
      const id = t.bracket.thirdId;
      t.matches = t.matches.filter((m) => m.id !== id);
      t.bracket.thirdId = null;
    }
    t.online = t.online || undefined;
    if (!t.online) delete t.online;
    return t;
  }

  // ---------- naipe e limites de inscrição ----------
  const GENDERS = { '': 'Não definido', M: 'Masculino', F: 'Feminino', X: 'Misto' };

  function limitValue(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = parseInt(v, 10);
    return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
  }

  /** Limites com valores válidos (número inteiro 0–99 ou null = sem limite). */
  function normalizeLimits(l) {
    l = l || {};
    const out = {
      maxPlayers: limitValue(l.maxPlayers),
      maxLiberos: limitValue(l.maxLiberos),
      minPlayers: limitValue(l.minPlayers),
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(l.deadline || '') ? l.deadline : '',
    };
    // Pessoas na comissão técnica (praia: só o técnico). Só aparece quando há limite.
    const ms = limitValue(l.maxStaff);
    if (ms) out.maxStaff = ms;
    return out;
  }

  /**
   * Confere a lista de jogadores com os limites do torneio.
   * Devolve [{ kind: 'max' | 'libero' | 'min', msg }]; lista vazia = dentro dos limites.
   */
  function rosterCheck(limits, players) {
    const l = normalizeLimits(limits);
    const list = (players || []).filter((p) => p && p.name);
    const lib = list.filter((p) => p.position === 'Líbero').length;
    const out = [];
    if (l.maxPlayers !== null && list.length > l.maxPlayers) {
      out.push({ kind: 'max', msg: `São ${list.length} jogadores; o máximo do torneio é ${l.maxPlayers}.` });
    }
    if (l.maxLiberos !== null && lib > l.maxLiberos) {
      out.push({ kind: 'libero', msg: l.maxLiberos === 0
        ? `Este torneio não permite líbero (há ${lib}).`
        : `São ${lib} líberos; o máximo do torneio é ${l.maxLiberos}.` });
    }
    if (l.minPlayers !== null && list.length < l.minPlayers) {
      out.push({ kind: 'min', msg: `São ${list.length} jogadores; o mínimo do torneio é ${l.minPlayers}.` });
    }
    return out;
  }

  // ---------- conferência da ficha (técnico e organizador) ----------
  /** Máximo de uma ficha (decisão do dono). O app guarda até 60/30, para não cortar dados antigos. */
  const FORM_MAX_PLAYERS = 25;
  const FORM_MAX_STAFF = 10;

  const realDate = (s) => {
    if (!DATE_RE.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // 2010-02-31 não existe
  };

  /**
   * Problemas que impedem aceitar uma ficha, iguais para quem preenche e para quem recebe (um código
   * montado à mão não passa só porque o aparelho do técnico foi pulado). Recebe a lista crua.
   * today = AAAA-MM-DD. Devolve textos de erro (lista vazia = ok).
   */
  function rosterProblems(players, staff, today) {
    const list = (Array.isArray(players) ? players : []).filter((p) => isObj(p) && str(p.name).trim());
    const crew = (Array.isArray(staff) ? staff : []).filter((s) => isObj(s) && str(s.name).trim());
    const out = [];
    const short = (n) => { const s = String(n).trim(); return s.length > 30 ? s.slice(0, 30) + '…' : s; };
    if (list.length > FORM_MAX_PLAYERS) out.push(`São ${list.length} jogadores; a ficha aceita no máximo ${FORM_MAX_PLAYERS}.`);
    if (crew.length > FORM_MAX_STAFF) out.push(`São ${crew.length} na comissão técnica; a ficha aceita no máximo ${FORM_MAX_STAFF}.`);
    const nums = new Map();
    list.forEach((p) => {
      const name = String(p.name);
      if (name.trim().length > 80) out.push(`${short(name)}: nome com mais de 80 letras.`);
      const raw = p.number;
      if (raw !== null && raw !== undefined && raw !== '') {
        const n = Number(raw);
        if (!(Number.isInteger(n) && n >= 0 && n <= 99)) out.push(`${short(name)}: o número da camisa deve ser de 0 a 99.`);
        else if (nums.has(n)) out.push(`Camisa ${n} repetida (${short(nums.get(n))} e ${short(name)}).`);
        else nums.set(n, name);
      }
      const b = p.birthDate;
      if (b !== undefined && b !== null && b !== '' && (!realDate(String(b)) || b < '1900-01-01' || b > today)) {
        out.push(`${short(name)}: data de nascimento inválida (${String(b).slice(0, 20)}).`);
      }
    });
    crew.forEach((s) => { if (String(s.name).trim().length > 80) out.push(`${short(s.name)}: nome com mais de 80 letras.`); });
    return out;
  }

  /** Texto curto dos limites, para mostrar na ficha e nos ajustes. */
  function limitsText(limits) {
    const l = normalizeLimits(limits);
    const parts = [];
    if (l.minPlayers !== null && l.minPlayers === l.maxPlayers) parts.push(`${l.maxPlayers} ${l.maxPlayers === 1 ? 'jogador' : 'jogadores'}`);
    else if (l.minPlayers !== null && l.maxPlayers !== null) parts.push(`de ${l.minPlayers} a ${l.maxPlayers} jogadores`);
    else if (l.maxPlayers !== null) parts.push(`até ${l.maxPlayers} jogadores`);
    else if (l.minPlayers !== null) parts.push(`pelo menos ${l.minPlayers} jogadores`);
    if (l.maxLiberos === 0) parts.push('sem líbero');
    else if (l.maxLiberos !== null) parts.push(`no máximo ${l.maxLiberos} ${l.maxLiberos === 1 ? 'líbero' : 'líberos'}`);
    if (l.maxStaff === 1) parts.push('comissão técnica só com o técnico');
    else if (l.maxStaff) parts.push(`até ${l.maxStaff} na comissão técnica`);
    return parts.join(', ');
  }

  /** O prazo de inscrição já passou? (hoje no formato AAAA-MM-DD) */
  function deadlinePassed(limits, today) {
    const d = normalizeLimits(limits).deadline;
    return !!d && String(today) > d;
  }

  // ---------- categoria por idade ----------
  function categoryRefYear(t) {
    const c = t.category || {};
    if (c.refYear) return Number(c.refYear);
    if (t.date) return Number(String(t.date).slice(0, 4));
    return new Date().getFullYear();
  }

  /**
   * Regra das categorias de base (como na CBV): vale o ano de nascimento.
   * Sub-17 em 2027 = idade no ano até 16 = nascidos em 2011 ou depois.
   */
  function minBirthYear(t) {
    const lim = Number((t.category || {}).ageLimit) || 0;
    if (!lim) return null;
    return categoryRefYear(t) - (lim - 1);
  }

  /** Categoria em texto. Fora da quadra, começa pela modalidade (a não ser com noMod). */
  function categoryText(t, noMod) {
    const c = t.category || {};
    const y = minBirthYear(t);
    const parts = [];
    if (!noMod && modalityOf(t) !== 'quadra') parts.push(MODALITIES[modalityOf(t)].label);
    const g = c.gender ? GENDERS[c.gender] : '';
    const label = [c.label, g && !String(c.label || '').toLowerCase().includes(g.toLowerCase()) ? g : ''].filter(Boolean).join(' ');
    if (label) parts.push(label);
    if (y) parts.push(`nascidos em ${y} ou depois`);
    return parts.join(' · ');
  }

  /** null = ok; senão, motivo. */
  function playerEligibility(t, birthDate) {
    return eligibilityByYear(minBirthYear(t), birthDate);
  }

  function eligibilityByYear(y, birthDate) {
    if (!y) return null;
    if (!birthDate) return 'sem data de nascimento';
    const by = Number(String(birthDate).slice(0, 4));
    if (!by) return 'data de nascimento inválida';
    if (by < y) return `nascido em ${by}: acima da idade da categoria`;
    return null;
  }

  // ---------- sets por fase ----------
  /** 'group' | 'ko' | 'semi' | 'final' (final e 3º lugar). */
  function stageOf(t, m) {
    if (m.stage !== 'ko') return 'group';
    if (m.third) return 'final';
    const R = t.bracket ? t.bracket.rounds.length : 0;
    const left = R - m.round;
    if (left === 1) return 'final';
    if (left === 2) return 'semi';
    return 'ko';
  }

  function setsToWinFor(t, stage) {
    const s = t.settings;
    const st = s.stageSets || {};
    const chain = { group: [], ko: ['ko'], semi: ['semi', 'ko'], final: ['final', 'semi', 'ko'] }[stage] || [];
    for (const k of chain) if (st[k]) return st[k];
    return s.setsToWin;
  }

  /** Regras (sets, pontos) que valem para uma partida específica. */
  function rulesFor(t, m) {
    const n = setsToWinFor(t, stageOf(t, m));
    return n === t.settings.setsToWin ? t.settings : Object.assign({}, t.settings, { setsToWin: n });
  }

  function summary(t, m) {
    return matchSummary(m, rulesFor(t, m));
  }

  function setsLabel(n) {
    return n === 1 ? 'set único' : `melhor de ${n * 2 - 1}`;
  }

  function newMatch(fields) {
    return Object.assign({ id: uid(), a: null, b: null, sets: [], wo: null, court: '', time: '', bye: false }, fields);
  }

  // ---------- regras de set e partida ----------
  function maxSets(s) {
    return s.setsToWin * 2 - 1;
  }

  function isTiebreakSet(index, s) {
    return s.setsToWin > 1 && index === maxSets(s) - 1;
  }

  function isBlank(v) {
    return v === '' || v === null || v === undefined;
  }

  /** Retorna mensagem de erro do set, ou null se estiver válido. */
  function validateSet(a, b, index, s) {
    if (isBlank(a) || isBlank(b)) return 'preencha os dois placares';
    a = Number(a);
    b = Number(b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return 'placar inválido';
    if (a === b) return 'set não pode terminar empatado';
    if (!s.validate) return null;
    const target = isTiebreakSet(index, s) ? s.tiebreakPoints : s.setPoints;
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);
    if (hi < target) return `o vencedor precisa de pelo menos ${target} pontos`;
    if (hi - lo < s.minLead) return `diferença mínima de ${s.minLead} pontos`;
    if (hi > target && hi - lo !== s.minLead) return `acima de ${target} pontos o set termina com ${s.minLead} de diferença`;
    return null;
  }

  /** Resumo da partida: sets, pontos, vencedor e erros de preenchimento. */
  function matchSummary(m, s) {
    const r = { setsA: 0, setsB: 0, ptsA: 0, ptsB: 0, finished: false, winner: null, loser: null, errors: [], started: false };
    if (m.bye) {
      r.finished = true;
      r.winner = m.a || m.b;
      return r;
    }
    if (!m.a || !m.b) return r;
    if (m.wo) {
      // W.O.: o time ausente perde todos os sets por placar máximo x 0
      const aAbsent = m.wo === 'a';
      r.finished = true;
      r.started = true;
      r.winner = aAbsent ? m.b : m.a;
      r.loser = aAbsent ? m.a : m.b;
      const sets = s.setsToWin;
      const pts = s.setsToWin * s.setPoints;
      if (aAbsent) { r.setsB = sets; r.ptsB = pts; } else { r.setsA = sets; r.ptsA = pts; }
      return r;
    }
    const sets = (m.sets || []).filter((st) => st && !(isBlank(st[0]) && isBlank(st[1])));
    sets.forEach((st, i) => {
      r.started = true;
      if (r.setsA === s.setsToWin || r.setsB === s.setsToWin) {
        r.errors.push(`Set ${i + 1}: a partida já estava decidida`);
        return;
      }
      const err = validateSet(st[0], st[1], i, s);
      if (err) {
        r.errors.push(`Set ${i + 1}: ${err}`);
        return;
      }
      const a = Number(st[0]);
      const b = Number(st[1]);
      r.ptsA += a;
      r.ptsB += b;
      if (a > b) r.setsA++;
      else r.setsB++;
    });
    if (!r.errors.length && (r.setsA === s.setsToWin || r.setsB === s.setsToWin)) {
      r.finished = true;
      r.winner = r.setsA > r.setsB ? m.a : m.b;
      r.loser = r.setsA > r.setsB ? m.b : m.a;
    }
    return r;
  }

  /** Pontos na tabela [vencedor, perdedor]: 3x0 ou 3x1 = 3/0; tie-break (ex. 3x2, 2x1) = 2/1. */
  function matchPoints(summary, s) {
    const loserSets = Math.min(summary.setsA, summary.setsB);
    if (s.setsToWin > 1 && loserSets === s.setsToWin - 1) return [2, 1];
    return [3, 0];
  }

  // ---------- classificação ----------
  function emptyStats(team) {
    return {
      id: team.id, name: team.name, drawOrder: team.drawOrder || 0,
      played: 0, wins: 0, losses: 0, matchPoints: 0,
      setsWon: 0, setsLost: 0, pointsWon: 0, pointsLost: 0,
    };
  }

  function computeStats(teamIds, matches, t) {
    const teamMap = teamsById(t);
    const st = {};
    teamIds.forEach((id) => { if (teamMap[id]) st[id] = emptyStats(teamMap[id]); });
    matches.forEach((m) => {
      if (m.bye || !st[m.a] || !st[m.b]) return;
      const rules = rulesFor(t, m);
      const r = matchSummary(m, rules);
      if (!r.finished) return;
      const A = st[m.a];
      const B = st[m.b];
      A.played++; B.played++;
      A.setsWon += r.setsA; A.setsLost += r.setsB;
      B.setsWon += r.setsB; B.setsLost += r.setsA;
      A.pointsWon += r.ptsA; A.pointsLost += r.ptsB;
      B.pointsWon += r.ptsB; B.pointsLost += r.ptsA;
      const [wp, lp] = m.wo ? [3, 0] : matchPoints(r, rules);
      const W = r.winner === m.a ? A : B;
      const L = r.winner === m.a ? B : A;
      W.wins++; L.losses++;
      W.matchPoints += wp; L.matchPoints += lp;
    });
    Object.values(st).forEach((x) => {
      x.setRatio = ratio(x.setsWon, x.setsLost);
      x.pointRatio = ratio(x.pointsWon, x.pointsLost);
      x.setDiff = x.setsWon - x.setsLost;
      x.pointDiff = x.pointsWon - x.pointsLost;
      x.winPct = x.played ? x.wins / x.played : 0;
      x.mpPerMatch = x.played ? x.matchPoints / x.played : 0;
      x.setDiffPerMatch = x.played ? x.setDiff / x.played : 0;
      x.pointDiffPerMatch = x.played ? x.pointDiff / x.played : 0;
    });
    return st;
  }

  function compareBy(order, h2h) {
    return function (x, y) {
      for (const c of order) {
        let d;
        if (c === 'h2h') d = h2h ? h2h(x.id, y.id) : 0;
        else {
          d = y[c] - x[c];
          if (Number.isNaN(d)) d = 0; // Infinity - Infinity
        }
        if (d !== 0) return d > 0 ? 1 : -1;
      }
      return (x.drawOrder || 0) - (y.drawOrder || 0); // último critério: sorteio
    };
  }

  /** Classifica os times de um conjunto de partidas (ex.: uma chave). */
  function rankTeams(teamIds, matches, t, order) {
    order = order || criteriaOrder(t.settings);
    const stats = computeStats(teamIds, matches, t);
    const h2h = function (x, y) {
      let wx = 0;
      let wy = 0;
      matches.forEach((m) => {
        const pair = (m.a === x && m.b === y) || (m.a === y && m.b === x);
        if (!pair) return;
        const r = summary(t, m);
        if (!r.finished) return;
        if (r.winner === x) wx++;
        else wy++;
      });
      return wy - wx; // negativo = x na frente
    };
    return Object.values(stats).sort(compareBy(order, h2h));
  }

  function teamsById(t) {
    const map = {};
    t.teams.forEach((x) => { map[x.id] = x; });
    return map;
  }

  // ---------- tabela (todos contra todos) ----------
  /** Método do círculo: em cada rodada nenhum time joga duas vezes. */
  function roundRobin(ids, double) {
    const list = ids.slice();
    if (list.length % 2) list.push(null);
    const n = list.length;
    const rounds = [];
    for (let r = 0; r < n - 1; r++) {
      const pairs = [];
      for (let i = 0; i < n / 2; i++) {
        const a = list[i];
        const b = list[n - 1 - i];
        if (a && b) pairs.push(r % 2 && i === 0 ? [b, a] : [a, b]);
      }
      rounds.push(pairs);
      list.splice(1, 0, list.pop());
    }
    if (double) rounds.push(...rounds.map((p) => p.map(([a, b]) => [b, a])));
    return rounds;
  }

  function groupName(i, total) {
    // A..Z, depois AA, AB... (antes, da 27ª chave em diante saíam "Chave [", "Chave \"...)
    const letters = (n) => (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
    return total === 1 ? 'Geral' : 'Chave ' + letters(i);
  }

  /**
   * Sorteio das chaves. Cabeças de chave (seed > 0) são distribuídos em "zigue-zague"
   * (1º na A, 2º na B ... e volta), os demais são sorteados mantendo as chaves equilibradas.
   */
  function drawGroups(t, rng) {
    rng = rng || Math.random;
    const G = Math.max(1, Math.min(t.format.numGroups, Math.floor(t.teams.length / 2)));
    const groups = Array.from({ length: G }, (_, i) => ({ name: groupName(i, G), teamIds: [] }));
    const seeded = t.teams.filter((x) => x.seed > 0).sort((a, b) => a.seed - b.seed);
    const rest = shuffle(t.teams.filter((x) => !(x.seed > 0)), rng);
    seeded.forEach((tm, i) => {
      const row = Math.floor(i / G);
      const col = i % G;
      groups[row % 2 === 0 ? col : G - 1 - col].teamIds.push(tm.id);
    });
    rest.forEach((tm) => {
      const min = Math.min(...groups.map((g) => g.teamIds.length));
      const cands = groups.filter((g) => g.teamIds.length === min);
      cands[Math.floor(rng() * cands.length)].teamIds.push(tm.id);
    });
    return groups;
  }

  function buildGroupMatches(t) {
    const out = [];
    t.groups.forEach((g, gi) => {
      roundRobin(g.teamIds, t.settings.doubleRound).forEach((pairs, ri) => {
        pairs.forEach(([a, b]) => out.push(newMatch({ stage: 'group', group: gi, round: ri, a, b })));
      });
    });
    return out;
  }

  function hasResults(matches) {
    return matches.some((m) => !m.bye && (m.wo || (m.sets || []).some((s) => s && (!isBlank(s[0]) || !isBlank(s[1])))));
  }

  /** Chaves montadas pelo organizador: começa com os times na ordem da lista (1ª chave, 2ª chave, ...), sem sorteio. */
  function manualGroups(t) {
    const G = Math.max(1, Math.min(t.format.numGroups, Math.floor(t.teams.length / 2)));
    const groups = Array.from({ length: G }, (_, i) => ({ name: groupName(i, G), teamIds: [] }));
    t.teams.forEach((tm, i) => groups[i % G].teamIds.push(tm.id));
    return groups;
  }

  /** Começa a fase de chaves: sorteada (padrão) ou montada pelo organizador (manual = true). */
  function startGroups(t, rng, manual) {
    if (t.teams.length < 2) throw new Error('Cadastre pelo menos 2 times.');
    t.groups = manual ? manualGroups(t) : drawGroups(t, rng);
    t.matches = buildGroupMatches(t);
    t.settings.manualOrder = null;
    t.bracket = null;
    t.phase = 'groups';
    return t;
  }

  /** Move um time para outra chave e refaz os jogos (só antes de haver resultados). */
  function moveTeam(t, teamId, toGroup) {
    if (hasResults(t.matches)) throw new Error('Já existem resultados lançados.');
    t.groups.forEach((g) => { g.teamIds = g.teamIds.filter((id) => id !== teamId); });
    t.groups[toGroup].teamIds.push(teamId);
    t.matches = buildGroupMatches(t);
    t.settings.manualOrder = null;
  }

  // ---------- classificação entre chaves ----------
  function groupStandings(t) {
    return t.groups.map((g, gi) => ({
      name: g.name,
      gi,
      rows: rankTeams(g.teamIds, t.matches.filter((m) => m.stage === 'group' && m.group === gi), t),
    }));
  }

  /**
   * Classificados: os K primeiros de cada chave + os E melhores entre os que ficaram de fora
   * (primeiro os (K+1)º colocados, comparados por índices normalizados; depois os (K+2)º...).
   */
  function qualification(t) {
    const K = Math.max(0, t.format.qualifyPerGroup | 0);
    const E = Math.max(0, t.format.extraQualifiers | 0);
    const gs = groupStandings(t);
    const cross = compareBy(crossOrder(t.settings));
    const direct = [];
    const pool = [];
    gs.forEach((g) => g.rows.forEach((r, i) => {
      const row = Object.assign({}, r, { pos: i + 1, gi: g.gi, groupName: g.name });
      (i < K ? direct : pool).push(row);
    }));
    const byPos = (a, b) => a.pos - b.pos || cross(a, b);
    direct.sort(byPos);
    pool.sort(byPos);
    const extras = pool.slice(0, E);
    return { groups: gs, direct, pool, extras, seeds: direct.concat(extras) };
  }

  // ---------- mata-mata ----------
  function bracketOrder(P) {
    let o = [1];
    while (o.length < P) {
      const n = o.length * 2;
      o = o.flatMap((x) => [x, n + 1 - x]);
    }
    return o;
  }

  /** Evita, quando possível, que times da mesma chave se enfrentem na 1ª rodada. */
  function avoidSameGroup(pairs) {
    const conflict = (p) => p[0] && p[1] && p[0].gi !== undefined && p[0].gi === p[1].gi;
    for (let i = 0; i < pairs.length; i++) {
      if (!conflict(pairs[i])) continue;
      for (let j = pairs.length - 1; j >= 0; j--) {
        if (j === i || !pairs[j][1]) continue;
        const a = [pairs[i][0], pairs[j][1]];
        const b = [pairs[j][0], pairs[i][1]];
        if (!conflict(a) && !conflict(b)) {
          const tmp = pairs[i][1];
          pairs[i][1] = pairs[j][1];
          pairs[j][1] = tmp;
          break;
        }
      }
    }
    return pairs;
  }

  function roundName(ri, total) {
    const left = total - ri;
    if (left === 1) return 'Final';
    if (left === 2) return 'Semifinal';
    if (left === 3) return 'Quartas de final';
    if (left === 4) return 'Oitavas de final';
    return `${ri + 1}ª fase`;
  }

  /** Alguma semifinal é folga? (só acontece com 3 no mata-mata) */
  function semisHaveBye(t, rounds) {
    if (rounds.length < 2) return false;
    return rounds[rounds.length - 2].some((id) => { const m = t.matches.find((x) => x.id === id); return !m || m.bye; });
  }

  /** seeds: lista ordenada (melhor primeiro) de {id, gi?}. */
  function buildKnockout(t, seeds) {
    const n = seeds.length;
    if (n < 2) throw new Error('São necessários pelo menos 2 classificados para o mata-mata.');
    let P = 1;
    while (P < n) P *= 2;
    const order = bracketOrder(P);
    const pairs = [];
    for (let i = 0; i < P; i += 2) pairs.push([seeds[order[i] - 1] || null, seeds[order[i + 1] - 1] || null]);
    avoidSameGroup(pairs);

    t.matches = t.matches.filter((m) => m.stage !== 'ko');
    const rounds = [];
    rounds.push(pairs.map((p) => {
      const m = newMatch({
        stage: 'ko', round: 0,
        a: p[0] ? p[0].id : null, b: p[1] ? p[1].id : null,
        labelA: p[0] && p[0].label || '', labelB: p[1] && p[1].label || '',
      });
      m.bye = !p[0] || !p[1];
      t.matches.push(m);
      return m.id;
    }));
    let prev = rounds[0];
    let ri = 1;
    while (prev.length > 1) {
      const cur = [];
      for (let i = 0; i < prev.length; i += 2) {
        const m = newMatch({ stage: 'ko', round: ri, srcA: { m: prev[i], take: 'W' }, srcB: { m: prev[i + 1], take: 'W' } });
        t.matches.push(m);
        cur.push(m.id);
      }
      rounds.push(cur);
      prev = cur;
      ri++;
    }
    let thirdId = null;
    // Com 3 no mata-mata uma semifinal é folga: não há quem dispute o 3º (o perdedor da outra semifinal fica em 3º).
    if (t.format.thirdPlace && rounds.length >= 2 && !semisHaveBye(t, rounds)) {
      const semis = rounds[rounds.length - 2];
      const m = newMatch({ stage: 'ko', round: rounds.length - 1, third: true, srcA: { m: semis[0], take: 'L' }, srcB: { m: semis[1], take: 'L' } });
      t.matches.push(m);
      thirdId = m.id;
    }
    t.bracket = { rounds, thirdId };
    t.phase = 'knockout';
    propagate(t);
    return t;
  }

  /** Mata-mata a partir da fase de chaves. */
  function startKnockoutFromGroups(t) {
    const q = qualification(t);
    const multi = q.groups.length > 1;
    return buildKnockout(t, q.seeds.map((r) => ({
      id: r.id,
      gi: r.gi,
      label: `${r.pos}º${multi ? ' ' + r.groupName.replace(/^Chave /, '') : ''}`,
    })));
  }

  /** Torneio só de mata-mata: cabeças de chave primeiro, o resto sorteado. */
  function startKnockoutOnly(t, rng) {
    if (t.teams.length < 2) throw new Error('Cadastre pelo menos 2 times.');
    const seeded = t.teams.filter((x) => x.seed > 0).sort((a, b) => a.seed - b.seed);
    const rest = shuffle(t.teams.filter((x) => !(x.seed > 0)), rng);
    t.groups = [];
    t.matches = [];
    return buildKnockout(t, seeded.concat(rest).map((x) => ({ id: x.id })));
  }

  /** Atualiza quem joga as fases seguintes conforme os resultados. */
  function propagate(t) {
    if (!t.bracket) return;
    const byId = {};
    t.matches.forEach((m) => { byId[m.id] = m; });
    const pick = (src) => {
      const sm = src && byId[src.m];
      if (!sm) return null;
      const r = summary(t, sm);
      if (!r.finished) return null;
      return src.take === 'W' ? r.winner : r.loser;
    };
    const resolve = (m) => {
      if (!m) return;
      const a = pick(m.srcA);
      const b = pick(m.srcB);
      if (m.a !== a || m.b !== b) {
        m.a = a;
        m.b = b;
        m.sets = [];
        m.wo = null;
      }
    };
    t.bracket.rounds.forEach((ids, ri) => { if (ri > 0) ids.forEach((id) => resolve(byId[id])); });
    if (t.bracket.thirdId) resolve(byId[t.bracket.thirdId]);
  }

  function podium(t) {
    if (!t.bracket) return null;
    const byId = {};
    t.matches.forEach((m) => { byId[m.id] = m; });
    const finalM = byId[t.bracket.rounds[t.bracket.rounds.length - 1][0]];
    const fr = summary(t, finalM);
    if (!fr.finished || !fr.loser) return null;
    const out = { first: fr.winner, second: fr.loser, third: [] };
    if (t.bracket.thirdId) {
      const tr = summary(t, byId[t.bracket.thirdId]);
      if (tr.finished) out.third = [tr.winner];
    } else if (t.bracket.rounds.length >= 2) {
      t.bracket.rounds[t.bracket.rounds.length - 2].forEach((id) => {
        const r = summary(t, byId[id]);
        if (r.loser) out.third.push(r.loser);
      });
    }
    return out;
  }

  // ---------- ficha de inscrição (técnicos) ----------
  const CODE_PREFIX = 'VOLEI1:';

  function encodeRegistration(obj) {
    const json = JSON.stringify(obj);
    const b64 = typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(json)))
      : Buffer.from(json, 'utf8').toString('base64');
    return CODE_PREFIX + b64;
  }

  function decodeRegistration(code) {
    if (String(code || '').length > 400000) throw new Error('Código de inscrição grande demais.');
    const clean = String(code || '').replace(/\s+/g, '');
    const i = clean.indexOf(CODE_PREFIX);
    if (i < 0) throw new Error('Código de inscrição inválido.');
    const b64 = clean.slice(i + CODE_PREFIX.length);
    let obj;
    try {
      const json = typeof atob === 'function'
        ? decodeURIComponent(escape(atob(b64)))
        : Buffer.from(b64, 'base64').toString('utf8');
      obj = JSON.parse(json);
    } catch (e) {
      throw new Error('Código de inscrição inválido ou incompleto.');
    }
    if (!obj || typeof obj.team !== 'string' || !Array.isArray(obj.players)) throw new Error('Código de inscrição inválido.');
    return obj;
  }

  // ---------- convite (link específico de um time) ----------
  function toB64Url(str) {
    const b64 = typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(str)))
      : Buffer.from(str, 'utf8').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromB64Url(s) {
    let b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return typeof atob === 'function'
      ? decodeURIComponent(escape(atob(b64)))
      : Buffer.from(b64, 'base64').toString('utf8');
  }

  /** Dados que vão no link enviado ao técnico de um time já cadastrado. */
  function makeInvite(t, team) {
    return {
      v: 1,
      tid: t.id,
      tname: t.name,
      date: t.date || '',
      place: t.place || '',
      teamId: team.id,
      team: team.name,
      cat: categoryText(t),
      minYear: minBirthYear(t),
      staff: team.staff || [],
      players: team.players || [],
      lim: normalizeLimits(t.roster),
      f: fieldsOf(t),
      ev: t.kind === 'fichas' ? 1 : undefined, // coleta de fichas (não é torneio)
      pay: paymentOn(t) ? (({ amount, pixKey, receiver, note }) => ({ amount, pixKey, receiver, note }))(normalizePayment(t.payment)) : undefined,
      // chave do envio online (só quando a inscrição online está ativa e aberta)
      k: onlineOpen(t) && team.online && team.online.key ? team.online.key : undefined,
    };
  }

  // ---------- inscrição online ----------
  /**
   * Chave aleatória de 192 bits (32 caracteres), impossível de adivinhar. Com prefix (o carimbo da
   * conta, 16 caracteres), fica com 48: é o formato que o servidor aceita para criar links desde a 0.8.
   */
  function newKey(prefix) {
    const bytes = new Uint8Array(24);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else require('crypto').randomFillSync(bytes);
    return (prefix || '') + bytesToB64Url(bytes);
  }

  /**
   * Carimbo da conta: os 16 primeiros caracteres (hexadecimais) do SHA-256 do uid. As regras do
   * servidor calculam o mesmo e só deixam criar um link numa chave que comece com o carimbo de quem cria.
   */
  async function ownerStamp(uid) {
    const text = String(uid || '');
    let hex;
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder === 'function') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    } else hex = require('crypto').createHash('sha256').update(text, 'utf8').digest('hex');
    return hex.slice(0, 16);
  }

  /** A chave foi criada pela conta own? (carimbo dela + 32 caracteres) */
  async function keyOwnedBy(key, own) {
    if (typeof key !== 'string' || key.length !== 48 || !/^[A-Za-z0-9]{1,128}$/.test(own || '')) return false;
    return key.slice(0, 16) === await ownerStamp(own);
  }

  function onlineOpen(t) {
    return !!(t.online && t.online.enabled && t.online.open);
  }

  /** Garante a chave online do time (com o carimbo da conta, se houver); devolve true se criou uma nova. */
  function ensureTeamKey(team, prefix) {
    if (team.online && team.online.key) return false;
    team.online = { key: newKey(prefix), rev: '', acceptedAt: '' };
    return true;
  }

  /**
   * Compara o elenco atual com o da ficha recebida.
   * Devolve { added: [nomes], removed: [nomes], changed: [textos] } (por nome, sem diferenciar maiúsculas).
   */
  function rosterDiff(before, after) {
    const key = (p) => String(p.name || '').trim().toLowerCase();
    const a = new Map((before || []).map((p) => [key(p), p]));
    const b = new Map((after || []).map((p) => [key(p), p]));
    const out = { added: [], removed: [], changed: [] };
    b.forEach((p, k) => { if (!a.has(k)) out.added.push(p.name); });
    a.forEach((p, k) => { if (!b.has(k)) out.removed.push(p.name); });
    b.forEach((p, k) => {
      const o = a.get(k);
      if (!o) return;
      const d = [];
      if ((o.number ?? null) !== (p.number ?? null)) d.push(`camisa ${o.number ?? '–'} → ${p.number ?? '–'}`);
      if ((o.position || '') !== (p.position || '')) d.push(`posição ${o.position || '–'} → ${p.position || '–'}`);
      if ((o.birthDate || '') !== (p.birthDate || '')) d.push('data de nascimento');
      if (d.length) out.changed.push(`${p.name}: ${d.join(', ')}`);
    });
    return out;
  }

  const INVITE_PREFIX = 'FICHA1:';

  /** Código da ficha de inscrição que a organização envia ao técnico. */
  function encodeInvite(obj) {
    return INVITE_PREFIX + toB64Url(JSON.stringify(obj));
  }

  function inviteBody(s) {
    const clean = String(s || '').replace(/\s+/g, '');
    const i = clean.indexOf(INVITE_PREFIX);
    return i >= 0 ? clean.slice(i + INVITE_PREFIX.length) : clean;
  }

  function decodeInvite(s) {
    let o = null;
    try { if (String(s || '').length < 200000) o = JSON.parse(fromB64Url(inviteBody(s))); } catch (e) { /* código incompleto */ }
    if (!isObj(o) || typeof o.team !== 'string') throw new Error('Código da ficha de inscrição inválido ou incompleto.');
    // O link pode ter sido montado por qualquer pessoa: só passam campos conhecidos, já limpos.
    const r = cleanRoster(o);
    const inv = {
      v: 1,
      tid: pat(o.tid, ID_RE), tname: str(o.tname, 120), date: pat(o.date, DATE_RE), place: str(o.place, 120),
      teamId: pat(o.teamId, ID_RE), team: str(o.team, 80), cat: str(o.cat, 80),
      minYear: intIn(o.minYear, 1900, 2200, null),
      staff: r.staff, players: r.players,
      lim: normalizeLimits(isObj(o.lim) ? o.lim : {}),
      f: normalizeFields(o.f),
    };
    if (inv.minYear) inv.f.birthDate = true;
    if (o.ev === 1) inv.ev = 1;
    if (isObj(o.pay)) {
      const p = normalizePayment({ enabled: true, amount: o.pay.amount, pixKey: o.pay.pixKey, receiver: o.pay.receiver, note: o.pay.note });
      inv.pay = { amount: p.amount, pixKey: p.pixKey, receiver: p.receiver, note: p.note };
    }
    if (KEY_RE.test(o.k || '')) inv.k = o.k;
    return inv;
  }

  /** Endereço público do app (GitHub Pages), usado nos links de ficha. */
  const PUBLIC_URL = 'https://willow0305.github.io/torneio-volei/';

  /** Link que abre a ficha do time direto no navegador, sem instalar nada. */
  function inviteUrl(obj, base) {
    const root = String(base || PUBLIC_URL).replace(/#.*$/, '').replace(/index\.html$/, '');
    return root + '#/inscricao/' + toB64Url(JSON.stringify(obj));
  }

  /** Link curto da inscrição online: só a chave do time (os dados da ficha ficam no servidor). */
  function shortUrl(key, base) {
    const root = String(base || PUBLIC_URL).replace(/#.*$/, '').replace(/index\.html$/, '');
    return root + '#/f/' + key;
  }

  // ---------- link para a arbitragem (só leitura) ----------
  // Mostra os times, a comissão técnica e o número e o nome dos jogadores. Não leva data de
  // nascimento nem posição (LGPD: só o necessário para conferir quem está em quadra).
  const REFEREE_PREFIX = 'ARB1:';

  function refereeUrl(key, base) {
    const root = String(base || PUBLIC_URL).replace(/#.*$/, '').replace(/index\.html$/, '');
    return root + '#/a/' + key;
  }

  /** Jogadores por número (sem número no fim), mantendo a ordem do cadastro entre iguais. */
  function byNumber(list) {
    return list.map((p, i) => [p, i]).sort((x, y) => {
      const a = x[0].number;
      const b = y[0].number;
      if (a === b) return x[1] - y[1];
      if (a === null) return 1;
      if (b === null) return -1;
      return a - b;
    }).map(([p]) => p);
  }

  function makeReferee(t) {
    return {
      v: 1,
      name: t.name, date: t.date || '', place: t.place || '', cat: categoryText(t),
      teams: t.teams.map((tm) => ({
        name: tm.name,
        staff: (tm.staff || []).map((s) => ({ name: s.name, role: s.role })),
        players: byNumber((tm.players || []).map((p) => ({ number: Number.isInteger(p.number) ? p.number : null, name: p.name }))),
      })),
    };
  }

  function encodeReferee(obj) {
    return REFEREE_PREFIX + toB64Url(JSON.stringify(obj));
  }

  /** O conteúdo vem do servidor: só passam campos conhecidos, já limpos. */
  function decodeReferee(s) {
    let o = null;
    const raw = String(s || '');
    try { if (raw.startsWith(REFEREE_PREFIX) && raw.length < 200000) o = JSON.parse(fromB64Url(raw.slice(REFEREE_PREFIX.length))); } catch (e) { /* conteúdo estragado */ }
    if (!isObj(o) || !Array.isArray(o.teams)) throw new Error('Os dados deste link estão incompletos.');
    return {
      v: 1,
      name: str(o.name, 120).trim() || 'Torneio', date: pat(o.date, DATE_RE), place: str(o.place, 120), cat: str(o.cat, 120),
      teams: o.teams.filter(isObj).slice(0, 256).map((tm) => ({
        name: str(tm.name, 80).trim() || 'Time',
        staff: cleanStaff(tm.staff),
        players: (Array.isArray(tm.players) ? tm.players : []).filter((p) => isObj(p) && str(p.name).trim()).slice(0, 60)
          .map((p) => ({ number: p.number === null ? null : intIn(p.number, 0, 999, null), name: str(p.name, 80) })),
      })),
    };
  }

  // ---------- torneio inteiro por código (PC <-> celular, sem internet) ----------
  const T_PREFIX = 'TORNEIO1:'; // compactado (deflate)
  const T_PREFIX_RAW = 'TORNEIO0:'; // sem compactação (aparelhos antigos)

  function bytesToB64Url(bytes) {
    let b64;
    if (typeof Buffer !== 'undefined' && typeof btoa !== 'function') b64 = Buffer.from(bytes).toString('base64');
    else {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      b64 = btoa(bin);
    }
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64UrlToBytes(s) {
    let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function packTournament(t) {
    const json = JSON.stringify(t);
    if (typeof CompressionStream === 'function') {
      const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      return T_PREFIX + bytesToB64Url(bytes);
    }
    return T_PREFIX_RAW + toB64Url(json);
  }

  // Limites contra códigos/arquivos gigantes (ou "bombas" de compactação) que travariam o aparelho.
  const MAX_TOURNAMENT_JSON = 8 * 1024 * 1024; // 8 MB de texto: muito acima de um torneio real (256 times x 60 jogadores)
  const MAX_CODE_CHARS = 4 * 1024 * 1024;

  /** Lê um stream de bytes como texto, parando se passar do limite. */
  async function readCapped(stream, max) {
    const reader = stream.getReader();
    const parts = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        try { reader.cancel(); } catch (e) { /* ignora */ }
        throw new Error('O código é grande demais para ser um torneio.');
      }
      parts.push(value);
    }
    return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
  }

  async function unpackTournament(code) {
    if (String(code || '').length > MAX_CODE_CHARS) throw new Error('O código é grande demais para ser um torneio.');
    const clean = String(code || '').replace(/\s+/g, '');
    let json;
    try {
      let i = clean.indexOf(T_PREFIX);
      if (i >= 0) {
        if (typeof DecompressionStream !== 'function') throw new Error('Este aparelho não consegue abrir códigos compactados.');
        const bytes = b64UrlToBytes(clean.slice(i + T_PREFIX.length));
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        json = await readCapped(stream, MAX_TOURNAMENT_JSON);
      } else {
        i = clean.indexOf(T_PREFIX_RAW);
        if (i < 0) throw new Error('x');
        json = fromB64Url(clean.slice(i + T_PREFIX_RAW.length));
      }
    } catch (e) {
      throw new Error(/^(Este aparelho|O código é grande)/.test(e.message) ? e.message : 'Código do torneio inválido ou incompleto (copie o texto inteiro).');
    }
    let t;
    try { t = JSON.parse(json); } catch (e) { throw new Error('Código do torneio inválido ou incompleto (copie o texto inteiro).'); }
    if (!t || !Array.isArray(t.teams) || !t.settings || !t.format) throw new Error('O código não contém um torneio.');
    return migrate(t);
  }

  // ---------- roteiro do torneio ----------
  /**
   * Próximos passos do anfitrião: [{ key, label, detail, done, tab }].
   * minPlayers define quando a ficha de um time conta como preenchida.
   */
  function nextSteps(t) {
    const n = t.teams.length;
    const min = Math.max(1, normalizeLimits(t.roster).minPlayers || 1);
    const filled = t.teams.filter((tm) => (tm.players || []).length >= min).length;
    const real = t.matches.filter((m) => !m.bye);
    const played = real.filter((m) => summary(t, m).finished).length;
    const total = real.length;
    const drawn = t.phase !== 'setup';
    const ended = !!(t.bracket && podium(t)) || (drawn && !t.format.knockout && t.format.type !== 'knockout' && total > 0 && played === total);
    if (t.kind === 'fichas') {
      return [
        { key: 'config', label: 'Configurada', detail: '', done: true, tab: 'ajustes' },
        { key: 'teams', label: 'Times', detail: `${n} ${n === 1 ? 'cadastrado' : 'cadastrados'}`, done: n >= 1, tab: 'times' },
        { key: 'forms', label: 'Fichas', detail: `${filled}/${n} preenchidas`, done: n > 0 && filled === n, tab: 'times' },
      ];
    }
    return [
      { key: 'config', label: 'Configurado', detail: '', done: true, tab: 'ajustes' },
      { key: 'teams', label: 'Times', detail: `${n} ${n === 1 ? 'cadastrado' : 'cadastrados'}`, done: n >= 2, tab: 'times' },
      { key: 'forms', label: 'Fichas', detail: `${filled}/${n} preenchidas`, done: n > 0 && filled === n, tab: 'times' },
      { key: 'draw', label: 'Sorteio', detail: drawn ? 'feito' : 'pendente', done: drawn, tab: 'chaves' },
      { key: 'games', label: 'Jogos', detail: `${played}/${total} lançados`, done: ended, tab: 'jogos' },
    ];
  }


  // ---------- inscrição paga (Pix) ----------
  /** "150", "150,00", "1.500,50", "R$ 80" → número (reais) ou null. */
  function parseMoney(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
    let s = String(v == null ? '' : v).replace(/R\$|\s/gi, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
    const n = Number(s);
    return n >= 0 && n < 1e7 ? Math.round(n * 100) / 100 : null;
  }

  function fmtMoney(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return '';
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function normalizePayment(p) {
    p = p || {};
    const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
    return {
      enabled: !!p.enabled,
      amount: parseMoney(p.amount),
      pixKey: str(p.pixKey, 140),
      receiver: str(p.receiver, 80),
      note: str(p.note, 200),
    };
  }

  function paymentOn(t) {
    return !!(t.payment && t.payment.enabled);
  }

  /** '' (inscrição sem taxa) | 'paid' (confirmado pelo anfitrião) | 'claimed' (técnico disse que pagou) | 'pending'. */
  function paymentStatus(t, tm) {
    if (!paymentOn(t)) return '';
    const p = tm.payment || {};
    if (p.confirmed) return 'paid';
    return p.claimedAt ? 'claimed' : 'pending';
  }

  function unpaidTeams(t) {
    return paymentOn(t) ? t.teams.filter((tm) => paymentStatus(t, tm) !== 'paid') : [];
  }

  // ---------- escudo do time ----------
  /** Escudo: imagem pequena embutida (data URL), até ~60 KB. */
  function isLogo(v) {
    return typeof v === 'string' && v.length <= 80000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
  }

  /** Iniciais para quando o time não tem escudo ("Tubarões do Norte" → "TN"). */
  function initials(name) {
    const words = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
      .split(/[^A-Z0-9]+/).filter(Boolean).filter((w) => !['DE', 'DA', 'DO', 'DAS', 'DOS', 'E'].includes(w));
    if (!words.length) return '?';
    return words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0];
  }

  // ---------- ordem dos jogos ----------
  const shares = (x, y) => !!(x && y) && (x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b);

  /**
   * Ordem intercalada dos jogos da fase de chaves: um jogo de cada chave por vez
   * (A1, B1, C1, A2, B2...), tentando ao máximo que nenhum time jogue duas vezes seguidas.
   * Nem sempre é possível (ex.: chave única de 4 times); esses casos voltam em `backToBack`.
   * Determinística: depende só da lista de jogos.
   */
  function orderGroupMatches(t) {
    const ms = t.matches.filter((m) => m.stage === 'group' && !m.bye && m.a && m.b);
    const queues = [];
    ms.forEach((m) => { (queues[m.group] = queues[m.group] || []).push(m); });
    queues.forEach((q) => q.sort((x, y) => x.round - y.round));
    const ideal = [];
    for (let i = 0; queues.some((q) => q && q.length > i); i++) queues.forEach((q) => { if (q && q[i]) ideal.push(q[i]); });
    // Guloso: o próximo da ordem ideal que não repete time do jogo anterior.
    const rest = ideal.slice();
    const out = [];
    while (rest.length) {
      const prev = out[out.length - 1];
      let k = rest.findIndex((m) => !shares(m, prev));
      if (k < 0) k = 0;
      out.push(rest.splice(k, 1)[0]);
    }
    // Ajuste: onde sobrou repetição, tenta encaixar no meio um jogo de outro ponto da lista.
    const bad = (arr, i) => i > 0 && i < arr.length && shares(arr[i - 1], arr[i]);
    const count = (arr) => arr.reduce((n, _, i) => n + (bad(arr, i) ? 1 : 0), 0);
    let best = count(out);
    for (let pass = 0; pass < 3 && best > 0; pass++) {
      for (let i = 1; i < out.length && best > 0; i++) {
        if (!bad(out, i)) continue;
        for (let j = 0; j < out.length; j++) {
          if (j === i || j === i - 1) continue;
          const tryArr = out.slice();
          const [x] = tryArr.splice(j, 1);
          tryArr.splice(j < i ? i - 1 : i, 0, x);
          const c = count(tryArr);
          if (c < best) { out.splice(0, out.length, ...tryArr); best = c; break; }
        }
      }
    }
    // Ordem mudada à mão pelo anfitrião: vale para os jogos que ainda existem; jogos novos vão para o fim.
    let manual = false;
    const mo = t.settings && t.settings.manualOrder;
    if (Array.isArray(mo) && mo.length) {
      const byId = new Map(out.map((m) => [m.id, m]));
      const seen = new Set();
      const custom = [];
      mo.forEach((id) => { const m = byId.get(id); if (m && !seen.has(id)) { seen.add(id); custom.push(m); } });
      if (custom.length) {
        out.forEach((m) => { if (!seen.has(m.id)) custom.push(m); });
        out.splice(0, out.length, ...custom);
        manual = true;
      }
    }
    const backToBack = new Set();
    out.forEach((m, i) => { if (bad(out, i)) backToBack.add(m.id); });
    return { order: out, backToBack, manual };
  }

  /** Move o jogo `id` para a posição `to` (0 = primeiro) da ordem numerada, guardando a ordem manual. */
  function moveGame(t, id, to) {
    const ids = orderGroupMatches(t).order.map((m) => m.id);
    const from = ids.indexOf(id);
    if (from < 0) return false;
    to = Math.max(0, Math.min(ids.length - 1, to));
    if (to === from) return false;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    t.settings.manualOrder = ids;
    return true;
  }


  const api = {
    newKey, ownerStamp, keyOwnedBy, onlineOpen, ensureTeamKey, rosterDiff, isMinor, hasMinors, consentOf, hasAthletes, clearAthletes,
    parseMoney, fmtMoney, normalizePayment, paymentOn, paymentStatus, unpaidTeams, isLogo, initials, orderGroupMatches, moveGame, sanitizeTournament, cleanRoster, FIELDS, defaultFields, normalizeFields, fieldsOf, toTournament,
    MODALITIES, modalityOf, applyModality, usageCounts, GENDERS, normalizeLimits, rosterCheck, rosterProblems, FORM_MAX_PLAYERS, FORM_MAX_STAFF, limitsText, deadlinePassed, nextSteps,
    STAFF_ROLES, criteriaOrder, criteriaLabel, migrate, categoryRefYear, minBirthYear, categoryText,
    playerEligibility, eligibilityByYear, stageOf, setsToWinFor, rulesFor, summary, setsLabel, makeInvite, encodeInvite, decodeInvite, inviteBody, inviteUrl, shortUrl, PUBLIC_URL, refereeUrl, makeReferee, encodeReferee, decodeReferee, packTournament, unpackTournament, MAX_TOURNAMENT_JSON,
    uid, shuffle, ratio, POSITIONS, CRITERIA, CRITERIA_PRESETS, CROSS_ORDER, CROSS_LABELS, crossOrder,
    newTournament, newTeam, newMatch, maxSets, isTiebreakSet, validateSet, matchSummary, matchPoints,
    computeStats, rankTeams, roundRobin, drawGroups, buildGroupMatches, hasResults, startGroups, moveTeam,
    groupStandings, qualification, bracketOrder, avoidSameGroup, roundName, buildKnockout,
    startKnockoutFromGroups, startKnockoutOnly, propagate, podium, teamsById,
    encodeRegistration, decodeRegistration,
  };

  global.VB = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
