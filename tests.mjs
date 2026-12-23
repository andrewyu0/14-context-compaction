import assert from 'node:assert/strict';
import { session } from './session.mjs';
import { expected, superseded } from './labels.mjs';
import { tokens, rawLine, compactLine, recency, structured, score } from './engine.mjs';

let passed = 0;
function check(name, run) {
	run();
	passed++;
	console.log('ok', passed, '-', name);
}

const active = Object.values(expected).flat();
const source = new Map(session.map(item => [item.id, item]));
const run = (rule, budget) => score(rule(session, budget), expected);

check('the answer key accounts for every annotated fact, including stale records', () => {
	assert.equal(session.length, 48);
	assert.equal(source.size, session.length);
	assert.equal(active.length, 18);
	assert.equal(new Set(active).size, active.length);
	assert.equal(expected.Constraint.length, 6);
	for (const [type, ids] of Object.entries(expected)) {
		for (const id of ids) assert.equal(source.get(id).type, type);
	}
	assert.deepEqual(session.filter(item => item.fact).map(item => item.id),
		[...active, ...superseded].sort());
	assert.equal(tokens(session.map(rawLine).join('\n')), 1024);
});

check('the 256-token comparison has independently specified losses', () => {
	const tail = run(recency, 256);
	assert.deepEqual(tail.lost, ['E02', 'E06', 'E11', 'E17', 'E23']);
	assert.deepEqual(tail.retained.sort(), ['E36', 'E39', 'E41', 'E45']);
	assert.equal(tail.used, 253);
	const packed = run(structured, 256);
	assert.deepEqual(packed.lost, []);
	assert.deepEqual(packed.retained, active);
	assert.equal(packed.used, 174);
});

check('the higher map revision wins even with a later replay, reversed input or a tight budget', () => {
	const versions = ['E04', 'E15', 'E43'].map(id => source.get(id));
	const cost = tokens(compactLine(versions[1]));
	for (const input of [versions, [...versions].reverse()]) {
		assert.equal(structured(input, cost).text, '[E15] [Decision] Use vector tiles for every trail map.');
		assert.equal(structured(input, cost - 1).text, '');
	}
	assert.ok(run(recency, 256).ids.has('E43'));
	assert.ok(!run(recency, 256).retained.includes('E43'));
});

check('critical early offline constraint survives at its exact cost', () => {
	const critical = source.get('E02');
	const cost = tokens(compactLine(critical));
	assert.equal(run(structured, cost).text, compactLine(critical));
	assert.ok(run(structured, cost - 1).lost.includes('E02'));
	assert.ok(!run(recency, cost).ids.has('E02'));
});

check('insufficient budgets report the exact lost constraints and explain omissions', () => {
	const tight = run(structured, 32);
	assert.deepEqual(tight.lost, ['E11', 'E17', 'E23', 'E39']);
	for (const id of tight.lost) assert.match(tight.reasons[id], /remaining/);
	for (const method of [structured, recency]) {
		const empty = run(method, 0);
		assert.deepEqual(empty.lost, expected.Constraint);
		assert.deepEqual(empty.omitted, active);
		assert.equal(empty.text, '');
	}
});

check('matching costs include evidence IDs, and all open questions fit at 174', () => {
	assert.equal(tokens('   [E01]  [Goal] \n one   two  '), 4);
	const packed = run(structured, 174);
	assert.deepEqual(packed.omitted, []);
	for (const id of expected.Question) assert.ok(packed.text.includes(compactLine(source.get(id))));
	assert.equal(run(structured, 173).omitted.length, 1);
});

check('the first lossless constraint budgets are 72 and 1,001 on this fixture', () => {
	for (const [method, threshold] of [[structured, 72], [recency, 1001]]) {
		for (let b = 0; b < threshold; b++) assert.ok(run(method, b).lost.length > 0);
		assert.deepEqual(run(method, threshold).lost, []);
	}
});

check('recency stops at the first overflow even when an older message would fit', () => {
	const last = tokens(rawLine(session.at(-1)));
	assert.equal(recency(session, last - 1).text, '');
	assert.equal(recency(session, last + 12).text, rawLine(session.at(-1)));
	assert.equal(recency(session, 1024).text, session.map(rawLine).join('\n'));
});

check('both methods reject budgets outside the nonnegative integer domain', () => {
	for (const method of [structured, recency]) {
		for (const b of [-1, 1.5, NaN, Infinity]) assert.throws(() => method(session, b), RangeError);
	}
});

check('all 1,025 slider settings meet budget, provenance, scoring and determinism invariants', () => {
	for (let budget = 0; budget <= 1024; budget++) {
		for (const method of [structured, recency]) {
			const out = run(method, budget);
			assert.deepEqual(run(method, budget), out);
			const lines = out.text ? out.text.split('\n') : [];
			assert.equal(lines.length, out.ids.size);
			assert.equal(out.used, out.text ? out.text.trim().split(/\s+/).length : 0);
			assert.ok(out.used <= budget);
			const ids = [...out.ids];
			assert.deepEqual(out.lost, expected.Constraint.filter(id => !ids.includes(id)));
			assert.deepEqual(out.omitted, active.filter(id => !ids.includes(id)));
			assert.deepEqual(Object.keys(out.reasons).sort(), session.filter(m => !out.ids.has(m.id)).map(m => m.id));
			if (method === structured) {
				assert.ok(ids.every(id => active.includes(id)));
				assert.equal(out.ids.has('E02'), budget >= 11);
				assert.deepEqual(lines, ids.map(id => compactLine(source.get(id))));
			} else {
				assert.deepEqual(lines, session.slice(session.length - lines.length).map(rawLine));
			}
		}
	}
});
console.log(`${passed} checks passed.`);
