import { Game } from '../app/game.mjs'
import { cpu } from '../app/ai.mjs'
let seed = 7589
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
for (let sn of [false, true])
  for (let round = 0; round < Number(process.env.GAMES || 4); round++) {
    let g = new Game(sn),
      i = 0,
      f = 0
    for (; g.win === null && i < 130; i++) {
      const { a, p } = cpu(g, rnd)
      g.shoot(a, p)
      while (g.step()) {}
      const log = [g.turn, g.shot.on, g.shot.first, g.shot.pots.join(','), g.shot.time.toFixed(2)]
      const { foul } = g.settle()
      if (foul) f++
      if (round === 0) console.log(i, ...log, g.score, foul)
      if (g.b.some((b) => !Number.isFinite(b.x))) throw Error('nan')
    }
    if (g.win === null) throw Error('unfinished match')
    console.log('RESULT', sn, i, f, g.score, g.win)
  }
