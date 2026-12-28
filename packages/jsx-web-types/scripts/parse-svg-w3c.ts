#!/usr/bin/env bun
/**
 * The presentation attributes which any SVG element can have, from the table of
 * the SVG 2 specification. The browser compatibility data only lists some of
 * them, like fill, for the elements which they paint.
 */
import {cleanText, fetchSpec, writeAttributes} from "./spec";
import type {SpecAttribute} from "./spec";

const URL = "https://svgwg.org/svg2-draft/styling.html";
const $ = await fetchSpec(URL);
const attributes: Record<string, SpecAttribute> = {};
$("#PresentationAttributes")
	.nextAll("table")
	.first()
	.find("tr")
	.each((_, row) => {
		const [names, elements] = $(row).children("td, th").toArray();
		if (/^Any element in the SVG namespace/.test(cleanText($(elements).text()))) {
			for (const name of cleanText($(names).text()).split(/[\s,‘’]+/)) {
				if (name) {
					attributes[name] = {};
				}
			}
		}
	});

await writeAttributes(
	"svg-presentation-attributes.json",
	"parse-svg-w3c.ts",
	"SVG 2, Presentation attributes",
	URL,
	attributes,
);
