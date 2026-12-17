const apiKeyInput = document.getElementById("apiKey");
const modelInput = document.getElementById("model");
const status = document.getElementById("status");
const saveButton = document.getElementById("save");
const testButton = document.getElementById("test");

const API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const DEFAULT_MODEL = "google/gemma-3-12b-it";
const RETIRED_MODELS = new Set(["meta/llama-3.1-70b-instruct", "meta/llama-3.1-8b-instruct"]);

function cleanKey(value) {
  return value.trim().replace(/^Bearer\s+/i, "").trim();
}

function showStatus(text, warn = false) {
  status.textContent = text;
  status.className = warn ? "warn" : "";
}

(async () => {
  const { apiKey, model } = await chrome.storage.local.get(["apiKey", "model"]);
  if (apiKey) apiKeyInput.value = apiKey;
  modelInput.value = model && !RETIRED_MODELS.has(model) ? model : DEFAULT_MODEL;
})();

saveButton.addEventListener("click", async () => {
  const apiKey = cleanKey(apiKeyInput.value);
  const model = modelInput.value.trim() || DEFAULT_MODEL;

  if (apiKey && !apiKey.startsWith("nvapi-")) {
    showStatus("La API Key debe empezar por nvapi-", true);
    return;
  }

  await chrome.storage.local.set({ apiKey, model });
  apiKeyInput.value = apiKey;
  showStatus(apiKey ? "Guardado" : "API Key eliminada");
  setTimeout(() => {
    status.textContent = "";
  }, 2000);
});

testButton.addEventListener("click", async () => {
  const apiKey = cleanKey(apiKeyInput.value);
  const model = modelInput.value.trim() || DEFAULT_MODEL;

  if (!apiKey) {
    showStatus("Escribe primero la API Key", true);
    return;
  }

  showStatus("Probando...");
  testButton.disabled = true;

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Responde solo: ok" }],
        max_tokens: 5,
        temperature: 0
      })
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 160);
      showStatus(`Error ${response.status}: ${detail || response.statusText}`, true);
      return;
    }

    showStatus("Conexión correcta: clave y modelo funcionan");
  } catch (error) {
    showStatus(`Fallo de red: ${error.message}`, true);
  } finally {
    testButton.disabled = false;
  }
});
