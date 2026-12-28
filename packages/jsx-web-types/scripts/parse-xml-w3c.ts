#!/usr/bin/env bun
/**
 * The attributes of the XML namespace, from the schema which the W3C publishes
 * for it.
 */
import {fetchSpec, writeAttributes} from "./spec";
import type {SpecAttribute} from "./spec";

const URL = "https://www.w3.org/2001/xml.xsd";
const $ = await fetchSpec(URL, {xml: true});
const attributes: Record<string, SpecAttribute> = {};
$("xs\\:schema > xs\\:attribute").each((_, attribute) => {
	// A union allows more than its enumerations
	const values = $(attribute)
		.find("> xs\\:simpleType > xs\\:restriction > xs\\:enumeration")
		.toArray()
		.map((value) => $(value).attr("value")!);
	attributes[`xml:${$(attribute).attr("name")}`] = values.length
		? {values}
		: {};
});

await writeAttributes(
	"xml-attributes.json",
	"parse-xml-w3c.ts",
	"W3C schema for the XML namespace",
	URL,
	attributes,
);
