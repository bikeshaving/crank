import {
	CustomEventTarget,
	addEventTargetDelegates,
	clearEventListeners,
	removeEventTargetDelegates,
} from "./event-target.js";
import {
	arrayify,
	isIteratorLike,
	isPromiseLike,
	markStart,
	measureMark,
	safeRace,
	setProfiling,
	unwrap,
	wrap,
} from "./_utils.js";

const NOOP = (): undefined => {};

/**
 * A type which represents all valid values for an element tag.
 */
export type Tag = string | symbol | Component;

function getTagName(tag: Tag): string {
	return typeof tag === "function"
		? tag.name || "Anonymous"
		: typeof tag === "string"
			? tag
			: // tag is symbol, using else branch to avoid typeof tag === "symbol"
				tag.description || "Anonymous";
}

/**
 * A helper type to map the tag of an element to its expected props.
 *
 * @template TTag - The tag associated with the props. Can be a string, symbol
 * or a component function.
 */
export type TagProps<TTag extends Tag> = TTag extends string
	? JSX.IntrinsicElements[TTag]
	: TTag extends Component<infer TProps>
		? TProps & JSX.IntrinsicAttributes
		: Record<string, unknown> & JSX.IntrinsicAttributes;

/**
 * Describes all valid values of an element tree, excluding iterables.
 *
 * Arbitrary objects can also be safely rendered, but will be converted to a
 * string using the toString() method. We exclude them from this type to catch
 * potential mistakes.
 */
export type Child = Element | string | number | boolean | null | undefined;

/**
 * An arbitrarily nested iterable of Child values.
 *
 * We use a recursive interface here rather than making the Children type
 * directly recursive because recursive type aliases were added in TypeScript
 * 3.7.
 *
 * You should avoid referencing this type directly, as it is mainly exported to
 * prevent TypeScript errors.
 */
export interface ChildIterable extends Iterable<Child | ChildIterable> {}

/**
 * Describes all valid values for an element tree, including arbitrarily nested
 * iterables of such values.
 *
 * This type can be used to represent the type of the children prop for an
 * element or the return/yield type of a component.
 */
export type Children = Child | ChildIterable;

/**
 * Represents all functions which can be used as a component.
 *
 * @template [TProps=*] - The expected props for the component.
 */
export type Component<TProps extends Record<string, unknown> = any> = (
	this: Context<TProps>,
	props: TProps,
	ctx: Context<TProps>,
) =>
	| Children
	| PromiseLike<Children>
	// The return type of iterators must include void because TypeScript will
	// infer generators which return implicitly as having a void return type.
	| Iterator<Children, Children | void, any>
	| AsyncIterator<Children, Children | void, any>;

/*** SPECIAL TAGS ***/
/**
 * A special tag for grouping multiple children within the same parent.
 *
 * All non-string iterables which appear in the element tree are implicitly
 * wrapped in a fragment element.
 *
 * This tag is just the empty string, and you can use the empty string in
 * createElement calls or transpiler options directly to avoid having to
 * reference this export.
 */
export const Fragment = "";
export type Fragment = typeof Fragment;

// TODO: We assert the following symbol tags as Components because TypeScript
// support for symbol tags in JSX doesn't exist yet.
// https://github.com/microsoft/TypeScript/issues/38367

/**
 * A special tag for rendering into a new root node via a root prop.
 *
 * This tag is useful for creating element trees with multiple roots, for
 * things like modals or tooltips.
 *
 * Renderer.prototype.render() implicitly wraps top-level in a Portal element
 * with the root set to the second argument passed in.
 */
export const Portal = Symbol.for("crank.Portal") as unknown as Component<{
	root?: object;
}> &
	symbol;
export type Portal = typeof Portal;

/**
 * A special tag which preserves whatever was previously rendered in the
 * element's position.
 *
 * Copy elements are useful for when you want to prevent a subtree from
 * rerendering as a performance optimization. Copy elements can also be keyed,
 * in which case the previously rendered keyed element will be copied.
 */
export const Copy = Symbol.for("crank.Copy") as unknown as Component<{}> &
	symbol;
export type Copy = typeof Copy;

/**
 * A special tag for rendering text nodes.
 *
 * Strings in the element tree are implicitly wrapped in a Text element with
 * value set to the string.
 */
export const Text = Symbol.for("crank.Text") as unknown as Component<{
	value: string;
}> &
	symbol;
export type Text = typeof Text;

/** A special tag for injecting raw nodes or strings via a value prop. */
export const Raw = Symbol.for("crank.Raw") as unknown as Component<{
	value: string | object;
}> &
	symbol;
export type Raw = typeof Raw;

/**
 * A type to keep track of keys. Any value can be a key, though null and
 * undefined are ignored.
 */
type Key = unknown;

type ChildrenIteratorResult = IteratorResult<Children, Children | void>;

const ElementSymbol = Symbol.for("crank.Element");

// To maximize compatibility between Crank versions, starting with 0.2.0, any
// changes to the Element properties will be considered a breaking change.
export interface Element<TTag extends Tag = Tag> {
	/**
	 * @internal
	 * A unique symbol to identify elements as elements across versions and
	 * realms, and to protect against basic injection attacks.
	 * https://overreacted.io/why-do-react-elements-have-typeof-property/
	 *
	 * This property is defined on the element prototype rather than per
	 * instance, because it is the same for every Element.
	 */
	$$typeof: typeof ElementSymbol;

	/**
	 * The tag of the element. Can be a string, symbol or function.
	 */
	tag: TTag;

	/**
	 * An object containing the "properties" of an element. These correspond to
	 * the attribute syntax from JSX.
	 */
	props: TagProps<TTag>;
}

/**
 * Elements are the basic building blocks of Crank applications. They are
 * JavaScript objects which are interpreted by special classes called renderers
 * to produce and manage stateful nodes.
 *
 * @template {Tag} [TTag=Tag] - The type of the tag of the element.
 *
 * @example
 * // specific element types
 * let div: Element<"div">;
 * let portal: Element<Portal>;
 * let myEl: Element<MyComponent>;
 *
 * // general element types
 * let host: Element<string | symbol>;
 * let component: Element<Component>;
 *
 * Typically, you use a helper function like createElement to create elements
 * rather than instatiating this class directly.
 */
export class Element<TTag extends Tag = Tag> {
	constructor(tag: TTag, props: TagProps<TTag>) {
		this.tag = tag;
		this.props = props;
	}
}

// See Element interface
Element.prototype.$$typeof = ElementSymbol;

export function isElement(value: any): value is Element {
	return value != null && value.$$typeof === ElementSymbol;
}

/**
 * Creates an element with the specified tag, props and children.
 *
 * This function is usually used as a transpilation target for JSX transpilers,
 * but it can also be called directly. It assigns the children prop according to
 * any additional arguments passed to the function.
 */
export function createElement<TTag extends Tag>(
	tag: TTag,
	props?: TagProps<TTag> | null | undefined,
	...children: Array<unknown>
): Element<TTag> {
	if (props == null) {
		props = {} as TagProps<TTag>;
	}

	// Spread into a fresh object rather than mutating the caller's props, but only
	// when there are children to assign. Mutating breaks callers that reuse a
	// props object across calls (e.g. proxy-based hyperscript DSLs). (#356)
	if (children.length > 1) {
		props = {...(props as TagProps<TTag>), children};
	} else if (children.length === 1) {
		props = {...(props as TagProps<TTag>), children: children[0]};
	}

	return new Element(tag, props as TagProps<TTag>);
}

/**
 * Provides dynamic tag functions for creating elements.
 *
 * Accessing a property returns a function that calls `createElement`
 * with the property name as the tag name.
 *
 * @example
 * tags.div({ class: "foo" }, "Hello");
 */
export const tags = new Proxy(
	Object.create(null) as Record<
		string,
		(
			props?: Record<string, unknown> | null | undefined,
			...children: Array<unknown>
		) => Element<string>
	>,
	{
		get(target, tag: string | symbol) {
			if (typeof tag === "symbol" || tag === "then") {
				return undefined;
			}

			if (!(tag in target)) {
				target[tag] = (
					props?: Record<string, unknown> | null | undefined,
					...children: Array<unknown>
				) => createElement(tag, props, ...children);
			}

			return target[tag];
		},
	},
);

/**
 * Creates an element from a hyperscript selector like `"div#app.card"`.
 *
 * The selector is a tag name followed by any number of `#id` and `.class`
 * parts. The tag name defaults to `div` when omitted, so `h(".card")` is a
 * div with the class `card`. Classes from the selector are joined with any
 * `class` prop. Components and symbol tags are passed straight to
 * createElement.
 *
 * @example
 * h("div#app.card.wide", {title: "Hello"}, h("p", null, "World"));
 */
export function h(
	selector: Tag,
	props?: Record<string, unknown> | null | undefined,
	...children: Array<unknown>
): Element {
	if (typeof selector !== "string") {
		return createElement(selector, props, ...children);
	}

	let tag = "";
	let id: string | undefined;
	const classes: Array<string> = [];
	let i = 0;
	while (i < selector.length) {
		const start = i;
		const ch = selector[i];
		if (ch === "#" || ch === ".") {
			i++;
		}

		while (i < selector.length && selector[i] !== "#" && selector[i] !== ".") {
			i++;
		}

		const part = selector.slice(start + (ch === "#" || ch === "." ? 1 : 0), i);
		if (ch === "#") {
			id = part;
		} else if (ch === ".") {
			if (part) {
				classes.push(part);
			}
		} else {
			tag = part;
		}
	}

	if (!tag) {
		tag = "div";
	}

	if (id === undefined && !classes.length) {
		return createElement(tag, props, ...children);
	}

	const props1: Record<string, unknown> = {...props};
	if (id !== undefined && props1.id === undefined) {
		props1.id = id;
	}

	if (classes.length) {
		// className is an alias for class, so merge it rather than leave both
		// props set, which renderers resolve by ignoring className.
		let cls = props1.class;
		if (cls == null && props1.className != null) {
			cls = props1.className;
			delete props1.className;
		}

		const selectorClass = classes.join(" ");
		if (typeof cls === "object" && cls !== null) {
			// class={{active: true}} syntax
			props1.class = {[selectorClass]: true, ...cls};
		} else {
			props1.class = cls ? selectorClass + " " + cls : selectorClass;
		}
	}

	return createElement(tag, props1, ...children);
}

/** Clones a given element, shallowly copying the props object. */
export function cloneElement<TTag extends Tag>(
	el: Element<TTag>,
): Element<TTag> {
	if (!isElement(el)) {
		throw new TypeError(`Cannot clone non-element: ${String(el)}`);
	}

	return new Element(el.tag, {...el.props});
}

/*** ELEMENT UTILITIES ***/

// WHAT ARE WE DOING TO THE CHILDREN???
/**
 * All values in the element tree are narrowed from the union in Child to
 * NarrowedChild during rendering, to simplify element diffing.
 */
type NarrowedChild = Element | string | undefined;

function narrow(value: Children): NarrowedChild {
	if (typeof value === "boolean" || value == null) {
		return;
	} else if (typeof value === "string" || isElement(value)) {
		return value;
	} else if (typeof (value as any)[Symbol.iterator] === "function") {
		return createElement(Fragment, null, value);
	}

	return value.toString();
}

/**
 * A helper type which repesents all possible rendered values of an element.
 *
 * @template TNode - The type of node produced by the associated renderer.
 *
 * When asking the question, what is the "value" of a specific element, the
 * answer varies depending on the tag:
 *
 * For intrinsic elements, the value is the node created for the element, e.g.
 * the DOM node in the case of the DOMRenderer.
 *
 * For portals, the value is undefined, because a Portal element's root and
 * children are opaque to its parent.
 *
 * For component or fragment elements the value can be a node or an array of
 * nodes, depending on how many children they have.
 */
export type ElementValue<TNode> = Array<TNode> | TNode | undefined;

/*** RETAINER FLAGS ***/

/*** RETAINER FLAGS ***/
const DidDiff = 1 << 0;
const DidCommit = 1 << 1;
const IsScheduling = 1 << 2;
const IsSchedulingFallback = 1 << 3;
const IsUnmounted = 1 << 4;

/** Set while children are matched, on old children which have moved. */
const IsNext = 1 << 5;

/**
 * A flag for a child which is shown though it is not in the shown version,
 * because its replacement is scheduling or its async cleanup has not settled.
 */
const IsHeld = 1 << 6;

/**
 * A flag for a retainer which is new, whose element or children have changed
 * since it was last committed, or which contains such a retainer.
 */
const NeedsCommit = 1 << 7;

/** A flag for a retainer whose props might have changed since its last commit. */
const NeedsPatch = 1 << 8;

/**
 * A flag for a host whose child nodes might have been added, moved or removed
 * since they were last arranged.
 */
const NeedsArrange = 1 << 9;

/** A flag for a retainer whose element was matched but not diffed yet. */
const NeedsDiff = 1 << 10;

/*** COMPONENT FLAGS ***/
const IsUpdating = 1 << 0;
const IsExecuting = 1 << 1;
const IsRefreshing = 1 << 2;

// TODO: Is this flag still necessary or can we use IsUnmounted?
const IsErrored = 1 << 3;

/** Set if the iterator of a component is an async generator. */
const IsAsyncGen = 1 << 4;
const IsInForOfLoop = 1 << 5;
const IsInForAwaitOfLoop = 1 << 6;
const NeedsToYield = 1 << 7;
const PropsAvailable = 1 << 8;
const IsSchedulingRefresh = 1 << 9;

/**
 * A flag which indicates that refresh() was called while a run of the
 * component was already in flight, meaning the in-flight run's yielded
 * children are stale before they have committed.
 */
const IsSupersededByRefresh = 1 << 10;

/**
 * What a commit which is following a diff rejects with when it stops: part of
 * the diff failed, or part of the tree was diffed again under it. renderRoot()
 * commits the tree when the diff as a whole settles instead.
 */
const ABANDONED = new Error("Commit abandoned");
ABANDONED.name = "AbortError";

function abandon(): never {
	throw ABANDONED;
}

function getFlag(target: {f: number}, flag: number): boolean {
	return !!(target.f & flag);
}

function setFlag(target: {f: number}, flag: number, value = true): void {
	if (value) {
		target.f |= flag;
	} else {
		target.f &= ~flag;
	}
}

/**
 * @internal
 * Retainers are objects which act as the internal representation of elements,
 * mirroring the element tree.
 */
class Retainer<TNode, TScope = unknown> {
	/** A bitmask. See RETAINER FLAGS above. */
	declare f: number;
	declare el: Element;
	declare ctx: ContextState<TNode, TScope, any> | undefined;
	declare parent: Retainer<TNode, TScope> | undefined;
	/**
	 * The first child. The children which were replaced stay linked until they are
	 * pruned, so check isShown() or the mask when reading them.
	 */
	declare children: Retainer<TNode, TScope> | undefined;
	/**
	 * The next child in the chain. Children which were replaced stay in front of
	 * their replacement, so they can be shown until it is ready.
	 */
	declare fallback: Retainer<TNode, TScope> | undefined;
	/** The position among the children of the parent, counting empty ones. */
	declare index: number;
	/**
	 * A bitmask of the versions of the parent's children which this retainer is
	 * in. Bit 0 is the version which is shown, the next bits are pending versions,
	 * and the bits above the latest version repeat it. Therefore, it is negative
	 * if the retainer is in the latest version, -1 if it is in all of them, and 0
	 * if it is in none.
	 */
	declare mask: number;
	// This is only assigned for host, text and raw elements.
	declare value: ElementValue<TNode> | undefined;
	declare scope: TScope | undefined;
	// This is only assigned for host and raw elements.
	declare oldProps: Record<string, any> | undefined;
	declare pendingDiff: Promise<undefined> | undefined;
	// A pendingDiff resolver. The argument is only used for thenable adoption,
	// and one call site resolves with an array of diffs. It is only defined
	// while pendingDiff is pending. See isDiffing().
	declare onNextDiff: ((diff: unknown) => void) | undefined;
	/**
	 * Set while the children which are shown are not the latest children. The
	 * first version is the one which was last committed. See mask.
	 */
	declare versions: Array<Version> | undefined;
	/**
	 * The text of a host whose only child is text, which does not get a retainer
	 * of its own.
	 */
	declare text: string | undefined;
	declare textNode: TNode | undefined;

	constructor(el: Element, parent: Retainer<TNode, TScope> | undefined) {
		this.f = NeedsCommit | NeedsPatch | NeedsArrange;
		this.el = el;
		this.ctx = undefined;
		this.parent = parent;
		this.children = undefined;
		this.fallback = undefined;
		this.index = 0;
		this.mask = -1;
		this.value = undefined;
		this.scope = undefined;
		this.oldProps = undefined;
		this.pendingDiff = undefined;
		this.onNextDiff = undefined;
		this.versions = undefined;
		this.text = undefined;
		this.textNode = undefined;
	}
}

interface Version {
	/** Whether the diff which created the version has settled. */
	settled: boolean;
}

/** Whether the latest diff of a retainer's children is still pending. */
function isDiffing(ret: Retainer<unknown>): boolean {
	return ret.onNextDiff !== undefined;
}

/**
 * Finds what a commit which is following a diff has to wait for before it
 * can commit a child, if anything.
 */
function getWait(ret: Retainer<unknown>): Promise<unknown> | undefined {
	const tag = ret.el.tag;
	if (typeof tag === "function") {
		// Defined if the component has not produced the children it was asked for.
		return ret.ctx!.ready;
	} else if (tag !== Fragment && getFlag(ret, DidCommit) && isDiffing(ret)) {
		// The nodes of this host may be live. Updates to live nodes are atomic, so
		// nothing under the host is committed until everything under it has diffed.
		return ret.pendingDiff;
	}
}

/** The promises of children which are shown until their cleanup has settled. */
const leavingMap = new WeakMap<Retainer<any, any>, Promise<unknown>>();

/** Checks whether a child is shown, though it might not be a latest child. */
function isShown(child: Retainer<unknown>): boolean {
	return !!(child.mask & 1 || child.f & IsHeld);
}

/** Checks whether a child has replaced another, or the other way around. */
function isSamePlace(ret: Retainer<unknown>, ret1: Retainer<unknown>): boolean {
	const key = ret.el.props.key;
	return (
		key === ret1.el.props.key && (key !== undefined || ret.index === ret1.index)
	);
}

/**
 * Finds the value of the element according to its type.
 *
 * @returns A node, an array of nodes or undefined.
 */
function getValue<TNode>(
	ret: Retainer<TNode>,
	isNested = false,
): ElementValue<TNode> {
	if (getFlag(ret, IsScheduling) && isNested) {
		// Another child is shown in place of this one.
		return;
	} else if (ret.el.tag === Portal) {
		return;
	} else if (ret.el.tag === Fragment || typeof ret.el.tag === "function") {
		const child = ret.children;
		if (child && !child.fallback && isShown(child)) {
			return getValue(child, true);
		}

		return unwrap(getChildValues(ret));
	} else if (!getFlag(ret, DidCommit)) {
		// The node of a host is created before its children are committed, and
		// its children can take a while. It is not a value until it is done.
		return;
	}

	return ret.value;
}

/**
 * Walks an element's children to find its child values.
 *
 * @param ret - The retainer whose child values we are reading.
 *
 * @returns An array of nodes.
 */
function getChildValues<TNode>(ret: Retainer<TNode>): Array<TNode> {
	const values: Array<TNode> = [];
	for (let child = ret.children; child; child = child.fallback) {
		if (!isShown(child)) {
			continue;
		}

		const value = getValue(child, true);
		if (Array.isArray(value)) {
			for (let j = 0; j < value.length; j++) {
				values.push(value[j]);
			}
		} else if (value) {
			values.push(value);
		}
	}

	return values;
}

function stripSpecialProps(props: Record<string, any>): Record<string, any> {
	const result: Record<string, any> = {};
	for (const name in props) {
		switch (name) {
			case "key":
			case "ref":
			case "copy":
			case "hydrate":
			case "children":
				break;
			default:
				result[name] = props[name];
		}
	}

	return result;
}

/**
 * Interface for adapting the rendering process to a specific target environment.
 *
 * The RenderAdapter defines how Crank elements are mapped to nodes in your target
 * rendering environment (DOM, Canvas, WebGL, Terminal, etc.). Each method handles
 * a specific part of the element lifecycle, from creation to removal.
 *
 * @template TNode - The type representing a node in your target environment
 * @template TScope - Additional context data passed down the component tree
 * @template TRoot - The type of the root container (defaults to TNode)
 * @template TResult - The type returned when reading element values (defaults to ElementValue<TNode>)
 *
 * @example
 * ```typescript
 * const adapter: RenderAdapter<MyNode, MyScope> = {
 *   create: ({ tag, props }) => new MyNode(tag, props),
 *   patch: ({ node, props }) => node.update(props),
 *   arrange: ({ node, children }) => node.replaceChildren(children),
 *   // ... other methods
 * };
 * ```
 */
