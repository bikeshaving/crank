#!/usr/bin/env bun
/**
 * The RDFa attributes, from the definition list of the RDFa Core specification.
 */
import {cleanText, fetchSpec, writeAttributes} from "./spec";
import type {SpecAttribute} from "./spec";

const URL = "https://www.w3.org/TR/rdfa-core/";
const $ = await fetchSpec(URL);
const attributes: Record<string, SpecAttribute> = {};
$("#s_syntax > dl > dt").each((_, term) => {
		const name = cleanText($(term).text()).replace(/^@/, "");
		// The host language defines the optional ones, href and src, itself
		if (name.includes("(optional)")) {
			return;
		}

		attributes[name] = {purpose: cleanText($(term).next("dd").text())};
	});

await writeAttributes(
	"rdfa-attributes.json",
	"parse-rdfa-w3c.ts",
	"W3C RDFa Core 1.1 Specification",
	URL,
	attributes,
);
