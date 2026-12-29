// The rules for props which the DOM and HTML renderers share. They are written
// down in the "DOM Attributes" section of docs/spec.bs.

// Properties whose attribute has another name. Case does not matter in HTML, so
// names like tabIndex are not here.
const ATTRIBUTE_NAMES: Record<string, string> = {
	acceptCharset: "accept-charset",
	ch: "char",
	chOff: "charoff",
	defaultChecked: "checked",
	defaultMuted: "muted",
	defaultSelected: "selected",
	defaultValue: "value",
	httpEquiv: "http-equiv",
};

export function getAttributeName(name: string): string {
	return name.startsWith("aria") && /^aria[A-Z]/.test(name)
		? "aria-" + name.slice(4).toLowerCase()
		: Object.prototype.hasOwnProperty.call(ATTRIBUTE_NAMES, name)
			? ATTRIBUTE_NAMES[name]
			: name;
}

// Attributes which have a word for false, because leaving them out means
// something else.
const BOOLEAN_WORDS: Record<string, [string, string]> = {
	autocorrect: ["off", "on"],
	contenteditable: ["false", "true"],
	draggable: ["false", "true"],
	spellcheck: ["false", "true"],
	translate: ["no", "yes"],
	value: ["false", "true"],
	writingsuggestions: ["false", "true"],
};

/**
 * @returns The attribute value for a boolean, or null if there should be no
 * attribute.
 */
export function formatBoolean(name: string, value: boolean): string | null {
	name = name.toLowerCase();
	if (/^aria[a-z-]/.test(name)) {
		return String(value);
	} else if (Object.prototype.hasOwnProperty.call(BOOLEAN_WORDS, name)) {
		return BOOLEAN_WORDS[name][Number(value)];
	}

	return value ? "" : null;
}