export interface RenderAdapter<
	TNode,
	TScope,
	TRoot extends TNode | undefined = TNode,
	TResult = ElementValue<TNode>,
> {
	/**
	 * Creates a new node for the given element tag and props.
	 *
	 * This method is called when Crank encounters a new element that needs to be
	 * rendered for the first time. You should create and return a node appropriate
	 * for your target environment.
	 *
	 * @param data.tag - The element tag (e.g., "div", "sprite", or a symbol)
	 * @param data.tagName - String representation of the tag for debugging
	 * @param data.props - The element's props object
	 * @param data.scope - Current scope context (can be undefined)
	 * @returns A new node instance
	 *
	 * @example
	 * ```typescript
	 * create: ({ tag, props, scope }) => {
	 *   if (tag === "sprite") {
	 *     return new PIXI.Sprite(props.texture);
	 *   }
	 *   throw new Error(`Unknown tag: ${tag}`);
	 * }
	 * ```
	 */
	create(data: {
		tag: string | symbol;
		tagName: string;
		props: Record<string, any>;
		scope: TScope | undefined;
		root: TRoot | undefined;
	}): TNode;

	/**
	 * Adopts existing nodes during hydration.
	 *
	 * Called when hydrating server-rendered content or reusing existing nodes.
	 * Should return an array of child nodes if the provided node matches the
	 * expected tag, or undefined if hydration should fail.
	 *
	 * @param data.tag - The element tag being hydrated
	 * @param data.tagName - String representation of the tag
	 * @param data.props - The element's props
	 * @param data.node - The existing node to potentially adopt
	 * @param data.scope - Current scope context
	 * @returns Array of child nodes to hydrate, or undefined if adoption fails
	 *
	 * @example
	 * ```typescript
	 * adopt: ({ tag, node }) => {
	 *   if (node && node.tagName.toLowerCase() === tag) {
	 *     return Array.from(node.children);
	 *   }
	 *   return undefined; // Hydration mismatch
	 * }
	 * ```
	 */
	adopt(data: {
		tag: string | symbol;
		tagName: string;
		props: Record<string, any>;
		node: TNode | undefined;
		scope: TScope | undefined;
		root: TRoot | undefined;
	}): Array<TNode> | undefined;

	/**
	 * Creates or updates a text node.
	 *
	 * Called when rendering text content. Should create a new text node or
	 * update an existing one with the provided value.
	 *
	 * @param data.value - The text content to render
	 * @param data.scope - Current scope context
	 * @param data.oldNode - Previous text node to potentially reuse
	 * @param data.hydrationNodes - Nodes available during hydration
	 * @returns A text node containing the given value
	 *
	 * @example
	 * ```typescript
	 * text: ({ value, oldNode }) => {
	 *   if (oldNode && oldNode.text !== value) {
	 *     oldNode.text = value;
	 *     return oldNode;
	 *   }
	 *   return new TextNode(value);
	 * }
	 * ```
	 */
	text(data: {
		value: string;
		scope: TScope | undefined;
		oldNode: TNode | undefined;
		hydrationNodes: Array<TNode> | undefined;
		root: TRoot | undefined;
	}): TNode;

	/**
	 * Computes scope context for child elements.
	 *
	 * Called to determine what scope context should be passed to child elements.
	 * The scope can be used to pass rendering context like theme, coordinate systems,
	 * or namespaces down the component tree.
	 *
	 * @param data.tag - The element tag
	 * @param data.tagName - String representation of the tag
	 * @param data.props - The element's props
	 * @param data.scope - Current scope context
	 * @returns New scope for children, or undefined to inherit current scope
	 *
	 * @example
	 * ```typescript
	 * scope: ({ tag, props, scope }) => {
	 *   if (tag === "svg") {
	 *     return { ...scope, namespace: "http://www.w3.org/2000/svg" };
	 *   }
	 *   return scope;
	 * }
	 * ```
	 */
	scope(data: {
		tag: string | symbol;
		tagName: string;
		props: Record<string, any>;
		scope: TScope | undefined;
		root: TRoot | undefined;
	}): TScope | undefined;

	/**
	 * Handles raw values (strings or nodes) that bypass normal element processing.
	 *
	 * Called when rendering Raw elements or other direct node insertions.
	 * Should convert string values to appropriate nodes for your environment.
	 *
	 * @param data.value - Raw string or node value to render
	 * @param data.scope - Current scope context
	 * @param data.hydrationNodes - Nodes available during hydration
	 * @returns ElementValue that can be handled by arrange()
	 *
	 * @example
	 * ```typescript
	 * raw: ({ value, scope }) => {
	 *   if (typeof value === "string") {
	 *     const container = new Container();
	 *     container.innerHTML = value;
	 *     return Array.from(container.children);
	 *   }
	 *   return value;
	 * }
	 * ```
	 */
	raw(data: {
		value: string | TNode;
		scope: TScope | undefined;
		hydrationNodes: Array<TNode> | undefined;
		root: TRoot | undefined;
	}): ElementValue<TNode>;

	/**
	 * Updates a node's properties.
	 *
	 * Called when element props change. Should efficiently update only the
	 * properties that have changed. This is where you implement prop-to-attribute
	 * mapping, event listener binding, and other property synchronization.
	 *
	 * @param data.tag - The element tag
	 * @param data.tagName - String representation of the tag
	 * @param data.node - The node to update
	 * @param data.props - New props object
	 * @param data.oldProps - Previous props object (undefined for initial render)
	 * @param data.scope - Current scope context
	 * @param data.copyProps - Props to skip (used for copying between renderers)
	 * @param data.isHydrating - Whether currently hydrating
	 * @param data.quietProps - Props to not warn about during hydration
	 *
	 * @example
	 * ```typescript
	 * patch: ({ node, props, oldProps }) => {
	 *   for (const [key, value] of Object.entries(props)) {
	 *     if (oldProps?.[key] !== value) {
	 *       if (key.startsWith("on")) {
	 *         node.addEventListener(key.slice(2), value);
	 *       } else {
	 *         node[key] = value;
	 *       }
	 *     }
	 *   }
	 * }
	 * ```
	 */
	patch(data: {
		tag: string | symbol;
		tagName: string;
		node: TNode;
		props: Record<string, any>;
		oldProps: Record<string, any> | undefined;
		scope: TScope | undefined;
		root: TRoot | undefined;
		copyProps: Set<string> | undefined;
		isHydrating: boolean;
		quietProps: Set<string> | undefined;
	}): void;

	/**
	 * Checks whether a prop can change without being rendered, like the value of
	 * an input.
	 *
	 * Elements are skipped if neither their props nor their children changed. They
	 * are still patched if they have such a prop. If this method is left out,
	 * elements are patched and arranged in every render.
	 */
	isLiveProp?(name: string): boolean;

	/**
	 * Arranges child nodes within their parent.
	 *
	 * Called after child elements are rendered to organize them within their
	 * parent node. Should efficiently insert, move, or remove child nodes to
	 * match the provided children array.
	 *
	 * @param data.tag - The parent element tag
	 * @param data.tagName - String representation of the tag
	 * @param data.node - The parent node
	 * @param data.props - The parent element's props
	 * @param data.children - Array of child nodes in correct order
	 * @param data.oldProps - Previous props (for reference)
	 * @param data.isArranged - Whether the children are the same nodes in the same
	 * order as in the last call, so there is nothing to move
	 *
	 * @example
	 * ```typescript
	 * arrange: ({ node, children }) => {
	 *   // Remove existing children
	 *   node.removeChildren();
	 *   // Add new children in order
	 *   for (const child of children) {
	 *     node.addChild(child);
	 *   }
	 * }
	 * ```
	 */
	arrange(data: {
		tag: string | symbol;
		tagName: string;
		node: TNode;
		props: Record<string, any>;
		children: Array<TNode>;
		oldProps: Record<string, any> | undefined;
		scope: TScope | undefined;
		root: TRoot | undefined;
		isArranged: boolean;
	}): void;

	/**
	 * Inserts the nodes of a component which refreshed after the previous node, or
	 * at the start if there is none. Some of them might already be in place.
	 *
	 * If this method is left out, arrange() is called with all children.
	 */
	insert?(data: {
		tag: string | symbol;
		tagName: string;
		node: TNode;
		props: Record<string, any>;
		children: Array<TNode>;
		previous: TNode | undefined;
		scope: TScope | undefined;
		root: TRoot | undefined;
	}): void;

	/**
	 * Removes a node from its parent.
	 *
	 * Called when an element is being unmounted. Should clean up the node
	 * and remove it from its parent if appropriate.
	 *
	 * @param data.node - The node to remove
	 * @param data.parentNode - The parent node
	 * @param data.isNested - Whether this is a nested removal (child of removed element)
	 *
	 * @example
	 * ```typescript
	 * remove: ({ node, parentNode, isNested }) => {
	 *   // Clean up event listeners, resources, etc.
	 *   node.cleanup?.();
	 *   // Remove from parent unless it's a nested removal
	 *   if (!isNested && parentNode.contains(node)) {
	 *     parentNode.removeChild(node);
	 *   }
	 * }
	 * ```
	 */
	remove(data: {
		node: TNode;
		parentNode: TNode;
		isNested: boolean;
		root: TRoot | undefined;
	}): void;

	/**
	 * Removes nodes which have the same parent at once.
	 *
	 * Only needed by renderers for which this is faster than calling remove() for
	 * each node.
	 */
	removeAll?(data: {
		nodes: Array<TNode>;
		parentNode: TNode;
		root: TRoot | undefined;
	}): void;

	/**
	 * Copies a node which has just been created, along with everything in it.
	 *
	 * Only needed by renderers for which this is faster than creating the nodes
	 * one by one. The copy does not have to include props which are functions.
	 */
	clone?(data: {node: TNode; root: TRoot | undefined}): TNode;

	/** Whether clone() copies everything which the props of a node have set. */
	isCloneable?(data: {
		tag: string | symbol;
		node: TNode;
		props: Record<string, any>;
	}): boolean;

	/** Finds the first node in a node, or the one after a node, in a copy. */
	walk?(node: TNode, isNext: boolean): TNode;

	/**
	 * Reads the final rendered value from an ElementValue.
	 *
	 * Called to extract the final result from rendered elements. This allows
	 * you to transform the internal node representation into the public API
	 * that users of your renderer will see.
	 *
	 * @param value - The ElementValue to read (array, single node, or undefined)
	 * @returns The public representation of the rendered value
	 *
	 * @example
	 * ```typescript
	 * read: (value) => {
	 *   if (Array.isArray(value)) {
	 *     return value.map(node => node.publicAPI);
	 *   }
	 *   return value?.publicAPI;
	 * }
	 * ```
	 */
	read(value: ElementValue<TNode>): TResult;

	/**
	 * Performs final rendering to the root container.
	 *
	 * Called after the entire render cycle is complete. This is where you
	 * trigger the actual rendering/presentation in your target environment
	 * (e.g., calling render() on a canvas, flushing to the screen, etc.).
	 *
	 * @param root - The root container
	 *
	 * @example
	 * ```typescript
	 * finalize: (root) => {
	 *   // Trigger actual rendering
	 *   if (root instanceof PIXIApplication) {
	 *     root.render();
	 *   }
	 * }
	 * ```
	 */
	finalize(root: TRoot): void;

	/**
	 * Called when the first commit of a component starts, and before each
	 * later commit.
	 *
	 * Only needed by renderers which write output as nodes are committed, and
	 * cannot change what they have written.
	 *
	 * @param root - The root container
	 * @returns An object which tracks the output of the component, or nothing
	 * if nodes under the root can always be changed.
	 */
	output?(root: TRoot | undefined): ComponentOutput<TNode> | undefined;
}

/**
 * The output of a component which is written as it is committed.
 */
export interface ComponentOutput<TNode> {
	/** Whether any of the output has been written. */
	readonly started: boolean;

	/**
	 * Stops writing nodes under the root as they are committed.
	 *
	 * @returns A value to pass to resume().
	 */
	pause(): unknown;
	resume(paused: unknown): void;

	/**
	 * Replaces the output of the component, if it can still be replaced. The
	 * output has to be the last thing which was written.
	 */
	replace(value: Promise<ElementValue<TNode>> | ElementValue<TNode>): void;
}

const defaultAdapter: RenderAdapter<any, any, any, any> = {
	create() {
		throw new Error("adapter must implement create");
	},
	adopt() {
		throw new Error("adapter must implement adopt() for hydration");
	},
	scope: ({scope}) => scope,
	read: (value) => value,
	text: ({value}) => value,
	raw: ({value}) => value,
	patch: NOOP,
	arrange: NOOP,
	remove: NOOP,
	finalize: NOOP,
};

/**
 * An abstract class which is subclassed to render to different target
 * environments. Subclasses call super() with a custom RenderAdapter object.
 * This class is responsible for kicking off the rendering process and caching
 * previous trees by root.
 *
 * @template TNode - The type of the node for a rendering environment.
 * @template TScope - Data which is passed down the tree.
 * @template TRoot - The type of the root for a rendering environment.
 * @template TResult - The type of exposed values.
 */
export class Renderer<
	TNode extends object,
	TScope,
	TRoot extends TNode | undefined = TNode,
	TResult = ElementValue<TNode>,
> {
	/**
	 * @internal
	 * A weakmap which stores element trees by root.
	 */
	declare cache: WeakMap<object, Retainer<TNode, TScope>>;
	declare adapter: RenderAdapter<TNode, TScope, TRoot, TResult>;
	constructor(adapter: Partial<RenderAdapter<TNode, TScope, TRoot, TResult>>) {
		this.cache = new WeakMap();
		this.adapter = {...defaultAdapter, ...adapter};
	}

	/**
	 * Renders an element tree into a specific root.
	 *
	 * @param children - An element tree. Rendering null deletes cached renders.
	 * @param root - The root to be rendered into. The renderer caches renders
	 * per root.
	 * @param bridge - An optional context that will be the ancestor context of
	 * all elements in the tree. Useful for connecting different renderers so
	 * that events/provisions/errors properly propagate. The context for a given
	 * root must be the same between renders.
	 *
	 * @returns The result of rendering the children, or a possible promise of
	 * the result if the element tree renders asynchronously.
	 */
	render(
		children: Children,
		root?: TRoot | undefined,
		bridge?: Context | undefined,
	): Promise<TResult> | TResult {
		const ret = getRootRetainer(this, bridge, {children, root});
		const result = renderRoot(this.adapter, root, ret, children) as
			| Promise<TResult>
			| TResult;
		if (isPromiseLike(result) && (typeof root !== "object" || root === null)) {
			// A render without a root cannot be rendered again, so what it mounted
			// is unmounted if it fails.
			return result.catch((err) => {
				unmount(this.adapter, ret, ret.ctx, root, ret, false);
				throw err;
			});
		}

		return result;
	}

	hydrate(
		children: Children,
		root: TRoot,
		bridge?: Context | undefined,
	): Promise<TResult> | TResult {
		const ret = getRootRetainer(this, bridge, {
			children,
			root,
			hydrate: true,
		});
		hydratingRoots.add(root as object);
		let result: Promise<TResult> | TResult;
		try {
			result = renderRoot(this.adapter, root, ret, children) as
				| Promise<TResult>
				| TResult;
		} catch (err) {
			hydratingRoots.delete(root as object);
			throw err;
		}

		if (isPromiseLike(result)) {
			return result.finally(() => hydratingRoots.delete(root as object));
		}

		hydratingRoots.delete(root as object);
		return result;
	}
}

/**
 * The roots of renders which are hydrating.
 */
const hydratingRoots = new WeakSet<object>();

/*** PRIVATE RENDERER FUNCTIONS ***/
function getRootRetainer<
	TNode extends object,
	TScope,
	TRoot extends TNode | undefined,
>(
	renderer: Renderer<TNode, TScope, TRoot, unknown>,
	bridge: Context | undefined,
	{
		children,
		root,
		hydrate,
	}: {
		children: Children;
		root: TRoot | undefined;
		hydrate?: boolean;
	},
): Retainer<TNode, TScope> {
	let ret: Retainer<TNode, TScope> | undefined;
	const bridgeCtx = bridge && bridge[_ContextState];
	if (typeof root === "object" && root !== null) {
		ret = renderer.cache.get(root);
	}

	const adapter = renderer.adapter;
	if (ret === undefined) {
		ret = new Retainer(
			createElement(Portal, {children, root, hydrate}),
			undefined,
		);
		ret.value = root;
		ret.ctx = bridgeCtx as ContextState<any, any> | undefined;
		ret.scope = adapter.scope({
			tag: Portal,
			tagName: getTagName(Portal),
			props: stripSpecialProps(ret.el.props),
			scope: undefined,
			root,
		});
		// remember that typeof null === "object"
		if (typeof root === "object" && root !== null && children != null) {
			renderer.cache.set(root, ret);
		}
	} else if (ret.ctx !== bridgeCtx) {
		throw new Error(
			"A previous call to render() was passed a different context",
		);
	} else {
		ret.el = createElement(Portal, {children, root, hydrate});
		if (typeof root === "object" && root !== null && children == null) {
			renderer.cache.delete(root);
		}
	}

	return ret;
}

function renderRoot<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	root: TRoot | undefined,
	ret: Retainer<TNode, TScope>,
	children: Children,
): Promise<TResult> | TResult {
	markStart("diff");
	const diff = diffChildren(
		adapter,
		root,
		ret,
		ret.ctx,
		ret.scope,
		ret,
		children,
	);
	measureMark("diff");

	const schedulePromises: Array<PromiseLike<unknown>> = [];
	if (!isPromiseLike(diff)) {
		return commitRoot(adapter, root, ret, schedulePromises);
	} else if (getFlag(ret, DidCommit) || ret.el.props.hydrate) {
		// The root has already been committed, or is being hydrated, so its
		// nodes may be live. Updates to live nodes are atomic: nothing is
		// committed until everything has diffed.
		return diff.then(() => commitRoot(adapter, root, ret, schedulePromises));
	}

	// The commit starts as soon as the diff has fanned out, and follows it in
	// document order. If the diff fails, the render fails with it.
	markStart("commit (" + getTagName(ret.el.tag) + ")");
	const committed = Promise.resolve(
		commit(
			adapter,
			ret,
			ret,
			ret.ctx,
			ret.scope,
			root,
			schedulePromises,
			undefined,
			true,
		),
	);
	committed.catch(NOOP);
	// The commit could follow the diff only so long as nothing it covers was
	// diffed again, by a later render into the same root or by a component
	// refreshing itself. Otherwise we commit the tree as it is now that the
	// diff has settled. A render which a later render has replaced does not
	// wait for its commit to notice.
	return diff
		.then(() => (ret.pendingDiff === diff ? committed : abandon()))
		.then(
			() => {
				return finishRoot(adapter, root, ret, schedulePromises);
			},
			(err) => {
				if (err !== ABANDONED) {
					throw err;
				}

				return commitRoot(adapter, root, ret, schedulePromises);
			},
		);
}

function commitRoot<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	root: TRoot | undefined,
	ret: Retainer<TNode, TScope>,
	schedulePromises: Array<PromiseLike<unknown>>,
): Promise<TResult> | TResult {
	markStart("commit (" + getTagName(ret.el.tag) + ")");
	commit(
		adapter,
		ret,
		ret,
		ret.ctx,
		ret.scope,
		root,
		schedulePromises,
		undefined,
		false,
	);
	return finishRoot(adapter, root, ret, schedulePromises);
}

function finishRoot<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	root: TRoot | undefined,
	ret: Retainer<TNode, TScope>,
	schedulePromises: Array<PromiseLike<unknown>>,
): Promise<TResult> | TResult {
	measureMark("commit (" + getTagName(ret.el.tag) + ")");
	if (schedulePromises.length > 0) {
		return Promise.all(schedulePromises).then(() => {
			if (typeof root !== "object" || root === null) {
				unmount(adapter, ret, ret.ctx, root, ret, false);
			}
			return adapter.read(unwrap(getChildValues(ret)));
		});
	}

	if (typeof root !== "object" || root === null) {
		unmount(adapter, ret, ret.ctx, root, ret, false);
	}
	return adapter.read(unwrap(getChildValues(ret)));
}

/**
 * Marks the versions which have the given children as settled. Retainers are
 * updated in place, so there is no difference between them. The version whose
 * diff has settled might have been dropped already.
 */
function settleVersions<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	children: Array<Retainer<TNode, TScope> | undefined>,
): void {
	if (!parent.versions) {
		return;
	}

	// The bits of the versions which have other children.
	let others = 0;
	for (const child of children) {
		if (child) {
			others |= ~child.mask;
			setFlag(child, IsNext);
		}
	}

	for (let child = parent.children; child; child = child.fallback) {
		if (!getFlag(child, IsNext)) {
			others |= child.mask;
		}
	}

	for (const child of children) {
		if (child) {
			setFlag(child, IsNext, false);
		}
	}

	parent.versions.forEach((version, i) => {
		version.settled = version.settled || !((others >> i) & 1);
	});
}

