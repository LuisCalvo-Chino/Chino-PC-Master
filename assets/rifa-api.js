/**
 * Cliente HTTP para el Web App Rifa (multi-proyecto).
 * POST CORS-safe: text/plain JSON, luego form-urlencoded payload=.
 * Opcional: window.CPM_RIFA_GAS_URL
 */
(function () {
    function gasUrl() {
        return String((typeof window !== "undefined" && window.CPM_RIFA_GAS_URL) || "").trim();
    }

    function looksLikeHtmlResponse(text) {
        const t = String(text || "").trim();
        return t.startsWith("<!") || t.startsWith("<html") || t.startsWith("<HTML");
    }

    function buildAttempts(rawPayload) {
        return [
            { headers: { "Content-Type": "text/plain;charset=utf-8" }, body: rawPayload },
            {
                headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
                body: new URLSearchParams({ payload: rawPayload }).toString()
            }
        ];
    }

    const MSG_RED = "No hay conexión con la rifa. Revise su internet e intente de nuevo.";
    const MSG_TIEMPO = "El internet está lento y no llegó la respuesta.";
    const MSG_RESPUESTA = "La rifa no respondió como se esperaba. Intente de nuevo en un momento.";

    /** Error con tipo ("red" | "tiempo" | "servidor" | "respuesta"), código y datos del servidor. */
    function fallo(tipo, message, detalle, result) {
        if (detalle) console.warn("[rifa]", detalle);
        const err = new Error(message);
        err.tipo = tipo;
        err.code = (result && result.code) || "";
        err.data = (result && result.data) || null;
        return err;
    }

    async function parseGasJson(response) {
        const rawText = await response.text();
        const trimmed = rawText.trim();
        if (!trimmed) throw fallo("respuesta", MSG_RESPUESTA, "Respuesta vacía, HTTP " + response.status);
        if (looksLikeHtmlResponse(trimmed)) {
            throw fallo("respuesta", MSG_RESPUESTA, "El Web App respondió HTML; revisar implementación, HTTP " + response.status);
        }
        let result;
        try {
            result = JSON.parse(trimmed);
        } catch (e) {
            throw fallo("respuesta", MSG_RESPUESTA, "Respuesta no JSON, HTTP " + response.status);
        }
        if (!response.ok || (result.status && result.status !== "SUCCESS") || result.ok === false) {
            throw fallo("servidor", result.message || result.msg || "Operación no completada.", null, result);
        }
        return result;
    }

    async function post(payload, opts) {
        const url = gasUrl();
        if (!url) {
            throw fallo("servidor", "La rifa no está disponible en este momento.", "Falta window.CPM_RIFA_GAS_URL.");
        }
        const timeoutMs = Math.min(Math.max(Number(opts && opts.timeoutMs) || 28000, 8000), 120000);
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
        const rawPayload = JSON.stringify(payload);
        const attempts = buildAttempts(rawPayload);

        let lastNetworkErr = null;
        try {
            for (let i = 0; i < attempts.length; i++) {
                try {
                    const response = await fetch(url, {
                        method: "POST",
                        mode: "cors",
                        redirect: "follow",
                        credentials: "omit",
                        cache: "no-store",
                        headers: attempts[i].headers,
                        body: attempts[i].body,
                        signal: controller.signal
                    });
                    return await parseGasJson(response);
                } catch (err) {
                    if (err?.name === "AbortError") {
                        throw fallo("tiempo", MSG_TIEMPO, "Tiempo agotado: " + payload?.action);
                    }
                    if (!(err instanceof TypeError)) throw err;
                    lastNetworkErr = err;
                }
            }
        } finally {
            window.clearTimeout(timeoutId);
        }
        throw fallo("red", MSG_RED, lastNetworkErr);
    }

    window.CPMRifaApi = {
        gasUrl,
        post
    };
})();
