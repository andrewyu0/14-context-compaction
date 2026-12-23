// One whitespace-delimited unit is one illustrative token. Charge for the
// actual serialized lines (including source IDs and category tags).
export function tokens(text) {
	return text.match(/\S+/g)?.length ?? 0;
}

export function rawLine(message) {
	return `[${message.id}] ${message.text}`;
}

export function compactLine(message) {
	return `[${message.id}] [${message.type}] ${message.fact}`;
}

function result(lines, reasons) {
	const text = lines.join('\n');
	return { text, used: tokens(text), reasons };
}

function validateBudget(budget) {
	if (!Number.isSafeInteger(budget) || budget < 0) {
		throw new RangeError('Budget must be a nonnegative integer');
	}
}

// Longest contiguous suffix of complete messages, in transcript order.
export function recency(messages, budget) {
	validateBudget(budget);
	const lines = [];
	const reasons = {};
	let truncated = false;
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i];
		const line = rawLine(message);
		const cost = tokens(line);
		if (truncated || cost > budget) {
			truncated = true;
			reasons[message.id] = 'Outside the newest complete messages that fit.';
		} else {
			lines.push(line);
			budget -= cost;
		}
	}
	return result(lines.reverse(), reasons);
}

function priority(message) {
	if (message.type === 'Constraint' && message.critical) return 0;
	return { Goal: 1, Constraint: 2, Decision: 3, Question: 4, Finding: 5 }[message.type];
}

// Resolve versions BEFORE budgeting. A short, obsolete decision must never
// be substituted for a longer current one, even after a late replay.
export function structured(messages, budget) {
	validateBudget(budget);
	const current = new Map();
	const reasons = {};
	const lines = [];

	for (const message of messages) {
		if (message.type !== 'Decision') continue;
		const previous = current.get(message.key);
		if (!previous || message.version > previous.version) current.set(message.key, message);
	}

	const candidates = messages.filter(message => {
		if (message.type === 'Distractor') {
			reasons[message.id] = 'Excluded as a distractor by the session annotation.';
			return false;
		}
		if (message.type === 'Decision' && current.get(message.key) !== message) {
			const winner = current.get(message.key);
			reasons[message.id] = `Replaced by [${winner.id}], version ${winner.version} of the ${winner.key} decision.`;
			return false;
		}
		return true;
	});

	// Stable sort preserves source order for ties. Skip a line that cannot
	// fit, then continue trying smaller whole records.
	candidates.sort((a, b) => priority(a) - priority(b));
	for (const message of candidates) {
		const line = compactLine(message);
		const cost = tokens(line);
		if (cost > budget) {
			reasons[message.id] = `Needed ${cost} proxy tokens with ${budget} remaining at this step.`;
			continue;
		}
		lines.push(line);
		budget -= cost;
	}
	return result(lines, reasons);
}

// Score only the source IDs actually emitted, independently of the selector.
export function score(output, labels) {
	const ids = new Set(Array.from(output.text.matchAll(/^\[(E\d+)\]/gm), match => match[1]));
	const targets = Object.values(labels).flat();
	const retained = targets.filter(id => ids.has(id));
	const omitted = targets.filter(id => !ids.has(id));
	const lost = labels.Constraint.filter(id => !ids.has(id));
	return { ...output, ids, retained, omitted, lost };
}
