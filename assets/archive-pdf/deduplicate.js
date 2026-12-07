// Browser print PDFs store page resources as indirect objects. Keep all drawing
// commands and encoded image bytes intact and redirect duplicate image references.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream } from "./vendor/pdf-lib.esm.min.js";

const name = PDFName.of;
const subtype = name("Subtype");
const image = name("Image");

function sameBytes(left, right) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

function redirectReferences(object, replacements) {
  if (object instanceof PDFStream) object = object.dict;
  if (object instanceof PDFDict) {
    for (const [key, value] of object.entries()) {
      if (replacements.has(value)) object.set(key, replacements.get(value));
      else if (!(value instanceof PDFRef)) redirectReferences(value, replacements);
    }
  } else if (object instanceof PDFArray) {
    for (let i = 0; i < object.size(); i++) {
      const value = object.get(i);
      if (replacements.has(value)) object.set(i, replacements.get(value));
      else if (!(value instanceof PDFRef)) redirectReferences(value, replacements);
    }
  }
}

export async function deduplicatePrintPDF(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  const objects = pdf.context.enumerateIndirectObjects();
  const images = [];
  for (const [ref, object] of objects) {
    if (object instanceof PDFDict && (object.has(name("ByteRange")) || object.get(name("FT")) === name("Sig"))) {
      throw new Error("서명된 PDF는 변경할 수 없습니다.");
    }
    if (object instanceof PDFRawStream && object.dict.get(subtype) === image &&
        !object.dict.has(name("StructParent"))) images.push([ref, object]);
  }

  let removed = 0;
  // Merge masks first. Color images with identical bytes but DIFFERENT masks
  // must stay separate. All dictionary entries participate in both comparisons.
  for (const masked of [false, true]) {
    const groups = new Map();
    const replacements = new Map();
    for (const [ref, stream] of images) {
      if ((stream.dict.has(name("SMask")) || stream.dict.has(name("Mask"))) !== masked) continue;
      const data = stream.getContents();
      const key = stream.dict.toString();
      const group = groups.get(key);
      const existing = group?.find(candidate => sameBytes(candidate.data, data));
      if (existing) replacements.set(ref, existing.ref);
      else if (group) group.push({ ref, data });
      else groups.set(key, [{ ref, data }]);
    }
    if (!replacements.size) continue;
    for (const [, object] of objects) redirectReferences(object, replacements);
    for (const ref of replacements.keys()) pdf.context.delete(ref);
    removed += replacements.size;
  }
  if (!removed) return { removed };
  const output = await pdf.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false });
  return { removed, output };
}
