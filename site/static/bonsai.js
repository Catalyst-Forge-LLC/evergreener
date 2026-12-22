// Pick a brown patch to read its finding, then fix it and rescan.
// The page is complete without this file; it opens on the second finding.
const tree = document.querySelector('.stage .tree');
if (tree) {
	const patches = [...tree.querySelectorAll('.stale')];
	const marks = [...tree.querySelectorAll('button')];
	const card = document.querySelector('.stage .finding');
	const [title, where, detail, fix] = card.children;
	let picked = marks.findIndex((mark) => mark.getAttribute('aria-pressed') === 'true');
	const show = () => {
		const mark = marks[picked];
		const green = mark.classList.contains('green');
		card.classList.toggle('fixed', green);
		title.textContent = green ? 'Green again' : mark.getAttribute('aria-label');
		where.textContent = green ? 'Fixed by you, then rescanned' : mark.dataset.where;
		detail.textContent = green ? 'Evergreener reports. The edit is yours to make.' : mark.dataset.detail;
		fix.textContent = green ? 'Let it go stale again' : 'Fix it and rescan';
		marks.forEach((other, i) => other.setAttribute('aria-pressed', String(i === picked)));
	};
	marks.forEach((mark, i) => mark.addEventListener('click', () => { picked = i; show(); }));
	fix.addEventListener('click', () => {
		marks[picked].classList.toggle('green');
		patches[picked].classList.toggle('green');
		show();
	});
}
