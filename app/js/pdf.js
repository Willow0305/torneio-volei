/*
 * Gerador de PDF mínimo (sem bibliotecas, funciona sem internet) e a ficha de inscrição em PDF.
 * Usa as fontes padrão do PDF (Helvetica), com acentos do português (WinAnsiEncoding).
 */
(function (global) {
  'use strict';

  // Larguras (em 1/1000 do tamanho da fonte) dos caracteres 32..126, das métricas oficiais da Helvetica.
  const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

  // Caracteres do Windows-1252 fora do Latin-1.
  const CP1252 = {
    '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89,
    'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
    '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
  };

  function charCode(ch) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c <= 126) return c;
    if (c >= 0xa0 && c <= 0xff) return c;
    if (CP1252[ch]) return CP1252[ch];
    const base = ch.normalize('NFD')[0]; // letras com acentos que a fonte não tem
    const b = base.codePointAt(0);
    return b >= 32 && b <= 126 ? b : 63; // '?'
  }

  /** Texto que a fonte consegue mostrar: junta acentos soltos, tira emojis, marcas e caracteres de controle. */
  function pdfSafe(str) {
    return String(str == null ? '' : str).normalize('NFC').replace(/\s+/g, ' ')
      .replace(/[\p{Extended_Pictographic}\u200d\ufe0e\ufe0f\p{Mn}\p{Cc}\p{Cf}]/gu, '');
  }

  function charWidth(ch, bold) {
    const c = ch.codePointAt(0);
    const table = bold ? W_BOLD : W_REG;
    if (c >= 32 && c <= 126) return table[c - 32];
    if (ch === 'º' || ch === 'ª') return bold ? 365 : 370;
    if (ch === '°') return 400;
    if (ch === '•') return 350;
    if (ch === '—') return 1000;
    if (ch === '–') return 556;
    const base = ch.normalize('NFD')[0].codePointAt(0);
    if (base >= 32 && base <= 126) return table[base - 32];
    return 556;
  }

  function textWidth(str, size, bold) {
    let w = 0;
    for (const ch of pdfSafe(str)) w += charWidth(ch, bold);
    return (w * size) / 1000;
  }

  /** Corta o texto (com "…") para caber na largura. */
  function fit(str, maxW, size, bold) {
    str = pdfSafe(str);
    if (textWidth(str, size, bold) <= maxW) return str;
    let out = '';
    for (const ch of str) {
      if (textWidth(out + ch + '…', size, bold) > maxW) break;
      out += ch;
    }
    return out.trimEnd() + '…';
  }

  /** Quebra o texto em linhas que caibam na largura. */
  function wrap(str, maxW, size, bold) {
    const lines = [];
    let line = '';
    pdfSafe(str).split(/\s+/).filter(Boolean).forEach((word) => {
      const next = line ? line + ' ' + word : word;
      if (!line || textWidth(next, size, bold) <= maxW) line = next;
      else { lines.push(line); line = word; }
    });
    if (line) lines.push(line);
    return lines.map((l) => fit(l, maxW, size, bold));
  }

  function hexText(str) {
    let h = '';
    for (const ch of pdfSafe(str)) h += charCode(ch).toString(16).padStart(2, '0');
    return '<' + h + '>';
  }

  /** Texto para os metadados (título do arquivo): UTF-16BE com BOM. */
  function hexUtf16(str) {
    let h = 'FEFF';
    for (let i = 0; i < str.length; i++) h += str.charCodeAt(i).toString(16).padStart(4, '0');
    return '<' + h + '>';
  }

  const n = (v) => (Math.round(v * 100) / 100).toString();

  function rgb(hex) {
    const v = parseInt(hex.replace('#', ''), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => n(x / 255)).join(' ');
  }

  /**
   * Documento A4. Coordenadas em pontos, com y medido a partir do TOPO da página
   * (convertido internamente para o sistema do PDF).
   */
  class Doc {
    constructor(opts) {
      this.W = 595.28;
      this.H = 841.89;
      this.title = (opts && opts.title) || '';
      this.pages = [];
      this.images = [];
      this.addPage();
    }

    addPage() {
      this.ops = [];
      this.pages.push(this.ops);
      return this;
    }

    text(x, y, str, o) {
      o = o || {};
      const size = o.size || 10;
      const bold = !!o.bold;
      let s = String(str == null ? '' : str);
      if (o.maxWidth) s = fit(s, o.maxWidth, size, bold);
      let tx = x;
      if (o.align === 'center') tx = x - textWidth(s, size, bold) / 2;
      else if (o.align === 'right') tx = x - textWidth(s, size, bold);
      this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${n(size)} Tf ${rgb(o.color || '#1b2430')} rg ${n(tx)} ${n(this.H - y)} Td ${hexText(s)} Tj ET`);
      return this;
    }

    rect(x, y, w, h, o) {
      o = o || {};
      const parts = [];
      if (o.fill) parts.push(`${rgb(o.fill)} rg`);
      if (o.stroke) parts.push(`${rgb(o.stroke)} RG ${n(o.lineWidth || 0.6)} w`);
      parts.push(`${n(x)} ${n(this.H - y - h)} ${n(w)} ${n(h)} re`);
      parts.push(o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S');
      this.ops.push(parts.join(' '));
      return this;
    }

    /** Círculo (centro cx, cy medido do topo) desenhado com 4 curvas de Bézier. */
    circle(cx, cy, r, o) {
      o = o || {};
      const K = 0.5523 * r;
      const x = cx;
      const y = this.H - cy;
      const path = `${n(x + r)} ${n(y)} m ${n(x + r)} ${n(y + K)} ${n(x + K)} ${n(y + r)} ${n(x)} ${n(y + r)} c ${n(x - K)} ${n(y + r)} ${n(x - r)} ${n(y + K)} ${n(x - r)} ${n(y)} c ${n(x - r)} ${n(y - K)} ${n(x - K)} ${n(y - r)} ${n(x)} ${n(y - r)} c ${n(x + K)} ${n(y - r)} ${n(x + r)} ${n(y - K)} ${n(x + r)} ${n(y)} c`;
      this.ops.push(`${o.fill ? `${rgb(o.fill)} rg ` : ''}${o.stroke ? `${rgb(o.stroke)} RG ` : ''}${path} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'}`);
      return this;
    }

    line(x1, y1, x2, y2, o) {
      o = o || {};
      this.ops.push(`${rgb(o.color || '#1b2430')} RG ${n(o.width || 0.6)} w ${o.dash ? `[${o.dash}] 0 d ` : ''}${n(x1)} ${n(this.H - y1)} m ${n(x2)} ${n(this.H - y2)} l S${o.dash ? ' [] 0 d' : ''}`);
      return this;
    }

    /** Imagem JPEG (bytes como texto, 1 caractere = 1 byte) em x, y (topo) com largura e altura w, h. */
    image(jpeg, x, y, w, h) {
      if (!jpeg || !jpeg.data || !(jpeg.w > 0) || !(jpeg.h > 0)) return this;
      let i = this.images.indexOf(jpeg);
      if (i < 0) { this.images.push(jpeg); i = this.images.length - 1; }
      this.ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(this.H - y - h)} cm /Im${i + 1} Do Q`);
      return this;
    }

    /** Gera o arquivo PDF (Uint8Array). Todo o conteúdo é ASCII, então 1 caractere = 1 byte. */
    output() {
      const objs = [];
      const add = (body) => { objs.push(body); return objs.length; };
      const catalog = add(null);
      const pagesId = add(null);
      const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const imgIds = this.images.map((im) => add(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n${im.data}\nendstream`));
      const xobj = imgIds.length ? ` /XObject << ${imgIds.map((id, i) => `/Im${i + 1} ${id} 0 R`).join(' ')} >>` : '';
      const kids = this.pages.map((ops) => {
        const content = ops.join('\n');
        const cId = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
        return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(this.W)} ${n(this.H)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobj} >> /Contents ${cId} 0 R >>`);
      });
      objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
      objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
      const info = add(`<< /Title ${hexUtf16(this.title)} /Producer (G-Torneio) >>`);

      let out = '%PDF-1.4\n';
      const offsets = [];
      objs.forEach((body, i) => {
        offsets.push(out.length);
        out += `${i + 1} 0 obj\n${body}\nendobj\n`;
      });
      const xref = out.length;
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      offsets.forEach((o) => { out += String(o).padStart(10, '0') + ' 00000 n \n'; });
      out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
      const bytes = new Uint8Array(out.length);
      for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
      return bytes;
    }
  }

  // ---------- ficha de inscrição ----------
  const BLUE = '#0b4f8a';
  const LINE = '#c9d3df';
  const MUTED = '#5d6b7c';
  const HEAD_BG = '#e8eff7';
  const ZEBRA = '#f6f8fb';
  const RED = '#c0392b';

  function fmtDate(d) {
    if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
    const [y, m, dd] = d.slice(0, 10).split('-');
    return `${dd}/${m}/${y}`;
  }

  function fmtDateTime(ts) {
    const d = new Date(ts);
    const p = (x) => String(x).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /**
   * data: { tournament, date, place, category, team, staff:[{name,role}],
   *         players:[{number,name,birthDate,position,issue}], generatedAt, source }
   */
  function registrationPdf(data) {
    const doc = new Doc({ title: `Ficha de inscrição - ${data.team || ''}` });
    const M = 40; // margem
    const CW = doc.W - 2 * M;
    const BOTTOM = doc.H - 60;
    const generated = fmtDateTime(data.generatedAt || Date.now());
    // Campos pedidos na ficha (o nome sempre); sem a opção, vale tudo.
    const fo = data.fields && typeof data.fields === 'object' ? data.fields : {};
    const F = { number: fo.number !== false, birthDate: fo.birthDate !== false || !!data.minYear, position: fo.position !== false, staff: fo.staff !== false };
    const EV = data.event ? 'Evento' : 'Torneio';
    let y = 0;

    function header(first) {
      doc.rect(0, 0, doc.W, first ? 78 : 44, { fill: BLUE });
      if (first) {
        const L = data.logo && data.logo.data ? 58 : 0;
        if (L) {
          // escudo dentro de um círculo branco
          const cx = doc.W - M - L / 2;
          const cy = 39;
          doc.circle(cx, cy, L / 2 + 4, { fill: '#ffffff' });
          const D = L * 0.78; // cabe inteiro dentro do círculo
          const k = Math.min(D / data.logo.w, D / data.logo.h);
          const w = data.logo.w * k;
          const h = data.logo.h * k;
          doc.image(data.logo, cx - w / 2, cy - h / 2, w, h);
        }
        doc.text(M, 34, 'FICHA DE INSCRIÇÃO', { size: 20, bold: true, color: '#ffffff' });
        doc.text(M, 56, data.tournament || (data.event ? 'Vôlei' : 'Torneio de vôlei'), { size: 12, color: '#ffffff', maxWidth: CW - (L ? L + 16 : 0) });
        y = 100;
      } else {
        doc.text(M, 28, `Ficha de inscrição · ${data.team || ''} (continuação)`, { size: 11, bold: true, color: '#ffffff', maxWidth: CW });
        y = 66;
      }
    }

    function newPage() {
      doc.addPage();
      header(false);
    }

    function ensure(h) {
      if (y + h > BOTTOM) newPage();
    }

    function sectionTitle(t) {
      ensure(40);
      doc.text(M, y + 12, t, { size: 12, bold: true, color: BLUE });
      doc.line(M, y + 17, M + CW, y + 17, { color: BLUE, width: 1 });
      y += 26;
    }

    /** Tabela simples com cabeçalho repetido a cada página. */
    function table(cols, rows, emptyMsg) {
      const RH = 18;
      const head = () => {
        doc.rect(M, y, CW, RH, { fill: HEAD_BG });
        let x = M;
        cols.forEach((c) => {
          const tx = c.align === 'center' ? x + c.w / 2 : x + 5;
          doc.text(tx, y + 12.5, c.title, { size: 8.5, bold: true, color: MUTED, align: c.align, maxWidth: c.w - 8 });
          x += c.w;
        });
        y += RH;
      };
      ensure(RH * 2);
      head();
      if (!rows.length) {
        doc.text(M + 5, y + 12.5, emptyMsg, { size: 9.5, color: MUTED });
        doc.line(M, y + RH, M + CW, y + RH, { color: LINE });
        y += RH;
        return;
      }
      rows.forEach((r, i) => {
        if (y + RH > BOTTOM) { newPage(); head(); }
        if (i % 2) doc.rect(M, y, CW, RH, { fill: ZEBRA });
        let x = M;
        cols.forEach((c, j) => {
          const cell = r[j] || {};
          const tx = c.align === 'center' ? x + c.w / 2 : x + 5;
          doc.text(tx, y + 12.5, cell.text, { size: 9.5, bold: cell.bold, color: cell.color, align: c.align, maxWidth: c.w - 8 });
          x += c.w;
        });
        doc.line(M, y + RH, M + CW, y + RH, { color: LINE, width: 0.4 });
        y += RH;
      });
    }

    header(true);

    // Dados do torneio e do time
    const info = [
      ['Time', data.team || ''],
      [EV, data.tournament || ''],
      ['Data', fmtDate(data.date)],
      ['Local', data.place || ''],
      ['Categoria', data.category || ''],
    ].filter(([k, v]) => v || k === 'Time' || k === EV);
    const boxH = info.length * 18 + 12;
    doc.rect(M, y, CW, boxH, { stroke: LINE, lineWidth: 0.8 });
    info.forEach(([k, v], i) => {
      const ly = y + 20 + i * 18;
      doc.text(M + 12, ly, k, { size: 9, bold: true, color: MUTED });
      doc.text(M + 85, ly, v || '—', { size: k === 'Time' ? 12 : 10.5, bold: k === 'Time', maxWidth: CW - 97 });
    });
    y += boxH + 20;

    // Comissão técnica (se a ficha pede)
    if (F.staff) {
      sectionTitle('Comissão técnica');
      table(
        [{ title: 'FUNÇÃO', w: 170 }, { title: 'NOME', w: CW - 170 }],
        (data.staff || []).map((s) => [{ text: s.role || '' }, { text: s.name || '' }]),
        'Nenhum membro informado.',
      );
      y += 18;
    }

    // Jogadores
    const players = data.players || [];
    sectionTitle(`Jogadores (${players.length})`);
    const hasIssues = players.some((p) => p.issue);
    // Só as colunas que a ficha pede; o nome fica com o espaço que sobra.
    const spec = [
      { key: 'i', title: '#', w: 26, align: 'center', on: true },
      { key: 'number', title: 'Nº', w: 36, align: 'center', on: F.number },
      { key: 'name', title: 'NOME', w: 0, on: true },
      { key: 'birthDate', title: 'NASCIMENTO', w: 82, align: 'center', on: F.birthDate },
      { key: 'position', title: 'POSIÇÃO', w: 85, on: F.position },
      { key: 'issue', title: 'OBSERVAÇÃO', w: 130, on: hasIssues },
    ].filter((c) => c.on);
    const nameCol = spec.find((c) => c.key === 'name');
    nameCol.w = CW - spec.reduce((a, c) => a + c.w, 0);
    table(spec, players.map((p, i) => spec.map((c) => {
      switch (c.key) {
        case 'i': return { text: String(i + 1), color: MUTED };
        case 'number': return { text: p.number == null || p.number === '' ? '—' : String(p.number), bold: true };
        case 'name': return { text: p.name || '' };
        case 'birthDate': return { text: fmtDate(p.birthDate) || '—', color: p.issue ? RED : undefined };
        case 'position': return { text: p.position || '—' };
        default: return { text: p.issue || '', color: RED };
      }
    })), 'Nenhum jogador informado.');
    if (hasIssues) {
      y += 6;
      ensure(14);
      doc.text(M, y + 10, 'Atenção: há atletas fora da faixa de idade da categoria (veja a observação).', { size: 8.5, color: RED });
      y += 14;
    }

    // Declaração e assinaturas
    y += 20;
    const decl = wrap(`Declaramos que as informações acima são verdadeiras e que os atletas inscritos estão de acordo com o regulamento do ${data.event ? 'evento' : 'torneio'}.`, CW, 9.5);
    // Autorização dos pais (atletas menores de idade), declarada por quem preencheu a ficha.
    const when = data.consentAt ? new Date(data.consentAt) : null;
    if (when && !Number.isNaN(when.getTime()) && players.length) {
      const at = `${when.toLocaleDateString('pt-BR')} às ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
      decl.push(...wrap(`Quem preencheu a ficha declarou, em ${at}, que tem autorização dos pais ou responsáveis para enviar os dados dos atletas menores de idade.`, CW, 9.5));
    }
    ensure(decl.length * 13 + 110);
    decl.forEach((l) => { doc.text(M, y + 10, l, { size: 9.5, color: MUTED }); y += 13; });
    y += 22;
    doc.text(M, y, 'Local e data: ______________________________________________', { size: 10 });
    y += 54;
    const half = (CW - 40) / 2;
    doc.line(M, y, M + half, y);
    doc.line(M + half + 40, y, M + CW, y);
    doc.text(M + half / 2, y + 13, 'Responsável pelo time', { size: 9, color: MUTED, align: 'center' });
    doc.text(M + half + 40 + half / 2, y + 13, data.event ? 'Organização do evento' : 'Organização do torneio', { size: 9, color: MUTED, align: 'center' });

    // Rodapé em todas as páginas
    const total = doc.pages.length;
    doc.pages.forEach((ops, i) => {
      doc.ops = ops;
      const fy = doc.H - 28;
      doc.line(M, fy - 12, M + CW, fy - 12, { color: LINE, width: 0.5 });
      doc.text(M, fy, `Gerada em ${generated}${data.source ? ` · ${data.source}` : ''} · G-Torneio`, { size: 7.5, color: MUTED, maxWidth: CW - 70 });
      doc.text(M + CW, fy, `Página ${i + 1} de ${total}`, { size: 7.5, color: MUTED, align: 'right' });
    });

    return doc.output();
  }

  /**
   * Lista da arbitragem: todos os times, com a comissão técnica e o número e o nome dos jogadores.
   * data: { tournament, date, place, category, teams:[{ name, staff:[{name,role}], players:[{number,name}] }],
   *         updatedAt (texto ISO, opcional), generatedAt }
   */
  function refereePdf(data) {
    const doc = new Doc({ title: `Times e jogadores - ${data.tournament || ''}` });
    const M = 40;
    const CW = doc.W - 2 * M;
    const BOTTOM = doc.H - 60;
    const RH = 17;
    const generated = fmtDateTime(data.generatedAt || Date.now());
    const teams = data.teams || [];
    let y = 0;

    function header(first) {
      doc.rect(0, 0, doc.W, first ? 78 : 44, { fill: BLUE });
      if (first) {
        doc.text(M, 34, 'TIMES E JOGADORES', { size: 20, bold: true, color: '#ffffff' });
        doc.text(M, 56, data.tournament || 'Torneio de vôlei', { size: 12, color: '#ffffff', maxWidth: CW });
        y = 98;
      } else {
        doc.text(M, 28, `Times e jogadores · ${data.tournament || ''} (continuação)`, { size: 11, bold: true, color: '#ffffff', maxWidth: CW });
        y = 62;
      }
    }

    header(true);
    const meta = [fmtDate(data.date), data.place, data.category].filter(Boolean).join(' · ');
    if (meta) { doc.text(M, y, meta, { size: 10, color: MUTED, maxWidth: CW }); y += 16; }
    doc.text(M, y, `${teams.length} ${teams.length === 1 ? 'time' : 'times'}. Lista só para consulta da arbitragem.`, { size: 9, color: MUTED, maxWidth: CW });
    y += 22;

    /** Cabeçalho da tabela de jogadores. */
    function head() {
      doc.rect(M, y, CW, RH, { fill: HEAD_BG });
      doc.text(M + 25, y + 12, 'Nº', { size: 8.5, bold: true, color: MUTED, align: 'center' });
      doc.text(M + 58, y + 12, 'NOME', { size: 8.5, bold: true, color: MUTED });
      y += RH;
    }

    /** Título do time (repetido, com "continuação", se a lista passar de página). */
    function teamTitle(tm, cont) {
      doc.rect(M, y, CW, 24, { fill: BLUE });
      const count = `${tm.players.length} ${tm.players.length === 1 ? 'jogador' : 'jogadores'}`;
      doc.text(M + 10, y + 16, tm.name + (cont ? ' (continuação)' : ''), { size: 12, bold: true, color: '#ffffff', maxWidth: CW - 120 });
      doc.text(M + CW - 10, y + 16, count, { size: 9, color: '#ffffff', align: 'right' });
      y += 24;
    }

    teams.forEach((tm) => {
      const staffLines = tm.staff.length ? wrap(tm.staff.map((s) => `${s.role}: ${s.name}`).join('   ·   '), CW - 20, 9) : [];
      // O título não fica sozinho no fim da página: vai junto com a comissão e pelo menos 3 jogadores.
      const need = 24 + staffLines.length * 13 + 8 + RH * (1 + Math.min(3, Math.max(1, tm.players.length)));
      if (y + need > BOTTOM) { doc.addPage(); header(false); }
      teamTitle(tm, false);
      if (staffLines.length) {
        y += 4;
        staffLines.forEach((l) => { doc.text(M + 10, y + 10, l, { size: 9, color: MUTED }); y += 13; });
      }
      y += 4;
      head();
      if (!tm.players.length) {
        doc.text(M + 58, y + 12, 'Sem jogadores cadastrados.', { size: 9.5, color: MUTED });
        doc.line(M, y + RH, M + CW, y + RH, { color: LINE, width: 0.4 });
        y += RH;
      }
      tm.players.forEach((p, i) => {
        if (y + RH > BOTTOM) { doc.addPage(); header(false); teamTitle(tm, true); head(); }
        if (i % 2) doc.rect(M, y, CW, RH, { fill: ZEBRA });
        doc.text(M + 25, y + 12, p.number == null ? '—' : String(p.number), { size: 10, bold: true, align: 'center' });
        doc.text(M + 58, y + 12, p.name || '', { size: 10, maxWidth: CW - 66 });
        doc.line(M, y + RH, M + CW, y + RH, { color: LINE, width: 0.4 });
        y += RH;
      });
      y += 20;
    });
    if (!teams.length) doc.text(M, y + 10, 'Nenhum time cadastrado ainda.', { size: 10, color: MUTED });

    const total = doc.pages.length;
    const upd = data.updatedAt ? fmtDateTime(data.updatedAt) : '';
    doc.pages.forEach((ops, i) => {
      doc.ops = ops;
      const fy = doc.H - 28;
      doc.line(M, fy - 12, M + CW, fy - 12, { color: LINE, width: 0.5 });
      doc.text(M, fy, `Gerada em ${generated}${upd ? ` · dados atualizados pela organização em ${upd}` : ''} · G-Torneio`, { size: 7.5, color: MUTED, maxWidth: CW - 70 });
      doc.text(M + CW, fy, `Página ${i + 1} de ${total}`, { size: 7.5, color: MUTED, align: 'right' });
    });
    return doc.output();
  }

  const api = { Doc, textWidth, fit, wrap, registrationPdf, refereePdf };
  global.VBPDF = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
