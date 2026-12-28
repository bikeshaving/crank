#!/usr/bin/env bun
/**
 * The attributes of each HTML element, from the attribute index of the HTML
 * specification. The ones for every element which are defined in the microdata
 * chapter are written to a file of their own.
 */
import {cleanText, fetchSpec, writeAttributes} from "./spec";
import type {SpecAttribute} from "./spec";

const URL = "https://html.spec.whatwg.org/multipage/indices.html";
const $ = await fetchSpec(URL);
const microdata: Record<string, SpecAttribute> = {};
const attributes: Record<string, SpecAttribute> = {};
$("#attributes-3")
	.nextAll("table")
	.first()
	.find("tbody > tr")
	.each((_, row) => {
		const name = cleanText($(row).children("th").first().text());
		const [where, description] = $(row).children("td").toArray();
		const purpose = cleanText($(description).text());
		if ($(where).find('a[href^="microdata.html#"]').length) {
			microdata[name] = {purpose};
			return;
		}

		// An attribute can have a row for each of its meanings
		const elements = cleanText($(where).text())
			// "source (in picture)" is only about source
			.replace(/\s*\([^)]*\)/g, "")
			.split(/\s*;\s*/);
		attributes[name] ??= {purpose, elements: []};
		attributes[name].elements!.push(...elements);
	});

const SOURCE = "HTML Standard, attribute index";
const SCRIPT = "parse-html-whatwg.ts";
await writeAttributes("html-attributes.json", SCRIPT, SOURCE, URL, attributes);
await writeAttributes("microdata-attributes.json", SCRIPT, SOURCE, URL, microdata);
