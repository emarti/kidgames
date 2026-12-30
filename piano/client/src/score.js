// Staff lines are 12 units apart. Keep the same coordinate system for
// engraving, taps, and the playhead, including on two-system phone layouts.
const path = d => '<path d="' + d + '"/>';
const line = (x, y, X, Y, w = 1.3) =>
  '<path fill="none" stroke="currentColor" stroke-width="' + w + '" d="M' + x + ' ' + y + 'L' + X + ' ' + Y + '"/>';
const dot = (x, y, r = 2) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
const at = (x, y, shape) => '<g transform="translate(' + x + ' ' + y + ')">' + shape + '</g>';

const treble = path('M26 89C-2 89 4 64 21 49Q44 29 29 13Q14 23 24 60L34 103C37 121 12 120 16 107C18 100 29 104 25 111Q24 114 21 114C26 118 35 113 32 103L22 59Q15 30 30 21Q35 31 16 48C-7 70 7 93 26 91C55 88 42 54 24 61C11 65 13 80 23 82C10 69 39 59 38 78Q37 89 26 89Z');
const bass = path('M6 81C37 66 30 33 14 43Q8 46 9 53C17 44 24 58 14 60C4 62 3 44 15 40C38 34 47 66 6 81Z') + dot(40, 46, 2.6) + dot(40, 58, 2.6);

function rest(beats) {
  if (beats === 4) return path('M-8 52h16v6h-16Z');
  if (beats >= 2) return path('M-8 64h16v-6h-16Z') + (beats === 3 ? dot(14, 58) : '');
  if (beats === .5) return dot(-3, 59, 4) + path('M-5 62Q3 65 7 55L0 77H-3L4 62Z');
  return path('M-4 45L6 57Q-2 63 6 71Q-7 67 0 81Q-14 70 2 68L-6 61Q3 57 -4 45Z');
}

function height(p, isBass) {
  const step = Number(p.at(-1)) * 7 + 'CDEFGAB'.indexOf(p[0]);
  return 88 - 6 * (step - (isBass ? 18 : 30));
}

function note(p, beats, isBass, staccato, beamed, stem, shift) {
  const y = height(p, isBass);
  let result = '';
  for (let i = 100; i <= y; i += 12) result += line(-13, i, 13, i);
  for (let i = 28; i >= y; i -= 12) result += line(-13, i, 13, i);
  const down = stem.down;
  const head = '<ellipse rx="' + (beats === 4 ? 9 : 7.5) + '" ry="5.6" transform="rotate(' + (beats === 4 ? 0 : -22) + ')"/>';
  result += at(shift, y, head + (beats >= 2 ? '<ellipse rx="5.4" ry="2.8" fill="#fffdf5" transform="rotate(' + (beats === 4 ? 55 : -28) + ')"/>' : ''));
  if (beats < 4 && y === stem.start) {
    const x = down ? -6.6 : 6.6;
    const tip = beamed ? 28 : stem.end + (down ? 37 : -37);
    result += line(x, y, x, tip, 1.8);
    if (beats === .5 && !beamed) result += at(x, tip, path(down
      ? 'M0 1Q19 -12 9 -27Q14 -16 0 -8Z' : 'M0 -1Q19 12 9 27Q14 16 0 8Z'));
  }
  if (p.includes('b')) result += at(-17, y, path('M-3 -19H-1V-2C9 -10 10 3 -3 8ZM-1 0V5Q7 -4 -1 0Z'));
  if (p.includes('#')) result += at(-17, y, path('M-3 -11h1v24h-1ZM2 -13h1v24h-1ZM-6 -5l12 -4v4l-12 4ZM-6 4l12 -4v4l-12 4Z'));
  if (beats === 3 || beats === 1.5) result += dot(13, (y - 40) % 12 ? y : y - 6);
  if (staccato) {
    const offset = (y - 40) % 12 ? 12 : 18;
    result += dot(0, y + (down ? -offset : offset), 2.6);
  }
  return result;
}

