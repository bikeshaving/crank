import {describe, test, beforeEach, afterEach, expect} from "@b9g/libuild/test";
import * as Sinon from "sinon";

import {createElement, Fragment} from "../src/crank.js";
import type {Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";

describe("keys", () => {
	beforeEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	test("keys with no changes", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>",
		);
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>",
		);
	});

	test("no shared keys", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>",
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		const span5 = document.body.firstChild!.childNodes[4];
		renderer.render(
			<div>
				<span key="6">6</span>
				<span key="7">7</span>
				<span key="8">8</span>
				<span key="9">9</span>
				<span key="10">10</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>6</span><span>7</span><span>8</span><span>9</span><span>10</span></div>",
		);
		expect(span1).not.toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).not.toBe(document.body.firstChild!.childNodes[1]);
		expect(span3).not.toBe(document.body.firstChild!.childNodes[2]);
		expect(span4).not.toBe(document.body.firstChild!.childNodes[3]);
		expect(span5).not.toBe(document.body.firstChild!.childNodes[4]);
	});

	test("keyed child moves forward", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span>2</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span></div>",
		);
		const span1 = document.body.firstChild!.firstChild;
		renderer.render(
			<div>
				<span>0</span>
				<span key="1">1</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>0</span><span>1</span></div>",
		);
		expect(document.body.firstChild!.lastChild).toBe(span1);
	});

	test("keyed child moves backward", () => {
		renderer.render(
			<div>
				<span>1</span>
				<span key="2">2</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span></div>",
		);
		const span2 = document.body.firstChild!.lastChild;
		renderer.render(
			<div>
				<span key="2">2</span>
				<span>3</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>2</span><span>3</span></div>",
		);
		expect(document.body.firstChild!.firstChild).toBe(span2);
	});

	test("keyed child added between unkeyed children", () => {
		renderer.render(
			<div>
				<span>1</span>
				<span>3</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>3</span></div>",
		);
		const span3 = document.body.firstChild!.childNodes[1];
		renderer.render(
			<div>
				<span>1</span>
				<span key="2">2</span>
				<span>3</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span></div>",
		);
		expect(document.body.firstChild!.childNodes[2]).toBe(span3);
	});

	test("keyed array", () => {
		const spans = [
			<span key="2">2</span>,
			<span key="3">3</span>,
			<span key="4">4</span>,
		];
		renderer.render(
			<div>
				<span>1</span>
				{spans}
				<span>5</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>",
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		const span5 = document.body.firstChild!.childNodes[4];
		spans.splice(1, 1);
		renderer.render(
			<div>
				<span>1</span>
				{spans}
				<span>5</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>4</span><span>5</span></div>",
		);
		expect(document.body.firstChild!.childNodes[0]).toBe(span1);
		expect(document.body.firstChild!.childNodes[1]).toBe(span2);
		expect(document.body.firstChild!.childNodes[2]).toBe(span4);
		expect(document.body.firstChild!.childNodes[3]).toBe(span5);
		expect(document.body.contains(span3)).toBe(false);
	});

	test("reversed keyed array", () => {
		const spans = [
			<span key="2">2</span>,
			<span key="3">3</span>,
			<span key="4">4</span>,
			<span key="5">5</span>,
			<span key="6">6</span>,
		];
		renderer.render(
			<div>
				<span>1</span>
				{spans}
				<span>7</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>7</span></div>",
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		const span5 = document.body.firstChild!.childNodes[4];
		const span6 = document.body.firstChild!.childNodes[5];
		const span7 = document.body.firstChild!.childNodes[6];
		spans.reverse();
		renderer.render(
			<div>
				<span>1</span>
				{spans}
				<span>7</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>6</span><span>5</span><span>4</span><span>3</span><span>2</span><span>7</span></div>",
		);
		renderer.render(
			<div>
				<span>1</span>
				{spans}
				<span>7</span>
			</div>,
			document.body,
		);
		expect(document.body.firstChild!.childNodes[0]).toBe(span1);
		expect(document.body.firstChild!.childNodes[1]).toBe(span6);
		expect(document.body.firstChild!.childNodes[2]).toBe(span5);
		expect(document.body.firstChild!.childNodes[3]).toBe(span4);
		expect(document.body.firstChild!.childNodes[4]).toBe(span3);
		expect(document.body.firstChild!.childNodes[5]).toBe(span2);
		expect(document.body.firstChild!.childNodes[6]).toBe(span7);
		spans.reverse();
		renderer.render(
			<div>
				<span>1</span>
				{spans}
				<span>7</span>
			</div>,
			document.body,
		);
		expect(document.body.firstChild!.childNodes[0]).toBe(span1);
		expect(document.body.firstChild!.childNodes[1]).toBe(span2);
		expect(document.body.firstChild!.childNodes[2]).toBe(span3);
		expect(document.body.firstChild!.childNodes[3]).toBe(span4);
		expect(document.body.firstChild!.childNodes[4]).toBe(span5);
		expect(document.body.firstChild!.childNodes[5]).toBe(span6);
		expect(document.body.firstChild!.childNodes[6]).toBe(span7);
	});

	test("keyed child added", () => {
		renderer.render(
			<div>
				<span key="2">2</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>2</span></div>");
		const span2 = document.body.firstChild!.lastChild;
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span></div>",
		);
		expect(document.body.firstChild!.lastChild).toBe(span2);
	});

	test("unkeyed replaced with keyed", () => {
		renderer.render(
			<div>
				<span>x</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>x</span></div>");
		let span = document.body.firstChild!.firstChild;
		renderer.render(
			<div>
				<span key="1">1</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(document.body.firstChild!.firstChild).not.toBe(span);
		span = document.body.firstChild!.firstChild;
		renderer.render(
			<div>
				<span>x</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>x</span></div>");
		expect(document.body.firstChild!.firstChild).not.toBe(span);
	});

	test("text and unkeyed and keyed children", () => {
		renderer.render(
			<div>
				<span>Hello</span>
				...
				<span key="world">World</span>
				...
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>Hello</span>...<span>World</span>...</div>",
		);
		const world = document.body.firstChild!.childNodes[2];
		expect((world as any).outerHTML).toBe("<span>World</span>");
		renderer.render(
			<div>
				...
				<span key="world">World</span>
				...
				<span>Hello</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div>...<span>World</span>...<span>Hello</span></div>",
		);
		expect(document.body.firstChild!.childNodes[1]).toBe(world);
		renderer.render(
			<div>
				...
				<span>Hello</span>
				<span key="world">World</span>
				...
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div>...<span>Hello</span><span>World</span>...</div>",
		);
		expect(document.body.firstChild!.childNodes[2]).toBe(world);
	});

	test("keyed children added before removed unkeyed child", () => {
		renderer.render(
			<div>
				<div key="1">1</div>
				<span>2</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><div>1</div><span>2</span></div>",
		);
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span></div>",
		);
	});

	test("same key, different tag", () => {
		renderer.render(
			<div>
				<span>0</span>
				<span key="1">1</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>0</span><span>1</span></div>",
		);
		renderer.render(
			<div>
				<div key="1">1</div>
				<span>2</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><div>1</div><span>2</span></div>",
		);
	});

	test("same key, different tag 2", () => {
		renderer.render(
			<div>
				<span>0</span>
				<span key="1">1</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>0</span><span>1</span></div>",
		);
		renderer.render(
			<div>
				<div key="1">1</div>
				<span>0</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><div>1</div><span>0</span></div>",
		);
		renderer.render(
			<div>
				<span>0</span>
				<span key="1">1</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>0</span><span>1</span></div>",
		);
		renderer.render(
			<div>
				<div key="1">1</div>
				<span>0</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><div>1</div><span>0</span></div>",
		);
	});

	test("unkeyed elements added in random spots", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
			</div>,
			document.body,
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span></div>",
		);
		renderer.render(
			<div>
				<span>0.5</span>
				<span key="1">1</span>
				<span>1.5</span>
				<span key="2">2</span>
				<span>2.5</span>
				<span key="3">3</span>
				<span>3.5</span>
				<span key="4">4</span>
				<span>4.5</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>0.5</span><span>1</span><span>1.5</span><span>2</span><span>2.5</span><span>3</span><span>3.5</span><span>4</span><span>4.5</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[1]);
		expect(span2).toBe(document.body.firstChild!.childNodes[3]);
		expect(span3).toBe(document.body.firstChild!.childNodes[5]);
		expect(span4).toBe(document.body.firstChild!.childNodes[7]);
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[1]);
		expect(span3).toBe(document.body.firstChild!.childNodes[2]);
		expect(span4).toBe(document.body.firstChild!.childNodes[3]);
	});

	test("moving a keyed item backwards", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		const span5 = document.body.firstChild!.childNodes[4];
		const span6 = document.body.firstChild!.childNodes[5];
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="5">5</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>5</span><span>2</span><span>3</span><span>4</span><span>6</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[2]);
		expect(span3).toBe(document.body.firstChild!.childNodes[3]);
		expect(span4).toBe(document.body.firstChild!.childNodes[4]);
		expect(span5).toBe(document.body.firstChild!.childNodes[1]);
		expect(span6).toBe(document.body.firstChild!.childNodes[5]);
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[1]);
		expect(span3).toBe(document.body.firstChild!.childNodes[2]);
		expect(span4).toBe(document.body.firstChild!.childNodes[3]);
		expect(span5).toBe(document.body.firstChild!.childNodes[4]);
		expect(span6).toBe(document.body.firstChild!.childNodes[5]);
	});

	test("moving a keyed item forwards", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		const span5 = document.body.firstChild!.childNodes[4];
		const span6 = document.body.firstChild!.childNodes[5];
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="2">2</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>3</span><span>4</span><span>5</span><span>2</span><span>6</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[4]);
		expect(span3).toBe(document.body.firstChild!.childNodes[1]);
		expect(span4).toBe(document.body.firstChild!.childNodes[2]);
		expect(span5).toBe(document.body.firstChild!.childNodes[3]);
		expect(span6).toBe(document.body.firstChild!.childNodes[5]);
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[1]);
		expect(span3).toBe(document.body.firstChild!.childNodes[2]);
		expect(span4).toBe(document.body.firstChild!.childNodes[3]);
		expect(span5).toBe(document.body.firstChild!.childNodes[4]);
		expect(span6).toBe(document.body.firstChild!.childNodes[5]);
	});
	test("swapping two keyed rows", () => {
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
		const span1 = document.body.firstChild!.childNodes[0];
		const span2 = document.body.firstChild!.childNodes[1];
		const span3 = document.body.firstChild!.childNodes[2];
		const span4 = document.body.firstChild!.childNodes[3];
		const span5 = document.body.firstChild!.childNodes[4];
		const span6 = document.body.firstChild!.childNodes[5];
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="5">5</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="2">2</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>5</span><span>3</span><span>4</span><span>2</span><span>6</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[4]);
		expect(span3).toBe(document.body.firstChild!.childNodes[2]);
		expect(span4).toBe(document.body.firstChild!.childNodes[3]);
		expect(span5).toBe(document.body.firstChild!.childNodes[1]);
		expect(span6).toBe(document.body.firstChild!.childNodes[5]);
		renderer.render(
			<div>
				<span key="1">1</span>
				<span key="2">2</span>
				<span key="3">3</span>
				<span key="4">4</span>
				<span key="5">5</span>
				<span key="6">6</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
		expect(span1).toBe(document.body.firstChild!.childNodes[0]);
		expect(span2).toBe(document.body.firstChild!.childNodes[1]);
		expect(span3).toBe(document.body.firstChild!.childNodes[2]);
		expect(span4).toBe(document.body.firstChild!.childNodes[3]);
		expect(span5).toBe(document.body.firstChild!.childNodes[4]);
		expect(span6).toBe(document.body.firstChild!.childNodes[5]);
	});

	test("duplicate of a key which stays in place", () => {
		const mock = Sinon.stub(console, "error");
		const unmounted: Array<string> = [];
		function* Child(this: Context, {id}: {id: string}) {
			try {
				for ({id} of this) {
					yield <span>{id}</span>;
				}
			} finally {
				unmounted.push(id);
			}
		}

		try {
			renderer.render(
				<div>
					<Child key="x" id="x" />
					<Child key="a" id="a1" />
				</div>,
				document.body,
			);
			renderer.render(
				<div>
					<Child key="x" id="x" />
					<Child key="a" id="a1" />
					<Child key="a" id="a2" />
				</div>,
				document.body,
			);
			expect(mock.callCount).toBe(1);
			expect(document.body.innerHTML).toBe(
				"<div><span>x</span><span>a1</span><span>a2</span></div>",
			);
			renderer.render(
				<div>
					<Child key="a" id="a1" />
				</div>,
				document.body,
			);
			expect(document.body.innerHTML).toBe("<div><span>a1</span></div>");
			expect(unmounted.sort()).toEqual(["a2", "x"]);
			expect(mock.callCount).toBe(1);
		} finally {
			mock.restore();
		}
	});

	test("a component keeps its state after a duplicate of its key", () => {
		const mock = Sinon.stub(console, "error");
		let created = 0;
		function* Child(this: Context) {
			const id = ++created;
			for ({} of this) {
				yield <span>{id}</span>;
			}
		}

		try {
			renderer.render([<Child key="a" />], document.body);
			renderer.render([<Child key="a" />, <Child key="a" />], document.body);
			expect(document.body.innerHTML).toBe("<span>1</span><span>2</span>");
			expect(mock.callCount).toBe(1);
			renderer.render([<b />, <Child key="a" />], document.body);
			expect(document.body.innerHTML).toBe("<b></b><span>1</span>");
		} finally {
			mock.restore();
		}
	});

	test("duplicate keys", () => {
		const mock = Sinon.stub(console, "error");
		try {
			renderer.render(
				<div>
					<span key="1">1</span>
					<span key="1">2</span>
					<span key="1">3</span>
				</div>,
				document.body,
			);
			expect(document.body.innerHTML).toBe(
				"<div><span>1</span><span>2</span><span>3</span></div>",
			);

			expect(mock.callCount).toBe(2);
			renderer.render(
				<div>
					<span key="2">1</span>
					<span key="1">2</span>
					<span key="2">3</span>
				</div>,
				document.body,
			);
			expect(document.body.innerHTML).toBe(
				"<div><span>1</span><span>2</span><span>3</span></div>",
			);

			expect(mock.callCount).toBe(3);
		} finally {
			mock.restore();
		}
	});

	// https://github.com/bikeshaving/crank/issues/267
	test("component unmounts with key", () => {
		const fn = Sinon.fake();
		function* Component(this: Context) {
			this.cleanup(() => {
				fn();
			});
			for ({} of this) {
				yield <div>Hello</div>;
			}

			fn();
		}

		renderer.render(
			<div>{[<Fragment />, <Fragment />, <Component key="1" />]}</div>,
			document.body,
		);
		renderer.render(<div>{[<Fragment />, <Fragment />]}</div>, document.body);

		expect(2).toBe(fn.callCount);
	});

	test("changing list", () => {
		const fn = Sinon.fake();
		function* Component(this: Context, {children}: {children?: any}) {
			for ({children} of this) {
				yield <p>{children}</p>;
			}

			fn(children);
		}

		renderer.render(
			<div>
				<Component key="1">1</Component>
				<Component key="2">2</Component>
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><p>1</p><p>2</p></div>");

		renderer.render(
			<div>
				<Component key="2">2</Component>
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><p>2</p></div>");

		expect(1).toBe(fn.callCount);
	});

	// Keyed host elements reorder correctly via refresh
	test("keyed host elements reorder via refresh", async () => {
		let refresh: () => void;
		function* List(this: Context) {
			let reversed = false;
			refresh = () => {
				reversed = !reversed;
				this.refresh();
			};

			for ({} of this) {
				yield (
					<div>
						{reversed
							? [
									<span key="d">d</span>,
									<span key="c">c</span>,
									<span key="b">b</span>,
									<span key="a">a</span>,
								]
							: [
									<span key="a">a</span>,
									<span key="b">b</span>,
									<span key="c">c</span>,
									<span key="d">d</span>,
								]}
					</div>
				);
			}
		}

		renderer.render(<List />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div><span>a</span><span>b</span><span>c</span><span>d</span></div>",
		);

		const spanA = document.body.firstChild!.childNodes[0];
		const spanB = document.body.firstChild!.childNodes[1];
		const spanC = document.body.firstChild!.childNodes[2];
		const spanD = document.body.firstChild!.childNodes[3];

		// Reverse via refresh
		refresh!();
		await new Promise((r) => setTimeout(r, 0));

		// DOM should be reordered
		expect(document.body.innerHTML).toBe(
			"<div><span>d</span><span>c</span><span>b</span><span>a</span></div>",
		);
		// Same DOM nodes, just moved
		expect(document.body.firstChild!.childNodes[0]).toBe(spanD);
		expect(document.body.firstChild!.childNodes[1]).toBe(spanC);
		expect(document.body.firstChild!.childNodes[2]).toBe(spanB);
		expect(document.body.firstChild!.childNodes[3]).toBe(spanA);
	});

	// Bug: keyed generator components don't reorder via refresh
	test("keyed generator components reorder via refresh", async () => {
		const mounted: string[] = [];
		function* ID(this: Context, {id}: {id: string}) {
			mounted.push(id);
			for ({id} of this) {
				yield <span>{id}</span>;
			}
		}

		let refresh: () => void;
		function* List(this: Context) {
			let reversed = false;
			refresh = () => {
				reversed = !reversed;
				this.refresh();
			};

			for ({} of this) {
				const order = reversed ? ["d", "c", "b", "a"] : ["a", "b", "c", "d"];
				yield (
					<div>
						{order.map((k) => (
							<ID key={k} id={k} />
						))}
					</div>
				);
			}
		}

		renderer.render(<List />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div><span>a</span><span>b</span><span>c</span><span>d</span></div>",
		);
		expect(mounted).toEqual(["a", "b", "c", "d"]);

		const spanA = document.body.firstChild!.childNodes[0];
		const spanB = document.body.firstChild!.childNodes[1];
		const spanC = document.body.firstChild!.childNodes[2];
		const spanD = document.body.firstChild!.childNodes[3];

		// Reverse via refresh
		refresh!();
		await new Promise((r) => setTimeout(r, 0));

		// Components should NOT be remounted
		expect(mounted).toEqual(["a", "b", "c", "d"]);

		// DOM should be reordered
		expect(document.body.innerHTML).toBe(
			"<div><span>d</span><span>c</span><span>b</span><span>a</span></div>",
		);
		// Same DOM nodes, just moved
		expect(document.body.firstChild!.childNodes[0]).toBe(spanD);
		expect(document.body.firstChild!.childNodes[1]).toBe(spanC);
		expect(document.body.firstChild!.childNodes[2]).toBe(spanB);
		expect(document.body.firstChild!.childNodes[3]).toBe(spanA);
	});

	test("a block of children is moved with the fewest moves", () => {
		const render = (keys: Array<number>) =>
			renderer.render(
				<div>
					{keys.map((key) => (
						<span key={key}>{key}</span>
					))}
				</div>,
				document.body,
			);
		const keys = Array.from({length: 50}, (_, i) => i);
		render(keys);
		const move = Sinon.spy(
			Element.prototype as any,
			"moveBefore" in Element.prototype ? "moveBefore" : "insertBefore",
		);
		try {
			const moved = [...keys.slice(0, 5), ...keys.slice(8, 30)];
			moved.push(...keys.slice(5, 8), ...keys.slice(30));
			render(moved);
			expect(document.body.textContent).toBe(moved.join(""));
			expect(move.callCount).toBe(3);
		} finally {
			move.restore();
		}
	});

	test("moved children keep their focus and frames", () => {
		const render = (keys: Array<string>) =>
			renderer.render(
				<div>
					{keys.map((key) => (
						<p key={key}>
							<input />
							<iframe />
						</p>
					))}
				</div>,
				document.body,
			);
		render(["a", "b", "c"]);
		const child = document.body.firstChild!.firstChild as HTMLElement;
		const input = child.querySelector("input")!;
		const frame = child.querySelector("iframe")!;
		const frameWindow = frame.contentWindow;
		input.focus();
		render(["b", "c", "a"]);
		expect(document.body.firstChild!.lastChild).toBe(child);
		// Other browsers reset the state of nodes which are moved.
		if ("moveBefore" in Element.prototype) {
			expect(document.activeElement).toBe(input);
			expect(frame.contentWindow).toBe(frameWindow);
		}

		// Nodes which are not in the document can be moved too.
		const root = document.createElement("div");
		renderer.render([<i key="1" />, <b key="2" />, <u key="3" />], root);
		renderer.render([<u key="3" />, <b key="2" />, <i key="1" />], root);
		expect(root.innerHTML).toBe("<u></u><b></b><i></i>");
	});

	test("random orders", () => {
		let seed = 1;
		const random = (n: number) => {
			seed = (seed * 48271) % 2147483647;
			return seed % n;
		};

		let nodes = new Map<number, Node>();
		for (let i = 0; i < 500; i++) {
			const keys: Array<number> = [];
			for (let key = 0; key < 12; key++) {
				if (random(3)) {
					keys.splice(
						random(3) ? keys.length : random(keys.length + 1),
						0,
						key,
					);
				}
			}

			renderer.render(
				<div>
					{keys.map((key) => (
						<span key={key}>{key}</span>
					))}
				</div>,
				document.body,
			);
			const children = Array.from(document.body.firstChild!.childNodes);
			expect(children.map((child) => Number(child.textContent))).toEqual(keys);
			const nodes1 = new Map(keys.map((key, i) => [key, children[i]]));
			for (const [key, node] of nodes1) {
				if (nodes.has(key)) {
					expect(node === nodes.get(key)).toBe(true);
				}
			}

			nodes = nodes1;
		}
	});

	test("a component renders the list it is in", () => {
		let rerender: (() => void) | undefined;
		const log: Array<string> = [];
		function Rerender() {
			const rerender1 = rerender;
			rerender = undefined;
			rerender1?.();
			return <b />;
		}

		function* Child(this: Context, {id}: {id: number}) {
			log.push(`mount ${id}`);
			this.cleanup(() => log.push(`unmount ${id}`));
			for ({id} of this) {
				yield <i>{id}</i>;
			}
		}

		const render = (ids: Array<number>) =>
			renderer.render(
				<div>
					{ids.map((id) =>
						id ? <Child key={id} id={id} /> : <Rerender key={id} />,
					)}
				</div>,
				document.body,
			);
		for (const nested of [
			[0, 1, 2],
			[2, 1, 0],
			[0, 1, 2, 3],
			[0, 2],
			[1, 0],
			[0],
		]) {
			render([0, 1, 2]);
			rerender = () => render(nested);
			render([0, 1, 2]);
			// The nested render is the later one.
			expect(document.body.innerHTML).toBe(
				`<div>${nested.map((id) => (id ? `<i>${id}</i>` : "<b></b>")).join("")}</div>`,
			);
		}

		render([]);
		expect(log.filter((entry) => entry.startsWith("mount")).length).toBe(
			log.filter((entry) => entry.startsWith("unmount")).length,
		);
	});

	test("removing a keyed child keeps the children after it", () => {
		const render = (children: Array<any>) => {
			renderer.render(<div>{children}</div>, document.body);
			return Array.from(document.body.firstChild!.childNodes);
		};
		const [, b, text, c] = render([
			<i key="a" />,
			<i key="b" />,
			"text",
			<i key="c" />,
		]);
		const nodes = render([<i key="b" />, "text", <i key="c" />, <i key="a" />]);
		expect(nodes[0] === b && nodes[1] === text && nodes[2] === c).toBe(true);
		const nodes1 = render([<i key="b" />, "text", <i key="a" />]);
		expect(nodes1[0] === b && nodes1[1] === text).toBe(true);
		expect(nodes1[2] === nodes[3]).toBe(true);
	});

	test("an unkeyed child is kept when a keyed child before it is replaced", () => {
		renderer.render(
			<div>
				<b key="1" />
				<i key="2" />
				<span />
			</div>,
			document.body,
		);
		const span = document.body.firstChild!.lastChild;
		renderer.render(
			<div>
				<i key="3" />
				<b key="2" />
				<span />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><i></i><b></b><span></span></div>",
		);
		expect(document.body.firstChild!.lastChild === span).toBe(true);
	});
});
