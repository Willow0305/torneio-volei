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

  // ---------- criação ----------
  function newTournament(name) {
    return {
      id: uid(),
      name: name || 'Novo torneio',
      date: '',
      place: '',
      createdAt: Date.now(),
      version: 1,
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
      },
      category: { label: '', ageLimit: 0, refYear: 0, gender: '' },
      // limites de inscrição por time (null = sem limite) e prazo (AAAA-MM-DD, opcional)
      roster: { maxPlayers: 14, maxLiberos: 2, minPlayers: 6, deadline: '' },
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

  /** Atualiza torneios salvos por versões anteriores do app. */
  function migrate(t) {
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
    (t.teams || []).forEach((tm) => {
      if (!Array.isArray(tm.staff)) tm.staff = tm.coach ? [{ name: tm.coach, role: 'Técnico' }] : [];
      delete tm.coach;
      (tm.players || []).forEach((p) => {
        if (!POSITIONS.includes(p.position)) p.position = '';
        if (p.birthDate === undefined) p.birthDate = '';
      });
    });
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
    return {
      maxPlayers: limitValue(l.maxPlayers),
      maxLiberos: limitValue(l.maxLiberos),
      minPlayers: limitValue(l.minPlayers),
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(l.deadline || '') ? l.deadline : '',
    };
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

  /** Texto curto dos limites, para mostrar na ficha e nos ajustes. */
  function limitsText(limits) {
    const l = normalizeLimits(limits);
    const parts = [];
    if (l.minPlayers !== null && l.maxPlayers !== null) parts.push(`de ${l.minPlayers} a ${l.maxPlayers} jogadores`);
    else if (l.maxPlayers !== null) parts.push(`até ${l.maxPlayers} jogadores`);
    else if (l.minPlayers !== null) parts.push(`pelo menos ${l.minPlayers} jogadores`);
    if (l.maxLiberos === 0) parts.push('sem líbero');
    else if (l.maxLiberos !== null) parts.push(`no máximo ${l.maxLiberos} ${l.maxLiberos === 1 ? 'líbero' : 'líberos'}`);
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

  function categoryText(t) {
    const c = t.category || {};
    const y = minBirthYear(t);
    const parts = [];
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
    return total === 1 ? 'Geral' : 'Chave ' + String.fromCharCode(65 + i);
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

  function startGroups(t, rng) {
    if (t.teams.length < 2) throw new Error('Cadastre pelo menos 2 times.');
    t.groups = drawGroups(t, rng);
    t.matches = buildGroupMatches(t);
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
    if (t.format.thirdPlace && rounds.length >= 2) {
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
      const sm = byId[src.m];
      if (!sm) return null;
      const r = summary(t, sm);
      if (!r.finished) return null;
      return src.take === 'W' ? r.winner : r.loser;
    };
    const resolve = (m) => {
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
      // chave do envio online (só quando a inscrição online está ativa e aberta)
      k: onlineOpen(t) && team.online && team.online.key ? team.online.key : undefined,
    };
  }

  // ---------- inscrição online ----------
  /** Chave aleatória de 192 bits (32 caracteres), impossível de adivinhar. */
  function newKey() {
    const bytes = new Uint8Array(24);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else require('crypto').randomFillSync(bytes);
    return bytesToB64Url(bytes);
  }

  function onlineOpen(t) {
    return !!(t.online && t.online.enabled && t.online.open);
  }

  /** Garante a chave online do time; devolve true se criou uma nova. */
  function ensureTeamKey(team) {
    if (team.online && team.online.key) return false;
    team.online = { key: newKey(), rev: '', acceptedAt: '' };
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
    try {
      const o = JSON.parse(fromB64Url(inviteBody(s)));
      if (o && typeof o.team === 'string') return o;
    } catch (e) { /* código incompleto */ }
    throw new Error('Código da ficha de inscrição inválido ou incompleto.');
  }

  /** Endereço público do app (GitHub Pages), usado nos links de ficha. */
  const PUBLIC_URL = 'https://willow0305.github.io/torneio-volei/';

  /** Link que abre a ficha do time direto no navegador, sem instalar nada. */
  function inviteUrl(obj, base) {
    const root = String(base || PUBLIC_URL).replace(/#.*$/, '').replace(/index\.html$/, '');
    return root + '#/inscricao/' + toB64Url(JSON.stringify(obj));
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

  async function unpackTournament(code) {
    const clean = String(code || '').replace(/\s+/g, '');
    let json;
    try {
      let i = clean.indexOf(T_PREFIX);
      if (i >= 0) {
        if (typeof DecompressionStream !== 'function') throw new Error('Este aparelho não consegue abrir códigos compactados.');
        const bytes = b64UrlToBytes(clean.slice(i + T_PREFIX.length));
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        json = await new Response(stream).text();
      } else {
        i = clean.indexOf(T_PREFIX_RAW);
        if (i < 0) throw new Error('x');
        json = fromB64Url(clean.slice(i + T_PREFIX_RAW.length));
      }
    } catch (e) {
      throw new Error(e.message.startsWith('Este aparelho') ? e.message : 'Código do torneio inválido ou incompleto (copie o texto inteiro).');
    }
    const t = JSON.parse(json);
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
    return [
      { key: 'config', label: 'Configurado', detail: '', done: true, tab: 'ajustes' },
      { key: 'teams', label: 'Times', detail: `${n} ${n === 1 ? 'cadastrado' : 'cadastrados'}`, done: n >= 2, tab: 'times' },
      { key: 'forms', label: 'Fichas', detail: `${filled}/${n} preenchidas`, done: n > 0 && filled === n, tab: 'times' },
      { key: 'draw', label: 'Sorteio', detail: drawn ? 'feito' : 'pendente', done: drawn, tab: 'chaves' },
      { key: 'games', label: 'Jogos', detail: `${played}/${total} lançados`, done: ended, tab: 'jogos' },
    ];
  }

  const api = {
    newKey, onlineOpen, ensureTeamKey, rosterDiff,
    GENDERS, normalizeLimits, rosterCheck, limitsText, deadlinePassed, nextSteps,
    STAFF_ROLES, criteriaOrder, criteriaLabel, migrate, categoryRefYear, minBirthYear, categoryText,
    playerEligibility, eligibilityByYear, stageOf, setsToWinFor, rulesFor, summary, setsLabel, makeInvite, encodeInvite, decodeInvite, inviteBody, inviteUrl, PUBLIC_URL, packTournament, unpackTournament,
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
