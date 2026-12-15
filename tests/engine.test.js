const test = require('node:test');
const assert = require('node:assert/strict');
const VB = require('../app/js/engine.js');

function seededRng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function makeTournament(n, opts) {
  const t = VB.newTournament('Teste');
  Object.assign(t.format, opts || {});
  for (let i = 1; i <= n; i++) t.teams.push(VB.newTeam('Time ' + i));
  return t;
}

const s3 = { setsToWin: 3, setPoints: 25, tiebreakPoints: 15, minLead: 2, validate: true };

test('validação de sets', () => {
  assert.equal(VB.validateSet(25, 20, 0, s3), null);
  assert.equal(VB.validateSet(27, 25, 0, s3), null);
  assert.match(VB.validateSet(24, 20, 0, s3), /pelo menos 25/);
  assert.match(VB.validateSet(25, 24, 0, s3), /diferença mínima/);
  assert.match(VB.validateSet(28, 20, 0, s3), /acima de 25/);
  assert.equal(VB.validateSet(15, 13, 4, s3), null); // tie-break
  assert.match(VB.validateSet(15, 13, 3, s3), /pelo menos 25/);
});

test('resumo da partida e pontos na tabela', () => {
  const m = { a: 'x', b: 'y', sets: [[25, 20], [20, 25], [25, 22], [22, 25], [15, 10]] };
  const r = VB.matchSummary(m, s3);
  assert.equal(r.finished, true);
  assert.equal(r.winner, 'x');
  assert.deepEqual([r.setsA, r.setsB], [3, 2]);
  assert.deepEqual(VB.matchPoints(r, s3), [2, 1]);
  const r2 = VB.matchSummary({ a: 'x', b: 'y', sets: [[25, 20], [25, 20], [20, 25], [25, 10]] }, s3);
  assert.deepEqual(VB.matchPoints(r2, s3), [3, 0]);
  const extra = VB.matchSummary({ a: 'x', b: 'y', sets: [[25, 20], [25, 20], [25, 20], [25, 20]] }, s3);
  assert.equal(extra.finished, false);
  assert.equal(extra.errors.length, 1);
});

test('W.O. dá a vitória ao time presente', () => {
  const r = VB.matchSummary({ a: 'x', b: 'y', wo: 'a', sets: [] }, s3);
  assert.equal(r.winner, 'y');
  assert.deepEqual([r.setsA, r.setsB], [0, 3]);
});

test('todos contra todos: cada par joga uma vez e ninguém joga duas vezes na rodada', () => {
  for (const n of [3, 4, 5, 6, 7, 8]) {
    const ids = Array.from({ length: n }, (_, i) => 'T' + i);
    const rounds = VB.roundRobin(ids, false);
    const seen = new Set();
    rounds.forEach((pairs) => {
      const inRound = new Set();
      pairs.forEach(([a, b]) => {
        assert.ok(!inRound.has(a) && !inRound.has(b));
        inRound.add(a); inRound.add(b);
        const key = [a, b].sort().join('-');
        assert.ok(!seen.has(key));
        seen.add(key);
      });
    });
    assert.equal(seen.size, (n * (n - 1)) / 2);
  }
});

test('sorteio equilibra as chaves e separa cabeças de chave', () => {
  const t = makeTournament(10, { numGroups: 3 });
  t.teams[0].seed = 1; t.teams[1].seed = 2; t.teams[2].seed = 3;
  VB.startGroups(t, seededRng(42));
  const sizes = t.groups.map((g) => g.teamIds.length).sort();
  assert.deepEqual(sizes, [3, 3, 4]);
  const seedGroups = [0, 1, 2].map((i) => t.groups.findIndex((g) => g.teamIds.includes(t.teams[i].id)));
  assert.equal(new Set(seedGroups).size, 3);
  assert.equal(t.matches.length, 3 + 3 + 6);
});

function playAll(t, rng) {
  t.matches.filter((m) => m.stage === 'group').forEach((m) => {
    const aWins = rng() > 0.5;
    m.sets = aWins ? [[25, 18], [25, 21]] : [[19, 25], [25, 23], [10, 15]];
  });
}

