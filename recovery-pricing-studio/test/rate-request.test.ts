import { expect, test } from 'bun:test'
import { cardPrice } from '../src/domain/area-rates'
import { AREAS } from '../src/domain/gazetteer'
import {
  acceptSuggestions, applyBands, applyReview, bandPrice, buildRequest, copyPickup, effective, emptyReply, indexReply,
  markOff, pasteColumn, progress, reviewReply, setGroup, setPrice, typoFlags, type RateRequest,
} from '../src/domain/rate-request'
import type { AreaCard } from '../src/domain/types'

const card = (): AreaCard => ({
  id: 'c', name: 'test', provider: 'p', base: 'al-quoz', symmetric: true, classes: ['car'], created: '',
  rules: [
    { id: 'r1', from: 'al-quoz', to: 'deira', price: 120, text: '', note: '' },
    { id: 'r2', from: 'al-quoz', to: 'dubai-marina', price: 100, text: '', note: '' },
    { id: 'r3', from: 'al-quoz', to: 'shj-city', price: 220, text: '', note: '' },
  ],
})
const ids = (em: string) => AREAS.filter((a) => a.emirate === em).map((a) => a.id)
const request = (c = card(), pickups = ['al-quoz']): RateRequest =>
  buildRequest(c, {
    pickups, tos: [...ids('Dubai'), ...ids('Sharjah'), ...ids('Fujairah')], onlyGaps: false, showSuggest: true, message: '', title: 't',
    company: { name: 'IATC', website: 'iatc.ae', contact: '' }, provider: { id: 'p', name: 'P' }, id: 'x'.repeat(22), road: 1.3, created: '',
  })
const row = (req: RateRequest, from: string, to: string) => req.rows.find((r) => r.from === from && r.to === to)!

test('a request is pre-filled: current prices answer their rows, the rest carry suggestions', () => {
  const req = request()
  expect(row(req, 'al-quoz', 'deira').current).toBe(120)
  const p = progress(req, emptyReply())
  expect(p.priced).toBe(2) // Deira and Dubai Marina; Sharjah's 220 is a broader rule, so only a suggestion
  expect(req.rows.filter((r) => r.current == null).every((r) => r.suggest != null)).toBe(true)
})

test('one price for a city answers every row in it; an own price still wins', () => {
  const req = request()
  let reply = setGroup(emptyReply(), 'al-quoz', 'shj-city', { price: 200, off: false })
  reply = setPrice(reply, row(req, 'al-quoz', 'shj-majaz'), 230)
  const ix = indexReply(reply)
  expect(effective(ix, row(req, 'al-quoz', 'shj-qasimia'))).toMatchObject({ price: 200, how: 'group', answered: true })
  expect(effective(ix, row(req, 'al-quoz', 'shj-majaz'))).toMatchObject({ price: 230, how: 'own' })
  // "Not served" for a whole emirate
  reply = setGroup(reply, 'al-quoz', 'em:Fujairah', { price: null, off: true })
  expect(effective(indexReply(reply), row(req, 'al-quoz', 'fuj-dibba'))).toMatchObject({ off: true, how: 'group' })
  expect(progress(req, reply).off).toBe(ids('Fujairah').length)
})

test('distance bands price by km, then per extra km past the last band', () => {
  const bands = [{ upTo: 10, price: 80 }, { upTo: 25, price: 110 }, { upTo: 50, price: 160 }]
  expect(bandPrice(bands, 2.5, 4)).toBe(80)
  expect(bandPrice(bands, 2.5, 25)).toBe(110)
  expect(bandPrice(bands, 2.5, 90)).toBe(260) // 160 + 40 km × 2.5
  expect(bandPrice(bands, null, 90)).toBe(160)
  const req = request()
  const reply = applyBands(emptyReply(), req.rows, bands, 2.5, true)
  // only empty rows: the current prices stay
  expect(reply.answers.some((a) => a.to === 'deira')).toBe(false)
  expect(reply.answers.every((a) => a.src === 'band')).toBe(true)
})

