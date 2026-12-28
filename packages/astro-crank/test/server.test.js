import {expect, test} from "bun:test";
import {jsx} from "@b9g/crank/standalone";
import integration from "../index.js";
import server from "../server.js";

test("the integration registers the renderer", () => {
	const renderers = [];
	integration().hooks["astro:config:setup"]({
		addRenderer: (renderer) => renderers.push(renderer),
		updateConfig: () => {},
	});
	expect(renderers.length).toBe(1);
	expect(renderers[0].serverEntrypoint).toBe("astro-crank/server.js");
	expect(renderers[0].clientEntrypoint).toBe("astro-crank/client.js");
});

test("only functions are components", () => {
	expect(server.check(() => null)).toBe(true);
	expect(server.check("div")).toBe(false);
});

test("a component renders with its props, children and slots", async () => {
	async function* Card({title, sideBar, children}) {
		yield jsx`<div title=${title}>${sideBar}${children}</div>`;
	}

	const {html} = await server.renderToStaticMarkup(
		Card,
		{title: "a & b"},
		{default: "<b>child</b>", "side-bar": "<i>slot</i>"},
	);
	expect(html).toBe('<div title="a &amp; b"><i>slot</i><b>child</b></div>');
});