test('classificação e mata-mata sem confrontos da mesma chave na 1ª rodada', () => {
  const t = makeTournament(12, { numGroups: 4, qualifyPerGroup: 2, extraQualifiers: 0 });
  VB.startGroups(t, seededRng(7));
  playAll(t, seededRng(3));
  const q = VB.qualification(t);
  assert.equal(q.seeds.length, 8);
  VB.startKnockoutFromGroups(t);
  assert.equal(t.bracket.rounds.length, 3);
  const giOf = {};
  q.seeds.forEach((s) => { giOf[s.id] = s.gi; });
  t.bracket.rounds[0].forEach((id) => {
    const m = t.matches.find((x) => x.id === id);
    assert.notEqual(giOf[m.a], giOf[m.b]);
  });
});

test('melhores segundos entram no mata-mata e byes avançam sozinhos', () => {
  const t = makeTournament(9, { numGroups: 3, qualifyPerGroup: 1, extraQualifiers: 2 });
  VB.startGroups(t, seededRng(11));
  playAll(t, seededRng(5));
  const q = VB.qualification(t);
  assert.equal(q.seeds.length, 5);
  assert.ok(q.extras.every((e) => e.pos === 2));
  VB.startKnockoutFromGroups(t);
  // 5 times -> chave de 8 com 3 byes
  const byes = t.bracket.rounds[0].map((id) => t.matches.find((m) => m.id === id)).filter((m) => m.bye);
  assert.equal(byes.length, 3);
  const r1 = t.bracket.rounds[1].map((id) => t.matches.find((m) => m.id === id));
  assert.ok(r1.some((m) => m.a && m.b)); // dois times com bye já se enfrentam
});

test('mata-mata completo com 3º lugar e pódio', () => {
  const t = makeTournament(4, { type: 'knockout', thirdPlace: true });
  VB.startKnockoutOnly(t, seededRng(1));
  const find = (id) => t.matches.find((m) => m.id === id);
  t.bracket.rounds[0].forEach((id) => { find(id).sets = [[25, 10], [25, 10]]; });
  VB.propagate(t);
  const final = find(t.bracket.rounds[1][0]);
  const third = find(t.bracket.thirdId);
  assert.ok(final.a && final.b && third.a && third.b);
  final.sets = [[10, 25], [10, 25]];
  third.sets = [[25, 10], [25, 10]];
  VB.propagate(t);
  const p = VB.podium(t);
  assert.equal(p.first, final.b);
  assert.equal(p.second, final.a);
  assert.deepEqual(p.third, [third.a]);
});

test('mudar resultado limpa o jogo seguinte se o classificado mudar', () => {
  const t = makeTournament(4, { type: 'knockout' });
  VB.startKnockoutOnly(t, seededRng(2));
  const find = (id) => t.matches.find((m) => m.id === id);
  const sf = find(t.bracket.rounds[0][0]);
  t.bracket.rounds[0].forEach((id) => { find(id).sets = [[25, 10], [25, 10]]; });
  VB.propagate(t);
  const final = find(t.bracket.rounds[1][0]);
  final.sets = [[25, 10], [25, 10]];
  sf.sets = [[10, 25], [10, 25]];
  VB.propagate(t);
  assert.equal(final.a, sf.b);
  assert.deepEqual(final.sets, []);
});

test('sets por fase: mata-mata melhor de 3 e finais melhor de 5', () => {
  const t = makeTournament(8, { type: 'knockout', thirdPlace: true });
  t.settings.setsToWin = 2;
  t.settings.stageSets = { ko: 0, semi: 0, final: 3 };
  VB.startKnockoutOnly(t, seededRng(4));
  const find = (id) => t.matches.find((m) => m.id === id);
  const qf = find(t.bracket.rounds[0][0]);
  const final = find(t.bracket.rounds[2][0]);
  assert.equal(VB.rulesFor(t, qf).setsToWin, 2);
  assert.equal(VB.rulesFor(t, find(t.bracket.rounds[1][0])).setsToWin, 2);
  assert.equal(VB.rulesFor(t, final).setsToWin, 3);
  assert.equal(VB.rulesFor(t, find(t.bracket.thirdId)).setsToWin, 3);
  // vence as quartas e semis em 2 sets; a final precisa de 3
  t.bracket.rounds[0].concat(t.bracket.rounds[1]).forEach((id) => { find(id).sets = [[25, 10], [25, 10]]; VB.propagate(t); });
  final.sets = [[25, 10], [25, 10]];
  assert.equal(VB.summary(t, final).finished, false);
  final.sets.push([25, 10]);
  assert.equal(VB.summary(t, final).finished, true);
  // tie-break da final é o 5º set
  assert.equal(VB.isTiebreakSet(4, VB.rulesFor(t, final)), true);
});