/**
 * Adds a version for the latest children of a retainer.
 */
function addVersion(parent: Retainer<unknown>): Version {
	const versions = (parent.versions = parent.versions || [{settled: true}]);
	if (versions.length === 32) {
		// There are no more bits, so this takes the place of the latest version.
		versions.pop();
	}

	const version = {settled: false};
	versions.push(version);
	return version;
}

/** Old children which are linked in another order. */
interface MovedChildren {
	/** The child which was in front of them. */
	previous: Retainer<any, any> | undefined;
	children: Array<Retainer<any, any>>;
	indexes: Array<number>;
}

/**
 * Goes back to the children before the latest version, whose diff has thrown.
 */
function removeVersion<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, any>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, any> | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
	moved: MovedChildren | undefined,
): void {
	if (moved) {
		let {previous} = moved;
		moved.children.forEach((child, i) => {
			child.index = moved.indexes[i];
			linkAfter(parent, previous, child);
			previous = child;
		});
		previous!.fallback = undefined;
	}

	const versions = parent.versions!;
	versions.pop();
	const latest = 1 << (versions.length - 1);
	const bits = -1 << versions.length;
	if (versions.length === 1) {
		parent.versions = undefined;
	}

	let previous: Retainer<TNode, TScope> | undefined;
	let next: Retainer<TNode, TScope> | undefined;
	for (let child = parent.children; child; child = next) {
		next = child.fallback;
		child.mask = child.mask & latest ? child.mask | bits : child.mask & ~bits;
		if (child.mask || getFlag(child, IsHeld)) {
			previous = child;
		} else {
			linkAfter(parent, previous, next);
			unmount(adapter, host, ctx, root, child, false);
		}
	}
}

function finishDiff<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	children: Array<Retainer<TNode, TScope>> | undefined,
	diff: Promise<undefined> | undefined,
): Promise<undefined> | undefined {
	if (!diff) {
		setFlag(parent, DidDiff);
		if (parent.onNextDiff) {
			parent.onNextDiff(undefined);
			parent.onNextDiff = undefined;
		}

		parent.pendingDiff = undefined;
		return;
	}

	return finishAsyncDiff(parent, children, diff);
}

/** Separate from finishDiff() so that sync diffs do not pay for its closures. */
function finishAsyncDiff<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	children: Array<Retainer<TNode, TScope>> | undefined,
	diff: Promise<undefined>,
): Promise<undefined> {
	let onNextDiff!: (diff: unknown) => void;
	const diff1 = (parent.pendingDiff = safeRace([
		diff.finally(() => {
			setFlag(parent, DidDiff);
			if (parent.onNextDiff === onNextDiff) {
				parent.onNextDiff = undefined;
			}

			if (children) {
				settleVersions(parent, children);
			}
		}),
		new Promise<any>((resolve) => (onNextDiff = resolve)),
	]));

	if (parent.onNextDiff) {
		parent.onNextDiff(diff1);
	}

	parent.onNextDiff = onNextDiff;
	return diff1;
}

/**
 * Finds a retainer for a child whose tag does not match the latest retainer in
 * its place. Retainers which are pending or still shown are reused if they have
 * the same tag, so that their state is preserved. This is useful for when a
 * Suspense component re-renders and the children are re-rendered quickly.
 */
function replaceRetainer<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	ret: Retainer<TNode, TScope>,
	child: Element,
	index: number,
	rest: Array<Retainer<TNode, TScope>> | undefined,
): Retainer<TNode, TScope> {
	let result: Retainer<TNode, TScope> | undefined;
	const replace = (ret1: Retainer<TNode, TScope>) => {
		if (
			ret1 !== ret &&
			isSamePlace(ret1, ret) &&
			!leavingMap.has(ret1) &&
			ret1.mask >= 0
		) {
			ret1.index = index;
			if (ret1.el.tag === child.tag) {
				result = ret1;
			}
		}
	};

	for (let ret1 = parent.children; ret1; ret1 = ret1.fallback) {
		replace(ret1);
	}

	if (rest) {
		rest.forEach(replace);
	}

	ret.index = index;
	if (result) {
		result.el = child;
		setFlag(result, NeedsCommit | NeedsPatch);
		return result;
	}

	return new Retainer<TNode, TScope>(child, parent);
}

/** Checks whether an element can be skipped if its children do not change. */
function isUnchanged<TNode>(
	adapter: RenderAdapter<TNode, any, any, any>,
	ret: Retainer<TNode>,
	el: Element,
): boolean {
	if (el.tag === Fragment) {
		return true;
	} else if (
		!adapter.isLiveProp ||
		!ret.oldProps ||
		typeof el.tag === "function" ||
		el.tag === Portal ||
		el.tag === Raw ||
		el.tag === Text
	) {
		return false;
	}

	let size = 0;
	for (const name in el.props) {
		switch (name) {
			case "key":
			case "ref":
			case "hydrate":
			case "children":
				break;
			case "copy":
				return false;
			default: {
				const value = el.props[name];
				if (
					value !== ret.oldProps[name] ||
					// Objects might have been mutated.
					(typeof value === "object" && value !== null) ||
					adapter.isLiveProp(name)
				) {
					return false;
				}

				size++;
			}
		}
	}

	for (const _ in ret.oldProps) {
		size--;
	}

	return size === 0;
}

/** Skips committing text which has not changed. */
function diffText(ret: Retainer<unknown>, value: string): void {
	if (ret.el.props.value !== value) {
		ret.el.props.value = value;
		setFlag(ret, NeedsCommit);
	}
}

/**
 * Finds or creates the retainer for a new child.
 *
 * @param ret - The old retainer in its place.
 */
function matchChild<TNode, TScope>(
	adapter: RenderAdapter<TNode, TScope, any, any>,
	parent: Retainer<TNode, TScope>,
	ret: Retainer<TNode, TScope> | undefined,
	child: Element | string | undefined,
	index: number,
	rest: Array<Retainer<TNode, TScope>> | undefined,
): Retainer<TNode, TScope> | undefined {
	if (typeof child === "string") {
		if (ret && ret.el.tag === Text) {
			diffText(ret, child);
			return ret;
		}

		return new Retainer<TNode, TScope>(
			createElement(Text, {value: child}),
			parent,
		);
	} else if (!child) {
		return;
	} else if (
		child.tag === Copy ||
		(ret && ret.el === child && getFlag(ret, DidCommit))
	) {
		return ret;
	}

	let isCopied = false;
	if (!ret) {
		ret = new Retainer<TNode, TScope>(child, parent);
	} else if (ret.el.tag !== child.tag) {
		ret = replaceRetainer(parent, ret, child, index, rest);
	} else {
		if (child.props.copy && typeof child.props.copy !== "string") {
			isCopied = true;
		} else if (typeof child.tag !== "function") {
			if (!isUnchanged(adapter, ret, child)) {
				setFlag(ret, NeedsCommit | NeedsPatch);
			}
		}

		ret.el = child;
	}

	if (
		!isCopied ||
		!(getFlag(ret, DidCommit) || (ret.ctx && ret.ctx.inflight))
	) {
		setFlag(ret, NeedsDiff);
	}

	return ret;
}

/** Diffs a child after it has been matched. */
function diffChild<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	root: TRoot | undefined,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	scope: TScope | undefined,
	ret: Retainer<TNode, TScope>,
): Promise<undefined> | undefined {
	const {tag} = ret.el;
	let diff: Promise<undefined> | undefined;
	if (tag !== Text && tag !== Raw) {
		if (getFlag(ret, NeedsDiff)) {
			ret.f &= ~NeedsDiff;
			if (tag === Fragment) {
				diff = diffChildren(
					adapter,
					root,
					host,
					ctx,
					scope,
					ret,
					ret.el.props.children as Children,
				);
			} else if (typeof tag === "function") {
				diff = diffComponent(adapter, root, host, ctx, scope, ret);
				if (!getFlag(ret, NeedsCommit)) {
					if (diff || ret.ctx!.schedule || scheduleMap.has(ret.ctx!)) {
						ret.f |= NeedsCommit;
					} else {
						setFlag(ret.ctx!, IsUpdating, false);
					}
				}
			} else {
				diff = diffHost(adapter, root as TRoot, ctx, scope, ret);
			}
		} else {
			// The child is copied, but it might still be rendering.
			diff = getInflightDiff(ret);
		}

		if (diff) {
			ret.f |= NeedsCommit;
		}
	}

	return diff;
}

function diffChildren<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	root: TRoot | undefined,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	scope: TScope | undefined,
	parent: Retainer<TNode, TScope>,
	newChildren: Children,
): Promise<undefined> | undefined {
	const old = parent.children;
	const isInitial = !old && !getFlag(parent, DidCommit);
	// No component runs while children are matched, so nothing sees the chain
	// before it is complete.
	let isChanged: boolean;
	let moved: MovedChildren | undefined;
	if (
		!Array.isArray(newChildren) &&
		(typeof newChildren !== "object" ||
			newChildren === null ||
			typeof (newChildren as any)[Symbol.iterator] !== "function") &&
		!parent.versions &&
		(!old || (!old.fallback && old.mask === -1 && old.index === 0))
	) {
		// Fast path for the common single child case
		isChanged = matchOnlyChild(adapter, parent, newChildren);
		if (old && !isChanged) {
			const diff = diffChild(adapter, root, host, ctx, scope, old);
			if (getFlag(old, NeedsCommit)) {
				setFlag(parent, NeedsCommit);
			}

			return finishDiff(parent, undefined, diff);
		}
	} else {
		const result = matchChildren(adapter, host, parent, arrayify(newChildren));
		isChanged = !!result;
		moved = typeof result === "object" ? result : undefined;
	}

	let version: Version | undefined;
	if (parent.versions || (isChanged && !isInitial)) {
		version = addVersion(parent);
	}

	if (isChanged || version) {
		setFlag(parent, NeedsCommit);
	}

	let diffs: Array<Promise<undefined>> | undefined;
	try {
		for (let child = parent.children; child; child = child.fallback) {
			if (child.mask < 0) {
				const diff = diffChild(adapter, root, host, ctx, scope, child);
				if (diff) {
					(diffs = diffs || []).push(diff);
				}

				if (getFlag(child, NeedsCommit)) {
					setFlag(parent, NeedsCommit);
				}
			} else {
				setFlag(parent, NeedsCommit);
			}
		}
	} catch (err) {
		// Nothing is going to wait for the diffs which have started.
		if (diffs) {
			diffs.forEach((diff) => diff.catch(NOOP));
		}

		// The children were not all diffed, so they cannot be shown.
		if (!version) {
			if (isInitial) {
				const children = parent.children;
				parent.children = undefined;
				for (let child = children; child; child = child.fallback) {
					unmount(adapter, host, ctx, root, child, false);
				}
			}
		} else if (
			parent.versions &&
			parent.versions[parent.versions.length - 1] === version
		) {
			removeVersion(adapter, host, ctx, root, parent, moved);
		}

		throw err;
	}

	if (!diffs) {
		if (version) {
			version.settled = true;
		}

		return finishDiff(parent, undefined, undefined);
	}

	const children: Array<Retainer<TNode, TScope>> = [];
	if (isInitial && !version) {
		addVersion(parent);
		for (let child = parent.children; child; child = child.fallback) {
			child.mask = -2;
		}
	}

	for (let child = parent.children; child; child = child.fallback) {
		if (child.mask < 0) {
			children.push(child);
		}
	}

	return finishDiff(
		parent,
		children,
		Promise.all(diffs).then(() => undefined),
	);
}

/** @returns Whether children were added or dropped. */
function matchOnlyChild<TNode, TScope>(
	adapter: RenderAdapter<TNode, TScope, any, any>,
	parent: Retainer<TNode, TScope>,
	newChild: Children,
): boolean {
	const child = narrow(newChild);
	const old = parent.children;
	const newKey = typeof child === "object" ? child.props.key : undefined;
	const ret = matchChild(
		adapter,
		parent,
		old && old.el.props.key === newKey ? old : undefined,
		child,
		0,
		undefined,
	);
	if (ret === old) {
		return false;
	} else if (old) {
		old.mask = 1;
		old.fallback = ret;
		if (ret) {
			ret.mask = -2;
		}
	} else {
		parent.children = ret;
		if (getFlag(parent, DidCommit)) {
			ret!.mask = -2;
		}
	}

	return true;
}

/**
 * Matches the new children of a retainer with its old ones and links them. Old
 * children which are dropped stay where they were until they are pruned.
 *
 * @returns Whether children were added or dropped, or the ones which might have
 * moved.
 */
function matchChildren<TNode, TScope>(
	adapter: RenderAdapter<TNode, TScope, any, any>,
	host: Retainer<TNode, TScope>,
	parent: Retainer<TNode, TScope>,
	newChildren: ReadonlyArray<unknown>,
): MovedChildren | boolean {
	// The bits of the new version and the ones above it.
	const bits = parent.versions
		? -1 << Math.min(parent.versions.length, 31)
		: parent.children || getFlag(parent, DidCommit)
			? -2
			: -1;
	let isChanged = false;
	// The last child which was linked, and the first old one after it.
	let previous: Retainer<TNode, TScope> | undefined;
	let old = parent.children;
	for (let i = 0; i < newChildren.length; i++) {
		while (old && (old.mask >= 0 || old.index < i)) {
			previous = old;
			old = old.fallback;
		}

		const child = narrow(newChildren[i] as Children);
		const matched = old && old.index === i ? old : undefined;
		if (
			(matched && matched.el.props.key) !==
			(typeof child === "object" ? child.props.key : undefined)
		) {
			return (
				matchKeys(adapter, host, parent, newChildren, i, previous, bits) ||
				isChanged
			);
		}

		const ret = matchChild(adapter, parent, matched, child, i, undefined);
		if (matched) {
			// If the old child is replaced, it stays in front of the new one.
			previous = old;
			old = old!.fallback;
		}

		if (ret !== matched) {
			isChanged = true;
			if (matched) {
				matched.mask &= ~bits;
			}

			if (ret) {
				if (ret.mask < 0) {
					ret.mask = bits;
				} else {
					ret.mask |= bits;
					const previous1 = unlink(parent, ret);
					if (previous === ret) {
						previous = previous1;
					} else if (old === ret) {
						old = ret.fallback;
					}

					setFlag(host, NeedsArrange);
				}

				ret.index = i;
				ret.fallback = old;
				linkAfter(parent, previous, ret);
				previous = ret;
			}
		}
	}

	for (; old; old = old.fallback) {
		if (old.mask < 0 && old.index >= newChildren.length) {
			old.mask &= ~bits;
			isChanged = true;
		}
	}

	return isChanged;
}

/**
 * Unlinks a child which is reused from a version which is pending or shown.
 *
 * @returns The child which was in front of it.
 */
function unlink<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	ret: Retainer<TNode, TScope>,
): Retainer<TNode, TScope> | undefined {
	let previous: Retainer<TNode, TScope> | undefined;
	let child = parent.children;
	while (child && child !== ret) {
		previous = child;
		child = child.fallback;
	}

	if (child) {
		linkAfter(parent, previous, ret.fallback);
	}

	return previous;
}

function linkAfter<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	previous: Retainer<TNode, TScope> | undefined,
	ret: Retainer<TNode, TScope> | undefined,
): void {
	if (previous) {
		previous.fallback = ret;
	} else {
		parent.children = ret;
	}
}

/**
 * Matches the rest of the new children by key, from the first one whose key is
 * not that of the old child in its place.
 *
 * @param previous - The last child which was linked.
 *
 * @returns Whether children were added or dropped, or the ones which might have
 * moved.
 */
function matchKeys<TNode, TScope>(
	adapter: RenderAdapter<TNode, TScope, any, any>,
	host: Retainer<TNode, TScope>,
	parent: Retainer<TNode, TScope>,
	newChildren: ReadonlyArray<unknown>,
	start: number,
	previous: Retainer<TNode, TScope> | undefined,
	bits: number,
): MovedChildren | boolean {
	let isLinked = false;
	let old = parent.children;
	if (previous) {
		for (; old !== previous.fallback; old = old!.fallback) {
			if (old!.mask < 0) {
				isLinked = true;
			}
		}

		if (!isLinked) {
			old = parent.children;
			previous = undefined;
		}
	}

	// The remaining old children are linked again in the order of the new ones,
	// so these are where they were.
	const rest: Array<Retainer<TNode, TScope>> = [];
	const indexes: Array<number> = [];
	for (; old; old = old.fallback) {
		rest.push(old);
		indexes.push(old.index);
	}

	// Keys are usually found right after the last one which was found, so the old
	// children are only indexed if that takes too many steps.
	let childrenByKey: Map<Key, Retainer<TNode, TScope>> | undefined;
	let steps = rest.length * 4;
	let next = 0;
	const findKey = (key: Key) => {
		if (!childrenByKey) {
			for (let n = rest.length; n > 0 && steps > 0; n--, steps--) {
				const ret = rest[next];
				next = next + 1 < rest.length ? next + 1 : 0;
				if (ret.mask < 0 && ret.el.props.key === key) {
					return ret;
				}
			}

			if (steps > 0) {
				return;
			}

			childrenByKey = new Map();
			for (const ret of rest) {
				if (ret.mask < 0 && ret.el.props.key !== undefined) {
					childrenByKey.set(ret.el.props.key, ret);
				}
			}
		}

		return childrenByKey.get(key);
	};

	// The keys of the children which are not old children in the rest.
	let otherKeys: Set<Key> | undefined;
	const hasOtherKey = (key: Key) => {
		if (!otherKeys) {
			otherKeys = new Set();
			for (let i = 0; i < start; i++) {
				const child = narrow(newChildren[i] as Children);
				if (typeof child === "object" && child.props.key !== undefined) {
					otherKeys.add(child.props.key);
				}
			}
		}

		return otherKeys.has(key) || !otherKeys.add(key);
	};

	const moved = {previous, children: rest.slice(), indexes: indexes.slice()};
	linkAfter(parent, previous, undefined);
	let isChanged = false;
	let ri = 0;
	let oi = start;
	const findNext = () => {
		while (ri < rest.length && (rest[ri].mask >= 0 || indexes[ri] < oi)) {
			ri++;
		}

		return indexes[ri] === oi ? rest[ri] : undefined;
	};

	for (let i = start; i < newChildren.length; i++) {
		let child = narrow(newChildren[i] as Children);
		let key = typeof child === "object" ? child.props.key : undefined;
		let matched = findNext();
		if (key !== undefined) {
			const isInPlace = matched && matched.el.props.key === key;
			const keyed = isInPlace ? matched : findKey(key);
			if (
				keyed
					? getFlag(keyed, IsNext) || (otherKeys && otherKeys.has(key))
					: hasOtherKey(key)
			) {
				console.error(
					`Duplicate key found in <${getTagName(parent.el.tag)}>`,
					key,
				);
				child = cloneElement(child as Element);
				key = child.props.key = undefined;
			} else {
				matched = keyed;
				if (isInPlace) {
					oi++;
				}
			}
		}

		if (key === undefined) {
			// Children without keys are matched in order.
			while (matched && matched.el.props.key !== undefined) {
				oi++;
				matched = findNext();
			}

			oi++;
		}

		// If the old child is replaced, linkRest() drops it.
		const ret = matchChild(adapter, parent, matched, child, i, rest);
		isChanged = isChanged || ret !== matched;
		if (matched && ret !== matched && key !== undefined) {
			hasOtherKey(key);
		}

		if (!ret) {
			continue;
		}

		const {index} = ret;
		if (index !== i) {
			ret.index = i;
			setFlag(host, NeedsArrange);
			setFlag(parent, NeedsCommit);
		}

		if (ret === matched) {
			setFlag(ret, IsNext);
		} else if (ret.mask < 0) {
			ret.mask = bits;
		} else {
			ret.mask |= bits;
			const ri1 = rest.indexOf(ret);
			if (ri1 === -1) {
				const previous1 = unlink(parent, ret);
				previous = previous === ret ? previous1 : previous;
				if (moved.previous === ret) {
					moved.previous = previous1;
				}

				moved.children.push(ret);
				moved.indexes.push(index);
			} else {
				indexes[ri1] = -1;
				setFlag(ret, IsNext);
			}
		}

		ret.fallback = undefined;
		linkAfter(parent, previous, ret);
		previous = ret;
	}

	isChanged =
		linkRest(parent, moved.previous, rest, indexes, bits) || isChanged;
	return rest.length ? moved : isChanged;
}

/**
 * Links the old children which were not matched after the ones they followed.
 *
 * @param previous - The child in front of them.
 *
 * @returns Whether children were dropped.
 */
