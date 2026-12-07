import { deduplicatePrintPDF } from "./deduplicate.js";

self.onmessage = async ({ data: file }) => {
  try {
    const { removed, output } = await deduplicatePrintPDF(await file.arrayBuffer());
    self.postMessage({ removed, output }, output ? [output.buffer] : []);
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