test('categoria sub-17 pelo ano de nascimento', () => {
  const t = VB.newTournament('Sub');
  t.date = '2027-03-10';
  t.category = { label: 'Sub-17', ageLimit: 17, refYear: 0 };
  assert.equal(VB.minBirthYear(t), 2011);
  assert.equal(VB.playerEligibility(t, '2011-01-01'), null);
  assert.match(VB.playerEligibility(t, '2010-12-31'), /acima da idade/);
  assert.match(VB.playerEligibility(t, ''), /sem data/);
  t.category.ageLimit = 0;
  assert.equal(VB.playerEligibility(t, ''), null);
});

test('critério personalizado com saldo de pontos', () => {
  const t = makeTournament(3, { numGroups: 1 });
  const [a, b, c] = t.teams.map((x) => x.id);
  // a e b: 1 vitória cada, mesmos pontos; a tem saldo de pontos maior
  t.matches = [
    VB.newMatch({ stage: 'group', group: 0, a, b: c, sets: [[25, 5], [25, 5]] }),
    VB.newMatch({ stage: 'group', group: 0, a: b, b: c, sets: [[25, 23], [25, 23]] }),
  ];
  t.settings.criteria = 'custom';
  t.settings.customOrder = ['pointDiff'];
  assert.equal(VB.rankTeams([a, b, c], t.matches, t)[0].id, a);
  assert.match(VB.criteriaLabel(t.settings), /saldo de pontos/);
});

test('migração de dados antigos (técnico vira comissão técnica)', () => {
  const old = { id: 'x', name: 'Velho', settings: { setsToWin: 2, criteria: 'fivb' }, format: {}, teams: [{ id: 't', name: 'A', coach: 'Ana', players: [{ name: 'J', number: 1, position: 'Outra' }] }], groups: [], matches: [] };
  VB.migrate(old);
  assert.deepEqual(old.teams[0].staff, [{ name: 'Ana', role: 'Técnico' }]);
  assert.equal(old.teams[0].players[0].position, '');
  assert.deepEqual(old.settings.stageSets, { ko: 0, semi: 0, final: 0 });
});

test('convite de time ida e volta', () => {
  const t = makeTournament(2);
  t.teams[0].players = [{ name: 'Zé', number: 9, position: 'Central', birthDate: '2010-05-04' }];
  const code = VB.encodeInvite(VB.makeInvite(t, t.teams[0]));
  assert.ok(!/[+/=]/.test(code));
  const back = VB.decodeInvite(code);
  assert.equal(back.teamId, t.teams[0].id);
  assert.equal(back.players[0].name, 'Zé');
  assert.throws(() => VB.decodeInvite('###'));
});

test('link da ficha abre no site e decodifica', () => {
  const t = makeTournament(2);
  const inv = VB.makeInvite(t, t.teams[0]);
  const url = VB.inviteUrl(inv);
  assert.ok(url.startsWith(VB.PUBLIC_URL + '#/inscricao/'));
  assert.equal(VB.decodeInvite(url.split('#/inscricao/')[1]).teamId, t.teams[0].id);
  assert.equal(VB.inviteUrl(inv, 'https://x.test/app/index.html#/t/1/times').split('#')[0], 'https://x.test/app/');
});

test('torneio inteiro por código (compactado) ida e volta', async () => {
  const t = makeTournament(16, { numGroups: 4 });
  t.teams.forEach((tm) => { for (let i = 1; i <= 12; i++) tm.players.push({ name: 'Jogador ' + i, number: i, birthDate: '2010-01-01', position: 'Central' }); });
  VB.startGroups(t, seededRng(9));
  const code = await VB.packTournament(t);
  assert.match(code, /^TORNEIO1:/);
  assert.ok(code.length < JSON.stringify(t).length / 2, 'deveria compactar');
  const back = await VB.unpackTournament('Segue o torneio:\n' + code);
  assert.equal(back.teams.length, 16);
  assert.equal(back.matches.length, t.matches.length);
  await assert.rejects(() => VB.unpackTournament(code.slice(0, 50)));
});