function linkRest<TNode, TScope>(
	parent: Retainer<TNode, TScope>,
	previous: Retainer<TNode, TScope> | undefined,
	rest: Array<Retainer<TNode, TScope>>,
	indexes: Array<number>,
	bits: number,
): boolean {
	let isDropping = false;
	const first = rest.find((child) => getFlag(child, IsNext));
	const isReplaced = !previous && !first;
	for (let i = 0; i < rest.length; i++) {
		const child = rest[i];
		if (getFlag(child, IsNext)) {
			setFlag(child, IsNext, false);
			previous = child;
			continue;
		}

		if (child.mask < 0) {
			child.mask &= ~bits;
			isDropping = true;
		}

		if (!previous || isReplaced) {
			// None of the children in front of this one are left, so it goes before
			// the next one, or before the one which took its place.
			for (
				let next = previous ? previous.fallback : parent.children;
				next && (first ? next !== first : next.index < indexes[i]);
				next = next.fallback
			) {
				previous = next;
			}
		}

		child.fallback = previous ? previous.fallback : parent.children;
		linkAfter(parent, previous, child);
		previous = child;
	}

	return isDropping;
}

function getInflightDiff(
	ret: Retainer<unknown>,
): Promise<undefined> | undefined {
	// It is not enough to check pendingDiff because pendingDiff is the diff for
	// children, but not the diff of an async component retainer's current run.
	// For the latter we check ctx.enqueued, which has the latest props, and
	// ctx.inflight.
	if (ret.ctx && ret.ctx.enqueued) {
		return ret.ctx.enqueued[1];
	} else if (ret.ctx && ret.ctx.inflight) {
		return ret.ctx.inflight[1];
	} else if (ret.pendingDiff) {
		return ret.pendingDiff;
	}
}

function diffHost<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	root: TRoot,
	ctx: ContextState<TNode, TScope, TRoot> | undefined,
	scope: TScope | undefined,
	ret: Retainer<TNode, TScope>,
): Promise<undefined> | undefined {
	const el = ret.el;
	const tag = el.tag as string | symbol;
	if (el.tag === Portal) {
		root = ret.value = el.props.root;
	}

	if (getFlag(ret, DidCommit)) {
		scope = ret.scope;
	} else {
		scope = ret.scope = adapter.scope({
			tag,
			tagName: getTagName(tag),
			props: el.props,
			scope,
			root,
		});
	}

	const children = el.props.children;
	if (
		(typeof children === "string" || typeof children === "number") &&
		(ret.text !== undefined || (!ret.children && !getFlag(ret, DidCommit))) &&
		!ret.versions &&
		el.tag !== Portal
	) {
		const text = String(children);
		if (ret.text !== text) {
			ret.text = text;
			setFlag(ret, NeedsCommit);
		}

		return finishDiff(ret, undefined, undefined);
	} else if (ret.text !== undefined) {
		retainText(ret);
	}

	return diffChildren(adapter, root, ret, ctx, scope, ret, children);
}

/** Creates the retainer for the text of a host which gets other children. */
function retainText<TNode>(ret: Retainer<TNode>): void {
	const child = new Retainer<TNode>(new Element(Text, {value: ret.text!}), ret);
	if (ret.textNode !== undefined) {
		child.value = ret.textNode;
		setFlag(child, DidCommit);
	}

	ret.children = child;
	ret.text = ret.textNode = undefined;
}

/**
 * Continues a commit which has to wait. A closure in the functions which call
 * this would be paid for by every commit, including the ones which never wait.
 */
function resume<T, TArgs extends Array<any>, TResult>(
	promise: Promise<T>,
	fn: (value: T, ...args: TArgs) => TResult,
	...args: TArgs
): Promise<TResult> {
	return promise.then((value) => fn(value, ...args));
}

/**
 * Commits an element.
 *
 * @param following - Whether the commit follows the diff in document order.
 * When it does, it commits what is ready, waits wherever the diff is still
 * pending, and returns a promise if it had to wait. Otherwise the commit is
 * synchronous.
 * @param isCommitted - Whether the commit has followed the diff to its end, so
 * that only what it missed is left. Components which are rendering again are
 * skipped, because they commit themselves.
 */
function commit<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	host: Retainer<TNode, TScope>,
	ret: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	scope: TScope | undefined,
	root: TRoot | undefined,
	schedulePromises: Array<PromiseLike<unknown>>,
	hydrationNodes: Array<TNode> | undefined,
	following = false,
	isCommitted = false,
): Promise<ElementValue<TNode>> | ElementValue<TNode> {
	if (getFlag(ret, DidCommit) && !getFlag(ret, NeedsCommit)) {
		return getValue(ret);
	}

	const el = ret.el;
	const tag = el.tag;
	if (
		!getFlag(ret, DidCommit) &&
		(typeof tag === "function" ||
			tag === Fragment ||
			tag === Portal ||
			tag === Raw ||
			tag === Text)
	) {
		if (typeof el.props.copy === "string") {
			console.error(
				`String copy prop ignored for <${getTagName(tag)}>. Use booleans instead.`,
			);
		}
		if (typeof el.props.hydrate === "string") {
			console.error(
				`String hydrate prop ignored for <${getTagName(tag)}>. Use booleans instead.`,
			);
		}
	}

	let value: Promise<ElementValue<TNode>> | ElementValue<TNode>;
	let skippedHydrationNodes: Array<TNode> | undefined;
	if (
		hydrationNodes &&
		el.props.hydrate != null &&
		!el.props.hydrate &&
		typeof el.props.hydrate !== "string"
	) {
		skippedHydrationNodes = hydrationNodes;
		hydrationNodes = undefined;
	}

	if (typeof tag === "function") {
		value = commitComponent(
			ret.ctx!,
			schedulePromises,
			hydrationNodes,
			undefined,
			undefined,
			following,
			isCommitted,
		);
	} else {
		if (tag === Fragment) {
			value = commitChildren(
				adapter,
				host,
				ctx,
				scope,
				root,
				ret,
				schedulePromises,
				hydrationNodes,
				following,
				isCommitted,
			);
		} else if (tag === Text) {
			value = commitText(
				adapter,
				host,
				ret,
				el as Element<Text>,
				scope,
				hydrationNodes,
				root,
			);
		} else if (tag === Raw) {
			value = commitRaw(adapter, host, ret, scope, hydrationNodes, root);
		} else {
			const slot =
				adapter.clone &&
				typeof tag === "string" &&
				ret.value === undefined &&
				!hydrationNodes
					? getTemplateSlot(adapter, ret)
					: undefined;
			if (slot && slot.template && isLike(ret, slot.template)) {
				slot.credit = 0;
				value = adapter.clone!({node: slot.node as TNode, root});
				commitCopy(adapter, ret, slot.template, value as TNode, root);
				ret.f &= ~DidCommit;
			} else {
				value = commitHost(
					adapter,
					ret,
					ctx,
					root,
					schedulePromises,
					hydrationNodes,
					following,
					isCommitted,
				);
				if (slot && !isPromiseLike(value)) {
					setTemplate(slot, ret, root);
				}
			}
		}
	}

	if (following && isPromiseLike(value)) {
		return resume(
			value as Promise<ElementValue<TNode>>,
			commitEnd<TNode, TScope>,
			adapter,
			host,
			ret,
			skippedHydrationNodes,
		);
	}

	return commitEnd(
		value as ElementValue<TNode>,
		adapter,
		host,
		ret,
		skippedHydrationNodes,
	);
}

function commitEnd<TNode, TScope>(
	value: ElementValue<TNode>,
	adapter: RenderAdapter<TNode, TScope, any, any>,
	host: Retainer<TNode, TScope>,
	ret: Retainer<TNode, TScope>,
	skippedHydrationNodes: Array<TNode> | undefined,
): ElementValue<TNode> {
	const {el} = ret;
	const {tag} = el;
	if (skippedHydrationNodes) {
		skippedHydrationNodes.splice(
			0,
			value == null ? 0 : Array.isArray(value) ? value.length : 1,
		);
	}

	setFlag(ret, NeedsPatch, false);
	if (tag === Text || tag === Raw) {
		setFlag(ret, NeedsCommit, false);
	}

	if (!getFlag(ret, DidCommit)) {
		setFlag(ret, DidCommit);
		setFlag(host, NeedsArrange);
		if (
			typeof tag !== "function" &&
			tag !== Fragment &&
			tag !== Portal &&
			typeof el.props.ref === "function"
		) {
			el.props.ref(adapter.read(value));
		}
	}

	return value;
}

/**
 * Commits the children of a retainer while they are still diffing. Everything
 * before the child has been committed.
 */
function followChildren<
	TNode,
	TScope,
	TRoot extends TNode | undefined,
	TResult,
>(
	adapter: RenderAdapter<TNode, unknown, TRoot, TResult>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	scope: TScope | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
	schedulePromises: Array<PromiseLike<unknown>>,
	hydrationNodes: Array<TNode> | undefined,
	diff: Promise<undefined>,
	child: Retainer<TNode, TScope> | undefined,
): Promise<Array<TNode> | undefined> {
	if (parent.pendingDiff !== diff || getFlag(parent, IsUnmounted)) {
		// The parent was diffed again or unmounted while the commit was waiting.
		return Promise.reject(ABANDONED);
	}

	const follow = (child: Retainer<TNode, TScope> | undefined) =>
		followChildren(
			adapter,
			host,
			ctx,
			scope,
			root,
			parent,
			schedulePromises,
			hydrationNodes,
			diff,
			child,
		);
	// When the diff has settled, there is nothing left to follow.
	for (; child && isDiffing(parent); child = child.fallback) {
		if (child.mask >= 0) {
			continue;
		}

		const child1 = child;
		const wait = getWait(child);
		if (wait) {
			// It never waits for longer than the diff of the parent.
			return safeRace([wait, diff]).then(() => follow(child1), abandon);
		}

		const value = commit(
			adapter,
			host,
			child,
			ctx,
			scope,
			root,
			schedulePromises,
			hydrationNodes,
			// A component in a for await...of loop diffs its children whenever it
			// yields and commits itself, so its diff is not one to follow.
			isDiffing(child) && !(child.ctx && child.ctx.pull),
		);
		if (isPromiseLike(value)) {
			return (value as Promise<unknown>).then(() => follow(child1.fallback));
		}
	}

	// The children are only shown when the diff has settled. What is left is to
	// commit the ones which were not reached, and to collect the nodes.
	const next = child;
	return diff.then(
		() =>
			parent.pendingDiff === diff
				? commitChildren(
						adapter,
						host,
						ctx,
						scope,
						root,
						parent,
						schedulePromises,
						hydrationNodes,
						false,
						true,
						next,
					)
				: abandon(),
		abandon,
	);
}

/**
 * Commits the children of a retainer.
 *
 * @param following - See commit().
 * @param isCommitted - Whether the children have been committed by a commit
 * which followed the diff, so that their nodes only have to be collected.
 * @param next - The first child which that commit did not reach.
 */
function commitChildren<
	TNode,
	TScope,
	TRoot extends TNode | undefined,
	TResult,
>(
	adapter: RenderAdapter<TNode, unknown, TRoot, TResult>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	scope: TScope | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
	schedulePromises: Array<PromiseLike<unknown>>,
	hydrationNodes: Array<TNode> | undefined,
	following = false,
	isCommitted = false,
	next?: Retainer<TNode, TScope> | undefined,
): Promise<Array<TNode> | undefined> | Array<TNode> | undefined {
	if (following && isDiffing(parent)) {
		return followChildren(
			adapter,
			host,
			ctx,
			scope,
			root,
			parent,
			schedulePromises,
			hydrationNodes,
			parent.pendingDiff!,
			parent.children,
		);
	}

	let values: Array<TNode> = [];
	// A newer diff, or a child which is not done, might still have to be
	// committed.
	let needsCommit = isDiffing(parent);
	// Whether the children which are shown might not be the shown version.
	let hasOld = false;
	const isDropped = dropVersions(parent);
	// Adapters which insert nodes do not have to arrange a host again when neither
	// it nor its children have changed.
	const isLazy =
		parent === host &&
		adapter.insert !== undefined &&
		!(host.f & (NeedsArrange | NeedsPatch));
	let isPartial = false;
	for (let child = parent.children; child; child = child.fallback) {
		if (!(child.mask & 1)) {
			hasOld = true;
			continue;
		}

		if (child === next) {
			isCommitted = false;
		}

		if (
			isLazy &&
			(child.f & (DidCommit | NeedsCommit | IsScheduling)) === DidCommit
		) {
			isPartial = true;
			continue;
		}

		const wasScheduling = getFlag(child, IsScheduling);
		let value: ElementValue<TNode>;
		if (
			isCommitted &&
			getFlag(child, DidCommit) &&
			(!getFlag(child, NeedsCommit) ||
				(child.ctx ? isPending(child.ctx) : isDiffing(child)))
		) {
			// If a component is rendering again, it commits itself. If it was
			// scheduling when the commit reached it, or if its children had not all
			// been diffed by then, it still has to be committed.
			value = getValue(child, true);
		} else if (!wasScheduling || child.ctx!.schedule) {
			// This commits a component which is mounting when it is done scheduling.
			value = commit(
				adapter,
				host,
				child,
				ctx,
				scope,
				root,
				schedulePromises,
				hydrationNodes,
				false,
				isCommitted,
			) as ElementValue<TNode>;
		}

		if (getFlag(child, IsScheduling) && child.ctx!.schedule) {
			hasOld = true;
			commitFallback(
				adapter,
				host,
				ctx,
				scope,
				root,
				parent,
				child,
				wasScheduling && !isCommitted ? schedulePromises : undefined,
			);
		}

		needsCommit = needsCommit || getFlag(child, NeedsCommit);
		if (Array.isArray(value)) {
			for (let j = 0; j < value.length; j++) {
				values.push(value[j]);
			}
		} else if (value) {
			values.push(value);
		}
	}

	setFlag(parent, NeedsCommit, needsCommit);
	if (isDropped) {
		setFlag(host, NeedsArrange);
		prune(adapter, host, ctx, root, parent);
	}

	if (isPartial && !hasOld && !getFlag(host, NeedsArrange)) {
		return;
	} else if (hasOld || isPartial) {
		values = getChildValues(parent);
	}

	return values;
}

/**
 * Finds the latest child which can be shown in place of a component which is
 * scheduling, and commits it.
 *
 * When a scheduling component is mounting asynchronously but diffs immediately,
 * it causes previous async diffs to settle, so earlier renders would resolve
 * without their own children or the children of the scheduling component.
 * Therefore, commits of earlier renders wait for the component to finish
 * scheduling, or for the children which they are rendering.
 *
 * When multiple renders race, stale commits are called in reverse order. Each
 * commit marks one more pending child and waits for the ones up to there, so
 * newer renders do not settle early because of older ones.
 *
 * @param schedulePromises - Defined when called for an earlier render.
 */
function commitFallback<
	TNode,
	TScope,
	TRoot extends TNode | undefined,
	TResult,
>(
	adapter: RenderAdapter<TNode, unknown, TRoot, TResult>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	scope: TScope | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
	child: Retainer<TNode, TScope>,
	schedulePromises: Array<PromiseLike<unknown>> | undefined,
): void {
	const schedule = child.ctx!.schedule!;
	schedule.onShow = () => prune(adapter, host, ctx, root, parent);
	const fallbacks: Array<Retainer<TNode, TScope>> = [];
	for (let ret = parent.children; ret; ret = ret.fallback) {
		if (
			ret !== child &&
			isSamePlace(ret, child) &&
			!leavingMap.has(ret) &&
			!(ret.mask & 1)
		) {
			fallbacks.unshift(ret);
		}
	}

	let promises: Array<PromiseLike<unknown>> = [schedule.promise];
	let isWaiting = !!schedulePromises;
	let shown: Retainer<TNode, TScope> | undefined;
	for (const ret of fallbacks) {
		if (getFlag(ret, DidDiff)) {
			if (isWaiting) {
				// There is something to show, so there is no need to wait.
				promises = [];
			}

			if (!getFlag(ret, IsScheduling)) {
				shown = ret;
				break;
			} else if (ret.ctx!.schedule) {
				promises.push(ret.ctx!.schedule.promise);
				isWaiting = !!schedulePromises;
			}
		} else if (isWaiting) {
			promises.push(
				Promise.resolve(getInflightDiff(ret)).then(() => {
					if (
						getFlag(child, IsScheduling) &&
						!getFlag(child, IsUnmounted) &&
						isShown(child)
					) {
						commitFallback(
							adapter,
							host,
							ctx,
							scope,
							root,
							parent,
							child,
							undefined,
						);
						propagateComponent(child.ctx!);
					}
				}),
			);
		}

		if (isWaiting) {
			isWaiting = getFlag(ret, IsSchedulingFallback);
			setFlag(ret, IsSchedulingFallback);
		}
	}

	if (shown) {
		setFlag(host, NeedsArrange);
		commit(adapter, host, shown, ctx, scope, root, [], undefined);
		for (const ret of fallbacks) {
			if (ret !== shown && getFlag(ret, IsHeld)) {
				setFlag(ret, IsHeld, false);
				detach(adapter, host, root, ret);
			}
		}

		setFlag(shown, IsHeld);
	}

	if (schedulePromises && promises.length > 1) {
		schedulePromises.push(safeRace(promises));
	}
}

/**
 * Drops the versions which are older than the last version which has settled.
 * The children which were shown are held until they are pruned.
 */
function dropVersions(parent: Retainer<unknown>): boolean {
	const versions = parent.versions;
	if (!versions) {
		return false;
	}

	let i = versions.length - 1;
	while (!versions[i].settled) {
		i--;
	}

	if (i === 0) {
		return false;
	}

	versions.splice(0, i);
	if (versions.length === 1) {
		parent.versions = undefined;
	}

	for (let child = parent.children; child; child = child.fallback) {
		const wasShown = child.mask & 1;
		child.mask >>= i;
		if (wasShown && !(child.mask & 1)) {
			setFlag(child, IsHeld);
		}
	}

	return true;
}

/**
 * Unlinks and unmounts the children which are in none of the versions.
 */
function prune<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
): void {
	const scheduling: Array<Retainer<TNode, TScope>> = [];
	for (let child = parent.children; child; child = child.fallback) {
		if (getFlag(child, IsScheduling) && child.mask & 1) {
			scheduling.push(child);
		}
	}

	const removing1 = removing;
	const nodes: Array<TNode> = [];
	removing = adapter.removeAll && {host, nodes};
	let previous: Retainer<TNode, TScope> | undefined;
	let next: Retainer<TNode, TScope> | undefined;
	for (let child = parent.children; child; child = next) {
		next = child.fallback;
		if (child.mask & 1) {
			setFlag(child, IsHeld, false);
			previous = child;
			continue;
		}

		if (
			!leavingMap.has(child) &&
			!scheduling.some((child1) => isSamePlace(child, child1))
		) {
			const wasShown = getFlag(child, IsHeld);
			setFlag(child, IsHeld, false);
			if (child.mask) {
				// A pending version still needs the child.
				if (wasShown) {
					detach(adapter, host, root, child);
				}
			} else {
				const promise = unmount(adapter, host, ctx, root, child, false);
				if (promise && wasShown) {
					leave(adapter, host, ctx, root, parent, child, promise);
				} else {
					if (previous) {
						previous.fallback = next;
					} else {
						parent.children = next;
					}

					child.fallback = undefined;
					continue;
				}
			}
		}

		previous = child;
	}

	removing = removing1;
	if (nodes.length) {
		adapter.removeAll!({nodes, parentNode: host.value as TNode, root});
	}
}

/** The nodes which are going to be removed from a host all at once. */
let removing: {host: Retainer<any>; nodes: Array<any>} | undefined;

/**
 * Keeps showing a child until its async cleanup callbacks have settled.
 */
function leave<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
	child: Retainer<TNode, TScope>,
	promise: Promise<unknown>,
): void {
	setFlag(child, IsHeld);
	child.mask = 0;
	leavingMap.set(child, promise);
	promise.finally(() => {
		leavingMap.delete(child);
		setFlag(child, IsHeld, false);
		prune(adapter, host, ctx, root, parent);
	});
}

/**
 * Removes the nodes of a retainer which is not shown but might be again.
 */
function detach<TNode, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, any, TRoot, any>,
	host: Retainer<TNode>,
	root: TRoot | undefined,
	ret: Retainer<TNode>,
): void {
	setFlag(host, NeedsArrange);
	for (const node of wrap(getValue(ret))) {
		adapter.remove({
			node: node as TNode,
			parentNode: host.value as TNode,
			isNested: false,
			root,
		});
	}
}

function commitText<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	host: Retainer<TNode, TScope>,
	ret: Retainer<TNode, TScope>,
	el: Element<Text>,
	scope: TScope | undefined,
	hydrationNodes: Array<TNode> | undefined,
	root: TRoot | undefined,
): TNode {
	const value = adapter.text({
		value: el.props.value,
		scope,
		oldNode: ret.value as TNode,
		hydrationNodes,
		root,
	});

	if (value !== ret.value) {
		setFlag(host, NeedsArrange);
	}

	ret.value = value;
	return value;
}

