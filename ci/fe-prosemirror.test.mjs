import test from "node:test";
import assert from "node:assert/strict";
import { feProtectProseMirrorInput } from "../scripts/fe-prosemirror.js";

function paragraph(inEditor = false) {
  const image = { parentNode: { tagName: "P" } };
  return {
    querySelector: () => image,
    closest: selector => inEditor && selector === ".ProseMirror" ? {} : null,
  };
}

class ModelParser {
  parse(dom, options) {
    return { parent: dom.querySelector("img").parentNode, options };
  }
}

class AffectedParser extends ModelParser {
  parse(dom, options) {
    dom.querySelector("img").parentNode = dom;
    return super.parse(dom, options);
  }
}

function setup(t, Parser, generation = 14) {
  const parser = new Parser();
  globalThis.foundry = { prosemirror: { DOMParser: Parser, dom: { parser } } };
  globalThis.game = { release: { generation } };
  globalThis.document = { createElement: () => paragraph() };
  t.after(() => {
    delete globalThis.foundry;
    delete globalThis.game;
    delete globalThis.document;
  });
  feProtectProseMirrorInput();
  return parser;
}

test("one shared parser protects live editing ranges and still migrates saved HTML", t => {
  const parser = setup(t, AffectedParser);
  const range = { topNode: {}, from: 1, to: 3, ruleFromNode() {} };
  const result = parser.parse(paragraph(true), range);
  assert.equal(result.parent.tagName, "P");
  assert.equal(result.options, range);

  const detached = paragraph();
  assert.equal(parser.parse(detached, range).parent, detached);
  const full = paragraph(true);
  assert.equal(parser.parse(full).parent, full);
  assert.equal(new AffectedParser().parse, AffectedParser.prototype.parse);
  const installed = parser.parse;
  feProtectProseMirrorInput();
  assert.equal(parser.parse, installed);
});

test("a corrected v14 parser keeps its own implementation", t => {
  class CorrectedParser extends ModelParser {
    parse(dom, options) { return super.parse(dom, options); }
  }
  assert.equal(setup(t, CorrectedParser).parse, CorrectedParser.prototype.parse);
});

test("v13 keeps its original parser", t => {
  assert.equal(setup(t, AffectedParser, 13).parse, AffectedParser.prototype.parse);
});
