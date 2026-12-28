import {Rule} from "eslint";
import {ESLintNode} from "../utils/types.js";

/**
 * Whether `this` at the node is an instance of a class or the class itself,
 * as opposed to the context of a component.
 */
function isClassThis(node: ESLintNode): boolean {
	for (let current = node.parent; current; current = current.parent) {
		if (
			current.type === "FunctionDeclaration" ||
			current.type === "FunctionExpression"
		) {
			return current.parent.type === "MethodDefinition";
		} else if (
			current.type === "PropertyDefinition" ||
			current.type === "StaticBlock"
		) {
			return true;
		}
	}

	return false;
}

// The names which a context has in a function it is passed to, like
// `function useVirtualizer(_this: Context)`.
const CONTEXT_NAMES = /^_*(this|ctx|context)\d*$/i;

function isContextFlush(node: ESLintNode): boolean {
	const {object, property} = node.callee;
	if (property.type !== "Identifier" || property.name !== "flush") {
		return false;
	}

	if (object.type === "ThisExpression") {
		return !isClassThis(node);
	}

	// The flush() of a WebGL context takes no callback
	return (
		object.type === "Identifier" &&
		CONTEXT_NAMES.test(object.name) &&
		node.arguments.length > 0
	);
}

export const noDeprecatedFlush: Rule.RuleModule = {
	meta: {
		type: "problem",
		docs: {
			description:
				"Disallow use of the deprecated flush() method of a context - use after() instead",
			category: "Best Practices",
			recommended: true,
		},
		fixable: "code",
		schema: [],
		messages: {
			useAfter: "'flush()' is deprecated. Use 'after()' instead.",
		},
	},

	create(context) {
		return {
			CallExpression(node: ESLintNode) {
				if (node.callee.type === "MemberExpression" && isContextFlush(node)) {
					context.report({
						node: node.callee.property,
						messageId: "useAfter",
						fix(fixer) {
							return fixer.replaceText(node.callee.property, "after");
						},
					});
				}
			},
		};
	},
};
