(() => {
  if (window.__nimQuickAskLoaded || document.getElementById("nim-quick-ask-root")) return;
  window.__nimQuickAskLoaded = true;

  const COLORS = {
    idle: "#888888",
    thinking: "#000000",
    success: "#28a745",
    error: "#dc3545"
  };

  const host = document.createElement("div");
  host.id = "nim-quick-ask-root";
  host.style.cssText =
    "position:fixed;bottom:8px;right:8px;z-index:2147483647;pointer-events:none;";

  const shadow = host.attachShadow({ mode: "closed" });

  const wrap = document.createElement("div");
  Object.assign(wrap.style, {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "1px",
    pointerEvents: "none"
  });

  const letter = document.createElement("div");
  Object.assign(letter.style, {
    font: "normal 10px sans-serif",
    lineHeight: "1",
    color: "#444444",
    display: "none"
  });

  const dot = document.createElement("div");
  Object.assign(dot.style, {
    width: "5px",
    height: "5px",
    borderRadius: "50%",
    background: COLORS.idle,
    opacity: "0.5",
    transition: "background-color .15s, opacity .15s"
  });

  wrap.append(letter, dot);
  shadow.append(wrap);
  document.documentElement.appendChild(host);

  console.info(`[NIM Quick Ask] content script v${chrome.runtime.getManifest().version} activo`);

  let errorTimer = null;
  let requestCounter = 0;
  let activeRequestId = null;
  let indicatorHidden = false;

  function toggleIndicator() {
    indicatorHidden = !indicatorHidden;
    host.style.display = indicatorHidden ? "none" : "";
  }

  function setLetter(value) {
    letter.textContent = value;
    letter.style.display = value ? "block" : "none";
  }

  function setState(state) {
    clearTimeout(errorTimer);
    setLetter("");
    dot.style.background = COLORS[state];
    dot.style.opacity = state === "idle" ? "0.5" : "0.8";
    if (state === "error") {
      errorTimer = setTimeout(() => setState("idle"), 3000);
    }
  }

  function getSelectedText() {
    const el = document.activeElement;
    if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (typeof start === "number" && typeof end === "number" && end > start) {
        return el.value.slice(start, end).trim();
      }
    }
    return (window.getSelection()?.toString() || "").trim();
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}

    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.cssText = "position:fixed;top:-1000px;left:-1000px;opacity:0;";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand("copy");
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function handleResult(answer) {
    const clean = (answer || "").trim();
    if (!clean) {
      setState("error");
      return;
    }

    const normalized = clean
      .toLowerCase()
      .replace(/^[\s"'`*([{]+/, "")
      .replace(/[\s"'`*)\]}.,;:]+$/, "");

    if (/^[a-e]$/.test(normalized)) {
      setState("success");
      setLetter(normalized);
      return;
    }

    const copied = await copyToClipboard(clean);
    setState(copied ? "success" : "error");
    if (!copied) console.warn("[NIM Quick Ask] No se pudo copiar la respuesta:", clean);
  }

  async function captureSelection(fallbackText) {
    const text = (fallbackText || "").trim() || getSelectedText();
    if (!text) return armSelection();

    const requestId = ++requestCounter;
    activeRequestId = requestId;
    setState("thinking");

    let response = null;
    try {
      response = await chrome.runtime.sendMessage({ type: "QUERY", text });
    } catch {}

    if (activeRequestId !== requestId) return;

    if (response?.ok) {
      handleResult(response.answer);
    } else {
      setState("error");
      if (response?.error) console.warn("[NIM Quick Ask]", response.error);
    }
  }

  let selecting = false;
  let armed = false;
  let selStart = null;
  let selCurrent = null;
  let overlayHost = null;
  let overlayBox = null;
  let swallowClickUntil = 0;

  function armSelection() {
    armed = true;
    ensureOverlay();
    overlayHost.style.display = "block";
    console.info(
      "[NIM Quick Ask] Arrastra sobre la imagen para seleccionar la pregunta (Esc para cancelar)"
    );
  }

  function ensureOverlay() {
    if (overlayHost) return;
    overlayHost = document.createElement("div");
    overlayHost.style.cssText =
      "position:fixed;inset:0;z-index:2147483646;display:none;cursor:crosshair;outline:1px dashed rgba(136,136,136,.6);outline-offset:-1px;";
    const shadow = overlayHost.attachShadow({ mode: "closed" });
    overlayBox = document.createElement("div");
    Object.assign(overlayBox.style, {
      position: "fixed",
      border: "1px solid #000",
      background: "rgba(0,0,0,.08)",
      display: "none"
    });
    shadow.append(overlayBox);
    document.documentElement.appendChild(overlayHost);
  }

  function updateOverlay() {
    Object.assign(overlayBox.style, {
      display: "block",
      left: `${Math.min(selStart.x, selCurrent.x)}px`,
      top: `${Math.min(selStart.y, selCurrent.y)}px`,
      width: `${Math.abs(selCurrent.x - selStart.x)}px`,
      height: `${Math.abs(selCurrent.y - selStart.y)}px`
    });
  }

  function stopSelecting() {
    selecting = false;
    armed = false;
    if (overlayHost) overlayHost.style.display = "none";
    if (overlayBox) overlayBox.style.display = "none";
    swallowClickUntil = Date.now() + 400;
  }

  document.addEventListener(
    "mousedown",
    (event) => {
      if (selecting || event.button !== 0) return;
      if (!armed && !(event.ctrlKey && event.shiftKey)) return;
      event.preventDefault();
      event.stopPropagation();
      armed = false;
      selecting = true;
      selStart = selCurrent = { x: event.clientX, y: event.clientY };
      ensureOverlay();
      overlayHost.style.display = "block";
      updateOverlay();
    },
    true
  );

  window.addEventListener(
    "mousemove",
    (event) => {
      if (!selecting) return;
      selCurrent = { x: event.clientX, y: event.clientY };
      updateOverlay();
    },
    true
  );

  window.addEventListener(
    "mouseup",
    (event) => {
      if (!selecting || event.button !== 0) return;
      const rect = {
        x: Math.min(selStart.x, selCurrent.x),
        y: Math.min(selStart.y, selCurrent.y),
        w: Math.abs(selCurrent.x - selStart.x),
        h: Math.abs(selCurrent.y - selStart.y)
      };
      stopSelecting();
      if (rect.w >= 12 && rect.h >= 12) captureRegion(rect);
    },
    true
  );

  window.addEventListener(
    "keydown",
    (event) => {
      if ((selecting || armed) && event.key === "Escape") stopSelecting();
    },
    true
  );

  document.addEventListener(
    "click",
    (event) => {
      if (Date.now() < swallowClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );

  async function captureRegion(rect) {
    const requestId = ++requestCounter;
    activeRequestId = requestId;
    setState("thinking");

    let captured = null;
    host.style.visibility = "hidden";
    try {
      captured = await chrome.runtime.sendMessage({ type: "CAPTURE" });
    } catch {
    } finally {
      host.style.visibility = "";
    }

    if (!captured?.ok) {
      setState("error");
      console.warn("[NIM Quick Ask]", captured?.error || "No se pudo capturar la pantalla");
      return;
    }

    let image = "";
    try {
      image = await cropDataUrl(captured.dataUrl, rect);
    } catch (error) {
      setState("error");
      console.warn("[NIM Quick Ask]", error.message);
      return;
    }

    let response = null;
    try {
      response = await chrome.runtime.sendMessage({ type: "QUERY", image });
    } catch {}

    if (activeRequestId !== requestId) return;

    if (response?.ok) {
      handleResult(response.answer);
    } else {
      setState("error");
      if (response?.error) console.warn("[NIM Quick Ask]", response.error);
    }
  }

  async function cropDataUrl(dataUrl, rect) {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();

    const dpr = window.devicePixelRatio || 1;
    const sx = Math.max(0, Math.round(rect.x * dpr));
    const sy = Math.max(0, Math.round(rect.y * dpr));
    const sw = Math.min(image.naturalWidth - sx, Math.round(rect.w * dpr));
    const sh = Math.min(image.naturalHeight - sy, Math.round(rect.h * dpr));
    if (sw <= 0 || sh <= 0) throw new Error("Selección fuera de la pantalla");

    const outScale = Math.min(1, 1600 / sw);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * outScale));
    canvas.height = Math.max(1, Math.round(sh * outScale));
    canvas
      .getContext("2d")
      .drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (!message) return;
    if (message.type === "CAPTURE_SELECTION") {
      captureSelection(message.text);
    } else if (message.type === "ARM_SELECTION") {
      armSelection();
    } else if (message.type === "TOGGLE") {
      toggleIndicator();
    } else if (message.type === "CANCELLED") {
      activeRequestId = null;
      setState("idle");
    }
  });
})();
