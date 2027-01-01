import test from 'node:test'
import assert from 'node:assert/strict'
import steps from '../server/lib/steps.js'
const { tripSteps, tripTracks } = steps

const places = [{ id: 1, name: 'Porto', lat: 41.1, lng: -8.6 }, { id: 2, name: 'Lisbon', lat: 38.7, lng: -9.1 }, { id: 3, name: 'Seville', lat: 37.4, lng: -6 }, { id: 4, name: 'No position', lat: null, lng: null }, { id: 5, name: 'Idea', lat: 36, lng: -5 }]
const a = (id, place, order) => ({ id, place_id: place, order_index: order, place: { id: place } })

test('steps follow day order, then the order inside the day, whatever order they arrive in', () => {
  const days = [{ id: 12, day_number: 2, date: '2026-05-02', assignments: [a(23, 3, 1), a(22, 2, 0)] }, { id: 11, day_number: 1, date: '2026-05-01', assignments: [a(21, 1, 0)] }]
  const { steps: s } = tripSteps(days, places)
  assert.deepEqual(s.filter((x) => x.planned).map((x) => [x.key, x.name, x.day]), [['a21', 'Porto', 1], ['a22', 'Lisbon', 2], ['a23', 'Seville', 2]])
})
test('the same place twice in a row is one step, a later return is another', () => {
  const days = [{ day_number: 1, date: '2026-05-01', assignments: [a(1, 1, 0)] }, { day_number: 2, date: '2026-05-02', assignments: [a(2, 1, 0), a(3, 2, 1)] }, { day_number: 3, date: '2026-05-03', assignments: [a(4, 1, 0)] }]
  const { steps: s } = tripSteps(days, places)
  assert.deepEqual(s.filter((x) => x.planned).map((x) => [x.key, x.date, x.until]), [['a1', '2026-05-01', '2026-05-02'], ['a3', '2026-05-02', '2026-05-02'], ['a4', '2026-05-03', '2026-05-03']])
})
test('places on no day come last and are not planned; places without position are counted', () => {
  const { steps: s, skipped } = tripSteps([{ day_number: 1, assignments: [a(1, 1, 0), a(2, 4, 1)] }], places)
  assert.deepEqual(s.map((x) => [x.key, x.planned]), [['a1', true], ['p2', false], ['p3', false], ['p5', false]])
  assert.equal(skipped, 1)
})
test('an empty trip has no step', () => assert.deepEqual(tripSteps([], []), { steps: [], skipped: 0, travel: { booked: [], stays: {} } }))
test('GPX tracks kept on places are read, damaged ones ignored', () => {
  assert.deepEqual(tripTracks([{ route_geometry: '[[1,2],[3,4,10]]' }, { route_geometry: '{bad' }, { route_geometry: null }, { route_geometry: [[1, 2]] }]), [[{ lat: 1, lng: 2, t: null }, { lat: 3, lng: 4, t: null }]])
})