function commitRaw<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	host: Retainer<TNode>,
	ret: Retainer<TNode>,
	scope: TScope | undefined,
	hydrationNodes: Array<TNode> | undefined,
	root: TRoot | undefined,
): ElementValue<TNode> {
	if (!ret.oldProps || ret.oldProps.value !== ret.el.props.value) {
		const oldNodes = wrap(ret.value);
		for (let i = 0; i < oldNodes.length; i++) {
			const oldNode = oldNodes[i];
			adapter.remove({
				node: oldNode,
				parentNode: host.value as TNode,
				isNested: false,
				root,
			});
		}
		setFlag(host, NeedsArrange);
		ret.value = adapter.raw({
			value: ret.el.props.value as any,
			scope,
			hydrationNodes,
			root,
		});
	}

	ret.oldProps = stripSpecialProps(ret.el.props);
	return ret.value;
}

/**
 * What was committed for an element whose nodes can be copied: hosts and text,
 * all the way down.
 */
interface Template<TNode> {
	tag: Tag;
	scope: unknown;
	props: Record<string, any>;
	/** The props which copies have. */
	copied: Record<string, any>;
	/** The number of props. */
	size: number;
	text: string | undefined;
	children: Template<TNode> | undefined;
	next: Template<TNode> | undefined;
}

interface TemplateSlot {
	adapter: RenderAdapter<any, any, any, any>;
	template: Template<any> | undefined;
	/** A copy which is not changed. */
	node: unknown;
	/** Falls when the template does not match, until no new ones are made. */
	credit: number;
}

/** The last templates, by component or by the retainer of the parent. */
const templates = new WeakMap<object, TemplateSlot>();

function createTemplate<TNode>(
	adapter: RenderAdapter<TNode, any, any, any>,
	ret: Retainer<TNode>,
): Template<TNode> | undefined {
	const {tag} = ret.el;
	if (tag === Text) {
		return {
			tag,
			scope: undefined,
			props: ret.el.props,
			copied: ret.el.props,
			size: 0,
			text: ret.el.props.value as string,
			children: undefined,
			next: undefined,
		};
	}

	const props = ret.oldProps!;
	if (
		!isPlain(ret) ||
		!adapter.isCloneable!({
			tag: tag as string,
			node: ret.value as TNode,
			props,
		})
	) {
		return;
	}

	let copied = props;
	let size = 0;
	for (const name in props) {
		size++;
		if (typeof props[name] === "function") {
			if (copied === props) {
				copied = {...props};
			}

			delete copied[name];
		}
	}

	const template: Template<TNode> = {
		tag,
		scope: ret.scope,
		props,
		copied,
		size,
		text: ret.text,
		children: undefined,
		next: undefined,
	};
	let previous: Template<TNode> | undefined;
	for (let child = ret.children; child; child = child.fallback) {
		const template1 = createTemplate(adapter, child);
		if (!template1) {
			return;
		} else if (previous) {
			previous.next = template1;
		} else {
			template.children = template1;
		}

		previous = template1;
	}

	return template;
}

/**
 * Finds where the template for a retainer is kept, if it is the only child of a
 * component or in a long list, because then there might be others like it.
 */
function getTemplateSlot<TNode>(
	adapter: RenderAdapter<TNode, any, any, any>,
	ret: Retainer<TNode>,
): TemplateSlot | undefined {
	const parent = ret.parent!;
	const isInComponent = typeof parent.el.tag === "function";
	if (!isInComponent && ret.index < 8) {
		return;
	}

	const key = isInComponent ? (parent.el.tag as Component) : parent;
	let slot = templates.get(key);
	if (!slot || slot.adapter !== adapter) {
		slot = {adapter, template: undefined, node: undefined, credit: 1};
		templates.set(key, slot);
	}

	return slot;
}

/** Makes a template from a retainer which has just been committed. */
function setTemplate<TNode, TRoot extends TNode | undefined>(
	slot: TemplateSlot,
	ret: Retainer<TNode>,
	root: TRoot | undefined,
): void {
	if (slot.credit-- <= 0 && slot.credit > -8) {
		slot.template = createTemplate(slot.adapter, ret);
		slot.node = slot.template && slot.adapter.clone!({node: ret.value, root});
	}
}

/** Checks whether there is nothing about a host which a copy would miss. */
function isPlain(ret: Retainer<unknown>): boolean {
	const {tag, props} = ret.el;
	return (
		typeof tag === "string" &&
		props.ref === undefined &&
		props.copy === undefined &&
		props.hydrate === undefined &&
		!ret.versions &&
		!isDiffing(ret)
	);
}

/** Checks whether a retainer which was not committed looks like a template. */
function isLike(ret: Retainer<unknown>, template: Template<unknown>): boolean {
	if (ret.el.tag !== template.tag || getFlag(ret, DidCommit)) {
		return false;
	} else if (template.tag === Text) {
		return true;
	} else if (
		!isPlain(ret) ||
		ret.scope !== template.scope ||
		(ret.text === undefined) !== (template.text === undefined) ||
		!hasSameNames(ret, template)
	) {
		return false;
	}

	let template1 = template.children;
	let child = ret.children;
	for (; child && template1; child = child.fallback) {
		if (!isLike(child, template1)) {
			return false;
		}

		template1 = template1.next;
	}

	return child === undefined && template1 === undefined;
}

/** Commits a retainer with a copy of the node of its template. */
function commitCopy<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	ret: Retainer<TNode, TScope>,
	template: Template<TNode>,
	node: TNode,
	root: TRoot | undefined,
): void {
	const isPatching = getFlag(ret, NeedsPatch);
	ret.value = node;
	ret.f = (ret.f & ~(NeedsCommit | NeedsPatch | NeedsArrange)) | DidCommit;
	if (template.tag === Text) {
		if (ret.el.props.value !== template.text) {
			adapter.text({
				value: ret.el.props.value as string,
				scope: ret.scope,
				oldNode: node,
				hydrationNodes: undefined,
				root,
			});
		}

		return;
	}

	const tag = template.tag as string;
	let props = template.copied;
	if (isPatching) {
		props = stripSpecialProps(ret.el.props);
		adapter.patch({
			tag,
			tagName: tag,
			node,
			props,
			oldProps: template.copied,
			scope: ret.scope,
			root,
			copyProps: undefined,
			isHydrating: false,
			quietProps: undefined,
		});
	}

	ret.oldProps = props;
	if (ret.text !== undefined) {
		const textNode = (ret.textNode = adapter.walk!(node, false));
		if (ret.text !== template.text) {
			adapter.text({
				value: ret.text,
				scope: ret.scope,
				oldNode: textNode,
				hydrationNodes: undefined,
				root,
			});
		}

		return;
	}

	let template1 = template.children;
	for (let child = ret.children; child; child = child.fallback) {
		node = adapter.walk!(node, child !== ret.children);
		commitCopy(adapter, child, template1!, node, root);
		template1 = template1!.next;
	}
}

/**
 * Checks whether the props of a retainer have the same names as the ones of a
 * template. NeedsPatch is cleared if a copy already has all of them.
 */
function hasSameNames(
	ret: Retainer<unknown>,
	template: Template<unknown>,
): boolean {
	const {props} = ret.el;
	const {props: props1, copied} = template;
	let size = 0;
	let isSame = true;
	for (const name in props) {
		if (name !== "key" && name !== "children") {
			const value = props[name];
			if (value === undefined || value !== copied[name]) {
				if (!(name in props1)) {
					return false;
				}

				isSame = false;
			}

			size++;
		}
	}

	setFlag(ret, NeedsPatch, !isSame);
	return size === template.size;
}

function commitHost<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	ret: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, unknown> | undefined,
	root: TRoot | undefined,
	schedulePromises: Array<PromiseLike<unknown>>,
	hydrationNodes: Array<TNode> | undefined,
	following = false,
	isCommitted = false,
): Promise<ElementValue<TNode>> | ElementValue<TNode> {
	const tag = ret.el.tag as string | symbol;
	const tagName = getTagName(tag);
	const oldProps = ret.oldProps;
	const isPatching = !oldProps || getFlag(ret, NeedsPatch);
	const props = isPatching ? stripSpecialProps(ret.el.props) : oldProps;
	let node = ret.value as TNode;

	let copyProps: Set<string> | undefined;
	let copyChildren = false;
	if (oldProps && isPatching) {
		for (const propName in props) {
			if (props[propName] === Copy) {
				// The Copy tag can be used to skip the patching of a prop.
				//   <div class={shouldPatchClass ? "class-name" : Copy} />
				props[propName] = oldProps[propName];
				(copyProps = copyProps || new Set()).add(propName);
			}
		}

		if (typeof ret.el.props.copy === "string") {
			const copyMetaProp = new MetaProp("copy", ret.el.props.copy);
			if (copyMetaProp.include) {
				for (const propName of copyMetaProp.props) {
					if (propName in oldProps) {
						props[propName] = oldProps[propName];
						(copyProps = copyProps || new Set()).add(propName);
					}
				}
			} else {
				for (const propName in oldProps) {
					if (!copyMetaProp.props.has(propName)) {
						props[propName] = oldProps[propName];
						(copyProps = copyProps || new Set()).add(propName);
					}
				}
			}

			copyChildren = copyMetaProp.includes("children");
		}
	}

	const scope = ret.scope;
	let childHydrationNodes: Array<TNode> | undefined;
	let quietProps: Set<string> | undefined;
	let hydrationMetaProp: MetaProp | undefined;
	if (!getFlag(ret, DidCommit)) {
		if (tag === Portal) {
			if (ret.el.props.hydrate && typeof ret.el.props.hydrate !== "string") {
				childHydrationNodes = adapter.adopt({
					tag,
					tagName,
					node,
					props,
					scope,
					root,
				});

				if (childHydrationNodes) {
					for (let i = 0; i < childHydrationNodes.length; i++) {
						adapter.remove({
							node: childHydrationNodes[i],
							parentNode: node,
							isNested: false,
							root,
						});
					}
				}
			}
		} else {
			if (!node && hydrationNodes) {
				const nextChild = hydrationNodes.shift();
				if (typeof ret.el.props.hydrate === "string") {
					hydrationMetaProp = new MetaProp("hydration", ret.el.props.hydrate);
					if (hydrationMetaProp.include) {
						// if we're in inclusive mode, we add all props to quietProps and
						// remove props specified in the metaprop
						quietProps = new Set(Object.keys(props));
						for (const propName of hydrationMetaProp.props) {
							quietProps.delete(propName);
						}
					} else {
						quietProps = hydrationMetaProp.props;
					}
				}
				childHydrationNodes = adapter.adopt({
					tag,
					tagName,
					node: nextChild!,
					props: ret.el.props,
					scope,
					root,
				});

				if (childHydrationNodes) {
					node = nextChild!;
					for (let i = 0; i < childHydrationNodes.length; i++) {
						adapter.remove({
							node: childHydrationNodes[i],
							parentNode: node,
							isNested: false,
							root,
						});
					}
				}
			}

			// TODO: For some reason, there are cases where the node is already set
			// and the DidCommit flag is false. Not checking for node fails a test
			// where a child dispatches an event in a schedule callback, the parent
			// listens for this event and refreshes.
			if (!node) {
				node = adapter.create({
					tag,
					tagName,
					props,
					scope,
					root,
				});
			}
			ret.value = node;
		}
	}

	if (tag !== Portal && isPatching) {
		adapter.patch({
			tag,
			tagName,
			node,
			props,
			oldProps,
			scope,
			root,
			copyProps,
			isHydrating: !!childHydrationNodes,
			quietProps,
		});
	}

	const children = copyChildren
		? undefined
		: ret.text !== undefined
			? commitLoneText(
					adapter,
					ret,
					root,
					hydrationMetaProp && !hydrationMetaProp.includes("children")
						? undefined
						: childHydrationNodes,
				)
			: commitChildren(
					adapter,
					ret,
					ctx,
					scope,
					tag === Portal ? (node as TRoot) : root,
					ret,
					schedulePromises,
					hydrationMetaProp && !hydrationMetaProp.includes("children")
						? undefined
						: childHydrationNodes,
					following,
					isCommitted,
				);
	if (following && isPromiseLike(children)) {
		return resume(
			children as Promise<Array<TNode>>,
			commitHostEnd<TNode, TScope, TRoot>,
			adapter,
			ret,
			props,
			root,
		);
	}

	return commitHostEnd(
		children as Array<TNode> | undefined,
		adapter,
		ret,
		props,
		root,
	);
}

/** Commits the text of a host whose only child is text. */
function commitLoneText<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	ret: Retainer<TNode, TScope>,
	root: TRoot | undefined,
	hydrationNodes: Array<TNode> | undefined,
): Array<TNode> {
	const node = adapter.text({
		value: ret.text!,
		scope: ret.scope,
		oldNode: ret.textNode,
		hydrationNodes,
		root,
	});
	if (node !== ret.textNode) {
		ret.textNode = node;
		setFlag(ret, NeedsArrange);
	}

	setFlag(ret, NeedsCommit, false);
	return [node];
}

function commitHostEnd<TNode, TScope, TRoot extends TNode | undefined>(
	children: Array<TNode> | undefined,
	adapter: RenderAdapter<TNode, TScope, TRoot, unknown>,
	ret: Retainer<TNode, TScope>,
	props: Record<string, any>,
	root: TRoot | undefined,
): ElementValue<TNode> {
	const tag = ret.el.tag as string | symbol;
	const node = ret.value as TNode;
	if (children) {
		// The root of a portal can change.
		const isArranged = tag !== Portal && !getFlag(ret, NeedsArrange);
		adapter.arrange({
			tag,
			tagName: getTagName(tag),
			node,
			props,
			children,
			oldProps: ret.oldProps,
			scope: ret.scope,
			root,
			isArranged,
		});
		setFlag(ret, NeedsArrange, false);
	}

	ret.oldProps = props;
	if (tag === Portal) {
		flush(adapter, ret.value as TRoot);
		// The root passed to Portal elements are opaque to parents so we return
		// undefined here.
		return;
	}

	return node;
}

class MetaProp {
	declare include: boolean;
	declare props: Set<string>;

	constructor(propName: string, propValue: string) {
		this.include = true;
		this.props = new Set<string>();
		let noBangs = true;
		let allBangs = true;
		const tokens = propValue.split(/[,\s]+/);
		for (let i = 0; i < tokens.length; i++) {
			const token = tokens[i].trim();
			if (!token) {
				continue;
			} else if (token.startsWith("!")) {
				noBangs = false;
				this.props.add(token.slice(1));
			} else {
				allBangs = false;
				this.props.add(token);
			}
		}

		if (!allBangs && !noBangs) {
			console.error(
				`Invalid ${propName} prop "${propValue}".\nUse prop or !prop but not both.`,
			);
			this.include = true;
			this.props.clear();
		} else {
			this.include = noBangs;
		}
	}

	includes(propName: string): boolean {
		if (this.include) {
			return this.props.has(propName);
		} else {
			return !this.props.has(propName);
		}
	}
}

function contextContains(parent: ContextState, child: ContextState): boolean {
	for (
		let current: ContextState | undefined = child;
		current !== undefined;
		current = current.parent
	) {
		if (current === parent) {
			return true;
		}
	}

	return false;
}

// When rendering is done without a root, we use this special anonymous root to
// make sure after callbacks are still called.
const ANONYMOUS_ROOT: any = {};
/** Checks whether a component or one of its parents is not shown yet. */
function isWaiting(ctx: ContextState): boolean {
	for (let ctx1: ContextState | undefined = ctx; ctx1; ctx1 = ctx1.parent) {
		if (ctx1.schedule || getFlag(ctx1.ret, IsScheduling)) {
			return true;
		}
	}

	return false;
}

function flush<TRoot>(
	adapter: RenderAdapter<unknown, unknown, TRoot>,
	root: TRoot | undefined,
	initiator?: ContextState,
) {
	if (root != null) {
		adapter.finalize(root);
	}

	if (typeof root !== "object" || root === null) {
		root = ANONYMOUS_ROOT;
	}

	// The initiator is the context which initiated the rendering process. If
	// initiator is defined we call and clear all flush callbacks which are
	// registered with the initiator or with a child context of the initiator,
	// because they are fully rendered.
	//
	// If no initiator is provided, we can call and clear all flush callbacks
	// which are not scheduling.
	const afterMap = afterMapByRoot.get(root as any);
	if (afterMap) {
		const afterMap1 = new Map<ContextState, Set<ValueCallback>>();
		for (const [ctx, callbacks] of afterMap) {
			if (isWaiting(ctx) || (initiator && !contextContains(initiator, ctx))) {
				// copy over callbacks to the new map (defer them)
				afterMap.delete(ctx);
				afterMap1.set(ctx, callbacks);
			}
		}

		if (afterMap1.size) {
			afterMapByRoot.set(root as any, afterMap1);
		} else {
			afterMapByRoot.delete(root as any);
		}

		for (const [ctx, callbacks] of afterMap) {
			const value = adapter.read(getValue(ctx.ret));
			for (const callback of callbacks) {
				callback(value);
			}
		}
	}
}

/**
 * @returns A promise if the retainer has to be shown until async cleanup
 * callbacks have settled.
 */
function unmount<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	host: Retainer<TNode>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	root: TRoot | undefined,
	ret: Retainer<TNode>,
	isNested: boolean,
): Promise<unknown> | undefined {
	if (typeof ret.el.tag !== "function") {
		// Components can be unmounted a second time while they linger.
		if (getFlag(ret, IsUnmounted)) {
			return;
		}

		setFlag(ret, IsUnmounted);
	}

	if (typeof ret.el.tag === "function") {
		// A component has not run if a sibling before it threw.
		return ret.ctx && unmountComponent(ret.ctx, isNested);
	} else if (ret.el.tag === Fragment) {
		return unmountChildren(adapter, host, ctx, root, ret, isNested);
	} else if (ret.el.tag === Portal) {
		unmountChildren(adapter, ret, ctx, ret.value as TRoot, ret, false);
		if (ret.value != null) {
			adapter.finalize(ret.value as TRoot);
		}
	} else {
		if (ret.children) {
			unmountChildren(adapter, ret, ctx, root, ret, true);
		} else if (ret.textNode !== undefined) {
			adapter.remove({
				node: ret.textNode,
				parentNode: ret.value as TNode,
				isNested: true,
				root,
			});
		}

		if (getFlag(ret, DidCommit)) {
			if (ctx && ctx.host === host) {
				// Remove the value from every context which shares the same host.
				removeEventTargetDelegates(
					ctx.ctx,
					[ret.value],
					(ctx1) => ctx1[_ContextState].host === host,
				);
			}

			if (!isNested) {
				setFlag(host, NeedsArrange);
				if (removing && removing.host === host) {
					removing.nodes.push(ret.value);
					isNested = true;
				}
			}

			adapter.remove({
				node: ret.value as TNode,
				parentNode: host.value as TNode,
				isNested,
				root,
			});
		}
	}
}

function unmountChildren<
	TNode,
	TScope,
	TRoot extends TNode | undefined,
	TResult,
>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	host: Retainer<TNode>,
	ctx: ContextState<TNode, TScope, TRoot, TResult> | undefined,
	root: TRoot | undefined,
	ret: Retainer<TNode>,
	isNested: boolean,
): Promise<unknown> | undefined {
	let promises: Array<Promise<unknown>> | undefined;
	let next: Retainer<TNode> | undefined;
	for (let child = ret.children; child; child = next) {
		next = child.fallback;
		if (leavingMap.has(child) && !isNested) {
			(promises = promises || []).push(leavingMap.get(child)!);
			continue;
		}

		const promise = unmount(adapter, host, ctx, root, child, isNested);
		if (promise && isShown(child)) {
			leave(adapter, host, ctx, root, ret, child, promise);
			(promises = promises || []).push(promise);
		}
	}

	ret.versions = undefined;
	if (promises) {
		let previous: Retainer<TNode> | undefined;
		for (let child = ret.children; child; child = child.fallback) {
			if (leavingMap.has(child)) {
				if (previous) {
					previous.fallback = child;
				} else {
					ret.children = child;
				}

				previous = child;
			}
		}

		if (previous) {
			previous.fallback = undefined;
		}

		return Promise.all(promises);
	}
}

const provisionMaps = new WeakMap<ContextState, Map<unknown, unknown>>();

// The value parameter is any because these sets erase each context's TResult:
// callbacks are registered as (value: TResult) => unknown but stored keyed by
// non-generic ContextState.
type ValueCallback = (value: any) => unknown;

const scheduleMap = new WeakMap<ContextState, Set<ValueCallback>>();

