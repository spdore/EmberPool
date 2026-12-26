const metal = ['#ffedbc', '#935120', '#ffda88', '#fff2c6', '#aa6929', '#693410', '#f6cd7a']
function gradient(id, colors) {
  return (
    '<linearGradient id="' +
    id +
    '" x2="0" y2="1">' +
    colors
      .map((c, i) => '<stop offset="' + i / (colors.length - 1) + '" stop-color="' + c + '"/>')
      .join('') +
    '</linearGradient>'
  )
}
const defs =
  gradient('gold', metal) +
  gradient('felt', ['#216153', '#0c3932', '#041d19']) +
  gradient('lit', ['#b87a37', '#fff0c1', '#f4c87e', '#bd7731']) +
  gradient('digit', ['#494237', '#171310', '#070706', '#29221d', '#100e0b']) +
  '<radialGradient id="ball" cx=".33" cy=".22" r=".76"><stop stop-color="#505354"/><stop offset=".6" stop-color="#171719"/><stop offset="1" stop-color="#020202"/></radialGradient>'
function svg(w, h, body) {
  const xml =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" preserveAspectRatio="none"><defs>' +
    defs +
    '</defs>' +
    body +
    '</svg>'
  return 'url("data:image/svg+xml;base64,' + Buffer.from(xml).toString('base64') + '")'
}
function plate(lit) {
  const edge = lit ? '#7c4217' : '#f4c981'
  const side =
    '<path d="M84 8H31L11 32l20 24h53M29 22 19 32l10 10M29 29l-6 3 6 3" fill="none" stroke="' +
    edge +
    '" stroke-width="1.1"/>'
  return svg(
    320,
    64,
    '<path d="M27 3H293L318 32 293 61H27L2 32Z" fill="url(#' +
      (lit ? 'lit' : 'felt') +
      ')" stroke="url(#gold)" stroke-width="3"/>' +
      side +
      '<g transform="translate(320) scale(-1 1)">' +
      side +
      '</g>',
  )
}
function disc(cx, cy, r, fill = 'felt') {
  return (
    '<circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="' +
    r +
    '" fill="url(#' +
    fill +
    ')" stroke="#160e04" stroke-width="7"/><circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="' +
    r +
    '" fill="none" stroke="url(#gold)" stroke-width="5"/><circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="' +
    (r - 3.5) +
    '" fill="none" stroke="#f7d88b" stroke-width=".8"/>'
  )
}
const digits = [0, 1]
  .map(
    (i) =>
      '<g transform="translate(' +
      (120 + i * 154) +
      ' 10)"><rect width="99" height="53" stroke="#c99853" stroke-width="2" fill="#070605"/>' +
      [0, 1, 2]
        .map(
          (j) => '<rect x="' + (4 + 31 * j) + '" y="3" width="29" height="46" fill="url(#digit)"/>',
        )
        .join('') +
      '</g>',
  )
  .join('')
const wing = '<path d="M1 10H34V49H22L15 38H32V35H15L8 24H32V21H8Z" fill="url(#lit)"/>'
const score = svg(
  492,
  98,
  wing +
    '<g transform="translate(492) scale(-1 1)">' +
    wing +
    '</g><path d="M32 3H460V53L441 71H51L32 53Z" stroke="url(#gold)" stroke-width="5" fill="url(#felt)"/><path d="M35 6H457V51L438 68H54L35 51Z" fill="none" stroke="#bc8b42"/>' +
    digits +
    '<path d="M218 59L246 86 274 59" stroke="#d6a556" fill="none"/><path d="M246 75l6 10-6 10-6-10Z" fill="#ffdf93" stroke="#be8942"/>' +
    disc(246, 39, 32) +
    [41, 451]
      .flatMap((x) =>
        [14, 52].map((y) => '<circle cx="' + x + '" cy="' + y + '" r="2.6" fill="url(#gold)"/>'),
      )
      .join(''),
)
function ticks(x, y, r, n, step) {
  return Array.from(
    { length: n },
    (_, i) =>
      `<path transform="rotate(${step * i} ${x} ${y})" d="M${x - r} ${y}h${i % 5 ? 4 : 9}" stroke="#ffe09c" opacity="${i % 5 ? 0.55 : 1}" stroke-width="1.25"/>`,
  ).join('')
}
const ivory =
  '<defs><radialGradient id="ivory" cx=".35" cy=".22" r=".83"><stop stop-color="white"/><stop offset=".5" stop-color="#f3e6c9"/><stop offset="1" stop-color="#625448"/></radialGradient></defs>'
const art = {
  spinrim: svg(
    128,
    128,
    disc(64, 64, 59) +
      ticks(64, 64, 54, 60, 6) +
      ivory +
      '<circle cx="64" cy="64" r="43" fill="url(#ivory)"/>',
  ),
  angle: svg(
    156,
    90,
    ivory +
      '<path d="M40 81A79 79 0 0 1 100 4" stroke="#a88751" fill="none"/>' +
      ticks(119, 81, 77, 26, 3) +
      '<circle cx="119" cy="73" r="8" fill="url(#ivory)"/>',
  ),
  reds: svg(
    64,
    64,
    '<defs><radialGradient id="red" cx=".35" cy=".23" r=".73"><stop stop-color="#ffb899"/><stop offset=".28" stop-color="#ed2e21"/><stop offset="1" stop-color="#670707"/></radialGradient></defs>' +
      [
        [32, 17],
        [17, 43],
        [47, 43],
      ]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="15" stroke="#58150c" fill="url(#red)"/>`)
        .join(''),
  ),

  score,
  choice0: plate(false),
  choice1: plate(true),
  button: svg(64, 64, disc(32, 32, 28)),
  eight: svg(
    54,
    54,
    '<circle cx="27" cy="27" r="26" fill="url(#ball)"/><circle cx="27" cy="26" r="14" fill="#fcf2d6"/><g stroke="#100e0c" fill="none" stroke-width="3"><circle cx="27" cy="22" r="4"/><circle cx="27" cy="30" r="4.6"/></g>',
  ),
  strike: svg(
    104,
    104,
    disc(52, 52, 48) +
      '<circle cx="66" cy="38" r="15" fill="#fff6d5"/><path d="M25 80 47 53 52 58 29 84Z" fill="url(#lit)"/>',
  ),
  gauge: svg(
    396,
    64,
    '<path d="M20 4H394V60H20L2 32Z" fill="url(#felt)" stroke="url(#gold)" stroke-width="4"/><rect x="79" y="23" width="275" height="18" fill="#100e09" stroke="#c59048"/>' +
      Array.from(
        { length: 31 },
        (_, i) => '<path d="M' + (81 + 9 * i) + ' 20v-' + (i % 5 ? 4 : 8) + '" stroke="#edc578"/>',
      ).join(''),
  ),
}
export const vectorSkin = (css) =>
  css.replace(/url\(assets\/(\w+)\.png\)/g, (url, name) => art[name] ?? url)
