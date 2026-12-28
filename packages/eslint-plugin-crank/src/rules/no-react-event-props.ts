import {Rule} from "eslint";
import {ESLintNode} from "../utils/types.js";
import {
	createConditionalJSXAttributeMapper,
	isNativeElement,
} from "../utils/jsx-utils.js";

// Common event handlers that should be lowercase in Crank (vs React's camelCase)
const EVENT_HANDLERS = [
	"onClick",
	"onInput",
	"onSubmit",
	"onKeyDown",
	"onKeyUp",
	"onKeyPress",
	"onMouseDown",
	"onMouseUp",
	"onMouseOver",
	"onMouseOut",
	"onMouseEnter",
	"onMouseLeave",
	"onMouseMove",
	"onFocus",
	"onBlur",
	"onDblClick",
	"onContextMenu",
	"onDrag",
	"onDragEnd",
	"onDragEnter",
	"onDragLeave",
	"onDragOver",
	"onDragStart",
	"onDrop",
	"onScroll",
	"onWheel",
	"onCopy",
	"onCut",
	"onPaste",
	"onLoad",
	"onError",
	"onAbort",
	"onCanPlay",
	"onCanPlayThrough",
	"onDurationChange",
	"onEmptied",
	"onEncrypted",
	"onEnded",
	"onLoadedData",
	"onLoadedMetadata",
	"onLoadStart",
	"onPause",
	"onPlay",
	"onPlaying",
	"onProgress",
	"onRateChange",
	"onSeeked",
	"onSeeking",
	"onStalled",
	"onSuspend",
	"onTimeUpdate",
	"onVolumeChange",
	"onWaiting",
	"onTouchStart",
	"onTouchMove",
	"onTouchEnd",
	"onTouchCancel",
	"onPointerDown",
	"onPointerMove",
	"onPointerUp",
	"onPointerCancel",
	"onPointerEnter",
	"onPointerLeave",
	"onPointerOver",
	"onPointerOut",
	"onSelect",
	"onReset",
];

// Create a map for quick lookups
const EVENT_HANDLER_MAP = new Map([
	...EVENT_HANDLERS.map((handler): [string, string] => [
		handler,
		handler.toLowerCase(),
	]),
	["onDoubleClick", "ondblclick"],
]);

export const noReactEventProps: Rule.RuleModule = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Detect React-style event handler props (onClick) and suggest standard DOM equivalents (onclick)",
			category: "Best Practices",
			recommended: true,
		},
		fixable: "code",
		hasSuggestions: true,
		schema: [],
		messages: {
			noReactEventProp:
				"Use '{{standard}}' instead of '{{react}}' - Crank uses standard DOM event names, not React's camelCase",
			noReactOnChange:
				"Use 'oninput' (every keystroke) or 'onchange' (when the edit is finished) instead of 'onChange'",
			useEvent: "Use '{{standard}}'",
		},
	},

	create(context) {
		// Convert the Map to a plain object for the mapper
		const eventHandlerMappings = Object.fromEntries(EVENT_HANDLER_MAP);

		// Create the mapper for event handler replacements, only for native elements
		const handleEventMapping = createConditionalJSXAttributeMapper(
			eventHandlerMappings,
			"noReactEventProp",
			{from: "react", to: "standard"},
			isNativeElement,
		);

		return {
			JSXAttribute(node: ESLintNode) {
				// React's onChange is oninput for text, so neither name is a safe fix
				if (node.name.name === "onChange" && isNativeElement(node)) {
					context.report({
						node: node.name,
						messageId: "noReactOnChange",
						suggest: ["oninput", "onchange"].map((standard) => ({
							messageId: "useEvent",
							data: {standard},
							fix: (fixer) => fixer.replaceText(node.name, standard),
						})),
					});
					return;
				}

				handleEventMapping(node, context);
			},
		};
	},
};
