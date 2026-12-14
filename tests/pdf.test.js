const test = require('node:test');
const assert = require('node:assert/strict');
const PDF = require('../app/js/pdf.js');

const text = (bytes) => Buffer.from(bytes).toString('latin1');

test('ficha em PDF: arquivo válido, com xref e acentos em WinAnsi', () => {
  const bytes = PDF.registrationPdf({
    tournament: 'Copa de Vôlei', date: '2026-12-20', place: 'Ginásio', category: 'Sub-17',
    team: 'Águias', staff: [{ role: 'Técnico', name: 'João' }],
    players: [{ number: 7, name: 'Ana Conceição', birthDate: '2011-02-03', position: 'Líbero' }],
  });
  const s = text(bytes);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  const xref = Number(s.match(/startxref\n(\d+)/)[1]);
  assert.equal(s.slice(xref, xref + 4), 'xref');
  // cada deslocamento do xref aponta para "N 0 obj"
  const entries = s.slice(xref).split('\n').slice(3).filter((l) => / n $/.test(l));
  entries.forEach((l, i) => assert.equal(s.slice(Number(l.slice(0, 10))).split('\n')[0], `${i + 1} 0 obj`));
  // "Á" = C1 em WinAnsi
  assert.match(s, /<c1677569/i);
});

test('ficha em PDF: muitos jogadores quebram em mais de uma página', () => {
  const players = Array.from({ length: 60 }, (_, i) => ({ number: i, name: 'Jogador ' + i }));
  const s = text(PDF.registrationPdf({ team: 'X', players, staff: [] }));
  assert.ok(Number(s.match(/\/Count (\d+)/)[1]) >= 2);
});

test('fit corta textos longos com reticências', () => {
  const out = PDF.fit('Nome muito comprido de um jogador qualquer', 60, 10);
  assert.ok(out.endsWith('…'));
  assert.ok(PDF.textWidth(out, 10) <= 60);
});