const cleanupMap = new WeakMap<ContextState, Set<ValueCallback>>();

// keys are roots
const afterMapByRoot = new WeakMap<
	object,
	Map<ContextState, Set<ValueCallback>>
>();

interface PullController {
	iterationP: Promise<ChildrenIteratorResult> | undefined;
	diff: Promise<undefined> | undefined;
	onChildError: ((err: unknown) => void) | undefined;
}

interface ScheduleController {
	promise: Promise<unknown>;
	onAbort: () => void;
	/** Unmounts the children which were shown in place of the component. */
	onShow: (() => void) | undefined;
}

// TODO: allow ContextState to be initialized for testing purposes
/**
 * @internal
 * The internal class which holds context data.
 */
class ContextState<
	TNode = unknown,
	TScope = unknown,
	TRoot extends TNode | undefined = TNode | undefined,
	TResult = unknown,
> {
	/** The adapter of the renderer which created this context. */
	declare adapter: RenderAdapter<TNode, TScope, TRoot, TResult>;

	/** The root node as set by the nearest ancestor portal. */
	declare root: TRoot | undefined;

	/**
	 * The nearest ancestor host or portal retainer.
	 *
	 * When refresh is called, the host element will be arranged as the last step
	 * of the commit, to make sure the parent's children properly reflects the
	 * components's childrenk
	 */
	declare host: Retainer<TNode>;

	/** The parent context state. */
	declare parent: ContextState | undefined;

	/** The actual context associated with this state. */
	declare ctx: Context<unknown, TResult>;

	/** The value of the scope at the point of element's creation. */
	declare scope: TScope | undefined;

	/** A bitmask. See COMPONENT FLAGS above. */
	declare f: number;

	/** The internal node associated with this context. */
	declare ret: Retainer<TNode>;

	/**
	 * Any iterator returned by a component function.
	 *
	 * Existence of this property implies that the component is a generator
	 * component. It is deleted when a component is returned.
	 */
	declare iterator:
		| Iterator<Children, Children | void, unknown>
		| AsyncIterator<Children, Children | void, unknown>
		| undefined;

	// See runComponent() for a description of these properties.
	declare inflight: [Promise<undefined>, Promise<undefined>] | undefined;
	declare enqueued: [Promise<undefined>, Promise<undefined>] | undefined;

	/**
	 * A promise which is defined while the component has been asked for
	 * children it has not produced. It settles when the children have been
	 * diffed, as opposed to when they have finished diffing, or when something
	 * else has to be waited for first, in which case it is defined again. It
	 * rejects when the component fails. See setReady().
	 */
	declare ready: Promise<unknown> | undefined;

	declare pull: PullController | undefined;

	// The onPropsProvided callback is set when a component requests props via
	// the for await...of loop and props are not available. It is called when
	// the component is updated or refreshed.
	declare onPropsProvided: ((props: unknown) => unknown) | undefined;
	// The onPropsRequested callback is set when a component is updated or
	// refreshed but the new props are not consumed. It is called when the new
	// props are requested.
	declare onPropsRequested: (() => unknown) | undefined;

	declare schedule: ScheduleController | undefined;

	/** Defined during the first commit, if the adapter tracks output. */
	declare output: ComponentOutput<TNode> | undefined;

	constructor(
		adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
		root: TRoot,
		host: Retainer<TNode>,
		parent: ContextState | undefined,
		scope: TScope | undefined,
		ret: Retainer<TNode>,
	) {
		this.f = 0;
		this.adapter = adapter;
		this.root = root;
		this.host = host;
		this.parent = parent;
		// This property must be set after this.parent is set because the Context
		// constructor reads this.parent.
		this.ctx = new Context(this);
		this.scope = scope;
		this.ret = ret;

		this.iterator = undefined;
		this.inflight = undefined;
		this.enqueued = undefined;
		this.ready = undefined;

		this.onPropsProvided = undefined;
		this.onPropsRequested = undefined;

		this.pull = undefined;
		this.schedule = undefined;
		this.output = undefined;
	}
}

// Public type that only extracts props from component functions
export type ComponentProps<T> = T extends () => unknown
	? {}
	: T extends (props: infer U) => unknown
		? U
		: never;

// Public helper type that handles both component functions and regular objects
export type ComponentPropsOrProps<T> = T extends (...args: any[]) => unknown
	? ComponentProps<T>
	: T;

const _ContextState = Symbol.for("crank.ContextState");

/**
 * A class which is instantiated and passed to every component as its this
 * value/second parameter. Contexts form a tree just like elements and all
 * components in the element tree are connected via contexts. Components can
 * use this tree to communicate data upwards via events and downwards via
 * provisions.
 *
 * @template [T=*] - The expected shape of the props passed to the component,
 * or a component function. Used to strongly type the Context iterator methods.
 * @template [TResult=*] - The readable element value type. It is used in
 * places such as the return value of refresh and the argument passed to
 * schedule and cleanup callbacks.
 */
export class Context<
	T = any,
	TResult = any,
> extends CustomEventTarget<Context> {
	/**
	 * @internal
	 * DO NOT USE READ THIS PROPERTY.
	 */
	declare [_ContextState]: ContextState<unknown, unknown, unknown, TResult>;

	// TODO: If we could make the constructor function take a nicer value, it
	// would be useful for testing purposes.
	constructor(state: ContextState<unknown, unknown, unknown, TResult>) {
		super(state.parent ? state.parent.ctx : null);
		this[_ContextState] = state;
	}

	/**
	 * The current props of the associated element.
	 */
	get props(): ComponentPropsOrProps<T> {
		return this[_ContextState].ret.el.props as ComponentPropsOrProps<T>;
	}

	get isExecuting(): boolean {
		return getFlag(this[_ContextState], IsExecuting);
	}

	get isUnmounted(): boolean {
		return getFlag(this[_ContextState].ret, IsUnmounted);
	}

	/**
	 * Whether the component is being rendered by a call to hydrate() which
	 * has not finished.
	 */
	get isHydrating(): boolean {
		const root = this[_ContextState].root;
		return (
			typeof root === "object" && root !== null && hydratingRoots.has(root)
		);
	}

	*[Symbol.iterator](): Generator<ComponentPropsOrProps<T>, undefined> {
		const ctx = this[_ContextState];
		setFlag(ctx, IsInForOfLoop);
		try {
			while (!getFlag(ctx.ret, IsUnmounted) && !getFlag(ctx, IsErrored)) {
				if (getFlag(ctx, NeedsToYield)) {
					throw new Error(
						`<${getTagName(ctx.ret.el.tag)}> context iterated twice without a yield`,
					);
				} else {
					setFlag(ctx, NeedsToYield);
				}

				yield ctx.ret.el.props as ComponentPropsOrProps<T>;
			}
		} finally {
			setFlag(ctx, IsInForOfLoop, false);
		}
	}

	async *[Symbol.asyncIterator](): AsyncGenerator<
		ComponentPropsOrProps<T>,
		undefined
	> {
		const ctx = this[_ContextState];
		setFlag(ctx, IsInForAwaitOfLoop);
		try {
			while (!getFlag(ctx.ret, IsUnmounted) && !getFlag(ctx, IsErrored)) {
				if (getFlag(ctx, NeedsToYield)) {
					throw new Error(
						`<${getTagName(ctx.ret.el.tag)}> context iterated twice without a yield`,
					);
				} else {
					setFlag(ctx, NeedsToYield);
				}

				if (getFlag(ctx, PropsAvailable)) {
					setFlag(ctx, PropsAvailable, false);
					yield ctx.ret.el.props;
				} else {
					const props = await new Promise<ComponentPropsOrProps<T>>(
						(resolve) =>
							(ctx.onPropsProvided = resolve as (props: unknown) => unknown),
					);
					if (getFlag(ctx.ret, IsUnmounted) || getFlag(ctx, IsErrored)) {
						break;
					}

					yield props;
				}

				if (ctx.onPropsRequested) {
					ctx.onPropsRequested();
					ctx.onPropsRequested = undefined;
				}
			}
		} finally {
			setFlag(ctx, IsInForAwaitOfLoop, false);
			if (ctx.onPropsRequested) {
				ctx.onPropsRequested();
				ctx.onPropsRequested = undefined;
			}
		}
	}

	/**
	 * Re-executes a component.
	 *
	 * @param callback - Optional callback to execute before refresh
	 * @returns The rendered result of the component or a promise thereof if the
	 * component or its children execute asynchronously.
	 */
	refresh(callback?: () => unknown): Promise<TResult> | TResult {
		const ctx = this[_ContextState];
		if (getFlag(ctx.ret, IsUnmounted)) {
			console.error(
				`Component <${getTagName(ctx.ret.el.tag)}> is unmounted. Check the isUnmounted property if necessary.`,
			);
			return ctx.adapter.read(getValue(ctx.ret));
		} else if (getFlag(ctx, IsExecuting)) {
			console.error(
				`Component <${getTagName(ctx.ret.el.tag)}> is already executing Check the isExecuting property if necessary.`,
			);
			return ctx.adapter.read(getValue(ctx.ret));
		}

		if (callback) {
			const result = callback();
			if (isPromiseLike(result)) {
				return Promise.resolve(result).then(() => {
					if (!getFlag(ctx.ret, IsUnmounted)) {
						return this.refresh();
					}
					return ctx.adapter.read(getValue(ctx.ret));
				});
			}
		}

		if (ctx.schedule || getFlag(ctx.ret, IsScheduling)) {
			setFlag(ctx, IsSchedulingRefresh);
		}

		const commitLabel = "commit (" + getTagName(ctx.ret.el.tag) + ")";
		let diff: Promise<undefined> | undefined;
		const schedulePromises: Array<PromiseLike<unknown>> = [];
		// If a parent is waiting to show an update which changed this component,
		// they are committed together.
		const isChanged = getFlag(ctx.ret, NeedsCommit);
		const commit = (old?: ArrangedNodes<unknown>) =>
			isChanged && ctx.parent && isWaiting(ctx.parent)
				? getValue(ctx.ret)
				: (commitComponent(
						ctx,
						schedulePromises,
						undefined,
						old,
					) as ElementValue<unknown>);
		try {
			setFlag(ctx, IsRefreshing);
			if (ctx.inflight) {
				// This refresh supersedes the in-flight run: the component itself has
				// declared that whatever that run yields is already stale.
				setFlag(ctx, IsSupersededByRefresh);
			}

			const old =
				getFlag(ctx.ret, DidCommit) && !getFlag(ctx.ret, IsScheduling)
					? {
							values: getChildValues(ctx.ret),
							isArranged: !getFlag(ctx.host, NeedsArrange),
						}
					: undefined;
			diff = enqueueComponent(ctx);
			if (isPromiseLike(diff)) {
				return diff
					.then(() => {
						if (isAwaitingCommit(ctx)) {
							return ctx.adapter.read(getValue(ctx.ret));
						}

						markStart(commitLabel);
						const value = commit();
						measureMark(commitLabel);
						return ctx.adapter.read(value);
					})
					.then((result) => {
						if (schedulePromises.length) {
							return Promise.all(schedulePromises).then(() => {
								return ctx.adapter.read(getValue(ctx.ret));
							});
						}

						return result;
					})
					.catch((err) => {
						const diff = propagateError(ctx, err, schedulePromises);
						if (diff) {
							return diff.then(() => {
								if (schedulePromises.length) {
									return Promise.all(schedulePromises).then(() => {
										return ctx.adapter.read(getValue(ctx.ret));
									});
								}

								return ctx.adapter.read(getValue(ctx.ret));
							});
						}

						if (schedulePromises.length) {
							return Promise.all(schedulePromises).then(() => {
								return ctx.adapter.read(getValue(ctx.ret));
							});
						}

						return ctx.adapter.read(getValue(ctx.ret));
					})
					.finally(() => setFlag(ctx, IsRefreshing, false));
			}

			if (isAwaitingCommit(ctx)) {
				return ctx.adapter.read(getValue(ctx.ret));
			}

			markStart(commitLabel);
			const result = ctx.adapter.read(commit(old));
			measureMark(commitLabel);
			if (schedulePromises.length) {
				return Promise.all(schedulePromises).then(() => {
					return ctx.adapter.read(getValue(ctx.ret));
				});
			}

			return result;
		} catch (err) {
			// TODO: await schedulePromises
			const diff = propagateError(ctx, err, schedulePromises);
			if (diff) {
				return diff
					.then(() => {
						if (schedulePromises.length) {
							return Promise.all(schedulePromises).then(() => {
								return ctx.adapter.read(getValue(ctx.ret));
							});
						}
					})
					.then(() => ctx.adapter.read(getValue(ctx.ret)));
			}

			if (schedulePromises.length) {
				return Promise.all(schedulePromises).then(() => {
					return ctx.adapter.read(getValue(ctx.ret));
				});
			}

			return ctx.adapter.read(getValue(ctx.ret));
		} finally {
			if (!isPromiseLike(diff)) {
				setFlag(ctx, IsRefreshing, false);
			}
		}
	}

	/**
	 * Registers a callback which fires when the component's children are
	 * created. Will only fire once per callback and update.
	 */
	schedule(): Promise<TResult>;
	schedule(callback: (value: TResult) => unknown): void;
	schedule(callback?: (value: TResult) => unknown): Promise<TResult> | void {
		if (!callback) {
			return new Promise<TResult>((resolve) => this.schedule(resolve));
		}

		const ctx = this[_ContextState];
		let callbacks = scheduleMap.get(ctx);
		if (!callbacks) {
			callbacks = new Set<ValueCallback>();
			scheduleMap.set(ctx, callbacks);
		}

		callbacks.add(callback);
	}

	/**
	 * Registers a callback which fires when the component's children are fully
	 * rendered. Will only fire once per callback and update.
	 */
	after(): Promise<TResult>;
	after(callback: (value: TResult) => unknown): void;
	after(callback?: (value: TResult) => unknown): Promise<TResult> | void {
		if (!callback) {
			return new Promise<TResult>((resolve) => this.after(resolve));
		}
		const ctx = this[_ContextState];
		const root = ctx.root || ANONYMOUS_ROOT;
		let afterMap = afterMapByRoot.get(root);
		if (!afterMap) {
			afterMap = new Map<ContextState, Set<ValueCallback>>();
			afterMapByRoot.set(root, afterMap);
		}

		let callbacks = afterMap.get(ctx);
		if (!callbacks) {
			callbacks = new Set<ValueCallback>();
			afterMap.set(ctx, callbacks);
		}

		callbacks.add(callback);
	}

	/**
	 * Registers a callback which fires when the component unmounts.
	 *
	 * The callback can be async to defer the unmounting of a component's children.
	 */
	cleanup(): Promise<TResult>;
	cleanup(callback: (value: TResult) => unknown): void;
	cleanup(callback?: (value: TResult) => unknown): Promise<TResult> | void {
		if (!callback) {
			return new Promise<TResult>((resolve) => this.cleanup(resolve));
		}
		const ctx = this[_ContextState];

		if (getFlag(ctx.ret, IsUnmounted)) {
			const value = ctx.adapter.read(getValue(ctx.ret));
			callback(value);
			return;
		}

		let callbacks = cleanupMap.get(ctx);
		if (!callbacks) {
			callbacks = new Set<ValueCallback>();
			cleanupMap.set(ctx, callbacks);
		}

		callbacks.add(callback);
	}

	consume<TKey extends keyof ProvisionMap>(key: TKey): ProvisionMap[TKey];
	consume(key: unknown): any;
	consume(key: unknown): any {
		for (
			let ctx = this[_ContextState].parent;
			ctx !== undefined;
			ctx = ctx.parent
		) {
			const provisions = provisionMaps.get(ctx);
			if (provisions && provisions.has(key)) {
				return provisions.get(key)!;
			}
		}
	}

	provide<TKey extends keyof ProvisionMap>(
		key: TKey,
		value: ProvisionMap[TKey],
	): void;
	provide(key: unknown, value: any): void;
	provide(key: unknown, value: any): void {
		const ctx = this[_ContextState];
		let provisions = provisionMaps.get(ctx);
		if (!provisions) {
			provisions = new Map();
			provisionMaps.set(ctx, provisions);
		}

		provisions.set(key, value);
	}

	[CustomEventTarget.findDelegates](): Array<unknown> {
		return getChildValues(this[_ContextState].ret);
	}

	[CustomEventTarget.dispatchEventOnSelf](ev: Event): void {
		const ctx = this[_ContextState];
		// dispatchEvent calls the prop callback if it exists
		let propCallback = ctx.ret.el.props["on" + ev.type] as unknown;
		if (typeof propCallback === "function") {
			propCallback(ev);
		} else {
			for (const propName in ctx.ret.el.props) {
				if (propName.toLowerCase() === "on" + ev.type.toLowerCase()) {
					propCallback = ctx.ret.el.props[propName] as unknown;
					if (typeof propCallback === "function") {
						propCallback(ev);
					}
				}
			}
		}
	}
}

/**
 * Whether a component has never been committed and its parent's commit has
 * not reached it. A component in this state does not commit itself when it
 * refreshes, so that nothing is committed ahead of what comes before it.
 */
function isAwaitingCommit(ctx: ContextState): boolean {
	return (
		getFlag(ctx, IsUpdating) &&
		!getFlag(ctx.ret, DidCommit) &&
		!getFlag(ctx.ret, IsScheduling)
	);
}

function diffComponent<TNode, TScope, TRoot extends TNode | undefined, TResult>(
	adapter: RenderAdapter<TNode, TScope, TRoot, TResult>,
	root: TRoot | undefined,
	host: Retainer<TNode, TScope>,
	parent: ContextState | undefined,
	scope: TScope | undefined,
	ret: Retainer<TNode>,
): Promise<undefined> | undefined {
	let ctx: ContextState<TNode>;
	if (ret.ctx) {
		ctx = ret.ctx;
		if (getFlag(ctx, IsExecuting)) {
			console.error(
				`Component <${getTagName(ctx.ret.el.tag)}> is already executing`,
			);
			return;
		} else if (ctx.schedule && getFlag(ret, IsScheduling)) {
			const diff = ctx.schedule.promise.then(() => {
				return diffComponent(adapter, root, host, parent, scope, ret);
			});
			// The component is diffed again by the time this settles.
			setReady(ctx, ctx.schedule.promise);
			return diff;
		}
	} else {
		ctx = ret.ctx = new ContextState(adapter, root, host, parent, scope, ret);
	}

	setFlag(ctx, IsUpdating);
	return enqueueComponent(ctx);
}

function diffComponentChildren<TNode, TResult>(
	ctx: ContextState<TNode, unknown, TNode | undefined, TResult>,
	children: Children,
	isYield: boolean,
): Promise<undefined> | undefined {
	if (getFlag(ctx.ret, IsUnmounted) || getFlag(ctx, IsErrored)) {
		return;
	} else if (
		ctx.output &&
		ctx.output.started &&
		!getFlag(ctx.ret, IsScheduling)
	) {
		// Part of the component has been written, and the rest has to match it.
		return;
	} else if (children === undefined) {
		console.error(
			`Component <${getTagName(ctx.ret.el.tag)}> has ${isYield ? "yielded" : "returned"} undefined. If this was intentional, ${isYield ? "yield" : "return"} null instead.`,
		);
	}

	let diff: Promise<undefined> | undefined;
	try {
		// TODO: Use a different flag here to indicate the component is
		// synchronously rendering children

		// We set the isExecuting flag in case a child component dispatches an event
		// which bubbles to this component and causes a synchronous refresh().
		setFlag(ctx, IsExecuting);
		diff = diffChildren(
			ctx.adapter,
			ctx.root,
			ctx.host,
			ctx,
			ctx.scope,
			ctx.ret,
			narrow(children),
		);
		if (diff) {
			diff = diff.catch((err) => handleChildError(ctx, err));
		}
	} catch (err) {
		diff = handleChildError(ctx, err);
	} finally {
		setFlag(ctx, IsExecuting, false);
	}

	return diff;
}

/**
 * Sets ContextState.ready, and clears it when it settles.
 *
 * A commit which is waiting for the component reads ready again when the
 * promise settles, so anything which is going to replace it has to be
 * registered on the same promise before this is called.
 */
function setReady(ctx: ContextState, ready: Promise<unknown>): void {
	ctx.ready = ready;
	ready
		.finally(() => {
			if (ctx.ready === ready) {
				ctx.ready = undefined;
			}
		})
		.catch(NOOP);
}

/**
 * Creates the promise for ContextState.ready from the promise a component
 * returned, for a run which diffs its children when that promise settles.
 *
 * @param result - The promise which the diff of the run is derived from. This
 * has to be called after the diff has been derived from it.
 * @param isReady - Whether the run got as far as its children.
 * @param diff - The diff of the run, which is what says why the run failed.
 */
