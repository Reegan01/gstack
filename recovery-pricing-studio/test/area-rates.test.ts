import { expect, test } from 'bun:test'
import { coverage, fitModel, lookup, parseRateText, upsertRule } from '../src/domain/area-rates'
import { nodeLoc, pairKey, resolvePlace, snap } from '../src/domain/gazetteer'
import type { AreaCard } from '../src/domain/types'

// Synthetic lines in the two shapes providers send: a radial list from one base, and pickup → drop-off rows.
const RADIAL = `PROPOSED RATES
Starting Location: Al Quoz, Dubai | Currency: AED
From Destination Rate (AED)
Al Quoz Al Quoz 60
Al Quoz Al Barsha 80
Al Quoz Business Bay 100
Al Quoz Dubai Marina 100
Al Quoz Deira 135
Al Quoz Sharjah 220
Al Quoz Abu Dhabi 450`

const PAIRS = `Pickup Location Drop-off Location Price (AED)
Al Barsha Al Quoz 100
Ras Al Khor 150
DIP 1 & 2 220
JVC (Jumeirah Village Circle) Al Barsha Passing 120
Al Qudra / Al Qudra Lake Al Quoz 180
Deira (from Al Qudra Lake) 250
Dubai Marina Al Ain 600`

const card = (): AreaCard => ({ id: 'c', name: 'test', provider: '', base: null, symmetric: true, classes: ['car', 'suv'], rules: [], created: '' })
const add = (c: AreaCard, text: string) => {
  const r = parseRateText(text)
  return r.rows.map((x) => upsertRule(c, { id: `r${x.line}`, from: x.from.node!, to: x.to.node!, price: x.price, text: x.raw, note: '' }))
}

test('place names resolve to one node however they are written', () => {
  expect(resolvePlace('DIP 1 & 2').node).toBe('dip')
  expect(resolvePlace('JVC (Jumeirah Village Circle)').node).toBe('jvc')
  expect(resolvePlace('Al Qudra / Al Qudra Lake').node).toBe('al-qudra')
  const sh = resolvePlace('Sharjah')
  expect(sh.node).toBe('shj-city')
  expect(sh.assumed).toBeTruthy()
  const deira = resolvePlace('Deira (from Al Qudra Lake)')
  expect(deira.node).toBe('deira')
  expect(deira.note).toBe('from Al Qudra Lake')
})

test('coordinates snap to the nearest area, or the region when far from any', () => {
  expect(snap({ lat: 25.1, lng: 55.19 }).node).toBe('al-barsha')
  expect(snap({ lat: 24.0, lng: 53.0 }).node).toBe('auh-dhafra')
})

test('route identity ignores direction', () => {
  const [q, d] = [nodeLoc('al-quoz'), nodeLoc('deira')]
  expect(pairKey(q, d, 'car')).toBe(pairKey(d, q, 'car'))
  expect(pairKey(q, d, 'car')).not.toBe(pairKey(q, d, 'suv'))
  // a pin anywhere inside Al Barsha is the same place as the area itself
  expect(pairKey({ lat: 25.1, lng: 55.19 }, d)).toBe(pairKey(nodeLoc('al-barsha'), d))
})

test('radial list sets the base; continuation lines repeat the pickup', () => {
  const r = parseRateText(RADIAL)
  expect(r.base?.node).toBe('al-quoz')
  expect(r.rows).toHaveLength(7)
  const p = parseRateText(PAIRS)
  expect(p.rows).toHaveLength(7)
  expect(p.rows.every((x) => x.from.node && x.to.node)).toBe(true)
  expect(p.rows[1].from.node).toBe('al-barsha') // "Ras Al Khor 150" continues Al Barsha
  expect(p.rows[3].to.node).toBe('al-barsha')
})

test('a second list replaces prices pair by pair and reports changes', () => {
  const c = card()
  add(c, PAIRS)
  const res = add(c, RADIAL)
  const changed = res.filter((r) => r.replaced != null)
  expect(changed.map((r) => r.replaced)).toEqual([100]) // Al Barsha ↔ Al Quoz 100 → 80
  expect(c.rules.filter((r) => [r.from, r.to].sort().join() === 'al-barsha,al-quoz')).toHaveLength(1)
})

test('lookup prefers the most specific rule, broader rules cover the rest', () => {
  const c = card()
  add(c, RADIAL)
  upsertRule(c, { id: 'x', from: 'em:Dubai', to: 'shj-city', price: 260, text: '', note: '' })
  expect(lookup(c, 'al-quoz', 'shj-industrial')).toMatchObject({ kind: 'broader' })
  expect(lookup(c, 'al-quoz', 'shj-industrial')?.rule.price).toBe(220)
  expect(lookup(c, 'jvc', 'shj-industrial')?.rule.price).toBe(260)
  expect(lookup(c, 'deira', 'al-quoz')).toMatchObject({ kind: 'exact', reversed: true })
})

test('model and coverage find the gaps to ask the provider about', () => {
  const c = card()
  c.base = 'al-quoz'
  add(c, RADIAL)
  add(c, PAIRS)
  const m = fitModel(c, 1.3)
  expect(m).not.toBeNull()
  expect(m!.b).toBeGreaterThan(0)
  const rows = coverage(c, ['al-quoz'], ['al-barsha', 'deira', 'jebel-ali', 'arjan'], 1.3)
  expect(rows.filter((r) => r.status === 'exact').map((r) => r.to).sort()).toEqual(['al-barsha', 'deira'])
  expect(rows.filter((r) => r.status === 'estimate')).toHaveLength(2)
})
