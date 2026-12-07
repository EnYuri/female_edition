const picker = document.querySelector("#file");
const status = document.querySelector("#status");
const download = document.querySelector("#download");
let url;
picker.addEventListener("change", () => {
  const file = picker.files[0];
  if (!file) return;
  if (url) URL.revokeObjectURL(url);
  download.hidden = true;
  picker.disabled = true;
  status.textContent = "PDF 이미지 비교 중…";
  let worker;
  function finish(message) {
    worker?.terminate();
    status.textContent = message;
    picker.disabled = false;
    picker.value = "";
  }
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onerror = () => finish("PDF를 처리하지 못했습니다.");
    worker.onmessage = ({ data }) => {
      if (data.error) return finish("PDF를 처리하지 못했습니다. " + data.error);
      if (!data.removed) return finish("중복 이미지가 없습니다.");
      const blob = new Blob([data.output], { type: "application/pdf" });
      url = URL.createObjectURL(blob);
      download.href = url;
      download.download = file.name.replace(/\.pdf$/i, "") + " (중복 제거).pdf";
      download.hidden = false;
      finish(`중복 이미지 ${data.removed.toLocaleString()}개 제거 · ${(file.size / 1e6).toFixed(1)} MB → ${(blob.size / 1e6).toFixed(1)} MB`);
    };
    worker.postMessage(file);
  } catch (error) { finish("PDF를 처리하지 못했습니다. " + error.message); }
});
