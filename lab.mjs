import { session } from './session.mjs';
import { expected, superseded } from './labels.mjs';
import { rawLine, compactLine, tokens, recency, structured, score } from './engine.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
const format = value => value.toLocaleString('en-US');
const current = new Set(Object.values(expected).flat());
const methods = { recency, structured };
const budget = $('#budget');
const amount = $('#amount');
const kind = $('#kind');
const tooltip = $('#tooltip');
const dialog = $('dialog');
const details = $('#details');
const rows = $('#rows');
const charts = {};
const results = {};
let showLog = false;
let visible = [];

function category(message) {
	return superseded.includes(message.id) ? 'Superseded' : message.type;
}

function status(kept) {
	return kept ? `<span class="status kept">${icon('yes')}Retained</span>`
		: `<span class="status omitted">${icon('no')}Omitted</span>`;
}

function openDialog(title, content) {
	tooltip.hidden = true;
	$('#dialog-title').textContent = title;
	details.replaceChildren(content);
	dialog.showModal();
	details.scrollTop = 0;
}

$('.dialog-head button').onclick = () => dialog.close();
dialog.addEventListener('click', event => {
	if (event.target === dialog) dialog.close();
});
document.querySelectorAll('.explain').forEach(button => {
	button.onclick = () => openDialog('How it works', $('#guide').content.cloneNode(true));
});

function viewOutput(key) {
	const output = results[key];
	const content = document.createElement('div');
	const text = document.createElement('pre');
	text.textContent = output.text || 'No complete lines fit this budget.';
	const lost = output.lost;
	content.innerHTML = `
		<div class="output-summary">
			<span>${format(output.used)} / ${format(budget.valueAsNumber)} proxy tokens</span>
			<button class="outline" ${output.text ? '' : 'disabled'}>${icon('copy')}Copy</button>
		</div>
		<p class="loss-list">${lost.length ? `Lost constraints (${lost.length}) · ${lost.join(', ')}` : 'All six constraints retained.'}</p>`;
	content.append(text);
	const copy = $('button', content);
	copy.onclick = async () => {
		try {
			await navigator.clipboard.writeText(output.text);
			copy.textContent = 'Copied';
		} catch {
			window.getSelection().selectAllChildren(text);
			copy.textContent = 'Text selected';
		}
	};
	openDialog(`${key === 'recency' ? 'Recency' : 'Structured'} output`, content);
}

function inspect(message) {
	const { id, type, key, version, critical } = message;
	const content = document.createElement('div');
	const label = type === 'Decision' ? `Decision · ${key} v${version}` : type;
	const state = current.has(id) ? 'Current fact' : superseded.includes(id) ? 'Superseded' : 'Unscored';
	content.innerHTML = `
		<div class="record-label">${label} · ${state}${critical ? ' · Critical' : ''}</div>
		<h3>Original message · ${tokens(rawLine(message))} proxy tokens</h3>
		<p>${message.text}</p>
		${message.fact ? `<h3>Annotated fact · ${tokens(compactLine(message))} proxy tokens</h3>
			<pre>${compactLine(message)}</pre>` : ''}
		${Object.keys(methods).map(name => {
			const output = results[name];
			const kept = output.ids.has(id);
			const reason = kept
				? name === 'recency' ? 'This message and every later one fit in the budget.'
					: 'The current fact and its source ID fit at this priority.'
				: output.reasons[id];
			return `<div class="reason">
				<h3>${name === 'recency' ? 'Recency' : 'Structured'} ${status(kept)}</h3>
				<p>${reason}</p>
			</div>`;
		}).join('')}`;
	openDialog(`Source ${id}`, content);
}

function drawRows() {
	visible = session.filter(message => (showLog || current.has(message.id)) &&
		(!kind.value || category(message) === kind.value));
	rows.innerHTML = visible.map((message, i) => `
		<tr data-index="${i}">
			<td><button class="source" aria-label="Inspect source ${message.id}">${message.id}</button></td>
			<td><span class="type">${icon(message.type)}${category(message)}</span></td>
			<td>${showLog ? message.text : message.fact}</td>
			<td class="recency-cell"></td><td class="structured-cell"></td>
			<td>${icon('right')}</td>
		</tr>`).join('');
	updateStatuses();
}

function updateStatuses() {
	visible.forEach((message, i) => {
		for (const key of Object.keys(methods)) {
			const retained = results[key].ids.has(message.id);
			const cell = $(`.${key}-cell`, rows.children[i]);
			if (cell.dataset.retained === String(retained)) continue;
			cell.dataset.retained = retained;
			cell.innerHTML = status(retained);
		}
	});
}

