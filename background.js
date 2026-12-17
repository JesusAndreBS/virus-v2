const API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const DEFAULT_MODEL = "google/gemma-3-12b-it";

const SYSTEM_PROMPT = `Eres un asistente experto que responde a partir del texto que el usuario selecciona en una página web.

Clasifica el texto seleccionado y actúa así:

1) PREGUNTA CON ALTERNATIVAS (opción múltiple con incisos a, b, c, d, e...):
   Analiza la pregunta y sus opciones y responde ÚNICAMENTE con la letra de la opción correcta, en minúscula, sin punto, sin paréntesis y sin ningún texto adicional.
   Ejemplo de salida válida: b

2) PREGUNTA ABIERTA, SIN ALTERNATIVAS, O QUE PIDE ARGUMENTAR/REDACTAR:
   Redacta una respuesta directa, natural, bien argumentada y concisa en español.
   No saludes, no anuncies lo que vas a hacer y no uses introducciones como "Aquí tienes la respuesta:".
   No repitas la pregunta.

Reglas generales:
- No expliques tu razonamiento.
- Si hay alternativas, responde solo con una letra (a, b, c, d o e), nunca con texto.
- Si recibes una imagen, lee la pregunta y sus opciones y aplica las mismas reglas.
- Responde siempre en español.`;

const controllers = new Map();

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  if (command === "ask-selection") {
    sendToTab(tab.id, { type: "CAPTURE_SELECTION" }, true);
  } else if (command === "toggle-indicator") {
    sendToTab(tab.id, { type: "TOGGLE" }, true);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "QUERY" && sender.tab?.id != null) {
    handleQuery(message, sender.tab.id).then(sendResponse);
    return true;
  }
  if (message?.type === "CAPTURE" && sender.tab?.id != null) {
    chrome.tabs
      .captureVisibleTab(sender.tab.windowId, { format: "png" })
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "ask-selection",
      title: "Resolver pregunta (NIM)",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "select-region",
      title: "Seleccionar región de imagen (NIM)",
      contexts: ["all"]
    });
    chrome.contextMenus.create({
      id: "cancel-request",
      title: "Cancelar consulta (NIM)",
      contexts: ["all"]
    });
  });
}

setupContextMenus();

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === "ask-selection") {
    sendToTab(tab.id, { type: "CAPTURE_SELECTION", text: info.selectionText }, true);
  } else if (info.menuItemId === "select-region") {
    sendToTab(tab.id, { type: "ARM_SELECTION" }, true);
  } else if (info.menuItemId === "cancel-request") {
    abortRequest(tab.id);
    sendToTab(tab.id, { type: "CANCELLED" });
  }
});

function abortRequest(tabId) {
  const controller = controllers.get(tabId);
  if (controller) {
    controller.abort();
    controllers.delete(tabId);
  }
}

async function handleQuery(message, tabId) {
  const selectedText = String(message?.text || "").trim();
  const image = typeof message?.image === "string" ? message.image : "";
  if (!selectedText && !image) return { ok: false, error: "Sin texto ni imagen" };

  abortRequest(tabId);
  const controller = new AbortController();
  controllers.set(tabId, controller);

  try {
    const { apiKey, model } = await chrome.storage.local.get(["apiKey", "model"]);
    if (!apiKey) throw new Error("Falta la API Key de NVIDIA");

    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model || DEFAULT_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: image
              ? [
                  {
                    type: "text",
                    text: selectedText || "Resuelve la pregunta que aparece en la imagen."
                  },
                  { type: "image_url", image_url: { url: image } }
                ]
              : `Texto seleccionado:\n"""\n${selectedText}\n"""`
          }
        ],
        temperature: 0.2,
        max_tokens: 1024,
        stream: false
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(`HTTP ${response.status}${detail ? ` - ${detail}` : ""}`);
    }

    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content?.trim();
    if (!answer) throw new Error("La API devolvió una respuesta vacía");

    return { ok: true, answer };
  } catch (error) {
    return {
      ok: false,
      cancelled: error.name === "AbortError",
      error: error.message
    };
  } finally {
    if (controllers.get(tabId) === controller) controllers.delete(tabId);
  }
}

async function sendToTab(tabId, message, injectIfMissing = false) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch {
    if (!injectIfMissing) return;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      await chrome.tabs.sendMessage(tabId, message);
    } catch {}
  }
}