function stack(pitch, beats, isBass, short, beam) {
  if (!pitch) return rest(beats);
  const pitches = [pitch].flat();
  const ys = pitches.map(p => height(p, isBass));
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const down = !beam && (top + bottom) / 2 <= 64;
  const stem = { down, start: down ? top : bottom, end: down ? bottom : top };
  // Seconds share a stem with noteheads on opposite sides.
  return pitches.map((p, i) => {
    const shift = bottom - top === 6 && ys[i] === stem.end ? (down ? -13 : 13) : 0;
    return note(p, beats, isBass, short, beam, stem, shift);
  }).join('');
}

function marking(mark, x, y) {
  if (mark === 'staccato') return '';
  if (mark === 'accent') return at(x, 18, path('M-11 -5L12 0L-11 5V2L3 0L-11 -2Z'));
  if (mark === 'fermata') return at(x, 21, path('M-15 0C-14 -21 14 -21 15 0C11 -16 -11 -16 -15 0Z') + dot(0,-3,3));
  return '<text text-anchor="middle" x="' + x + '" y="' + y +
    '" font-family="Georgia,serif" font-size="24" font-style="italic" font-weight="bold">' + mark + '</text>';
}

function staff(width, isBass) {
  let svg = line(1, 40, 1, 88) + (isBass ? bass : treble);
  for (let y = 40; y <= 88; y += 12) svg += line(1, y, width - 1, y, 1.1);
  return svg;
}

// Miniature diagrams are part of a single answer button, never playable keys.
export function diagram(parent, piece) {
  if (piece.signOnly) {
    parent.textContent = piece.mark;
    parent.classList.add('dynamic');
    return;
  }
  let svg = '';
  if (piece.arrow) {
    const angle = piece.arrow === 'up' ? -35 : 35;
    svg = '<g transform="rotate(' + angle + ' 100 60)">' +
      path('M33 53H128V33L170 60L128 87V67H33Z') + '</g>';
  } else {
    const key = (pitch,x,y,w,h,color) => '<rect x="' + x + '" y="' + y +
      '" width="' + w + '" height="' + h + '" rx="3" stroke="currentColor" stroke-width="2" fill="' +
      (piece.keys.includes(pitch) ? '#ffbc32' : color) + '"/>';
    for (const [i,n] of [...'CDEFGABC'].entries()) {
      svg += key(n + (i === 7 ? '5' : '4'), 4+i*24, 9, 24, 102, 'white');
    }
    for (const i of [0,1,3,4,5]) svg += key('CDEFGAB'[i] + '#4', 21+i*24, 9, 14, 62, 'currentColor');
  }
  parent.innerHTML = '<svg viewBox="0 0 200 120" fill="currentColor" aria-hidden="true">' + svg + '</svg>';
}