function setReadyAfter(
	ctx: ContextState,
	result: Promise<unknown>,
	isReady: () => boolean,
	diff: Promise<undefined>,
): void {
	const fail = () => diff;
	setReady(
		ctx,
		result.then(() => (isReady() ? undefined : diff), fail),
	);
}

/** Enqueues and executes the component associated with the context. */
function enqueueComponent<TNode, TResult>(
	ctx: ContextState<TNode, unknown, TNode | undefined, TResult>,
): Promise<undefined> | undefined {
	if (!ctx.inflight) {
		const [block, diff] = runComponent<TNode, TResult>(ctx);
		if (block) {
			// if block is a promise, diff is a promise
			ctx.inflight = [block.finally(() => advanceComponent(ctx)), diff!];
		}

		return diff;
	} else if (!ctx.enqueued) {
		// The enqueuedBlock and enqueuedDiff properties must be set
		// simultaneously, hence the usage of the Promise constructor.
		let resolve: (value: Promise<undefined> | undefined) => void;
		ctx.enqueued = [
			new Promise<undefined>((resolve1) => (resolve = resolve1)).finally(() =>
				advanceComponent(ctx),
			),
			ctx.inflight[0]!.finally(() => {
				const [block, diff] = runComponent<TNode, TResult>(ctx);
				resolve(block);
				return diff;
			}),
		];
	}

	// The enqueued run starts when the run in flight stops blocking.
	setReady(ctx, ctx.inflight[0]);
	return ctx.enqueued[1];
}

/** Called when the inflight block promise settles. */
function advanceComponent(ctx: ContextState): void {
	ctx.inflight = ctx.enqueued;
	ctx.enqueued = undefined;
}

/**
 * This function is responsible for executing components, and handling the
 * different component types.
 *
 * @returns {[block, diff]} A tuple where:
 * - block is a promise or undefined which represents the duration during which
 *   the component is blocked.
 * - diff is a promise or undefined which represents the duration for diffing
 *   of children.
 *
 * While a component is blocked, further updates to the component are enqueued.
 *
 * Each component type blocks according to its implementation:
 * - Sync function components never block; when props or state change,
 *   updates are immediately passed to children.
 * - Async function components block only while awaiting their own async work
 *   (e.g., during an await), but do not block while their async children are rendering.
 * - Sync generator components block while their children are rendering;
 *   they only resume once their children have finished.
 * - Async generator components can block in two different ways:
 *   - By default, they behave like sync generator components, blocking while
 *     the component or its children are rendering.
 *   - Within a for await...of loop, they block only while waiting for new
 *     props to be requested, and not while children are rendering.
 */
function runComponent<TNode, TResult>(
	ctx: ContextState<TNode, unknown, TNode | undefined, TResult>,
): [Promise<undefined> | undefined, Promise<undefined> | undefined] {
	ctx.ready = undefined;
	if (getFlag(ctx.ret, IsUnmounted)) {
		return [undefined, undefined];
	}

	const ret = ctx.ret;
	const initial = !ctx.iterator;
	const tagName = getTagName(ret.el.tag);
	// Each run starts unsuperseded; the flag describes the run in flight, and a
	// rejected diff would otherwise leave it set for the next run.
	setFlag(ctx, IsSupersededByRefresh, false);
	if (initial) {
		setFlag(ctx, IsExecuting);
		clearEventListeners(ctx.ctx);
		let returned: ReturnType<Component>;
		try {
			markStart(tagName);
			returned = (ret.el.tag as Component).call(ctx.ctx, ret.el.props, ctx.ctx);
		} catch (err) {
			setFlag(ctx, IsErrored);
			throw err;
		} finally {
			setFlag(ctx, IsExecuting, false);
		}

		if (!isIteratorLike(returned)) {
			// A function component starts over on each run, so an error from a
			// previous run no longer applies. Without this, every run after one
			// which failed rendered nothing.
			setFlag(ctx, IsErrored, false);
		}

		if (isIteratorLike(returned)) {
			ctx.iterator = returned;
		} else if (!isPromiseLike(returned)) {
			// sync function component
			measureMark(tagName);
			return [
				undefined,
				diffComponentChildren<TNode, TResult>(ctx, returned, false),
			];
		} else {
			// async function component
			const returned1 =
				returned instanceof Promise ? returned : Promise.resolve(returned);
			returned1.then(
				() => measureMark(tagName),
				() => measureMark(tagName),
			);
			let isReady = false;
			const diff: Promise<undefined> = returned1.then(
				(returned) => {
					const diff = diffComponentChildren<TNode, TResult>(
						ctx,
						returned,
						false,
					);
					isReady = true;
					return diff;
				},
				(err) => {
					setFlag(ctx, IsErrored);
					throw err;
				},
			);

			setReadyAfter(ctx, returned1, () => isReady, diff);
			return [returned1.catch(NOOP), diff];
		}
	}

	let iteration!: Promise<ChildrenIteratorResult> | ChildrenIteratorResult;
	if (initial) {
		try {
			setFlag(ctx, IsExecuting);
			markStart(tagName);
			iteration = ctx.iterator!.next();
		} catch (err) {
			setFlag(ctx, IsErrored);
			// The iterator is finished, so there is nothing to return when the
			// component is unmounted.
			ctx.iterator = undefined;
			throw err;
		} finally {
			setFlag(ctx, IsExecuting, false);
		}

		if (isPromiseLike(iteration)) {
			setFlag(ctx, IsAsyncGen);
		}
	}

	if (!getFlag(ctx, IsAsyncGen)) {
		// sync generator component
		if (!initial) {
			try {
				setFlag(ctx, IsExecuting);
				const oldResult = ctx.adapter.read(getValue(ctx.ret));
				markStart(tagName);
				iteration = ctx.iterator!.next(oldResult);
				measureMark(tagName);
			} catch (err) {
				setFlag(ctx, IsErrored);
				throw err;
			} finally {
				setFlag(ctx, IsExecuting, false);
			}
		} else {
			measureMark(tagName);
		}

		if (isPromiseLike(iteration)) {
			throw new Error("Mixed generator component");
		}

		if (
			getFlag(ctx, IsInForOfLoop) &&
			!getFlag(ctx, NeedsToYield) &&
			!getFlag(ctx.ret, IsUnmounted) &&
			!getFlag(ctx, IsSchedulingRefresh)
		) {
			console.error(
				`Component <${getTagName(ctx.ret.el.tag)}> yielded/returned more than once in for...of loop`,
			);
		}

		setFlag(ctx, NeedsToYield, false);
		setFlag(ctx, IsSchedulingRefresh, false);
		if (iteration.done) {
			ctx.iterator = undefined;
		}

		const diff = diffComponentChildren<TNode, TResult>(
			ctx,
			iteration.value as Children,
			!iteration.done,
		);
		const block = isPromiseLike(diff) ? diff.catch(NOOP) : undefined;
		return [block, diff];
	} else {
		if (getFlag(ctx, IsInForAwaitOfLoop)) {
			// initializes the async generator loop
			measureMark(tagName);
			pullComponent(ctx, iteration);
			const block = resumePropsAsyncIterator(ctx);
			if (ctx.pull && ctx.pull.diff) {
				setReady(ctx, ctx.pull.diff);
			}

			return [block, ctx.pull && ctx.pull.diff];
		} else {
			// We call resumePropsAsyncIterator in case the component exits the
			// for...of loop
			resumePropsAsyncIterator(ctx);
			if (!initial) {
				try {
					setFlag(ctx, IsExecuting);
					const oldResult = ctx.adapter.read(getValue(ctx.ret));
					markStart(tagName);
					iteration = ctx.iterator!.next(oldResult);
				} catch (err) {
					setFlag(ctx, IsErrored);
					throw err;
				} finally {
					setFlag(ctx, IsExecuting, false);
				}
			}

			if (!isPromiseLike(iteration)) {
				throw new Error("Mixed generator component");
			}

			iteration.then(
				() => measureMark(tagName),
				() => measureMark(tagName),
			);
			// The block chain below adopts this via a closure rather than deriving
			// from diff, because in the superseded branch diff resolves with the
			// enqueued run's diff, and the enqueued run only starts once the block
			// settles — deriving the block from diff would deadlock.
			let childDiff: Promise<undefined> | undefined;
			let isReady = false;
			const diff: Promise<undefined> = iteration.then(
				(iteration): Promise<undefined> | undefined => {
					if (getFlag(ctx, IsInForAwaitOfLoop)) {
						// We have entered a for await...of loop, so we start pulling
						pullComponent(ctx, iteration);
					} else {
						if (
							getFlag(ctx, IsInForOfLoop) &&
							!getFlag(ctx, NeedsToYield) &&
							!getFlag(ctx.ret, IsUnmounted) &&
							!getFlag(ctx, IsSchedulingRefresh)
						) {
							console.error(
								`Component <${getTagName(ctx.ret.el.tag)}> yielded/returned more than once in for...of loop`,
							);
						}
					}

					setFlag(ctx, NeedsToYield, false);
					setFlag(ctx, IsSchedulingRefresh, false);
					if (iteration.done) {
						setFlag(ctx, IsAsyncGen, false);
						ctx.iterator = undefined;
					}

					if (getFlag(ctx, IsSupersededByRefresh) && !iteration.done) {
						// The component refreshed itself while this iteration was still
						// pending, so the yielded children are stale before they have
						// committed. Skip diffing them and resolve with the enqueued
						// run's diff instead, so the parent's commit waits for the fresh
						// children rather than racing them. The relative order of the
						// two microtask chains depends on how many ticks the engine
						// gives promise combinators (JavaScriptCore resolves .finally()
						// two ticks faster than V8 as of Safari 26), so without this the
						// stale children never appear on some engines and flash into the
						// DOM on others.
						//
						// External updates deliberately do not take this branch: a
						// re-render requested while a run is in flight coalesces into
						// the enqueued run, but the in-flight run still commits its own
						// children (see the "for...of enqueues" test).
						setFlag(ctx, IsSupersededByRefresh, false);
						isReady = true;
						return ctx.enqueued ? ctx.enqueued[1] : undefined;
					}

					childDiff = diffComponentChildren<TNode, TResult>(
						ctx,
						// Children can be void so we eliminate that here
						iteration.value as Children,
						!iteration.done,
					);
					isReady = true;
					return childDiff;
				},
				(err) => {
					setFlag(ctx, IsErrored);
					throw err;
				},
			);

			// This reaction is registered after diff's, so childDiff is assigned
			// by the time it runs.
			const block = iteration
				.then(
					() => childDiff,
					() => undefined,
				)
				.catch(NOOP);

			setReadyAfter(ctx, iteration, () => isReady, diff);
			return [block, diff];
		}
	}
}

/**
 * Called to resume the props async iterator for async generator components.
 *
 * @returns {Promise<undefined> | undefined} A possible promise which
 * represents the duration during which the component is blocked.
 */
function resumePropsAsyncIterator(
	ctx: ContextState,
): Promise<undefined> | undefined {
	if (ctx.onPropsProvided) {
		ctx.onPropsProvided(ctx.ret.el.props);
		ctx.onPropsProvided = undefined;
		setFlag(ctx, PropsAvailable, false);
	} else {
		setFlag(ctx, PropsAvailable);
		if (getFlag(ctx, IsInForAwaitOfLoop)) {
			return new Promise<undefined>(
				(resolve) => (ctx.onPropsRequested = resolve as () => unknown),
			);
		}
	}

	return (
		ctx.pull && ctx.pull.iterationP && ctx.pull.iterationP.then(NOOP, NOOP)
	);
}

/**
 * The logic for pulling from async generator components when they are in a for
 * await...of loop is implemented here.
 *
 * It makes sense to group this logic in a single async loop to prevent race
 * conditions caused by calling next(), throw() and return() concurrently.
 */
async function pullComponent<TNode, TResult>(
	ctx: ContextState<TNode, unknown, TNode, TResult>,
	iterationP:
		| Promise<ChildrenIteratorResult>
		| ChildrenIteratorResult
		| undefined,
): Promise<void> {
	if (!iterationP || ctx.pull) {
		return;
	}

	ctx.pull = {
		iterationP: undefined,
		diff: undefined,
		onChildError: undefined,
	};

	// TODO: replace done with iteration
	//let iteration: ChildrenIteratorResult | undefined;
	let done = false;
	try {
		let childError: any;
		let lastDiff: Promise<undefined> | undefined;
		while (!done) {
			if (isPromiseLike(iterationP)) {
				ctx.pull.iterationP = iterationP;
			}

			const prevDiff = lastDiff;
			let onDiff!: (diff: Promise<undefined> | undefined) => void;
			const pullDiff: Promise<undefined> = new Promise<
				Promise<undefined> | undefined
			>((resolve) => (onDiff = resolve)).then(
				(): undefined => {
					if (!(getFlag(ctx, IsUpdating) || getFlag(ctx, IsRefreshing))) {
						commitComponent(ctx, []);
					}
				},
				(err) => {
					// When this diff made the previous one reject, the error has been
					// reported to whatever is waiting for the previous one.
					if (prevDiff) {
						prevDiff.catch((err1) => {
							if (err1 === err) {
								pullDiff.catch(NOOP);
							}
						});
					}

					if (
						!(getFlag(ctx, IsUpdating) || getFlag(ctx, IsRefreshing)) ||
						// TODO: is this flag necessary?
						!getFlag(ctx, NeedsToYield)
					) {
						return propagateError(ctx, err, []);
					}

					throw err;
				},
			);
			ctx.pull.diff = pullDiff;

			let iteration: ChildrenIteratorResult;
			try {
				iteration = await iterationP;
			} catch (err) {
				done = true;
				setFlag(ctx, IsErrored);
				setFlag(ctx, NeedsToYield, false);
				onDiff(Promise.reject(err));
				break;
			}

			// this must be set after iterationP is awaited
			let oldResult: Promise<TResult>;
			{
				// The 'floating' flag tracks whether the promise passed to the generator
				// is handled (via await, then, or catch). If handled, we reject the
				// promise so the user can catch errors. If not, we inject the error back
				// into the generator using throw, like for sync generator components.
				let floating = true;
				const oldResult1 = new Promise<TResult>((resolve, reject) => {
					ctx.ctx.schedule(resolve);
					ctx.pull!.onChildError = (err: any) => {
						reject(err);
						if (floating) {
							childError = err;
							resumePropsAsyncIterator(ctx);
							return ctx.pull!.diff;
						}
					};
				});

				oldResult1.catch(NOOP);
				// We use Object.create() to clone the promise for float detection
				// because modern JS engines skip calling .then() on promises awaited
				// with await.
				oldResult = Object.create(oldResult1);
				oldResult.then = function (
					onfulfilled?: ((value: TResult) => any) | null,
					onrejected?: ((reason: any) => any) | null,
				): Promise<any> {
					floating = false;
					return oldResult1.then(onfulfilled, onrejected);
				};

				oldResult.catch = function (
					onrejected?: ((reason: any) => any) | null,
				): Promise<any> {
					floating = false;
					return oldResult1.catch(onrejected);
				};
			}

			if (childError != null) {
				try {
					setFlag(ctx, IsExecuting);
					if (typeof ctx.iterator!.throw !== "function") {
						throw childError;
					}
					iteration = await ctx.iterator!.throw(childError);
				} catch (err) {
					done = true;
					setFlag(ctx, IsErrored);
					setFlag(ctx, NeedsToYield, false);
					onDiff(Promise.reject(err));
					break;
				} finally {
					childError = undefined;
					setFlag(ctx, IsExecuting, false);
				}
			}

			// this makes sure we pause before entering a loop if we yield before it
			if (!getFlag(ctx, IsInForAwaitOfLoop)) {
				setFlag(ctx, PropsAvailable, false);
			}

			done = !!iteration.done;

			let diff: Promise<undefined> | undefined;
			try {
				if (!isPromiseLike(iterationP)) {
					// if iterationP is an iteration and not a promise, the component was
					// not in a for await...of loop when the iteration started, so we can
					// skip the diffing of children as it is handled elsewhere.
					diff = undefined;
				} else if (
					!getFlag(ctx, NeedsToYield) &&
					getFlag(ctx, PropsAvailable) &&
					getFlag(ctx, IsInForAwaitOfLoop)
				) {
					// logic to skip yielded children in a stale for await of iteration.
					diff = undefined;
				} else {
					diff = diffComponentChildren<TNode, TResult>(
						ctx,
						iteration.value!,
						!iteration.done,
					);
				}
			} catch (err) {
				onDiff(Promise.reject(err));
			} finally {
				lastDiff = diff;
				onDiff(diff);
				setFlag(ctx, NeedsToYield, false);
			}

			if (getFlag(ctx.ret, IsUnmounted)) {
				// TODO: move this unmounted branch outside the loop
				while (
					(!iteration || !iteration.done) &&
					ctx.iterator &&
					getFlag(ctx, IsInForAwaitOfLoop)
				) {
					try {
						setFlag(ctx, IsExecuting);
						iteration = await ctx.iterator.next(oldResult);
					} catch (err) {
						setFlag(ctx, IsErrored);
						// we throw the error here to cause an unhandled rejection because
						// the promise returned from pullComponent is never awaited
						throw err;
					} finally {
						setFlag(ctx, IsExecuting, false);
					}
				}

				if (
					(!iteration || !iteration.done) &&
					ctx.iterator &&
					typeof ctx.iterator.return === "function"
				) {
					try {
						setFlag(ctx, IsExecuting);
						await ctx.iterator.return();
					} catch (err) {
						setFlag(ctx, IsErrored);
						throw err;
					} finally {
						setFlag(ctx, IsExecuting, false);
					}
				}

				break;
			} else if (!getFlag(ctx, IsInForAwaitOfLoop)) {
				// we have exited the for...await of, so updates will be handled by the
				// regular runComponent/enqueueComponent logic.
				break;
			} else if (!iteration.done) {
				try {
					setFlag(ctx, IsExecuting);
					iterationP = ctx.iterator!.next(
						oldResult,
					) as Promise<ChildrenIteratorResult>;
				} finally {
					setFlag(ctx, IsExecuting, false);
				}
			}
		}
	} finally {
		if (done) {
			setFlag(ctx, IsAsyncGen, false);
			ctx.iterator = undefined;
		}

		ctx.pull = undefined;
	}
}

/** Whether a newer run of a component still has to be committed. */
function isPending(ctx: ContextState): boolean {
	return !!(ctx.inflight || isDiffing(ctx.ret));
}

/**
 * Creates the nodes of the children which are new, without changing the ones
 * which are shown.
 *
 * @returns The nodes which will be shown when the children are committed.
 */
function prepareChildren<TNode, TScope, TRoot extends TNode | undefined>(
	adapter: RenderAdapter<TNode, TScope, TRoot, any>,
	host: Retainer<TNode, TScope>,
	ctx: ContextState<TNode, TScope, TRoot, any> | undefined,
	scope: TScope | undefined,
	root: TRoot | undefined,
	parent: Retainer<TNode, TScope>,
	schedulePromises: Array<PromiseLike<unknown>>,
): Array<TNode> {
	const values: Array<TNode> = [];
	// The last version which has settled is the one which will be shown.
	let i = parent.versions ? parent.versions.length - 1 : 0;
	while (i > 0 && !parent.versions![i].settled) {
		i--;
	}

	for (let child = parent.children; child; child = child.fallback) {
		if (!((child.mask >> i) & 1)) {
			continue;
		}

		const {tag, props} = child.el;
		let value: ElementValue<TNode>;
		if (!getFlag(child, DidCommit)) {
			value = commit(
				adapter,
				host,
				child,
				ctx,
				scope,
				root,
				schedulePromises,
				undefined,
			) as ElementValue<TNode>;
		} else if (!getFlag(child, NeedsCommit)) {
			value = getValue(child, true);
		} else if (typeof tag === "function") {
			value = prepareComponent(child.ctx!, schedulePromises);
		} else if (tag === Fragment) {
			value = prepareChildren(
				adapter,
				host,
				ctx,
				scope,
				root,
				child,
				schedulePromises,
			);
		} else {
			if (tag !== Text && tag !== Raw && typeof props.copy !== "string") {
				prepareChildren(
					adapter,
					child,
					ctx,
					child.scope,
					tag === Portal ? (child.value as TRoot) : root,
					child,
					schedulePromises,
				);
			}

			value = getValue(child, true);
		}

		if (Array.isArray(value)) {
			for (let j = 0; j < value.length; j++) {
				values.push(value[j]);
			}
		} else if (value) {
			values.push(value);
		}
	}

	return values;
}

/**
 * Calls the schedule callbacks of a component which is shown, before its nodes
 * are changed. If a callback is async, the component stays as it is until all
 * of the callbacks have settled.
 */