test('accepting suggestions fills only unanswered rows, adjusted and rounded to 5', () => {
  const req = request()
  const reply = acceptSuggestions(setPrice(emptyReply(), req.rows[5], 999), req.rows, 10)
  expect(reply.answers.find((a) => a.to === req.rows[5].to)?.price).toBe(999)
  const s = reply.answers.find((a) => a.src === 'suggest')!
  expect(s.price! % 5).toBe(0)
  expect(progress(req, reply).left).toBe(0)
})

test('a pasted column fills rows in order; x and n/a mean not served', () => {
  const req = request()
  const rows = req.rows.slice(0, 5)
  const { reply, used } = pasteColumn(emptyReply(), rows, '90\nAED 1,200\nx\n\nn/a\n')
  expect(used).toBe(5)
  expect(reply.answers.map((a) => (a.off ? 'off' : a.price))).toEqual([90, 1200, 'off', 'off'])
  expect(reply.answers.map((a) => a.to)).toEqual([rows[0].to, rows[1].to, rows[2].to, rows[4].to])
})

test('copying a pickup brings its answers across with a surcharge', () => {
  const req = request(card(), ['al-quoz', 'deira'])
  let reply = setPrice(emptyReply(), row(req, 'al-quoz', 'shj-majaz'), 200)
  reply = markOff(reply, [row(req, 'al-quoz', 'fuj-dibba')])
  reply = copyPickup(req, reply, 'al-quoz', 'deira', 20)
  const ix = indexReply(reply)
  expect(effective(ix, row(req, 'deira', 'shj-majaz'))).toMatchObject({ price: 220, src: 'copy' })
  expect(effective(ix, row(req, 'deira', 'fuj-dibba')).off).toBe(true)
})

test('typo checks flag a price 10× off and a far trip cheaper than a near one', () => {
  const req = request()
  const near = req.rows.filter((r) => r.km > 0 && r.km < 15)[0]
  let reply = setPrice(emptyReply(), near, near.suggest! * 10)
  expect(typoFlags(req, reply).get(`${near.from}|${near.to}`)).toMatch(/Far from the usual/)
  // A farther trip clearly cheaper than a nearer one from the same pickup (no suggestions to compare with).
  const mk = (to: string, km: number) => ({ from: 'al-quoz', to, km, suggest: null, current: null })
  const hand: RateRequest = { ...req, rows: [mk('al-barsha', 8), mk('shj-majaz', 30), mk('fuj-dibba', 140)] }
  reply = setPrice(setPrice(setPrice(emptyReply(), hand.rows[0], 90), hand.rows[1], 300), hand.rows[2], 200)
  const flags = typoFlags(hand, reply)
  expect(flags.get('al-quoz|fuj-dibba')).toMatch(/Cheaper than nearer/)
  expect(flags.has('al-quoz|al-barsha')).toBe(false)
})

test('review turns a city answer into one broader rule and drops area answers that repeat it', () => {
  const c = card()
  const req = request(c)
  let reply = setGroup(emptyReply(), 'al-quoz', 'shj-city', { price: 200, off: false })
  reply = setPrice(reply, row(req, 'al-quoz', 'shj-majaz'), 200) // same as the group: dropped
  reply = setPrice(reply, row(req, 'al-quoz', 'shj-rolla'), 240) // differs: kept
  reply = setPrice(reply, row(req, 'al-quoz', 'deira'), 130) // changes a current price
  reply = setGroup(reply, 'al-quoz', 'em:Fujairah', { price: null, off: true })
  const rows = reviewReply(c, req, reply)
  expect(rows.map((r) => `${r.to}:${r.kind}`).sort()).toEqual(['deira:changed', 'em:Fujairah:off', 'shj-city:changed', 'shj-rolla:new'])
  const res = applyReview(c, rows, 'sheet', (() => { let i = 0; return () => `n${i++}` })())
  expect(res).toEqual({ added: 2, changed: 2 })
  expect(cardPrice(c, 'al-quoz', 'shj-qasimia')?.price).toBe(200)
  expect(cardPrice(c, 'al-quoz', 'shj-rolla')?.price).toBe(240)
  expect(cardPrice(c, 'al-quoz', 'fuj-dibba')?.how).toBe('off')
})