test('código de inscrição ida e volta com acentos', () => {
  const reg = { team: 'São José', coach: 'Ana', players: [{ name: 'João', number: 7, position: 'Líbero' }] };
  const code = VB.encodeRegistration(reg);
  assert.deepEqual(VB.decodeRegistration('texto antes ' + code), reg);
  assert.throws(() => VB.decodeRegistration('lixo'));
});

test('migrate conserta sets perdidos (null) por erro antigo em Ajustes', () => {
  const t = VB.newTournament('X');
  t.settings.setsToWin = null;
  t.settings.stageSets.semi = null;
  t.settings.stageSets.final = 3;
  VB.migrate(t);
  assert.equal(t.settings.setsToWin, 2);
  assert.equal(t.settings.stageSets.semi, 0);
  assert.equal(t.settings.stageSets.final, 3);
});

test('melhores de fora seguem os critérios escolhidos, por jogo', () => {
  const s = { criteria: 'saldo' };
  assert.deepEqual(VB.crossOrder(s).slice(0, 3), ['winPct', 'setDiffPerMatch', 'pointDiffPerMatch']);
  assert.ok(!VB.crossOrder({ criteria: 'custom', customOrder: ['h2h', 'pointDiff'] }).includes('h2h'));
  assert.equal(VB.crossOrder({ criteria: 'custom', customOrder: ['pointDiff', 'wins'] })[0], 'pointDiffPerMatch');

  // Chave A com 4 times (3 jogos cada) e chave B com 3 times (2 jogos cada).
  const t = makeTournament(7, { numGroups: 2, qualifyPerGroup: 0, extraQualifiers: 1, knockout: true });
  t.settings.criteria = 'custom';
  t.settings.customOrder = ['pointDiff'];
  VB.startGroups(t, seededRng(3));
  const gi4 = t.groups[0].teamIds.length === 4 ? 0 : 1;
  const starA = t.groups[gi4].teamIds[0]; // vence os 3 jogos por 4 pontos/set: saldo +24 (8 por jogo)
  const starB = t.groups[1 - gi4].teamIds[0]; // vence os 2 jogos por 5 pontos/set: saldo +20 (10 por jogo)
  t.matches.filter((m) => m.stage === 'group').forEach((m) => {
    const star = [starA, starB].find((x) => x === m.a || x === m.b);
    const margin = star === starA ? 4 : star === starB ? 5 : 1;
    const aWins = star ? m.a === star : true;
    m.sets = [0, 1].map(() => (aWins ? [25, 25 - margin] : [25 - margin, 25]));
  });
  const q = VB.qualification(t);
  const rA = q.pool.find((r) => r.id === starA);
  const rB = q.pool.find((r) => r.id === starB);
  assert.equal(rA.pointDiff, 24);
  assert.equal(rB.pointDiff, 20);
  assert.equal(q.extras[0].id, starB); // por jogo, o time da chave menor é melhor
});

test('limites de inscrição: máximo, líberos e mínimo', () => {
  const lim = { maxPlayers: 3, maxLiberos: 1, minPlayers: 2 };
  const p = (name, position = '') => ({ name, position });
  assert.deepEqual(VB.rosterCheck(lim, [p('A'), p('B', 'Líbero')]), []);
  assert.deepEqual(VB.rosterCheck(lim, [p('A'), p('B'), p('C'), p('D')]).map((x) => x.kind), ['max']);
  assert.deepEqual(VB.rosterCheck(lim, [p('A', 'Líbero'), p('B', 'Líbero')]).map((x) => x.kind), ['libero']);
  assert.deepEqual(VB.rosterCheck(lim, [p('A')]).map((x) => x.kind), ['min']);
  assert.match(VB.rosterCheck({ maxLiberos: 0 }, [p('A', 'Líbero')])[0].msg, /não permite líbero/);
  // sem limites: tudo passa; linhas sem nome não contam
  assert.deepEqual(VB.rosterCheck({}, Array.from({ length: 40 }, (_, i) => p('J' + i))), []);
  assert.deepEqual(VB.rosterCheck({ maxPlayers: 1 }, [p('A'), { name: '' }]), []);
  assert.equal(VB.limitsText({ maxPlayers: 14, maxLiberos: 2, minPlayers: 6 }), 'de 6 a 14 jogadores, no máximo 2 líberos');
  assert.equal(VB.limitsText({}), '');
});