function prepareComponent<TNode>(
	ctx: ContextState<TNode>,
	schedulePromises: Array<PromiseLike<unknown>>,
): Array<TNode> {
	if (ctx.schedule) {
		return getChildValues(ctx.ret);
	}

	const prepare = () =>
		prepareChildren(
			ctx.adapter,
			ctx.host,
			ctx,
			ctx.scope,
			ctx.root,
			ctx.ret,
			schedulePromises,
		);
	let values = prepare();
	const promises: Array<PromiseLike<unknown>> = [];
	// The callbacks can refresh the component, which can add more callbacks.
	for (
		let callbacks = scheduleMap.get(ctx);
		callbacks;
		callbacks = scheduleMap.get(ctx)
	) {
		scheduleMap.delete(ctx);
		setFlag(ctx.ret, IsScheduling);
		try {
			const result = ctx.adapter.read(unwrap(values));
			for (const callback of callbacks) {
				const promise = callback(result);
				if (isPromiseLike(promise)) {
					promises.push(promise);
				}
			}
		} finally {
			setFlag(ctx.ret, IsScheduling, false);
			// The host might have been arranged without this component.
			setFlag(ctx.host, NeedsArrange);
		}

		values = prepare();
	}

	if (promises.length) {
		let onAbort!: () => void;
		const promise = safeRace([
			Promise.all(promises).then(() => {}),
			new Promise<void>((resolve) => (onAbort = resolve)),
		])
			.finally(() => {
				ctx.schedule = undefined;
			})
			.then(() => {
				// If a parent is waiting too, this is committed with it.
				if (
					!getFlag(ctx.ret, IsUnmounted) &&
					!(ctx.parent && isWaiting(ctx.parent))
				) {
					const schedulePromises1: Array<PromiseLike<unknown>> = [];
					// The component might be updating again, but it is shown now.
					setFlag(ctx, IsUpdating, false);
					commitComponent(ctx, schedulePromises1);
					return Promise.all(schedulePromises1);
				}
			});
		ctx.schedule = {promise, onAbort, onShow: undefined};
		schedulePromises.push(promise);
		return getChildValues(ctx.ret);
	}

	return values;
}

function commitComponent<TNode>(
	ctx: ContextState<TNode>,
	schedulePromises: Array<PromiseLike<unknown>>,
	hydrationNodes?: Array<TNode> | undefined,
	old?: ArrangedNodes<TNode> | undefined,
	isMounting = !getFlag(ctx.ret, DidCommit),
	following = false,
	isCommitted = false,
): Promise<ElementValue<TNode>> | ElementValue<TNode> {
	if (ctx.schedule) {
		if (getFlag(ctx.ret, IsScheduling)) {
			ctx.schedule.promise.then(() => {
				// The component is shown with its latest children, so callbacks which
				// were added while it was mounting are not waited for.
				commitComponent(ctx, [], undefined, undefined, true);
				propagateComponent(ctx);
			});
		} else if (!getFlag(ctx, IsRefreshing)) {
			// A refresh() does not wait, because callbacks can wait for it.
			schedulePromises.push(ctx.schedule.promise);
		}

		return getValue(ctx.ret);
	}

	const {adapter} = ctx;
	if (adapter.output) {
		if (!getFlag(ctx.ret, DidCommit)) {
			ctx.output = ctx.output || adapter.output(ctx.root);
		} else {
			const output = adapter.output(ctx.root);
			if (output) {
				// The component has been written, so an update cannot change it.
				const paused = output.pause();
				try {
					return commitComponentChildren(
						ctx,
						schedulePromises,
						hydrationNodes,
						old,
						isMounting,
						false,
						isCommitted,
					);
				} finally {
					output.resume(paused);
				}
			}
		}
	}

	return commitComponentChildren(
		ctx,
		schedulePromises,
		hydrationNodes,
		old,
		isMounting,
		following,
		isCommitted,
	);
}

function commitComponentChildren<TNode>(
	ctx: ContextState<TNode>,
	schedulePromises: Array<PromiseLike<unknown>>,
	hydrationNodes: Array<TNode> | undefined,
	old: ArrangedNodes<TNode> | undefined,
	isMounting: boolean,
	following: boolean,
	isCommitted: boolean,
): Promise<ElementValue<TNode>> | ElementValue<TNode> {
	if (!isMounting && scheduleMap.has(ctx)) {
		if (getFlag(ctx.ret, IsScheduling)) {
			// refresh() was called in a callback, so prepareComponent() continues.
			return getValue(ctx.ret);
		}

		prepareComponent(ctx, schedulePromises);
		if (ctx.schedule) {
			setFlag(ctx, IsUpdating, false);
			setFlag(ctx.ret, NeedsCommit);
			return getValue(ctx.ret, true);
		}
	}

	const values = commitChildren(
		ctx.adapter,
		ctx.host,
		ctx,
		ctx.scope,
		ctx.root,
		ctx.ret,
		schedulePromises,
		hydrationNodes,
		following,
		isCommitted,
	);
	if (following && isPromiseLike(values)) {
		return resume(
			values as Promise<Array<TNode>>,
			commitComponentEnd<TNode>,
			ctx,
			schedulePromises,
			old,
		);
	}

	return commitComponentEnd(values as Array<TNode>, ctx, schedulePromises, old);
}

function commitComponentEnd<TNode>(
	values: Array<TNode>,
	ctx: ContextState<TNode>,
	schedulePromises: Array<PromiseLike<unknown>>,
	old: ArrangedNodes<TNode> | undefined,
): ElementValue<TNode> {
	if (getFlag(ctx.ret, IsUnmounted)) {
		return;
	}

	const {output} = ctx;
	addEventTargetDelegates(ctx.ctx, values);

	// Execute schedule callbacks early to check for async deferral
	const wasScheduling = getFlag(ctx.ret, IsScheduling);
	let schedulePromises1: Array<PromiseLike<unknown>> | undefined;
	const callbacks = scheduleMap.get(ctx);
	if (callbacks) {
		scheduleMap.delete(ctx);
		setFlag(ctx.ret, IsScheduling);
		const result = ctx.adapter.read(unwrap(values));
		const paused = output && output.pause();
		try {
			for (const callback of callbacks) {
				const scheduleResult = callback(result);
				if (isPromiseLike(scheduleResult)) {
					(schedulePromises1 = schedulePromises1 || []).push(scheduleResult);
				}
			}
		} finally {
			if (output) {
				output.resume(paused);
			}
		}

		// The host might have been arranged without this component in a callback.
		setFlag(ctx.host, NeedsArrange);
		if (schedulePromises1 && !getFlag(ctx.ret, DidCommit)) {
			const scheduleCallbacksP = Promise.all(schedulePromises1).then(() => {
				setFlag(ctx.ret, IsScheduling, wasScheduling);
				propagateComponent(ctx);
				if (schedule.onShow) {
					schedule.onShow();
				}
			});

			let onAbort!: () => void;
			const scheduleP = safeRace([
				scheduleCallbacksP,
				new Promise<void>((resolve) => (onAbort = resolve)),
			]).finally(() => {
				ctx.schedule = undefined;
			});

			const schedule: ScheduleController = {
				promise: scheduleP,
				onAbort,
				onShow: undefined,
			};
			ctx.schedule = schedule;
			schedulePromises.push(scheduleP);
		} else {
			setFlag(ctx.ret, IsScheduling, wasScheduling);
		}
	} else {
		setFlag(ctx.ret, IsScheduling, wasScheduling);
	}

	if (!getFlag(ctx.ret, IsScheduling)) {
		if (!getFlag(ctx, IsUpdating)) {
			propagateComponent(ctx, old);
		}

		setFlag(ctx, IsUpdating, false);
	}

	setFlag(ctx.ret, DidCommit);
	if (ctx.schedule || isPending(ctx)) {
		setFlag(ctx.ret, NeedsCommit);
	}

	ctx.output = undefined;
	if (output && callbacks) {
		// The callbacks may have refreshed the component.
		output.replace(
			ctx.schedule
				? ctx.schedule.promise.then(() => {
						if (getFlag(ctx.ret, IsUnmounted)) {
							return unwrap(values);
						}

						commitComponent(ctx, [], undefined, undefined, true);
						return getValue(ctx.ret, true);
					})
				: getValue(ctx.ret, true),
		);
	}

	// We always use getValue() instead of the unwrapping values because there
	// are various ways in which the values could have been updated, especially
	// if schedule callbacks call refresh() or async mounting is happening.
	return getValue(ctx.ret, true);
}

/**
 * Checks whether a host is in place. While the first render of a root is being
 * committed, nothing under it is, however far along the commit is.
 */
function isInRoot(host: Retainer<unknown>): boolean {
	for (let ret: Retainer<unknown> = host; ; ret = ret.parent) {
		if (
			(typeof ret.el.tag !== "function" && !getFlag(ret, DidCommit)) ||
			(ret.parent && !isShown(ret))
		) {
			return false;
		} else if (!ret.parent) {
			return true;
		}
	}
}

/** Checks whether a retainer is shown in its nearest host. */
function isRetainerActive<TNode>(
	ret: Retainer<TNode>,
	host: Retainer<TNode>,
): boolean {
	for (
		let ret1: Retainer<TNode> | undefined = ret;
		ret1 !== host;
		ret1 = ret1.parent
	) {
		if (!ret1 || !isShown(ret1)) {
			return false;
		}
	}

	return true;
}

/** The nodes which were arranged before a component refreshed. */
interface ArrangedNodes<TNode> {
	/** The nodes of the component. */
	values: Array<TNode>;
	/** Whether the nodes of its host were in place. */
	isArranged: boolean;
}

/** Finds the last node of the children in front of another one. */
function getLastNode<TNode>(
	parent: Retainer<TNode>,
	end: Retainer<TNode> | undefined,
): TNode | undefined {
	let node: TNode | undefined;
	for (
		let child = parent.children;
		child && child !== end;
		child = child.fallback
	) {
		if (!isShown(child) || getFlag(child, IsScheduling)) {
			continue;
		} else if (
			child.el.tag === Fragment ||
			typeof child.el.tag === "function"
		) {
			node = getLastNode(child, undefined) || node;
		} else if (child.el.tag !== Portal) {
			const value = child.value;
			node = (Array.isArray(value) ? value[value.length - 1] : value) || node;
		}
	}

	return node;
}

/**
 * Inserts the nodes of a component which refreshed without arranging its
 * siblings.
 */
function insertValues<TNode>(
	ctx: ContextState<TNode>,
	values: Array<TNode>,
): void {
	const {adapter, host} = ctx;
	let previous: TNode | undefined;
	for (let ret = ctx.ret; ret !== host && !previous; ret = ret.parent!) {
		previous = getLastNode(ret.parent!, ret);
	}

	adapter.insert!({
		tag: host.el.tag as string | symbol,
		tagName: getTagName(host.el.tag),
		node: host.value as TNode,
		props: host.el.props,
		children: values,
		previous,
		scope: host.scope,
		root: ctx.root,
	});
}

/**
 * Propagates component changes up to ancestors when rendering starts from a
 * component via refresh() or multiple for await...of renders. This handles
 * event listeners and DOM arrangement that would normally happen during
 * top-down rendering.
 *
 * @param old - The nodes which were arranged before the component refreshed.
 */
function propagateComponent<TNode>(
	ctx: ContextState<TNode>,
	old?: ArrangedNodes<TNode> | undefined,
): void {
	const values = getChildValues(ctx.ret);
	if (
		old &&
		values.length === old.values.length &&
		values.every((value, i) => value === old.values[i])
	) {
		if (isRetainerActive(ctx.ret, ctx.host) && isInRoot(ctx.host)) {
			flush(ctx.adapter, ctx.root, ctx);
		}

		return;
	}

	addEventTargetDelegates(
		ctx.ctx,
		values,
		(ctx1) => ctx1[_ContextState].host === ctx.host,
	);
	const host = ctx.host;
	const initiator = ctx.ret;

	// Check if initiator is active in the host's tree
	if (!isRetainerActive(initiator, host)) {
		return;
	}

	// Check if host has been committed (has a node)
	// Fixes #334: refresh() called before component yields
	if (!getFlag(host, DidCommit)) {
		return;
	}

	if (old && old.isArranged && ctx.adapter.insert) {
		insertValues(ctx, values);
		setFlag(host, NeedsArrange, false);
		if (isInRoot(host)) {
			flush(ctx.adapter, ctx.root, ctx);
		}

		return;
	}

	const props = stripSpecialProps(host.el.props);
	const hostChildren = getChildValues(host);

	ctx.adapter.arrange({
		tag: host.el.tag as string | symbol,
		tagName: getTagName(host.el.tag),
		node: host.value as TNode,
		props,
		oldProps: props,
		children: hostChildren,
		scope: host.scope,
		root: ctx.root,
		isArranged: false,
	});
	setFlag(host, NeedsArrange, false);

	if (isInRoot(host)) {
		flush(ctx.adapter, ctx.root, ctx);
	}
}

function unmountComponent(
	ctx: ContextState,
	isNested: boolean,
): Promise<unknown> | undefined {
	if (getFlag(ctx.ret, IsUnmounted)) {
		return;
	}

	let cleanupPromises: Array<PromiseLike<unknown>> | undefined;
	// TODO: think about errror handling for callbacks
	const callbacks = cleanupMap.get(ctx);
	if (callbacks) {
		const oldResult = ctx.adapter.read(getValue(ctx.ret));
		cleanupMap.delete(ctx);
		try {
			for (const callback of callbacks) {
				const cleanup = callback(oldResult);
				if (isPromiseLike(cleanup)) {
					(cleanupPromises = cleanupPromises || []).push(cleanup);
				}
			}
		} catch (err) {
			// This causes an unhandled rejection.
			Promise.reject(err);
			return;
		}
	}

	if (isNested || !cleanupPromises) {
		return finishUnmount(ctx, isNested);
	}

	return Promise.all(cleanupPromises).then(() => {
		// The component might have been unmounted with one of its parents.
		if (!getFlag(ctx.ret, IsUnmounted)) {
			const promise = finishUnmount(ctx, isNested);
			if (ctx.root != null) {
				ctx.adapter.finalize(ctx.root);
			}

			return promise;
		}
	});
}

function finishUnmount(
	ctx: ContextState,
	isNested: boolean,
): Promise<unknown> | undefined {
	setFlag(ctx.ret, IsUnmounted);

	// If component has pending schedule promises, resolve them since component
	// is unmounting
	if (ctx.schedule) {
		ctx.schedule.onAbort();
		ctx.schedule = undefined;
	}

	clearEventListeners(ctx.ctx);
	const promise = unmountChildren(
		ctx.adapter,
		ctx.host,
		ctx,
		ctx.root,
		ctx.ret,
		isNested,
	);
	if (ctx.iterator) {
		returnComponent(ctx);
	}

	return promise;
}

/** Finishes the generator of a component which has been unmounted. */
async function returnComponent(ctx: ContextState): Promise<undefined> {
	if (ctx.iterator) {
		if (ctx.pull) {
			// we let pullComponent handle unmounting
			resumePropsAsyncIterator(ctx);
			return;
		}

		// we wait for inflight value so yields resume with the most up to date
		// props
		if (ctx.inflight) {
			// The diff belongs to whoever rendered the component.
			await ctx.inflight[1].catch(NOOP);
			if (getFlag(ctx, IsErrored)) {
				return;
			}
		}

		let iteration: ChildrenIteratorResult | undefined;
		if (getFlag(ctx, IsInForOfLoop)) {
			try {
				setFlag(ctx, IsExecuting);
				const oldResult = ctx.adapter.read(getValue(ctx.ret));
				const iterationP = ctx.iterator!.next(oldResult);
				if (isPromiseLike(iterationP)) {
					if (!getFlag(ctx, IsAsyncGen)) {
						throw new Error("Mixed generator component");
					}

					iteration = await iterationP;
				} else {
					if (getFlag(ctx, IsAsyncGen)) {
						throw new Error("Mixed generator component");
					}

					iteration = iterationP;
				}
			} catch (err) {
				setFlag(ctx, IsErrored);
				throw err;
			} finally {
				setFlag(ctx, IsExecuting, false);
			}
		}

		if (
			(!iteration || !iteration.done) &&
			ctx.iterator &&
			typeof ctx.iterator.return === "function"
		) {
			try {
				setFlag(ctx, IsExecuting);
				const iterationP = ctx.iterator.return();
				if (isPromiseLike(iterationP)) {
					if (!getFlag(ctx, IsAsyncGen)) {
						throw new Error("Mixed generator component");
					}

					iteration = await iterationP;
				} else {
					if (getFlag(ctx, IsAsyncGen)) {
						throw new Error("Mixed generator component");
					}

					iteration = iterationP;
				}
			} catch (err) {
				setFlag(ctx, IsErrored);
				throw err;
			} finally {
				setFlag(ctx, IsExecuting, false);
			}
		}
	}
}

/*** ERROR HANDLING UTILITIES ***/
function handleChildError<TNode>(
	ctx: ContextState<TNode, unknown, TNode>,
	err: unknown,
): Promise<undefined> | undefined {
	if (!ctx.iterator) {
		throw err;
	}

	if (ctx.pull) {
		// we let pullComponent handle child errors
		ctx.pull.onChildError!(err);
		return ctx.pull.diff;
	}

	if (!ctx.iterator.throw) {
		throw err;
	}

	resumePropsAsyncIterator(ctx);
	let iteration: ChildrenIteratorResult | Promise<ChildrenIteratorResult>;
	try {
		setFlag(ctx, IsExecuting);
		iteration = ctx.iterator.throw(err);
	} catch (err) {
		setFlag(ctx, IsErrored);
		throw err;
	} finally {
		setFlag(ctx, IsExecuting, false);
	}

	if (isPromiseLike(iteration)) {
		return iteration.then(
			(iteration) => {
				if (iteration.done) {
					setFlag(ctx, IsAsyncGen, false);
					ctx.iterator = undefined;
				}

				return diffComponentChildren(
					ctx,
					iteration.value as Children,
					!iteration.done,
				);
			},
			(err) => {
				setFlag(ctx, IsErrored);
				throw err;
			},
		);
	}

	if (iteration.done) {
		setFlag(ctx, IsAsyncGen, false);
		ctx.iterator = undefined;
	}

	return diffComponentChildren(
		ctx,
		iteration.value as Children,
		!iteration.done,
	);
}

/**
 * Propagates an error up the context tree by calling handleChildError with
 * each parent.
 *
 * @returns A promise which resolves to undefined when the error has been
 * handled, or undefined if the error was handled synchronously.
 */
function propagateError<TNode>(
	ctx: ContextState<TNode>,
	err: unknown,
	schedulePromises: Array<PromiseLike<unknown>>,
): Promise<undefined> | undefined {
	const parent = ctx.parent;
	if (!parent) {
		throw err;
	}

	let diff: Promise<undefined> | undefined;
	try {
		diff = handleChildError(parent, err);
	} catch (err) {
		return propagateError(parent, err, schedulePromises);
	}

	if (isPromiseLike(diff)) {
		return diff.then(
			() => void commitComponent(parent, schedulePromises),
			(err) => propagateError(parent, err, schedulePromises),
		);
	}

	commitComponent(parent, schedulePromises);
}

/**
 * An interface which can be extended to provide strongly typed provisions.
 * See Context.prototype.consume and Context.prototype.provide.
 */
export interface ProvisionMap extends Crank.ProvisionMap {}

export interface EventMap extends Crank.EventMap {}

type MappedEventListener<T extends string> = (ev: Crank.EventMap[T]) => unknown;

type MappedEventListenerOrEventListenerObject<T extends string> =
	| MappedEventListener<T>
	| {handleEvent: MappedEventListener<T>};

export interface Context extends Crank.Context {
	addEventListener<T extends string>(
		type: T,
		listener: MappedEventListenerOrEventListenerObject<T> | null,
		options?: boolean | AddEventListenerOptions,
	): void;

	removeEventListener<T extends string>(
		type: T,
		listener: MappedEventListenerOrEventListenerObject<T> | null,
		options?: EventListenerOptions | boolean,
	): void;

	dispatchEvent<T extends string>(ev: EventMap[T] | Event): boolean;
}

// TODO: uncomment and use in the Element interface below
// type CrankElement = Element;
declare global {
	namespace Crank {
		export interface EventMap {
			[tag: string]: Event;
		}

		export interface ProvisionMap {}

		export interface Context {}
	}

	namespace JSX {
		// TODO: JSX Element type (the result of JSX expressions) don't work
		// because TypeScript demands that all Components return JSX elements for
		// some reason.
		// interface Element extends CrankElement {}

		export interface IntrinsicElements {
			[tag: string]: any;
		}

		export interface IntrinsicAttributes {
			children?: unknown;
			key?: unknown;
			ref?: unknown;
			copy?: unknown;
			hydrate?: unknown;
		}

		export interface ElementChildrenAttribute {
			children: {};
		}
	}
}

/**
 * A re-export of some Crank exports as the default export.
 *
 * Some JSX tools expect things like createElement/Fragment to be defined on
 * the default export. Prefer using the named exports directly.
 */
export {setProfiling};

export default {createElement, Fragment};