rows.onclick = event => {
	const row = event.target.closest('tr');
	if (row && window.getSelection().isCollapsed) inspect(visible[row.dataset.index]);
};

function setTable(log) {
	showLog = log;
	$('#facts').setAttribute('aria-pressed', !log);
	$('#logtab').setAttribute('aria-pressed', log);
	$('#content-title').textContent = log ? 'Message' : 'Fact';
	for (const option of kind.options) {
		if (['Distractor', 'Superseded'].includes(option.value)) option.hidden = !log;
	}
	kind.value = '';
	drawRows();
}

$('#facts').onclick = () => setTable(false);
$('#logtab').onclick = () => setTable(true);
kind.onchange = drawRows;

function showTip(button, message, key) {
	if (dialog.open) return;
	const kept = results[key].ids.has(message.id);
	tooltip.textContent = `${message.id} · ${category(message)} · ${kept ? 'Retained' : 'Omitted'}`;
	tooltip.hidden = false;
	const rect = button.getBoundingClientRect();
	const x = rect.left + rect.width / 2 - tooltip.offsetWidth / 2;
	tooltip.style.left = Math.min(Math.max(8, x), window.innerWidth - tooltip.offsetWidth - 8) + 'px';
	tooltip.style.top = (rect.top > 44 ? rect.top - 38 : rect.bottom + 4) + 'px';
}

const sizes = session.map(message => tokens(rawLine(message)));
const maximum = Math.max(...sizes);
for (const key of Object.keys(methods)) {
	const panel = $('#' + key);
	panel.append($('#readout').content.cloneNode(true));
	$('.output', panel).onclick = () => viewOutput(key);
	const chart = $('.chart', panel);
	chart.setAttribute('aria-label', `${key} source messages, oldest first. Use arrow keys to inspect bars.`);
	charts[key] = session.map((message, index) => {
		const bar = document.createElement('button');
		bar.style.setProperty('--height', sizes[index] / maximum * 100 + '%');
		bar.tabIndex = index ? -1 : 0;
		bar.onclick = () => inspect(message);
		bar.onmouseenter = bar.onfocus = () => showTip(bar, message, key);
		bar.onmouseleave = bar.onblur = () => { tooltip.hidden = true; };
		bar.onkeydown = event => {
			if (event.key === 'Escape') tooltip.hidden = true;
			const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: session.length - 1 }[event.key];
			if (!charts[key][next]) return;
			event.preventDefault();
			bar.tabIndex = -1;
			charts[key][next].tabIndex = 0;
			charts[key][next].focus();
		};
		chart.append(bar);
		return bar;
	});
}

function compare(value) {
	budget.value = value;
	amount.value = value;
	amount.style.width = `${Math.max(1, String(value).length)}ch`;
	budget.style.setProperty('--progress', value / Number(budget.max) * 100 + '%');
	budget.setAttribute('aria-valuetext', `${value} proxy tokens`);
	tooltip.hidden = true;
	for (const [key, select] of Object.entries(methods)) {
		const output = score(select(session, value), expected);
		results[key] = output;
		const panel = $('#' + key);
		$('.lost', panel).textContent = output.lost.length;
		$('.kept', panel).textContent = output.retained.length;
		$('.used', panel).textContent = format(output.used);
		$('.cap', panel).textContent = '/ ' + format(value);
		charts[key].forEach((bar, i) => {
			const message = session[i];
			const kept = output.ids.has(message.id);
			bar.classList.toggle('active', kept);
			bar.setAttribute('aria-label', `${message.id}, ${category(message)}, ${sizes[i]} proxy tokens, ${kept ? 'retained' : 'omitted'}`);
		});
	}
	const lost = results.structured.lost;
	$('#result').textContent = `${value} proxy tokens. Constraints lost out of six. Recency ${results.recency.lost.length}. Structured ${lost.length}.`;
	$('#losses').hidden = !lost.length;
	$('#losses').textContent = lost.length ? `Insufficient budget. Structured compaction omitted ${lost.length} of 6 constraints (${lost.join(', ')}).` : '';
	updateStatuses();
}

budget.oninput = () => compare(budget.valueAsNumber);
amount.onfocus = () => amount.select();
amount.oninput = () => {
	if (amount.value && amount.validity.valid) compare(amount.valueAsNumber);
};
amount.onchange = () => compare(Math.max(0, Math.min(Number(budget.max), Math.round(amount.valueAsNumber || 0))));
amount.onkeydown = event => {
	if (event.key === 'Enter') amount.blur();
};
$('#reset').onclick = () => compare(256);
window.addEventListener('scroll', () => { tooltip.hidden = true; }, { passive: true });
compare(256);
drawRows();
