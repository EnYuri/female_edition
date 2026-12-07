import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "../assets/archive-pdf/vendor/pdf-lib.esm.min.js";
import { deduplicatePrintPDF } from "../assets/archive-pdf/deduplicate.js";

test("identical image and mask references merge while different masks and colors survive", async () => {
  const pdf = await PDFDocument.create();
  const ctx = pdf.context;
  const image = (bytes, options = {}) => ctx.register(ctx.stream(Uint8Array.from(bytes), {
    Type: "XObject", Subtype: "Image", Width: 1, Height: 1,
    ColorSpace: "DeviceGray", BitsPerComponent: 8, ...options,
  }));
  const mask1 = image([100]), mask2 = image([100]), mask3 = image([200]);
  const images = [
    image([9], { SMask: mask1 }), image([9], { SMask: mask2 }),
    image([9], { SMask: mask3 }), image([8], { SMask: mask1 }),
  ];
  for (const portrait of images) {
    const page = pdf.addPage();
    page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: { Portrait: portrait } }));
    page.node.addContentStream(ctx.register(ctx.stream("/Portrait Do")));
  }
  const { output, removed } = await deduplicatePrintPDF(await pdf.save());
  assert.equal(removed, 2);
  const result = await PDFDocument.load(output);
  const refs = result.getPages().map(page => {
    const resource = page.node.Resources().lookup(PDFName.of("XObject"));
    return resource.get(PDFName.of("Portrait")).toString();
  });
  assert.equal(refs[0], refs[1]);
  assert.equal(new Set(refs).size, 3);
  assert.equal((await deduplicatePrintPDF(output)).removed, 0);
});
