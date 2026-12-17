/**
 * FilePress head links stop at the favicon and the feed.
 * Home-screen icons need an explicit apple-touch-icon link, so add it to
 * prerendered HTML when the page does not already have one (docs pages do).
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const buildDir = join(dirname(fileURLToPath(import.meta.url)), "..", "build");
const tag = '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />';

function htmlFiles(dir, found = []) {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) htmlFiles(path, found);
		else if (name.endsWith(".html")) found.push(path);
	}
	return found;
}

let inserted = 0;
for (const file of htmlFiles(buildDir)) {
	const html = readFileSync(file, "utf8");
	if (html.includes('rel="apple-touch-icon"') || !html.includes("</head>")) continue;
	writeFileSync(file, html.replace("</head>", `\t${tag}\n</head>`));
	inserted += 1;
}

console.log(`apple-touch-icon: inserted into ${inserted} pages`);
