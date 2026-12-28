/**
 * Helpers for the scripts which read attributes out of a specification.
 */
import * as cheerio from "cheerio";
import * as Path from "path";

export const DATA_DIR = Path.resolve(import.meta.dir, "../data");

export interface SpecAttribute {
	purpose?: string;
	values?: string[];
	elements?: string[];
}

export async function fetchSpec(
	url: string,
	options?: cheerio.CheerioOptions,
): Promise<cheerio.CheerioAPI> {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`Failed to fetch ${url}: ${response.status}`);
	}

	return cheerio.load(await response.text(), options);
}

export function cleanText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * Writes the attributes to data/. A specification whose markup changed fails
 * here, rather than leaving the types without its attributes.
 */
export async function writeAttributes(
	file: string,
	script: string,
	source: string,
	url: string,
	attributes: Record<string, SpecAttribute>,
): Promise<void> {
	const count = Object.keys(attributes).length;
	if (count === 0) {
		throw new Error(`Found no attributes in ${url}`);
	}

	const _comment = `AUTO-GENERATED — do not edit by hand. Regenerate with scripts/${script}.`;
	await Bun.write(
		Path.join(DATA_DIR, file),
		JSON.stringify({_comment, source, url, attributes}, null, 2) + "\n",
	);
	console.log(`💾 Saved ${count} attributes to ${file}`);
}
