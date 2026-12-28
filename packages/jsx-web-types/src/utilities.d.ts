/**
 * JSX Type Utilities
 *
 * Core type utilities for creating framework-agnostic JSX element types.
 * These utilities are used by the generated types to create properly
 * parameterized element interfaces.
 */



/**
 * Helper to find property for attribute by lowercase matching
 */
type PropertyForAttribute<AttrName, Properties> = {
	[PropName in keyof Properties]: PropName extends string
		? Lowercase<PropName> extends AttrName
			? PropName
			: never
		: never;
}[keyof Properties];

/**
 * JSXProps utility that merges DOM properties with attributes and handles children
 * @param TElement - The DOM element type (e.g., HTMLDivElement)
 * @param TAttributes - The generated attributes interface for this element
 * @param TIntrinsicAttributes - Framework's intrinsic attributes (key, ref, etc.)
 * @param TElementChildrenAttribute - Framework's children attribute definition
 * @param TPropOverrides - Framework-supplied value overrides for specific props.
 *   The web platform types `style`/`class` as strings; a framework that accepts
 *   richer values (e.g. an object `style` or a classnames-style object `class`)
 *   supplies them here rather than baking its convention into the base types.
 */
export type JSXProps<
	TElement,
	TAttributes,
	TIntrinsicAttributes,
	TElementChildrenAttribute,
	TPropOverrides = {}
> =
	// Children — accepted on every element. (We intentionally don't type void
	// elements as childless: forbidding `<br>x</br>` at the type level isn't
	// worth the machinery, and the runtime simply ignores stray children.)
	{ [K in keyof TElementChildrenAttribute]?: TElementChildrenAttribute[K] } &
	// Handle intrinsic attributes (key, ref, etc.)
	{ [K in keyof TIntrinsicAttributes]?: TIntrinsicAttributes[K] } &
	// Spec attributes. This map is *homomorphic* over TAttributes (its key set is
	// exactly `keyof TAttributes`), which is what lets TypeScript carry each
	// attribute's JSDoc through to hover/completion in editors and other LSP
	// tooling. A union-keyed map (e.g. `keyof TAttributes | keyof Props`) is
	// non-homomorphic and silently drops those doc comments, so the DOM-property
	// keys are layered in via a separate homomorphic map below.
	{
		[K in keyof TAttributes]?:
			K extends keyof TPropOverrides
				? // Framework-supplied value override for this prop. The base library
					// types every attribute/property natively (the web platform treats
					// `style`/`class` as strings); richer conventions like an object
					// `style` or a classnames-style object `class` are layered on by the
					// consuming framework via TPropOverrides, not baked in here.
					TPropOverrides[K]
				: K extends keyof JSXAbleProperties<TElement>
					? // K exists in BOTH attributes and properties - use enhanced DOM property type
						// Example: "id" exists as both attribute and property, use JSXAttributeValue<string>
						JSXAttributeValue<JSXAbleProperties<TElement>[K]>
					: // K only exists in attributes
						// check if there's a camelCase property match
						PropertyForAttribute<K, JSXAbleProperties<TElement>> extends never
						? // No camelCase property found - use original attribute type
							// Example: "title" attribute has no property match, use original string type
							TAttributes[K]
						: // We have to double-check for exhaustiveness
							PropertyForAttribute<
									K,
									JSXAbleProperties<TElement>
							  > extends keyof JSXAbleProperties<TElement>
							? // A camelCase property was found in the properties
								// Example: "tabindex" attribute should map to "tabIndex" property
								JSXAttributeValue<
									JSXAbleProperties<TElement>[PropertyForAttribute<
										K,
										JSXAbleProperties<TElement>
									>]
								>
							: // This fallback should never happen
								TAttributes[K];
	} &
	// DOM properties (camelCase forms like `className`, plus any property not also
	// surfaced as an attribute). Homomorphic over the element's properties so any
	// JSDoc on them is likewise preserved. Where a key is also an attribute, the
	// computed value matches the attribute map above, so the intersection is a
	// no-op rather than a conflict.
	{
		[K in keyof JSXAbleProperties<TElement>]?:
			K extends keyof TPropOverrides
				? TPropOverrides[K]
				: JSXAttributeValue<JSXAbleProperties<TElement>[K]>;
	};

/**
 * The values a prop accepts, given the type of the DOM property or attribute.
 * - functions (event handlers): the function
 * - numbers: numbers and strings, because width="100" is an attribute
 * - unions of specific strings: only those strings
 * - everything else: strings, numbers and booleans, which become attributes,
 *   along with whatever the property holds (e.g. srcObject)
 *
 * Booleans add or remove an attribute, and null and undefined remove it.
 */
export type JSXAttributeValue<T = unknown> =
	// null and undefined are taken out first. The conditional type distributes
	// over unions, and they would each match the last branch.
	JSXDefinedValue<NonNullable<T>> | null | undefined;

type JSXDefinedValue<T> = T extends (...args: any[]) => unknown
	? T
	: T extends number
		? number | string
		: T extends string
			? string extends T
				? string | number | boolean
				: T | boolean
			: T | string | number | boolean;

/**
 * Whether two types are identical, including their readonly modifiers.
 */
type IsIdentical<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
		? true
		: false;

/**
 * The type of an event handler property like onclick, without null.
 */
type EventHandler = (event: any, ...rest: any[]) => unknown;

/**
 * Convert DOM element interfaces to JSX-compatible property types
 *
 * This mapped type:
 * - Filters out methods but keeps event handler properties (which can be null)
 * - Filters out readonly properties, which cannot be set. The ones which have
 *   an attribute (form, list, the dimensions of SVG elements) are still props,
 *   because attributes are typed separately
 * - Filters out index signatures. The ones on form and select elements would
 *   otherwise allow any prop
 * - Filters out children property - handled by framework's ElementChildrenAttribute
 * - Makes all properties optional (JSX doesn't require all props)
 */
export type JSXAbleProperties<T> = {
	[K in keyof T as string extends K
		? never
		: number extends K
			? never
			: K extends "children"
				? never
				: T[K] extends EventHandler
					? never // Methods. Event handler properties are nullable.
					: IsIdentical<
								{[P in K]: T[P]},
								{-readonly [P in K]: T[P]}
						  > extends true
						? K
						: never]?: T[K];
};

/**
 * Utility type to create complete element props by combining attributes, properties, and framework-specific types
 * Creates unions for keys that exist in both attributes and properties (e.g., width?: number | JSXAttributeValue)
 */
export type ElementProps<
	TAttributes,
	TProperties,
	TFrameworkAttrs = {},
	TIntrinsicAttrs = {},
	TChildrenAttribute = {},
> = {
	[K in keyof TAttributes | keyof TProperties]?: K extends keyof TAttributes
		? K extends keyof TProperties
			? TProperties[K] | TAttributes[K] // Union if in both
			: TAttributes[K] // Attribute only
		: K extends keyof TProperties
			? TProperties[K] // Property only
			: never;
} & TFrameworkAttrs &
	TIntrinsicAttrs &
	Partial<TChildrenAttribute>;