test('normalização dos limites e prazo', () => {
  const n = VB.normalizeLimits({ maxPlayers: '12', maxLiberos: '0', minPlayers: '', deadline: '2027-03-10' });
  assert.deepEqual(n, { maxPlayers: 12, maxLiberos: 0, minPlayers: null, deadline: '2027-03-10' });
  assert.deepEqual(VB.normalizeLimits({ maxPlayers: -1, maxLiberos: 'x', deadline: '10/03' }), { maxPlayers: null, maxLiberos: null, minPlayers: null, deadline: '' });
  assert.equal(VB.deadlinePassed(n, '2027-03-10'), false);
  assert.equal(VB.deadlinePassed(n, '2027-03-11'), true);
  assert.equal(VB.deadlinePassed({}, '2099-01-01'), false);
});

test('torneio novo vem com limites FIVB; antigo fica sem limite', () => {
  assert.deepEqual(VB.newTournament('x').roster, { maxPlayers: 14, maxLiberos: 2, minPlayers: 6, deadline: '' });
  const old = VB.newTournament('y');
  delete old.roster;
  delete old.category.gender;
  VB.migrate(old);
  assert.deepEqual(old.roster, { maxPlayers: null, maxLiberos: null, minPlayers: null, deadline: '' });
  assert.equal(old.category.gender, '');
});

test('naipe aparece na categoria sem repetir', () => {
  const t = VB.newTournament('x');
  t.category = { label: 'Sub-17', ageLimit: 17, refYear: 2027, gender: 'F' };
  assert.equal(VB.categoryText(t), 'Sub-17 Feminino · nascidos em 2011 ou depois');
  t.category.label = 'Sub-17 Feminino';
  assert.equal(VB.categoryText(t), 'Sub-17 Feminino · nascidos em 2011 ou depois');
  t.category = { label: '', ageLimit: 0, gender: 'X' };
  assert.equal(VB.categoryText(t), 'Misto');
});

test('convite leva os limites do torneio', () => {
  const t = makeTournament(2);
  t.roster = { maxPlayers: 12, maxLiberos: 1, minPlayers: 6, deadline: '2027-01-31' };
  const back = VB.decodeInvite(VB.encodeInvite(VB.makeInvite(t, t.teams[0])));
  assert.deepEqual(back.lim, t.roster);
});

test('roteiro do torneio acompanha o andamento', () => {
  const t = makeTournament(4);
  t.roster.minPlayers = 1;
  let s = Object.fromEntries(VB.nextSteps(t).map((x) => [x.key, x.done]));
  assert.deepEqual(s, { config: true, teams: true, forms: false, draw: false, games: false });
  t.teams.forEach((tm) => tm.players.push({ name: 'Ana', number: 1 }));
  assert.equal(VB.nextSteps(t).find((x) => x.key === 'forms').done, true);
  VB.startGroups(t);
  s = Object.fromEntries(VB.nextSteps(t).map((x) => [x.key, x.done]));
  assert.equal(s.draw, true);
  assert.equal(s.games, false);
  assert.match(VB.nextSteps(t).find((x) => x.key === 'games').detail, /^0\/\d+ lançados$/);
});

test('inscrição online: chave do time e link', () => {
  const t = makeTournament(2);
  const tm = t.teams[0];
  assert.equal(VB.ensureTeamKey(tm), true);
  assert.match(tm.online.key, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(VB.ensureTeamKey(tm), false);
  assert.notEqual(VB.newKey(), VB.newKey());
  // sem inscrição online aberta, o link não leva a chave
  assert.equal(VB.makeInvite(t, tm).k, undefined);
  t.online = { enabled: true, open: true };
  assert.equal(VB.decodeInvite(VB.encodeInvite(VB.makeInvite(t, tm))).k, tm.online.key);
  t.online.open = false;
  assert.equal(VB.makeInvite(t, tm).k, undefined);
});

test('diferenças entre o elenco atual e a ficha recebida', () => {
  const d = VB.rosterDiff(
    [{ name: 'Ana', number: 1, position: 'Central' }, { name: 'Bia', number: 2 }],
    [{ name: 'ana', number: 7, position: 'Central' }, { name: 'Cris', number: 3 }],
  );
  assert.deepEqual(d.added, ['Cris']);
  assert.deepEqual(d.removed, ['Bia']);
  assert.deepEqual(d.changed, ['ana: camisa 1 → 7']);
});