export function score(parent, piece, state, chooseSlot) {
  const { bars, clef, holes = [], meter, style } = piece;
  const perLine = bars.length === 4 && window.innerWidth < 680 ? 2 : bars.length;
  const isBass = clef === 'bass';
  const compact = bars.length <= 3 && !holes.length && piece.kind !== 'meter';
  const unit = Math.max(bars.length > 1 ? (compact ? 100 : 188) : 96,
    ...bars.map(bar => bar.length * 42), bars.length === 1 && bars[0].length > 1 ? 154 : 0);
  const tall = piece.lower ? 246 : 132;
  let index = 0;
  for (let row = 0; row < bars.length; row += perLine) {
    const start = meter && !row ? 86 : 54;
    // Keep a pickup and the matching short final bar proportional.
    const widths = bars.slice(row,row+perLine).map(bar =>
      piece.highlight != null ? 42 + bar.length * 27 : unit);
    const width = widths.reduce((total,w) => total + w, start);
    const system = document.createElement('div');
    system.className = 'system';
    system.style.aspectRatio = width + '/' + tall;
    let svg = staff(width, isBass);
    if (piece.lower) {
      svg += line(1, 88, 1, 154) + at(0, 114, staff(width, true) + line(width-2,40,width-2,88,4));
    }
    if (meter && !row) svg += '<text x="54" y="63" font-family="Georgia,serif" font-size="31" font-weight="bold">' + meter[0] + '<tspan x="54" y="87">4</tspan></text>';
    for (let j = 0; j < perLine; j++) {
      const bar = bars[row + j];
      const x = widths.slice(0,j).reduce((total,w) => total + w, start);
      const end = x + widths[j] - 2;
      svg += line(end, 40, end, 88, row + j === bars.length - 1 ? 4 : 1.6);
      if (row + j === bars.length - 1) svg += line(end - 7, 40, end - 7, 88);
      const spacing = (widths[j] - 10) / bar.length;
      const center = x + (widths[j] - 10) / 2;
      if (piece.numbered) svg += '<text x="' + center + '" y="18" text-anchor="middle" font-size="18" fill="#08766f">' + (row+j+1) + '</text>';
      if (piece.mark) svg += marking(piece.mark, center, ['p','f','mf','mp'].includes(piece.mark) ? 121 : 23);
      if (piece.hairpin?.index === row+j) {
        const [a,b] = piece.hairpin.grow ? [x+24,end-24] : [end-24,x+24];
        svg += line(a,110,b,101,2) + line(a,110,b,119,2);
      }
      for (const [i, event] of bar.entries()) {
        const slot = holes.indexOf(index);
        const pitch = slot < 0 ? event.pitch : state.fills[slot];
        const cx = x + spacing * (i + .5);
        const firstOfPair = event.beats === .5 && bar[i+1]?.beats === .5;
        const beam = firstOfPair || (event.beats === .5 && bar[i-1]?.beats === .5);
        let mark = piece.highlight === index ? '<rect x="-14" y="24" width="28" height="87" rx="9" fill="#ffca55" fill-opacity=".8"/>' : '';
        if (slot >= 0) {
          const active = state.slot === slot;
          mark = '<rect x="-18" y="15" width="36" height="101" rx="11" fill="' +
            (active ? '#ffe4a1' : '#d9f4ee') + '" fill-opacity=".76" stroke="' +
            (active ? '#e59319' : '#47ad99') + '" stroke-width="2" stroke-dasharray="5 3"/>';
          const button = document.createElement('button');
          button.className = 'slot';
          button.style.left = cx * 100 / width + '%';
          button.setAttribute('aria-label', 'Note ' + (slot + 1) + ', ' + (pitch || 'missing'));
          button.onclick = () => chooseSlot(slot);
          system.append(button);
          if (!pitch) mark += '<text y="76" text-anchor="middle" font-size="35" fill="#86450a">?</text>';
        }
        if (slot < 0 || pitch) {
          mark += stack(pitch, event.beats, isBass, (event.style ?? style) === 'Staccato' || piece.mark === 'staccato', beam);
          if (piece.lower) mark += at(0,114,stack(piece.lower, event.beats, true));
        }
        if (firstOfPair) mark += line(6, 30, 7 + spacing, 30, 5);
        svg += '<g data-index="' + index++ + '">' + at(cx, 0, mark) + '</g>';
      }
      if ((bar[0].style ?? style) === 'Legato' || piece.tie) {
        const span = spacing * (bar.length - 1);
        const y = Math.max(...bar.map(n => {
          const head = height(n.pitch, isBass);
          return head + (head <= 64 ? 40 : 10);
        }));
        const arc = 'Q' + span/2 + ' ';
        svg += at(x + spacing/2, y, path('M0 0' + arc + '19 ' + span + ' 0' + arc + '26 0 0'));
      }
    }
    system.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 ' + width + ' ' + tall + '" fill="currentColor">' + svg + '</svg>');
    parent.append(system);
  }
}
