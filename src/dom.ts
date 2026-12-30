import {
	Children,
	Context,
	ElementValue,
	Portal,
	Renderer,
	RenderAdapter,
} from "./crank.js";
import {camelToKebabCase, formatStyleValue} from "./_css.js";
import {formatBoolean, getAttributeName} from "./_attrs.js";
import {fromReactName, fromReactValue, hasInnerHTML} from "./_react.js";
import {isSpecialProp} from "./_utils.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

// Node.ELEMENT_NODE and friends, inlined so this module works with DOM
// implementations which do not install the Node/Element globals.
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const DOCUMENT_NODE = 9;

function getRootDocument(root: Node | undefined): Document {
	const doc = root && root.ownerDocument;
	if (doc) {
		return doc;
	}

	if (root && root.nodeType === DOCUMENT_NODE) {
		return root as unknown as Document;
	}

	return document;
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
const writablePropertyCache = new WeakMap<Function, Map<string, boolean>>();

function isWritableProperty(element: Element, name: string): boolean {
	// Check own properties first — custom elements may define per-instance
	// writable properties via Object.defineProperty(this, ...).
	if (Object.prototype.hasOwnProperty.call(element, name)) {
		const descriptor = Object.getOwnPropertyDescriptor(element, name);
		return (
			descriptor != null &&
			(descriptor.writable === true || descriptor.set !== undefined)
		);
	}

	// For prototype-chain properties, use the cache keyed by constructor.
	const ctor = element.constructor;
	let ctorCache = writablePropertyCache.get(ctor);
	if (ctorCache !== undefined) {
		const cached = ctorCache.get(name);
		if (cached !== undefined) {
			return cached;
		}
	}

	// Walk up the prototype chain (skip the instance, already checked)
	let propOwner = Object.getPrototypeOf(element);
	while (propOwner !== null) {
		if (Object.prototype.hasOwnProperty.call(propOwner, name)) {
			break;
		}

		propOwner = Object.getPrototypeOf(propOwner);
	}

	let result = false;
	if (propOwner !== null) {
		const descriptor = Object.getOwnPropertyDescriptor(propOwner, name);
		result =
			descriptor != null &&
			(descriptor.writable === true || descriptor.set !== undefined);
	}

	if (ctorCache === undefined) {
		ctorCache = new Map();
		writablePropertyCache.set(ctor, ctorCache);
	}

	ctorCache.set(name, result);
	return result;
}

/**
 * Whether a prop is a property which a custom element defines for itself. These
 * receive every value as it is.
 */
function isCustomProperty(element: Element, name: string): boolean {
	if (!element.nodeName.includes("-")) {
		return false;
	}

	const view = element.ownerDocument.defaultView as any;
	return !(view && view.HTMLElement && name in view.HTMLElement.prototype);
}

// Properties which have a state apart from their attribute.
const STATEFUL_PROPS = new Set(["checked", "muted", "selected", "value"]);

// Properties which users and browsers change, so they are always compared with
// the DOM. Other props are skipped if they have the same value as before.
const LIVE_PROPS = new Set([
	...STATEFUL_PROPS,
	"currentTime",
	"indeterminate",
	"open",
	"playbackRate",
	"scrollLeft",
	"scrollTop",
	"volume",
]);

// Properties which have no attribute, and whose default is not empty.
const PROPERTY_DEFAULTS: Record<string, unknown> = {
	defaultPlaybackRate: 1,
	playbackRate: 1,
	preservesPitch: true,
	volume: 1,
};

// A select can only select options which it has, so its value is set after its
// children are arranged. The value is kept until there is an option for it.
const selectValues = new WeakMap<Node, {value: string; isTried: boolean}>();

// Hydration takes the options out of a select and puts them back, which would
// leave the last one selected.
const hydratedSelects = new WeakMap<
	Node,
	{value: string; selected: Array<HTMLOptionElement>}
>();

function arrangeSelect(select: HTMLSelectElement): void {
	const hydrated = hydratedSelects.get(select);
	if (hydrated) {
		hydratedSelects.delete(select);
		for (const option of hydrated.selected) {
			option.selected = true;
		}
	}

	const pending = selectValues.get(select);
	if (pending) {
		const {value, isTried} = pending;
		if (
			select.value !== value &&
			// Assigning a value which has no option would clear the choice which
			// the user made since the first try.
			(!isTried ||
				Array.from(select.options).some((option) => option.value === value))
		) {
			select.value = value;
		}

		pending.isTried = true;
		if (select.value === value) {
			selectValues.delete(select);
		}
	}
}

/**
 * Finds the most children which can stay where they are while the others are
 * moved around them, i.e. the longest increasing subsequence of their positions.
 *
 * @param oldChild - The first node which is not in place.
 * @param start - The index of the child which should be there.
 */
function findKept(
	oldChild: Node,
	children: Array<Node>,
	start: number,
): Set<Node> {
	const positions = new Map<Node, number>();
	for (let node: Node | null = oldChild; node; node = node.nextSibling) {
		positions.set(node, positions.size);
	}

	// ends[n] is the index of the child with the lowest position which ends a
	// sequence of n + 1 children, and previous[i] the one before child i in it.
	const ends: Array<number> = [];
	const endPositions: Array<number> = [];
	const previous: Array<number> = [];
	for (let i = start; i < children.length; i++) {
		const position = positions.get(children[i]);
		if (position === undefined) {
			continue;
		}

		let low = 0;
		let high = ends.length;
		if (high && endPositions[high - 1] < position) {
			low = high;
		}

		while (low < high) {
			const middle = (low + high) >> 1;
			if (endPositions[middle] < position) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}

		previous[i - start] = low ? ends[low - 1] : -1;
		ends[low] = i;
		endPositions[low] = position;
	}

	const kept = new Set<Node>();
	for (
		let i = ends.length ? ends[ends.length - 1] : -1;
		i !== -1;
		i = previous[i - start]
	) {
		kept.add(children[i]);
	}

	return kept;
}

/** Updates the choice of a select when it or one of its options was arranged. */
function arrangeSelected(tag: string | symbol, node: Node): void {
	if (tag === "select") {
		arrangeSelect(node as HTMLSelectElement);
	} else if (tag === "option") {
		// The option might be the one which its select is waiting for.
		const select = (node as Element).closest("select");
		const pending = select && selectValues.get(select);
		if (pending && pending.isTried) {
			arrangeSelect(select);
		}
	}
}

function emitHydrationWarning(
	propName: string,
	quietProps: Set<string> | undefined,
	expectedValue: any,
	actualValue: any,
	element: Element,
	displayName?: string,
) {
	const checkName = propName;
	const showName = displayName || propName;
	if (!quietProps || !quietProps.has(checkName)) {
		if (expectedValue == null || expectedValue === false) {
			console.warn(
				`Expected "${showName}" to be missing but found ${JSON.stringify(actualValue)} while hydrating:`,
				element,
			);
		} else if (expectedValue === true || expectedValue === "") {
			console.warn(
				`Expected "${showName}" to be ${expectedValue === true ? "present" : '""'} but found ${JSON.stringify(actualValue)} while hydrating:`,
				element,
			);
		} else {
			// Check if this is a URL mismatch that's actually just resolution
			const win = element.ownerDocument.defaultView;
			if (win && win.location) {
				const origin = win.location.origin;
				try {
					if (
						new URL(expectedValue, origin).href ===
						new URL(actualValue, origin).href
					) {
						// attrs which are URLs will often be resolved to their full
						// href in the DOM, so we squash these errors
						return;
					}
				} catch {
					// Not URLs, or a document like about:blank which has no origin
				}
			}
			console.warn(
				`Expected "${showName}" to be ${JSON.stringify(expectedValue)} but found ${JSON.stringify(actualValue)} while hydrating:`,
				element,
			);
		}
	}
}

// A closure in patchProp() would make every call allocate a scope for it.
function getClassNames(value: Record<string, unknown>): string {
	return Object.keys(value)
		.filter((name) => value[name])
		.join(" ");
}

/**
 * Sets the most common props of a new HTML element, which has nothing to compare
 * them with or to remove.
 *
 * @returns Whether the prop was set. The others are for patchProp().
 */
function setNewProp(element: Element, name: string, value: unknown): boolean {
	if (typeof value === "string") {
		if (name === "class") {
			if (value) {
				element.className = value;
			}

			return true;
		} else if (
			(name.startsWith("aria-") || name.startsWith("data-")) &&
			!(name in element)
		) {
			element.setAttribute(name, value);
			return true;
		}
	} else if (
		typeof value === "function" &&
		name.startsWith("on") &&
		name in element &&
		isWritableProperty(element, name)
	) {
		(element as any)[name] = value;
		return true;
	}

	return false;
}

function setNewProps(
	element: Element,
	props: Record<string, any>,
	isSVG: boolean,
	isMathML: boolean,
): void {
	for (const name in props) {
		const value = props[name];
		if (
			isSpecialProp(name) ||
			// There is no class to remove.
			(name === "class" && value == null) ||
			(!isSVG && !isMathML && setNewProp(element, name, value))
		) {
			continue;
		}

		patchProp(
			element,
			name,
			value,
			undefined,
			props,
			isSVG,
			isMathML,
			undefined,
			undefined,
			false,
		);
	}
}

function patchProp(
	element: Element,
	name: string,
	value: any,
	oldValue: any,
	props: Record<string, any>,
	isSVG: boolean,
	isMathML: boolean,
	copyProps: Set<string> | undefined,
	quietProps: Set<string> | undefined,
	isHydrating: boolean,
): void {
	if (copyProps != null && copyProps.has(name)) {
		return;
	}

	const propName = name;
	const domName = fromReactName(
		name,
		isSVG,
		typeof value === "function" || typeof oldValue === "function",
	);
	if (domName !== name) {
		if (props[domName] != null) {
			// The prop with the name in the DOM wins.
			return;
		}

		value = fromReactValue(name, value);
		oldValue = fromReactValue(name, oldValue);
		name = domName;
	}

	// handle prop:name or attr:name properties
	const colonIndex = name.indexOf(":");
	if (colonIndex !== -1) {
		const [ns, name1] = [name.slice(0, colonIndex), name.slice(colonIndex + 1)];
		switch (ns) {
			case "prop":
				if (name in props) {
					(element as any)[name1] = value;
				} else {
					// The prop was removed, so there is no value to pass on.
					patchProp(
						element,
						name1,
						undefined,
						oldValue,
						props,
						isSVG,
						isMathML,
						copyProps,
						quietProps,
						isHydrating,
					);
				}
				return;
			case "attr":
				if (typeof value === "boolean") {
					// true is kept for attributes which only have to be present
					value = formatBoolean(name1, value) || value;
				}

				if (value == null || value === false) {
					if (isHydrating && element.hasAttribute(name1)) {
						emitHydrationWarning(
							name,
							quietProps,
							value,
							element.getAttribute(name1),
							element,
						);
					}
					element.removeAttribute(name1);
					return;
				} else if (value === true) {
					if (isHydrating && !element.hasAttribute(name1)) {
						emitHydrationWarning(name, quietProps, value, null, element);
					}
					element.setAttribute(name1, "");
					return;
				}

				if (typeof value !== "string") {
					value = String(value);
				}

				if (isHydrating && element.getAttribute(name1) !== value) {
					emitHydrationWarning(
						name,
						quietProps,
						value,
						element.getAttribute(name1),
						element,
					);
				}

				element.setAttribute(name1, value);
				return;
		}
	}

	switch (name) {
		// TODO: fix hydration warnings for the style prop
		case "style": {
			const style = (element as HTMLElement | SVGElement).style;
			if (value == null || value === false) {
				if (isHydrating && style.cssText !== "") {
					emitHydrationWarning(name, quietProps, value, style.cssText, element);
				}
				// Browsers leave an empty attribute if the styles were set from
				// JavaScript and the attribute was not read since.
				if (element.hasAttribute("style")) {
					element.removeAttribute("style");
				}
			} else if (value === true) {
				if (isHydrating && style.cssText !== "") {
					emitHydrationWarning(name, quietProps, "", style.cssText, element);
				}
				element.setAttribute("style", "");
			} else if (typeof value === "string") {
				if (style.cssText !== value) {
					// TODO: Fix hydration warnings for styles
					//if (isHydrating) {
					//	emitHydrationWarning(
					//		name,
					//		quietProps,
					//		value,
					//		style.cssText,
					//		element,
					//	);
					//}

					style.cssText = value;
				}
			} else {
				if (typeof oldValue === "string") {
					// if the old value was a string, we need to clear the style
					// TODO: only clear the styles enumerated in the old value
					style.cssText = "";
				}

				// First pass: remove styles present in oldValue but not in value
				if (oldValue) {
					for (const styleName in oldValue) {
						if (value && styleName in value) continue;
						const cssName = camelToKebabCase(styleName);
						if (isHydrating && style.getPropertyValue(cssName) !== "") {
							emitHydrationWarning(
								name,
								quietProps,
								null,
								style.getPropertyValue(cssName),
								element,
								`style.${styleName}`,
							);
						}
						style.removeProperty(cssName);
					}
				}
				// Second pass: apply all styles from value
				if (value) {
					for (const styleName in value) {
						const cssName = camelToKebabCase(styleName);
						const styleValue = (value as any)[styleName];
						if (styleValue == null) {
							if (isHydrating && style.getPropertyValue(cssName) !== "") {
								emitHydrationWarning(
									name,
									quietProps,
									null,
									style.getPropertyValue(cssName),
									element,
									`style.${styleName}`,
								);
							}
							style.removeProperty(cssName);
						} else {
							const formattedValue = formatStyleValue(cssName, styleValue);
							if (style.getPropertyValue(cssName) !== formattedValue) {
								// TODO: hydration warnings for style props
								//if (isHydrating) {
								//	emitHydrationWarning(
								//		name,
								//		quietProps,
								//		formattedValue,
								//		style.getPropertyValue(cssName),
								//		element,
								//		`style.${styleName}`,
								//	);
								//}
								style.setProperty(cssName, formattedValue);
							}
						}
					}
				}
			}

			break;
		}
		case "class":
		case "className":
			if (name === "className" && "class" in props) {
				if (props.class && value) {
					console.error(
						`Both "class" and "className" set in props for <${element.localName}>. Use one or the other.`,
					);
				}

				break;
			}

			if (value === false) {
				value = null;
			}

			if (value === true) {
				if (isHydrating && element.getAttribute("class") !== "") {
					emitHydrationWarning(
						name,
						quietProps,
						"",
						element.getAttribute("class"),
						element,
					);
				}
				element.setAttribute("class", "");
			} else if (value == null) {
				if (isHydrating && element.hasAttribute("class")) {
					emitHydrationWarning(
						name,
						quietProps,
						value,
						element.getAttribute("class"),
						element,
					);
				}

				element.removeAttribute("class");
			} else if (typeof value === "object") {
				// class={{"included-class": true, "excluded-class": false}} syntax
				if (typeof oldValue === "string") {
					// if the old value was a string, we need to clear all classes
					element.setAttribute("class", "");
				}

				let shouldIssueWarning = false;
				const hydratingClasses = isHydrating
					? new Set(Array.from(element.classList))
					: undefined;
				const hydratingClassName = isHydrating
					? element.getAttribute("class")
					: undefined;

				// Two passes: removes first, then adds. This ensures that
				// overlapping classes in different keys are handled correctly.
				// e.g. {"a b": false, "b c": true} should result in "b c"
				// Remove pass: iterate oldValue for classes to remove
				if (oldValue) {
					for (const classNames in oldValue) {
						if (value && value[classNames]) continue;
						const classes = classNames.split(/\s+/).filter(Boolean);
						element.classList.remove(...classes);
					}
				}

				// Add pass: iterate value for classes to add
				if (value) {
					for (const classNames in value) {
						if (!value[classNames]) continue;
						const classes = classNames.split(/\s+/).filter(Boolean);
						element.classList.add(...classes);
						for (const className of classes) {
							if (hydratingClasses && hydratingClasses.has(className)) {
								hydratingClasses.delete(className);
							} else if (isHydrating) {
								shouldIssueWarning = true;
							}
						}
					}
				}

				if (
					shouldIssueWarning ||
					(hydratingClasses && hydratingClasses.size > 0)
				) {
					emitHydrationWarning(
						name,
						quietProps,
						getClassNames(value),
						hydratingClassName || "",
						element,
					);
				}
			} else if (!isSVG && !isMathML) {
				// Reading from the DOM is as slow as writing, so it is only done if the
				// value might be there already.
				if (
					(value && value !== oldValue && !isHydrating) ||
					element.className !== value
				) {
					if (isHydrating) {
						emitHydrationWarning(
							name,
							quietProps,
							value,
							element.className,
							element,
						);
					}
					element.className = value;
				}
			} else if (element.getAttribute("class") !== value) {
				if (isHydrating) {
					emitHydrationWarning(
						name,
						quietProps,
						value,
						element.getAttribute("class"),
						element,
					);
				}
				element.setAttribute("class", value as string);
			}
			break;
		case "innerHTML":
			if (value !== oldValue) {
				value = value == null || value === false ? "" : value;
				if (isHydrating) {
					// The browser might not print the HTML the way it was written.
					const expected = element.cloneNode(false) as Element;
					expected.innerHTML = value;
					if (expected.innerHTML === element.innerHTML) {
						break;
					}

					emitHydrationWarning(
						name,
						quietProps,
						value,
						element.innerHTML,
						element,
					);
				}
				element.innerHTML = value;
			}

			break;
		case "htmlFor":
			if ("for" in props) break;
			if (value == null || value === false) {
				element.removeAttribute("for");
			} else {
				element.setAttribute("for", String(value === true ? "" : value));
			}
			break;
		default: {
			const attrName = getAttributeName(name);
			const isWritable = name in element && isWritableProperty(element, name);
			const isCustom =
				isWritable &&
				(value == null || typeof value === "boolean") &&
				isCustomProperty(element, name);
			let isPresence = false;
			if (
				typeof value === "boolean" &&
				!isCustom &&
				!(isWritable && typeof (element as any)[name] === "boolean")
			) {
				isPresence = value && formatBoolean(attrName, value) === "";
				value = formatBoolean(attrName, value);
			}

			if (name === "value" && element.nodeName.toLowerCase() === "select") {
				patchSelectValue(
					element as HTMLSelectElement,
					value,
					quietProps,
					isHydrating,
				);
				return;
			} else if (value == null && !isCustom) {
				const alias = findAlias(props, propName, attrName, isSVG);
				// A default has an attribute of its own next to the current state.
				const isDefault = /^default[A-Z]/.test(name) && isWritable;
				if (alias !== undefined && (oldValue == null || !isDefault)) {
					// The attribute belongs to the other prop.
					if (oldValue != null && STATEFUL_PROPS.has(name) && isWritable) {
						(element as any)[name] = props[alias];
					}

					return;
				}

				unsetProp(
					element,
					name,
					attrName,
					value,
					oldValue,
					quietProps,
					isHydrating,
				);
				return;
			}

			// try to set the property directly
			if (
				!isPresence &&
				isWritable &&
				// boolean properties will coerce strings, but sometimes they map to
				// enumerated attributes, where truthy strings ("false", "no") map to
				// falsy properties, so we force using setAttribute.
				!(
					typeof value === "string" &&
					typeof (element as any)[name] === "boolean"
				)
			) {
				// For URL properties like src and href, the DOM property returns the
				// resolved absolute URL. We need to resolve the prop value the same way
				// to compare correctly.
				if (typeof value === "function" && value !== oldValue) {
					// Reading a listener is as slow as setting it.
					(element as any)[name] = value;
					return;
				}

				let domValue = (element as any)[name];
				let propValue = value;
				if (
					(name === "src" || name === "href") &&
					typeof value === "string" &&
					typeof domValue === "string"
				) {
					try {
						propValue = new URL(value, element.baseURI).href;
					} catch {
						// Invalid URL, use original value for comparison
					}
				}

				if (propValue !== domValue || oldValue === undefined) {
					if (
						isHydrating &&
						typeof (element as any)[name] === "string" &&
						(element as any)[name] !== value &&
						// The server prints the value and not the default.
						!(name === "defaultValue" && props.value != null)
					) {
						emitHydrationWarning(
							name,
							quietProps,
							value,
							(element as any)[name],
							element,
						);
					}
					// if the property is writable, assign it directly
					if (isHydrating && name === "defaultValue" && props.value != null) {
						// An input which was not edited reads as its default, and the
						// value from the server has yet to be compared.
						const current = (element as any).value;
						(element as any)[name] = value;
						(element as any).value = current;
					} else {
						(element as any)[name] = value;
					}
				}

				return;
			}

			if (typeof value === "function") {
				console.error(
					`Function passed to "${name}", which is not a property of the element:`,
					element,
				);
				return;
			} else if (typeof value !== "string") {
				value = String(value);
			}

			if (
				(value !== oldValue && !isHydrating) ||
				element.getAttribute(attrName) !== value
			) {
				if (isHydrating) {
					emitHydrationWarning(
						name,
						quietProps,
						value,
						element.getAttribute(attrName),
						element,
					);
				}

				element.setAttribute(attrName, value as any);
			}
		}
	}
}

/**
 * @returns The name of another prop which has a value and sets the same
 * attribute.
 */
function findAlias(
	props: Record<string, any>,
	propName: string,
	attrName: string,
	isSVG: boolean,
): string | undefined {
	attrName = attrName.toLowerCase();
	for (const name in props) {
		if (
			name !== propName &&
			!isSpecialProp(name) &&
			props[name] != null &&
			getAttributeName(
				fromReactName(name, isSVG, typeof props[name] === "function"),
			).toLowerCase() === attrName
		) {
			return name;
		}
	}
}

/**
 * Makes an element what it would be if the prop had never been set.
 */
function unsetProp(
	element: Element,
	name: string,
	attrName: string,
	value: null | undefined,
	oldValue: unknown,
	quietProps: Set<string> | undefined,
	isHydrating: boolean,
): void {
	const hasAttribute = element.hasAttribute(attrName);
	if (hasAttribute) {
		if (isHydrating) {
			emitHydrationWarning(
				name,
				quietProps,
				value,
				element.getAttribute(attrName),
				element,
			);
		}

		element.removeAttribute(attrName);
	}

	// Most properties follow their attribute. The others are reset, if there was
	// a value to reset. Other numbers, like currentTime, are left alone.
	if (
		oldValue != null &&
		(!hasAttribute || STATEFUL_PROPS.has(name)) &&
		name in element &&
		isWritableProperty(element, name)
	) {
		const domValue = (element as any)[name];
		if (Object.prototype.hasOwnProperty.call(PROPERTY_DEFAULTS, name)) {
			(element as any)[name] = PROPERTY_DEFAULTS[name];
		} else if (typeof domValue === "string") {
			// contentEditable always follows its attribute, and "" is an error.
			if (domValue !== "" && name !== "contentEditable") {
				(element as any)[name] = "";
				// Properties like type have a default which is not empty.
				element.removeAttribute(attrName);
			}
		} else if (typeof domValue === "boolean") {
			if (domValue) {
				(element as any)[name] = false;
				element.removeAttribute(attrName);
			}
		} else if (typeof domValue !== "number") {
			(element as any)[name] = null;
		}
	}
}

function patchSelectValue(
	select: HTMLSelectElement,
	value: unknown,
	quietProps: Set<string> | undefined,
	isHydrating: boolean,
): void {
	if (value == null) {
		selectValues.delete(select);
		return;
	}

	const hydrated = hydratedSelects.get(select);
	if (isHydrating && hydrated && hydrated.value !== String(value)) {
		emitHydrationWarning("value", quietProps, value, hydrated.value, select);
	}

	selectValues.set(select, {value: String(value), isTried: false});
	if (!isHydrating && select.value !== String(value)) {
		// The children might not be arranged, for instance if they are copied.
		select.value = String(value);
	}
}

function isLiveProp(name: string): boolean {
	return LIVE_PROPS.has(name) || name.startsWith("prop:");
}

export const adapter: Partial<RenderAdapter<Node, string, Node>> = {
	scope({
		scope: xmlns,
		tag,
		props,
		root,
	}: {
		scope: string | undefined;
		tag: string | symbol;
		props: Record<string, any>;
		root: Node | undefined;
	}): string | undefined {
		switch (tag) {
			case Portal: {
				const ns =
					root && root.nodeType === ELEMENT_NODE
						? (root as Element).namespaceURI
						: null;
				xmlns =
					ns === SVG_NAMESPACE
						? SVG_NAMESPACE
						: ns === MATHML_NAMESPACE
							? MATHML_NAMESPACE
							: undefined;
				break;
			}
			case "svg":
				xmlns = SVG_NAMESPACE;
				break;
			case "math":
				xmlns = MATHML_NAMESPACE;
				break;
			case "foreignObject":
				xmlns = undefined;
				break;
		}

		return props.xmlns || xmlns;
	},

	create({
		tag,
		tagName,
		props,
		scope,
		root,
	}: {
		tag: string | symbol;
		tagName: string;
		props: Record<string, any>;
		scope: string | undefined;
		root: Node | undefined;
	}): Node {
		let xmlns = scope;
		if (typeof tag !== "string") {
			throw new Error(`Unknown tag: ${tagName}`);
		} else if (tag.length === 3 && tag.toLowerCase() === "svg") {
			xmlns = SVG_NAMESPACE;
		} else if (tag.length === 4 && tag.toLowerCase() === "math") {
			xmlns = MATHML_NAMESPACE;
		} else if (tag === "foreignObject") {
			xmlns = SVG_NAMESPACE;
		}

		const doc = getRootDocument(root);
		const element = xmlns
			? doc.createElementNS(xmlns, tag)
			: doc.createElement(tag);
		setNewProps(
			element,
			props,
			scope === SVG_NAMESPACE || tag === "foreignObject",
			scope === MATHML_NAMESPACE,
		);
		return element;
	},

	adopt({
		tag,
		tagName,
		node,
		props,
		scope,
		root,
	}: {
		tag: string | symbol;
		tagName: string;
		node: Node | undefined;
		props: Record<string, any>;
		scope: string | undefined;
		root: Node | undefined;
	}): Array<Node> | undefined {
		if (typeof tag !== "string" && tag !== Portal) {
			throw new Error(`Unknown tag: ${tagName}`);
		}

		const doc = getRootDocument(root);
		if (
			node === doc.body ||
			node === doc.head ||
			node === doc.documentElement ||
			node === doc
		) {
			console.warn(
				`Hydrating ${node.nodeName.toLowerCase()} is discouraged as it is destructive and may remove unknown nodes.`,
			);
		}

		if (
			node == null ||
			(typeof tag === "string" &&
				(node.nodeType !== ELEMENT_NODE ||
					tag.toLowerCase() !== (node as Element).tagName.toLowerCase()))
		) {
			console.warn(`Expected <${tagName}> while hydrating but found: `, node);
			return;
		}

		if (tag === "select") {
			const select = node as HTMLSelectElement;
			hydratedSelects.set(select, {
				value: select.value,
				selected: Array.from(select.options).filter(
					(option) => option.selected,
				),
			});
		} else if (
			hasInnerHTML(props) ||
			(tag === "textarea" &&
				(props.value != null || props.defaultValue != null))
		) {
			// What is in the element comes from a prop and not from children.
			return [];
		} else if (
			typeof tag === "string" &&
			tag.includes("-") &&
			scope === undefined &&
			props.children == null
		) {
			// A custom element which is not passed children renders its own, so
			// what is in it is not for this tree to remove.
			return [];
		}

		return Array.from(node.childNodes);
	},

	patch({
		tag,
		node,
		props,
		oldProps,
		scope: xmlns,
		copyProps,
		quietProps,
		isHydrating,
	}: {
		tag: string | symbol;
		node: Node;
		tagName: string;
		props: Record<string, any>;
		oldProps: Record<string, any> | undefined;
		scope: string | undefined;
		root: Node | undefined;
		copyProps: Set<string> | undefined;
		quietProps: Set<string> | undefined;
		isHydrating: boolean;
	}): void {
		const element = node as Element;
		const isSVG = xmlns === SVG_NAMESPACE || tag === "foreignObject";
		const isMathML = xmlns === MATHML_NAMESPACE;
		// First pass: iterate oldProps to handle removals
		let isUnsetting = false;
		if (oldProps) {
			// V8 is much slower at reading the other props in a for...in loop here.
			for (const name of Object.keys(oldProps)) {
				if (isSpecialProp(name)) continue;
				if (props[name] == null && oldProps[name] != null) {
					isUnsetting = true;
				}

				if (props[name] !== undefined || name in props) continue;
				// A class which is null still takes the place of className.
				isUnsetting = true;
				patchProp(
					element,
					name,
					undefined,
					oldProps[name],
					props,
					isSVG,
					isMathML,
					copyProps,
					quietProps,
					isHydrating,
				);
			}
		}
		// Second pass: iterate props to handle additions and updates
		for (let name in props) {
			if (isSpecialProp(name)) continue;
			const value = props[name];
			if (
				oldProps &&
				value === oldProps[name] &&
				// Objects might have been mutated.
				(typeof value !== "object" || value === null) &&
				// Another prop might have set the same attribute.
				!isUnsetting &&
				!isLiveProp(name)
			) {
				continue;
			}

			patchProp(
				element,
				name,
				value,
				oldProps ? oldProps[name] : undefined,
				props,
				isSVG,
				isMathML,
				copyProps,
				quietProps,
				isHydrating,
			);
		}
	},

	isLiveProp,

	arrange({
		tag,
		node,
		props,
		children,
		oldProps,
		isArranged,
	}: {
		tag: string | symbol;
		node: Node;
		props: Record<string, any>;
		children: Array<Node>;
		oldProps: Record<string, any> | undefined;
		isArranged: boolean;
		root: Node | undefined;
	}): void {
		if (tag === Portal && (node == null || typeof node.nodeType !== "number")) {
			throw new TypeError(
				`<Portal> root is not a node. Received: ${String(node)}`,
			);
		}

		if (
			(!isArranged || (oldProps && hasInnerHTML(oldProps))) &&
			!hasInnerHTML(props)
		) {
			let oldChild = node.firstChild;
			let kept: Set<Node> | undefined;
			for (let i = 0; i < children.length; i++) {
				const newChild = children[i];
				if (
					oldChild &&
					oldChild !== newChild &&
					!kept &&
					i + 1 < children.length &&
					children[i + 1] === oldChild.nextSibling
				) {
					// A single child is replaced, or moved to somewhere after this.
					const next: ChildNode | null = oldChild.nextSibling;
					node.insertBefore(newChild, next);
					oldChild = next;
					continue;
				}

				if (oldChild && oldChild !== newChild && newChild.parentNode === node) {
					kept = kept || findKept(oldChild, children, i);
					if (kept.has(newChild)) {
						// The nodes before this one are moved when they are reached.
						while (oldChild && oldChild !== newChild) {
							oldChild = oldChild.nextSibling;
						}
					}
				}

				if (oldChild === newChild) {
					// the child is already in the right place, so we can skip it
					oldChild = oldChild.nextSibling;
				} else {
					node.insertBefore(newChild, oldChild);
				}
			}
		}

		arrangeSelected(tag, node);
	},
	insert({
		tag,
		node,
		props,
		children,
		previous,
	}: {
		tag: string | symbol;
		node: Node;
		props: Record<string, any>;
		children: Array<Node>;
		previous: Node | undefined;
	}): void {
		if (!hasInnerHTML(props)) {
			let next = previous ? previous.nextSibling : node.firstChild;
			for (const child of children) {
				if (child === next) {
					next = next.nextSibling;
				} else {
					node.insertBefore(child, next);
				}
			}
		}

		arrangeSelected(tag, node);
	},

	remove({
		node,
		parentNode,
		isNested,
	}: {
		node: Node;
		parentNode: Node;
		isNested: boolean;
		root: Node | undefined;
	}): void {
		if (!isNested && node.parentNode === parentNode) {
			parentNode.removeChild(node);
		}
	},

	removeAll({
		nodes,
		parentNode,
	}: {
		nodes: Array<Node>;
		parentNode: Node;
		root: Node | undefined;
	}): void {
		if (
			nodes.length > 1 &&
			parentNode.childNodes.length === nodes.length &&
			nodes.every((node) => node.parentNode === parentNode)
		) {
			parentNode.textContent = "";
			return;
		}

		for (const node of nodes) {
			if (node.parentNode === parentNode) {
				parentNode.removeChild(node);
			}
		}
	},

	text({
		value,
		oldNode,
		hydrationNodes,
		root,
	}: {
		value: string;
		hydrationNodes: Array<Node> | undefined;
		oldNode: Node | undefined;
		root: Node | undefined;
	}): Node {
		if (hydrationNodes != null) {
			let node = hydrationNodes.shift();
			if (!node || node.nodeType !== TEXT_NODE) {
				console.warn(`Expected "${value}" while hydrating but found:`, node);
			} else {
				// value is a text node, check if it matches the expected text
				const textData = (node as Text).data;
				if (textData.length > value.length) {
					if (textData.startsWith(value)) {
						// the text node is longer than the expected text, so we
						// reuse the existing text node, but truncate it and unshift the rest
						(node as Text).data = value;
						hydrationNodes.unshift(
							getRootDocument(root).createTextNode(
								textData.slice(value.length),
							),
						);

						return node;
					}
				} else if (textData === value) {
					return node;
				}

				// We log textData and not node because node will be mutated
				console.warn(
					`Expected "${value}" while hydrating but found:`,
					JSON.stringify(textData),
				);
				oldNode = node;
			}
		}

		if (oldNode != null) {
			if ((oldNode as Text).data !== value) {
				(oldNode as Text).data = value;
			}

			return oldNode;
		}

		return getRootDocument(root).createTextNode(value);
	},

	raw({
		value,
		scope: xmlns,
		hydrationNodes,
		root,
	}: {
		value: string | Node;
		scope: string | undefined;
		hydrationNodes: Array<Node> | undefined;
		root: Node | undefined;
	}): ElementValue<Node> {
		let nodes: Array<Node>;
		if (typeof value === "string") {
			const doc = getRootDocument(root);
			const el =
				xmlns == null
					? doc.createElement("div")
					: xmlns === SVG_NAMESPACE
						? doc.createElementNS(xmlns, "svg")
						: doc.createElementNS(xmlns, "math");
			el.innerHTML = value;
			nodes = Array.from(el.childNodes);
		} else {
			nodes = value == null ? [] : Array.isArray(value) ? [...value] : [value];
		}

		if (hydrationNodes != null) {
			for (let i = 0; i < nodes.length; i++) {
				const node = nodes[i];
				// check if node is equal to the next node in the hydration array
				const hydrationNode = hydrationNodes.shift();
				if (
					hydrationNode &&
					typeof hydrationNode === "object" &&
					typeof hydrationNode.nodeType === "number" &&
					node.isEqualNode(hydrationNode as Node)
				) {
					nodes[i] = hydrationNode as Node;
				} else {
					console.warn(
						`Expected <Raw value="${String(value)}"> while hydrating but found:`,
						hydrationNode,
					);
				}
			}
		}

		return nodes.length === 0
			? undefined
			: nodes.length === 1
				? nodes[0]
				: nodes;
	},
};

export class DOMRenderer extends Renderer<Node, string, Element> {
	constructor() {
		super(adapter);
	}

	render(
		children: Children,
		root: Element,
		ctx?: Context,
	): Promise<ElementValue<Node>> | ElementValue<Node> {
		validateRoot(root);
		return super.render(children, root, ctx);
	}

	hydrate(
		children: Children,
		root: Element,
		ctx?: Context,
	): Promise<ElementValue<Node>> | ElementValue<Node> {
		validateRoot(root);
		return super.hydrate(children, root, ctx);
	}
}

function validateRoot(root: unknown): asserts root is Element {
	if (
		root == null ||
		(typeof root === "object" && typeof (root as any).nodeType !== "number")
	) {
		throw new TypeError(`Render root is not a node. Received: ${String(root)}`);
	} else if ((root as Node).nodeType !== ELEMENT_NODE) {
		throw new TypeError(
			`Render root must be an element node. Received: ${String(root)}`,
		);
	}
}

export const renderer = new DOMRenderer();

declare global {
	module Crank {
		interface EventMap extends GlobalEventHandlersEventMap {}
	}
}
