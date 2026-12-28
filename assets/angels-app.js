/**
 * SPA Ángeles: Super Admin (#angels-dashboard), Organizador (#a/<hash>), Participante (#u/<hash>).
 * Requiere angels-api.js (window.CPMAngelsApi) y CPM_ANGELS_MASTER_GAS_URL para el Maestro.
 */
(function () {
    const MASTER_PIN_KEY = "cpm_angels_master_pin";
    const EMISOR_SCRIPT_ASSET = "assets/gas-angels-emisor-Código.js.txt?v=2";
    /** Evita doble envío si hubiera varios listeners en «Guardar» edición. */
    let angelsEditSaveLocked = false;
    let angelsEditSetupLocked = false;

    function sheetRefStorageKey(projectId) {
        return `cpm_angels_sheet_ref_${String(projectId || "").trim()}`;
    }

    /** Convierte fecha desde Sheet/API a YYYY-MM-DD para input type date. */
    function normalizeDateInputValue(raw) {
        let s = String(raw || "").trim();
        if (!s) return "";
        if (s.indexOf("T") !== -1) s = s.split("T")[0];
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        const d0 = new Date(s);
        if (!isNaN(d0.getTime())) return d0.toISOString().slice(0, 10);
        return "";
    }
    const SAFE_FONTS = [
        "Arial",
        "Georgia",
        "Tahoma",
        "Verdana",
        "Courier New",
        "Times New Roman",
        "Helvetica",
        "Trebuchet MS",
        "Lucida Sans Unicode",
        "Inter",
        "Segoe UI",
        "Comic Sans MS",
        "Impact"
    ];

    /* Va siempre al pie, debajo del mensaje del organizador: que el Angelado agregue el remitente a
       sus contactos es lo que más pesa para que Gmail deje los correos en Recibidos y no en Spam. */
    const FOOTER_CONTACT_LINE =
        '<p style="margin:8px 0 0 0;font-size:0.85em;opacity:0.85;">Para recibir estos mensajes en tu bandeja, agrega este correo a tus contactos.</p>';

    const FOOTER_MESSAGE_DEFAULT =
        '<p style="margin:0 0 6px 0;">Tu Ángel Secreto — este mensaje es anónimo.</p><p style="margin:0;font-size:11px;opacity:0.9;">Chino PC Master · Ángeles</p>';

    function esc(s) {
        return String(s || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function escAttr(s) {
        return String(s || "")
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /* ——— Respuestas: solo el texto que escribió el angelado, nunca el HTML del correo ——— */

    const REPLY_BLOCK_TAGS = new Set([
        "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "CENTER", "DD", "DIV", "DL", "DT", "FOOTER",
        "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "OL", "P", "PRE",
        "SECTION", "TABLE", "TBODY", "TD", "TH", "THEAD", "TR", "UL"
    ]);

    /** Texto visible de un nodo, con salto de línea donde el correo tenía bloques o <br>. */
    function replyNodeText(node) {
        let out = "";
        const walk = (n) => {
            if (n.nodeType === 3) {
                out += n.nodeValue.replace(/\s+/g, " ");
                return;
            }
            if (n.nodeType !== 1) return;
            if (n.tagName === "BR") {
                out += "\n";
                return;
            }
            /* Un bloque abre y cierra línea, pero dos <div> seguidos no dejan una línea en blanco. */
            const block = REPLY_BLOCK_TAGS.has(n.tagName);
            if (block && out && !out.endsWith("\n")) out += "\n";
            n.childNodes.forEach(walk);
            if (block && !out.endsWith("\n")) out += "\n";
        };
        walk(node);
        return out;
    }

    /** Del HTML del correo quita estilos y el mensaje citado (Gmail, Outlook, Yahoo, Apple, Thunderbird). */
    function replyTextFromHtml(html) {
        const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
        doc.querySelectorAll(
            "script, style, head, title, img, .gmail_quote, .gmail_attr, blockquote, .yahoo_quoted, [id^='yahoo_quoted'], .moz-cite-prefix"
        ).forEach((el) => el.remove());
        /* Outlook: todo lo que sigue a la cabecera «De: … Enviado: …» es el mensaje original. */
        ["#divRplyFwdMsg", "#appendonsend", "#mail-editor-reference-message-container"].forEach((sel) => {
            const mark = doc.querySelector(sel);
            if (!mark) return;
            for (let el = mark; el && el !== doc.body; el = el.parentNode) {
                while (el.nextSibling) el.nextSibling.remove();
            }
            mark.remove();
        });
        return doc.body ? replyNodeText(doc.body) : "";
    }

    /** Corta en la cabecera de la cita («El … escribió:», «On … wrote:», «De: … Enviado:») y quita líneas «>». */
    function stripQuotedReplyText(text) {
        const lines = String(text || "")
            .replace(/\r\n?/g, "\n")
            .split("\n")
            .map((l) => l.trim());
        const quoteHead = /(escribi[óo]|wrote|a écrit|schrieb|escreveu)\s*:\s*$/i;
        const out = [];
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const next = lines[i + 1] || "";
            /* Gmail parte a veces la cabecera en dos líneas («… <correo@\nx.com> escribió:»). */
            if (/^(El|On|Le|Am|Em)\s/i.test(line) && (quoteHead.test(line) || quoteHead.test(`${line} ${next}`))) {
                break;
            }
            /* Marcadores de imagen de la versión en texto («[image: foto.png]»). */
            if (/^\[(image|imagen)\s*:[^\]]*\]$/i.test(line)) continue;
            if (/^-{2,}\s*(original message|mensaje original|forwarded message|mensaje reenviado)/i.test(line)) break;
            if (/^_{8,}$/.test(line)) break;
            if (/^(De|From)\s*:/i.test(line) && /^(Enviado|Sent|Fecha|Date)\s*:/i.test(next)) break;
            if (/^>/.test(line)) continue;
            out.push(line);
        }
        return out
            .join("\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }

    /** Lo que respondió el angelado como texto simple; si el HTML no deja nada, usa la versión en texto. */
    function replyPlainText(it) {
        const fromHtml = it && it.html ? stripQuotedReplyText(replyTextFromHtml(it.html)) : "";
        return fromHtml || stripQuotedReplyText(it && it.text);
    }

    const REPLY_MONTHS = {
        ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7,
        ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12
    };

    /** «16 sept 2026», «16 de septiembre de 2026», «Sep 16, 2026» o «16/9/2026» → { y, m, d }. */
    function parseQuotedDate(s) {
        const str = String(s || "");
        let m = str.match(/\b(\d{1,2})\s+(?:de\s+)?([a-záéíóú]{3,})\.?,?\s+(?:de\s+)?(20\d{2})\b/i);
        if (m && REPLY_MONTHS[m[2].slice(0, 3).toLowerCase()]) {
            return { y: Number(m[3]), m: REPLY_MONTHS[m[2].slice(0, 3).toLowerCase()], d: Number(m[1]) };
        }
        m = str.match(/\b([a-z]{3,})\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i);
        if (m && REPLY_MONTHS[m[1].slice(0, 3).toLowerCase()]) {
            return { y: Number(m[3]), m: REPLY_MONTHS[m[1].slice(0, 3).toLowerCase()], d: Number(m[2]) };
        }
        m = str.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
        if (m) return { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) };
        return null;
    }

    /**
     * Fecha del mensaje del Ángel que el angelado está contestando, leída de la cabecera de la cita
     * («El mié, 16 sept 2026 a las 20:05, … escribió:» o «Enviado: miércoles, 16 de septiembre de 2026»).
     */
    function quotedSendDate(it) {
        let full = "";
        if (it && it.html) {
            const doc = new DOMParser().parseFromString(String(it.html), "text/html");
            doc.querySelectorAll("script, style, head, title").forEach((el) => el.remove());
            full = doc.body ? replyNodeText(doc.body) : "";
        }
        full += `\n${(it && it.text) || ""}`;
        const lines = full.split("\n").map((l) => l.trim());
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const two = `${line} ${lines[i + 1] || ""}`;
            if (/^(El|On|Le|Am|Em)\s/i.test(line) && /(escribi[óo]|wrote|a écrit|schrieb|escreveu)\s*:/i.test(two)) {
                const d = parseQuotedDate(two);
                if (d) return d;
            }
            if (/^(Enviado|Sent|Fecha|Date)\s*:/i.test(line)) {
                const d = parseQuotedDate(line);
                if (d) return d;
            }
        }
        return null;
    }

    /** Índice del jueves que abre la semana jueves→miércoles del día dado (mismo modelo que el Emisor). */
    function thursdayIndex(y, m, d) {
        const idx = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
        const dow = (idx + 4) % 7;
        return idx - ((dow - 4 + 7) % 7);
    }

    /**
     * Semana a la que contesta una respuesta. El Emisor actual ya la calcula (y manda `date`); con un
     * Emisor anterior se toma la semana del envío citado, relativa a la semana en curso.
     */
    function replyWeekKey(it, currentWeek) {
        if (it && it.date) return it.week;
        const cur = weekNumFromKey(currentWeek);
        const sent = cur >= 1 ? quotedSendDate(it) : null;
        if (!sent) return it && it.week;
        const now = new Date();
        const weeksAgo = Math.round(
            (thursdayIndex(now.getFullYear(), now.getMonth() + 1, now.getDate()) - thursdayIndex(sent.y, sent.m, sent.d)) / 7
        );
        if (weeksAgo < 0) return it.week;
        const n = cur - weeksAgo;
        return n >= 1 ? `W${n}` : "W0";
    }

    function formatReplyDate(iso) {
        const d = iso ? new Date(iso) : null;
        if (!d || isNaN(d.getTime())) return "";
        return d.toLocaleString("es-CR", {
            weekday: "long",
            day: "numeric",
            month: "long",
            hour: "numeric",
            minute: "2-digit"
        });
    }

    /** «W3» → 3. W0 es interna (fechas previas al inicio) y nunca se ofrece en los selectores. */
    function weekNumFromKey(wk) {
        const m = String(wk || "").trim().match(/^W(\d+)$/i);
        return m ? Number(m[1]) : 0;
    }

    /** Etiqueta visible de una semana: al usuario nunca se le muestra «W0». */
    function weekDisplayLabel(wk) {
        const raw = String(wk || "").trim();
        if (!raw) return "—";
        const n = weekNumFromKey(raw);
        return n >= 1 ? `Semana ${n}` : "Previo al inicio";
    }

    /** Marca de tiempo ISO de la hoja → texto local legible; si no parsea, se muestra tal cual. */
    function formatTimestampLabel(raw) {
        const t = String(raw || "").trim();
        if (!t) return "";
        const d = new Date(t);
        return isNaN(d.getTime()) ? t : d.toLocaleString();
    }

    /** «yyyy-MM-ddTHH:mm» ya viene en hora de Costa Rica: se arma el texto sin convertir zona horaria. */
    function formatScheduleNext(raw) {
        const m = String(raw || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
        if (!m) return String(raw || "");
        const days = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
        const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
        const weekday = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
        const h = Number(m[4]);
        return `${days[weekday]} ${Number(m[3])} ${months[Number(m[2]) - 1]}, ${h % 12 || 12}:${m[5]} ${h < 12 ? "a. m." : "p. m."}`;
    }

    /** Icono del sprite de angels.html. */
    function angIcon(nombre) {
        return `<svg class="ang-ic" aria-hidden="true" focusable="false"><use href="#ang-i-${nombre}"></use></svg>`;
    }

    /** Tipo visual de un estado semanal (lo usan las etiquetas y el mapa). */
    function angStatusKind(status) {
        const st = String(status || "").toUpperCase();
        if (st === "SENT" || st === "ENVIADO" || st === "SENT_SISTEMA") return "ok";
        if (st === "PENDING" || st === "LISTO") return "espera";
        if (st === "ERROR") return "reintento";
        if (st === "FAILED") return "falla";
        if (st === "BOUNCED_INVALID") return "rebote";
        return "falta";
    }

    const ANG_STATUS_ICON = { ok: "ok", espera: "reloj", reintento: "otra", falta: "pluma", falla: "falla", rebote: "vuelve" };
    const ANG_NODE_ICON = { ok: "check", espera: "hora", reintento: "otra", falta: "pluma", falla: "x", rebote: "vuelve" };

    function angStatusHtml(kind, text) {
        return `<span class="ang-st ang-st--${kind}">${angIcon(ANG_STATUS_ICON[kind])}<span>${text}</span></span>`;
    }

    /**
     * Mapa en circuito: un nodo por fila, en zigzag y en el orden recibido. Es decorativo
     * (aria-hidden): la tabla da la misma información. rows = [{ angel, status }].
     */
    function renderCircuit(el, rows, opts) {
        if (!el) return;
        const o = opts || {};
        if (!el._angMap) {
            const s = (el._angMap = { sig: "", w: 0 });
            el.addEventListener("click", (e) => {
                const node = e.target.closest(".ang-nodo");
                if (node && s.onOpen) s.onOpen(s.rows[Number(node.dataset.i)].angel);
            });
            if (window.ResizeObserver) {
                new ResizeObserver(() => {
                    if (el.clientWidth && el.clientWidth !== s.w) window.requestAnimationFrame(() => drawCircuit(el));
                }).observe(el);
            }
        }
        const s = el._angMap;
        const list = Array.isArray(rows) ? rows : [];
        const sig = list.map((r) => `${r.angel}\u0001${angStatusKind(r.status)}`).join("\u0002");
        s.rows = list;
        s.selected = o.selected || "";
        s.onOpen = o.onOpen || null;
        el.classList.toggle("ang-mapa--clic", Boolean(s.onOpen));
        el.hidden = !list.length;
        if (sig !== s.sig) {
            s.sig = sig;
            s.animate = true;
            s.w = 0;
        }
        if (el.clientWidth !== s.w) drawCircuit(el);
        el.querySelectorAll(".ang-nodo").forEach((n) => {
            n.classList.toggle("is-selected", Boolean(s.selected) && s.rows[Number(n.dataset.i)].angel === s.selected);
        });
    }

    function drawCircuit(el) {
        const s = el._angMap;
        const w = el.clientWidth;
        if (!s || !w || !s.rows.length) return;
        s.w = w;
        const movil = w < 700;
        const cols = w < 340 ? 4 : movil ? 5 : Math.max(2, Math.floor((w - 172) / 130) + 1);
        const mx = movil ? (w < 340 ? 38 : 45) : 86;
        const dx = Math.min((w - mx * 2) / (cols - 1), 170);
        const left = (w - dx * (cols - 1)) / 2;
        const dy = movil ? 68 : 86;
        const y0 = movil ? 22 : 24;
        const stagger = movil ? 0 : 15;
        const turn = movil ? 30 : 46;
        const pt = (i) => {
            const r = Math.floor(i / cols);
            const c = i % cols;
            const cc = r % 2 ? cols - 1 - c : c;
            return [left + cc * dx, y0 + r * dy + (cc % 2 ? stagger : 0)];
        };
        const height = y0 + Math.floor((s.rows.length - 1) / cols) * dy + stagger + (movil ? 40 : 46);
        let paths = "";
        let trace = "";
        let nodes = "";
        s.rows.forEach((r, i) => {
            const [x, y] = pt(i);
            const kind = angStatusKind(r.status);
            if (i) {
                const [a, b] = pt(i - 1);
                const prev = angStatusKind(s.rows[i - 1].status);
                const cut = prev === "falta" || prev === "falla" || prev === "rebote";
                let d;
                if (Math.floor(i / cols) === Math.floor((i - 1) / cols)) {
                    const dir = Math.sign(x - a);
                    d = y === b ? `H${x}` : `H${a + dir * (dx / 2 - 8)}L${a + dir * (dx / 2 + 8)} ${y}H${x}`;
                } else {
                    const dir = x > w / 2 ? 1 : -1;
                    d = `H${a + dir * (turn - 10)}L${a + dir * turn} ${b + 10}V${y - 10}L${a + dir * (turn - 10)} ${y}H${x}`;
                }
                paths += `<path class="${cut ? "ang-trazo ang-trazo--cortado" : "ang-trazo"}" d="M${a} ${b}${d}"/>`;
                trace += d;
            }
            /* En los extremos el trazo dobla junto al nombre: se acorta para que no lo cruce. */
            const cc = Math.round((x - left) / dx);
            const ancho = Math.floor(cc === 0 || cc === cols - 1 ? Math.min(dx - 6, turn * 2 - 8) : dx - 6);
            const delay = Math.round((i / s.rows.length) * 450);
            nodes +=
                `<span class="ang-nodo ang-nodo--${kind}" data-i="${i}" title="${esc(r.angel)}"` +
                ` style="left:${x}px;top:${y}px;width:${ancho}px;animation-delay:${delay}ms">` +
                `<span class="ang-nodo__p">${angIcon(ANG_NODE_ICON[kind])}</span><span class="ang-nodo__n">${esc(r.angel)}</span></span>`;
        });
        const animate = Boolean(s.animate);
        s.animate = false;
        const [sx, sy] = pt(0);
        const maskId = `${el.id}-trazado`;
        el.style.height = `${height}px`;
        el.classList.toggle("ang-mapa--anim", animate);
        el.innerHTML =
            `<svg width="${w}" height="${height}">` +
            `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${height}">` +
            `<path class="ang-mapa__revela" pathLength="1" d="M${sx} ${sy}${trace}"/></mask>` +
            `<g${animate ? ` mask="url(#${maskId})"` : ""}>${paths}</g></svg>${nodes}`;
        el.querySelectorAll(".ang-nodo").forEach((n) => {
            n.classList.toggle("is-selected", Boolean(s.selected) && s.rows[Number(n.dataset.i)].angel === s.selected);
        });
        window.clearTimeout(s.timer);
        if (animate) {
            s.timer = window.setTimeout(() => {
                el.classList.remove("ang-mapa--anim");
                el.querySelector("g")?.removeAttribute("mask");
            }, 900);
        }
    }

    /** Mismo lenguaje de estados en «Status semanal» (participante) y «Mensajes» (organizador). */
    function weekStatusHtml(status) {
        const st = String(status || "").toUpperCase();
        const kind = angStatusKind(st);
        const text = {
            ok: "Enviado",
            espera: "Envío pendiente",
            reintento: "Reintentando envío",
            falla: "Falló — revisar",
            rebote: "Rebotó — dirección inválida",
            falta: "Por redactar"
        }[kind];
        return angStatusHtml(
            kind,
            st === "SENT_SISTEMA" ? `Enviado por Sistema <small>(${SYSTEM_SENDER.replace("@", "@<wbr>")})</small>` : text
        );
    }

    /** Mismo estado en texto plano (para campos que se llenan con textContent). */
    function weekStatusText(status) {
        return weekStatusHtml(status).replace(/<[^>]+>/g, "").trim();
    }

    /** Correo corporativo por el que sale un mensaje cuando el Gmail del proyecto está en pausa. */
    const SYSTEM_SENDER = "angelessecretos@chinopcmaster.com";

    /** Estado para la tabla de Mantenimiento: etiqueta, intentos y motivo que dejó el Emisor. */
    function pendStatusHtml(r) {
        const st = String(r.status || "").toUpperCase();
        let html = st === "SENT_SISTEMA" && r.detalle ? angStatusHtml("ok", "Enviado por Sistema") : weekStatusHtml(st);
        const n = Number(r.intentos || 0);
        if (st === "ERROR" && n) html += ` <small>(${n}/3)</small>`;
        if (r.detalle && st !== "SENT") html += `<small class="angels-pend-detail">${esc(r.detalle)}</small>`;
        if (r.sent_at && (st === "SENT" || st === "SENT_SISTEMA")) html += `<small>${esc(formatTimestampLabel(r.sent_at))}</small>`;
        return html;
    }

    /**
     * Rellena un <select> de semanas con W1…semana actual (la más reciente primero).
     * Devuelve la semana seleccionada, o "" si el proceso aún no arranca (semana actual W0).
     */
    function fillWeekSelect(sel, currentWeek, selectedWeek) {
        if (!sel) return "";
        const cur = weekNumFromKey(currentWeek);
        if (cur < 1) {
            sel.innerHTML = '<option value="">Aún no inicia</option>';
            sel.disabled = true;
            return "";
        }
        let opts = "";
        for (let i = cur; i >= 1; i--) {
            opts += `<option value="W${i}">Semana ${i}${i === cur ? " (actual)" : ""}</option>`;
        }
        sel.innerHTML = opts;
        sel.disabled = false;
        const want = weekNumFromKey(selectedWeek);
        sel.value = want >= 1 && want <= cur ? `W${want}` : `W${cur}`;
        return sel.value;
    }

    function defaultDesign() {
        return {
            subject: "Mensaje de tu Ángel Secreto",
            bg: { solid: "#0b1020", gradient: false, color2: "#2a1f4a", orient: "linear-diag" },
            header: {
                imageUrl: "",
                heightPx: 120,
                barColor: "#1e3a5f",
                bg: { solid: "#1e3a5f", gradient: false, color2: "#0d47a1", orient: "linear-diag" }
            },
            sections: {
                contentBg: "#121a2e",
                footerBg: "#0e1628",
                content: { solid: "#121a2e", gradient: false, color2: "#1a237e", orient: "linear-diag" },
                footer: {
                    solid: "#0e1628",
                    gradient: false,
                    color2: "#102040",
                    orient: "linear-diag",
                    message: FOOTER_MESSAGE_DEFAULT,
                    messageFont: { family: "Arial", size: 12 }
                }
            },
            fonts: {
                greeting: { family: "Georgia", size: 18, color: "#e8eaf6" },
                body: { family: "Arial", size: 15, color: "#eceff1" },
                signature: { family: "Georgia", size: 14, color: "#b39ddb" },
                footer: { family: "Arial", size: 12, color: "#cfd8dc" },
                link: { color: "#80deea", visited: "#b39ddb" }
            },
            darkMode: { protect: true }
        };
    }

    /** Compatibilidad con JSON antiguo (solo contentBg / barColor / sin footer.message). */
    function normalizeDesign(d) {
        const o = Object.assign(defaultDesign(), d || {});
        /* Protección de modo oscuro: activada por defecto en proyectos nuevos. Un diseño guardado
           desde el panel antes de existir la opción (siempre trae sections.content) la conserva
           apagada, para que sus correos no cambien sin que el Capi lo decida. */
        if (!o.darkMode || typeof o.darkMode !== "object") o.darkMode = { protect: false };
        if (d && !d.darkMode && d.sections && typeof d.sections.content === "object") {
            o.darkMode = { protect: false };
        }
        /* Copias: rellenar header/sections aquí no debe tocar el diseño recibido (si no, al
           normalizarlo otra vez parecería guardado desde el panel). */
        const H = Object.assign({}, o.header);
        if (!H.bg || typeof H.bg !== "object") {
            H.bg = {
                solid: H.barColor || "#1e3a5f",
                gradient: false,
                color2: H.barColor || "#1e3a5f",
                orient: "linear-diag"
            };
        }
        o.header = H;
        const sec = Object.assign({}, o.sections);
        if (!sec.content || typeof sec.content !== "object") {
            sec.content = {
                solid: sec.contentBg || "#121a2e",
                gradient: false,
                color2: sec.contentBg || "#121a2e",
                orient: "linear-diag"
            };
        }
        if (!sec.footer || typeof sec.footer !== "object") {
            sec.footer = defaultDesign().sections.footer;
        }
        if (!sec.footer.message) sec.footer.message = FOOTER_MESSAGE_DEFAULT;
        if (!sec.footer.messageFont || typeof sec.footer.messageFont !== "object") {
            const lf = o.fonts && o.fonts.footer ? o.fonts.footer : { family: "Arial", size: 12, color: "#cfd8dc" };
            sec.footer.messageFont = { family: lf.family || "Arial", size: Number(lf.size) || 12, color: lf.color || "#cfd8dc" };
        }
        o.sections = sec;
        o.fonts.footer = sec.footer.messageFont;
        if (!o.fonts.greeting.color) o.fonts.greeting.color = "#e8eaf6";
        if (!o.fonts.body.color) o.fonts.body.color = "#eceff1";
        if (!o.fonts.signature.color) o.fonts.signature.color = "#b39ddb";
        if (!o.fonts.link) o.fonts.link = { color: "#80deea", visited: "#b39ddb" };
        if (o.bg && o.bg.orient === "linear") o.bg.orient = "linear-diag";
        return o;
    }

    /** Solo colores hex (lo que entregan los <input type="color">); cualquier otra cosa cae al respaldo. */
    function cssColor(v, fallback) {
        const s = String(v || "").trim();
        return /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(s) ? s : fallback;
    }

    function gradientCss(c1, c2, orient) {
        const raw0 = String(orient || "linear-diag").toLowerCase();
        const raw = raw0 === "linear" ? "linear-diag" : raw0;
        if (raw === "radial") return `radial-gradient(circle at 30% 20%, ${c1}, ${c2})`;
        if (raw === "linear-down" || raw === "todown") return `linear-gradient(to bottom, ${c1}, ${c2})`;
        if (raw === "linear-right" || raw === "toright") return `linear-gradient(to right, ${c1}, ${c2})`;
        return `linear-gradient(135deg, ${c1}, ${c2})`;
    }

    /**
     * Fondo de una sección del correo. El color sólido va siempre, como atributo bgcolor (Outlook de
     * escritorio) y como background-color (lo que leen los motores de modo oscuro); el gradiente, si
     * lo hay, va encima. Sin ese sólido, Outlook —que no dibuja gradientes— dejaba la sección en blanco.
     */
    function sectionBg(sec, legacySolid) {
        const solid = String(sec && sec.solid != null ? sec.solid : legacySolid || "#0b1020");
        const hex = cssColor(solid, "");
        const grad = sec && sec.gradient ? gradientCss(solid, String(sec.color2 || solid), sec.orient) : "";
        return {
            solid: hex,
            gradient: Boolean(grad),
            style: `background-color:${solid};` + (grad ? `background:${grad};` : ""),
            attr: hex ? ` bgcolor="${hex}"` : ""
        };
    }

    /* Emojis, incluidas secuencias con ZWJ, tonos de piel, banderas y teclas. ©, ®, ™ y compañía
       cuentan como pictográficos pero se escriben como texto: solo entran con el selector de emoji. */
    const EMOJI_RE =
        /(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:(?![\u00A9\u00AE\u203C\u2049\u2122\u2139])\p{Extended_Pictographic}|[\u00A9\u00AE\u203C\u2049\u2122\u2139]\uFE0F)(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?)*)/gu;

    /**
     * Envuelve cada emoji del texto (nunca de atributos) en <span class="cpm-emoji">. Con el texto
     * recortado a gradiente el relleno es transparente y un emoji se pintaría como silueta de un
     * solo color; la regla de esa clase le devuelve un relleno opaco y así conserva sus colores.
     */
    function wrapEmoji(html) {
        const s = String(html || "");
        EMOJI_RE.lastIndex = 0;
        if (!EMOJI_RE.test(s)) return s;
        const tpl = document.createElement("template");
        tpl.innerHTML = s;
        const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach((node) => {
            const t = node.nodeValue;
            const frag = document.createDocumentFragment();
            let last = 0;
            let m;
            EMOJI_RE.lastIndex = 0;
            while ((m = EMOJI_RE.exec(t))) {
                if (m.index > last) frag.appendChild(document.createTextNode(t.slice(last, m.index)));
                const sp = document.createElement("span");
                sp.className = "cpm-emoji";
                sp.textContent = m[0];
                frag.appendChild(sp);
                last = m.index + m[0].length;
            }
            if (!last) return;
            if (last < t.length) frag.appendChild(document.createTextNode(t.slice(last)));
            node.parentNode.replaceChild(frag, node);
        });
        return tpl.innerHTML;
    }

    /**
     * Deja el correo listo para viajar sin romperse. Entre el sitio, el Maestro, el Emisor, Sheets y
     * Gmail, un emoji de 4 bytes (😊🙏💛…) podía partirse y llegar como «������». Aquí:
     *  1. Se borra todo carácter ya roto: «�» (U+FFFD) y mitades sueltas de un emoji. Mejor sin él
     *     que con signos de pregunta.
     *  2. Cada emoji «largo» (los que ocupan dos piezas: 😊🙏💛, tonos de piel, banderas) pasa a su
     *     entidad numérica (&#x1F64F;). Viaja como letras y números, que ningún paso daña, y el lector
     *     de correo lo vuelve a pintar como el emoji. Tildes, «», — y emojis cortos como ✨ ya viajaban
     *     bien y quedan tal cual. Todo ocurre aquí, sin cambios en Apps Script.
     * <style> y comentarios se dejan tal cual: ahí las entidades no se interpretan.
     */
    const BROKEN_CHAR_RE = /\uFFFD|&#(?:x0*fffd|0*65533);?|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/gi;
    function removeBrokenChars(s) {
        return String(s || "").replace(BROKEN_CHAR_RE, "");
    }
    function shieldEmailForSending(html) {
        return removeBrokenChars(html).replace(
            /(<style[\s\S]*?<\/style>|<!--[\s\S]*?-->)|[\u{10000}-\u{10FFFF}]/gu,
            (m, keep) => keep || `&#x${m.codePointAt(0).toString(16).toUpperCase()};`
        );
    }

    /** Pintura de un texto del correo: color sólido y, si el organizador lo activó, su gradiente. */
    function textPaint(font, fallback) {
        const color = cssColor(font && font.color, fallback);
        const grad =
            font && font.gradient
                ? gradientCss(color, cssColor(font.color2, color), font.orient || "linear-right")
                : "";
        return { color, grad };
    }

    /** Extrae el file id de URLs típicas de Google Drive. */
    function driveFileIdFromUrl(url) {
        const u = String(url || "").trim();
        let m = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (m) return m[1];
        m = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
        if (m && u.indexOf("drive.google.com") !== -1) return m[1];
        m = u.match(/\/open\?id=([a-zA-Z0-9_-]+)/);
        if (m) return m[1];
        return "";
    }

    /**
     * URL utilizable en <img src> / vista previa.
     * El endpoint thumbnail de Drive devuelve JPEG en más casos y evita bloqueos de iframe/CORS.
     */
    function driveToViewUrl(url) {
        const u = String(url || "").trim();
        const id = driveFileIdFromUrl(u);
        if (id) return `https://drive.google.com/thumbnail?id=${id}&sz=w2000`;
        return u;
    }

    /** Atributo src/href: no usar esc() de texto (rompe & de query); solo comillas y & para HTML. */
    function escUrlAttr(url) {
        return String(url || "")
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    /** Estilos inline recomendados para <img> en cuerpo HTML de correo (Gmail). */
    const USER_EDITOR_IMG_STYLE = "display:block; max-width:100%; height:auto; margin: 5px 0;";

    /**
     * Sube una imagen a ImgBB y devuelve el enlace directo (data.url), apto para src en correos HTML.
     * Configura window.CPM_IMGBB_API_KEY en index.html; si no existe, usa la clave por defecto del proyecto.
     */
    async function uploadImageToImgBB(file) {
        const rawKey =
            typeof window !== "undefined" && window.CPM_IMGBB_API_KEY != null
                ? String(window.CPM_IMGBB_API_KEY).trim()
                : "";
        const key = rawKey || "b0c1f3375bcac127ec096aa006f93b52";
        if (!file || !/^image\//i.test(String(file.type || ""))) {
            throw new Error("Selecciona un archivo de imagen válido (PNG, JPG, GIF, WebP…).");
        }
        const maxBytes = 32 * 1024 * 1024;
        if (file.size > maxBytes) {
            throw new Error("La imagen supera el límite de 32 MB permitido por ImgBB.");
        }
        const formData = new FormData();
        formData.append("image", file);
        formData.append("key", key);
        let res;
        try {
            res = await fetch("https://api.imgbb.com/1/upload", {
                method: "POST",
                body: formData
            });
        } catch (netErr) {
            throw new Error(
                "No se pudo conectar con ImgBB. Comprueba tu conexión e inténtalo de nuevo."
            );
        }
        let json = {};
        try {
            json = await res.json();
        } catch (parseErr) {
            throw new Error("Respuesta inválida del servidor ImgBB.");
        }
        if (!json.success || !json.data || !json.data.url) {
            const apiMsg =
                json.error && json.error.message ? String(json.error.message) : "";
            throw new Error(apiMsg || "ImgBB no pudo procesar la imagen. Revisa el formato o el tamaño.");
        }
        const url = String(json.data.url || "").trim();
        if (!url) throw new Error("ImgBB no devolvió un enlace directo (data.url).");
        return url;
    }

    function insertUserEditorImageHtml(editorEl, imageUrl) {
        const raw = String(imageUrl || "").trim();
        if (!editorEl || !raw) return;
        const src = escUrlAttr(driveToViewUrl(raw));
        const html = `<img src="${src}" alt="" style="${USER_EDITOR_IMG_STYLE}" />`;
        editorEl.focus();
        document.execCommand("insertHTML", false, html);
    }

    function syncAdmHeaderPreviewImg() {
        const raw = String(document.getElementById("adm-h-image-url")?.value || "").trim();
        const wrap = document.getElementById("adm-h-upload-preview-wrap");
        const img = document.getElementById("adm-h-upload-preview-img");
        if (!wrap || !img) return;
        if (!raw) {
            wrap.hidden = true;
            img.removeAttribute("src");
            return;
        }
        const viewUrl = driveToViewUrl(raw);
        img.referrerPolicy = "no-referrer";
        img.src = viewUrl;
        const hh = Math.max(50, Math.min(400, Number(document.getElementById("adm-h-height")?.value) || 120));
        img.style.maxHeight = hh + "px";
        img.style.width = "auto";
        img.style.height = "auto";
        img.style.objectFit = "contain";
        img.removeAttribute("width");
        img.removeAttribute("height");
        wrap.hidden = false;
    }

    /**
     * Hojas de estilo para el modo oscuro de los clientes de correo. Cada bloque va en su propio
     * <style>: si un cliente descarta uno por no entenderlo (Gmail lo hace con el bloque entero),
     * los demás —y el de los enlaces— siguen en pie.
     *
     * - Outlook.com y sus apps marcan con data-ogsc / data-ogsb lo que recolorearon en modo oscuro;
     *   esas reglas les devuelven el color original.
     * - Gmail invierte colores sólidos (fondos y texto) pero nunca gradientes. El texto con gradiente
     *   se pinta recortando un gradiente a la forma de las letras, y la protección convierte cada
     *   color sólido en un «gradiente» de un solo color para que Gmail tampoco lo toque. Esas reglas
     *   van dos veces: con «u + .body» (solo Gmail, que cambia el doctype por <u>) y dentro de
     *   @supports para el resto de clientes que sepan recortar. Donde no aplican, el texto conserva
     *   su color sólido en línea.
     */
    function emailDarkModeCss(sections, texts, linkColor, protect) {
        let outlook = "";
        sections.forEach(([k, bg]) => {
            if (bg.solid) outlook += `[data-ogsb] .cpm-s-${k}{background-color:${bg.solid}!important;}`;
        });
        texts.forEach(([k, p]) => {
            outlook += `[data-ogsc] .cpm-t-${k}{color:${p.color}!important;}`;
        });
        outlook += `[data-ogsc] .cpm-t-body a{color:${linkColor}!important;}[data-ogsc] .cpm-t-foot a{color:${linkColor}!important;}`;

        const clip = (img) =>
            `background-image:${img};-webkit-background-clip:text;background-clip:text;color:transparent!important;-webkit-text-fill-color:transparent;`;
        const rules = [];
        texts.forEach(([k, p]) => {
            if (!protect && !p.grad) return;
            rules.push([`.cpm-c-${k}`, clip(p.grad || `linear-gradient(${p.color},${p.color})`)]);
            /* El subrayado usa el color del texto, que aquí es transparente. */
            rules.push([`.cpm-c-${k} u`, `text-decoration-color:${p.color};`]);
            rules.push([`.cpm-c-${k} .cpm-emoji`, `color:${p.color}!important;-webkit-text-fill-color:${p.color};`]);
            if (k === "body" || k === "foot") {
                rules.push([`.cpm-c-${k} a`, clip(`linear-gradient(${linkColor},${linkColor})`) + `text-decoration-color:${linkColor};`]);
            }
        });
        if (protect) {
            sections.forEach(([k, bg]) => {
                if (!bg.gradient && bg.solid) {
                    rules.push([`.cpm-s-${k}`, `background-image:linear-gradient(${bg.solid},${bg.solid})!important;`]);
                }
            });
        }

        let css = "<style>:root{color-scheme:light only;supported-color-schemes:light only;}</style>";
        css += `<style>${outlook}</style>`;
        if (rules.length) {
            css += "<style>" + rules.map(([sel, decl]) => `u + .body ${sel}{${decl}}`).join("") + "</style>";
            css +=
                "<style>@supports (-webkit-background-clip:text) or (background-clip:text){" +
                rules.map(([sel, decl]) => `${sel}{${decl}}`).join("") +
                "}</style>";
        }
        return css;
    }

    function buildEmailDocument(design, bodyHtml) {
        const d = normalizeDesign(design || {});
        const pageBg = sectionBg(d.bg, d.bg && d.bg.solid);
        const hh = Math.max(50, Math.min(400, Number(d.header?.heightPx) || 120));
        const headerUrl = d.header?.imageUrl ? escUrlAttr(driveToViewUrl(d.header.imageUrl)) : "";
        const headBg = sectionBg(d.header && d.header.bg, d.header && d.header.barColor);
        const contentBg = sectionBg(d.sections && d.sections.content, d.sections && d.sections.contentBg);
        const footBg = sectionBg(d.sections && d.sections.footer, d.sections && d.sections.footerBg);
        const fg = d.fonts?.greeting || { family: "Georgia", size: 18, color: "#e8eaf6" };
        const fb = d.fonts?.body || { family: "Arial", size: 15, color: "#eceff1" };
        const fs = d.fonts?.signature || { family: "Georgia", size: 14, color: "#b39ddb" };
        const footerSec = (d.sections && d.sections.footer) || {};
        const fmf = footerSec.messageFont || d.fonts?.footer || { family: "Arial", size: 12, color: "#cfd8dc" };
        const protect = Boolean(d.darkMode && d.darkMode.protect);
        const paint = {
            greet: textPaint(fg, "#e8eaf6"),
            body: textPaint(fb, "#eceff1"),
            sig: textPaint(fs, "#b39ddb"),
            foot: textPaint(fmf, "#cfd8dc")
        };
        const clipOn = (k) => protect || Boolean(paint[k].grad);
        /* El gradiente de un texto corto (saludo, firma, pie) abarca solo el ancho de sus letras. */
        const clipWrap = (k, html, tag) =>
            clipOn(k) ? `<${tag} class="cpm-c-${k}" style="display:inline-block;">${wrapEmoji(html)}</${tag}>` : html;

        const greetLine = String(d.greetingUserLine != null ? d.greetingUserLine : "").trim();
        const greetStyle = `margin:0 0 12px 0;font-family:${esc(fg.family)},sans-serif;font-size:${Number(fg.size) || 18}px;color:${esc(fg.color || "#e8eaf6")};`;
        const greetHtml = greetLine ? esc(greetLine).replace(/\n/g, "<br/>") : "Hola <strong>Angelado</strong>,";
        const greeting = `<p class="cpm-t-greet" style="${greetStyle}">${clipWrap("greet", greetHtml, "span")}</p>`;
        const sig =
            '<p class="cpm-t-sig" style="margin:16px 0 0 0;font-family:' +
            esc(fs.family) +
            ",sans-serif;font-size:" +
            (Number(fs.size) || 14) +
            'px;color:' +
            esc(fs.color || "#b39ddb") +
            ';font-style:italic;">' +
            clipWrap("sig", "— Tu Ángel Secreto", "span") +
            "</p>";
        const inner =
            greeting +
            `<div class="cpm-t-body${clipOn("body") ? " cpm-c-body" : ""}" style="font-family:${esc(fb.family)},sans-serif;font-size:${Number(fb.size) || 15}px;line-height:1.55;color:${esc(fb.color || "#eceff1")};">${clipOn("body") ? wrapEmoji(bodyHtml) : bodyHtml || ""}</div>` +
            sig;
        const footerRaw = String(footerSec.message || "").trim();
        const footerMsg = footerRaw
            ? /<[a-z][\s\S]*>/i.test(footerRaw)
                ? footerRaw
                : "<p style=\"margin:0;\">" + esc(footerRaw).replace(/\n/g, "<br/>") + "</p>"
            : FOOTER_MESSAGE_DEFAULT;
        const footerInner =
            '<div class="cpm-t-foot" style="font-family:' +
            esc(fmf.family || "Arial") +
            ",sans-serif;font-size:" +
            (Number(fmf.size) || 12) +
            'px;color:' +
            esc(fmf.color || "#cfd8dc") +
            ';text-align:center;line-height:1.45;">' +
            clipWrap("foot", footerMsg + FOOTER_CONTACT_LINE, "div") +
            "</div>";
        const linkColor = esc(d.fonts?.link?.color || "#80deea");
        const linkVisited = esc(d.fonts?.link?.visited || "#b39ddb");
        const darkCss = emailDarkModeCss(
            [
                ["page", pageBg],
                ["head", headBg],
                ["content", contentBg],
                ["foot", footBg]
            ],
            [
                ["greet", paint.greet],
                ["body", paint.body],
                ["sig", paint.sig],
                ["foot", paint.foot]
            ],
            cssColor(d.fonts?.link?.color, "#80deea"),
            protect
        );

        /* Estructura de tabla 100% height para asegurar que el fondo de página cubra todo el viewport en clientes de correo */
        const headerCellOpen =
            '<tr><td class="cpm-s-head"' +
            headBg.attr +
            ' style="padding:0;margin:0;' +
            headBg.style +
            'text-align:center;line-height:0;font-size:0;">';
        const headerBlock = headerUrl
            ? `<img src="${headerUrl}" alt="" height="${hh}" style="display:block;margin:0 auto;max-width:100%;height:${hh}px;width:auto;object-fit:contain;" />`
            : `<div style="display:block;height:${hh}px;width:100%;font-size:1px;line-height:normal;">&nbsp;</div>`;
        return (
            '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">' +
            '<style>html,body{margin:0;padding:0;height:100%;} a{color:' + linkColor + ';} a:visited{color:' + linkVisited + ';}</style>' +
            darkCss +
            '</head><body class="body" style="margin:0;padding:0;">' +
            '<table class="cpm-s-page" role="presentation" width="100%" height="100%" cellspacing="0" cellpadding="0" border="0"' +
            pageBg.attr +
            ' style="' +
            pageBg.style +
            'min-height:100vh;">' +
            '<tr><td align="center" valign="middle" style="padding:20px;">' +
            '<table role="presentation" width="100%" style="max-width:640px;margin:0;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,0.08);" cellspacing="0" cellpadding="0" border="0">' +
            headerCellOpen +
            headerBlock +
            '</td></tr><tr><td class="cpm-s-content"' +
            contentBg.attr +
            ' style="padding:20px;' +
            contentBg.style +
            '">' +
            inner +
            '</td></tr><tr><td class="cpm-s-foot"' +
            footBg.attr +
            ' style="padding:12px 20px;' +
            footBg.style +
            '">' +
            footerInner +
            "</td></tr></table>" +
            "</td></tr></table></body></html>"
        );
    }

    /* ——— Simulación de modo oscuro para la vista previa del organizador ———
       Aproxima cómo recolorea Gmail: invierte la luminosidad de los colores sólidos (fondos y texto)
       y deja intactos gradientes, imágenes y texto recortado con gradiente. «full» imita Gmail en
       iPhone (lo invierte todo); «partial» imita Gmail en Android y Outlook (solo oscurece fondos
       claros y aclara textos oscuros). */

    function parseRgba(s) {
        const m = String(s || "").match(/rgba?\(([^)]+)\)/);
        if (!m) return null;
        const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }

    function flipLightness(c) {
        const r = c.r / 255;
        const g = c.g / 255;
        const b = c.b / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const l = (max + min) / 2;
        const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
        let h = 0;
        if (max !== min) {
            if (max === r) h = ((g - b) / (max - min)) % 6;
            else if (max === g) h = (b - r) / (max - min) + 2;
            else h = (r - g) / (max - min) + 4;
            h *= 60;
            if (h < 0) h += 360;
        }
        /* Gmail no llega al negro ni al blanco puros. */
        const l2 = 0.1 + (1 - l) * 0.8;
        return `hsla(${h.toFixed(1)}, ${(s * 100).toFixed(1)}%, ${(l2 * 100).toFixed(1)}%, ${c.a})`;
    }

    function applyDarkModeSimulation(doc, mode) {
        const win = doc && doc.defaultView;
        if (!win || (mode !== "full" && mode !== "partial")) return;
        const flip = (css, kind) => {
            const c = parseRgba(css);
            if (!c || c.a === 0) return null;
            const l = (Math.max(c.r, c.g, c.b) + Math.min(c.r, c.g, c.b)) / 510;
            if (mode === "partial" && (kind === "bg" ? l <= 0.5 : l >= 0.5)) return null;
            return flipLightness(c);
        };
        /* Primero se mide todo y luego se pinta: si no, los hijos heredarían el color ya invertido. */
        const plan = [];
        doc.querySelectorAll("body, body *").forEach((el) => {
            const cs = win.getComputedStyle(el);
            const bg = cs.backgroundImage === "none" ? flip(cs.backgroundColor, "bg") : null;
            const fill = parseRgba(cs.webkitTextFillColor);
            const fg = fill && fill.a === 0 ? null : flip(cs.color, "fg");
            plan.push([el, bg, fg]);
        });
        plan.forEach(([el, bg, fg]) => {
            if (bg) el.style.setProperty("background-color", bg, "important");
            if (fg) el.style.setProperty("color", fg, "important");
        });
        doc.documentElement.style.background = "#121212";
    }

    /** Partes del diseño que pueden quedar ilegibles en Gmail con modo oscuro si no hay protección. */
    function darkModeRiskParts(design) {
        const d = normalizeDesign(design || {});
        if (d.darkMode && d.darkMode.protect) return [];
        const parts = [];
        if (d.sections?.content?.gradient) parts.push("el fondo del contenido");
        if (d.sections?.footer?.gradient) parts.push("el fondo del footer");
        if (d.fonts?.greeting?.gradient) parts.push("el texto del saludo");
        if (d.fonts?.body?.gradient) parts.push("el texto del cuerpo");
        if (d.fonts?.signature?.gradient) parts.push("el texto de la firma");
        if (d.sections?.footer?.messageFont?.gradient) parts.push("el texto del footer");
        return parts;
    }

    /** PIN Maestro: solo en esta pestaña (sessionStorage). Se borra la copia permanente que guardaban versiones anteriores. */
    try {
        localStorage.removeItem(MASTER_PIN_KEY);
    } catch (e) {}

    function getMasterPin() {
        try {
            const cur = sessionStorage.getItem(MASTER_PIN_KEY);
            if (cur != null && String(cur).trim() !== "") return String(cur).trim();
        } catch (e) {}
        return "";
    }

    function setMasterPin(v) {
        const t = String(v || "").trim();
        try {
            if (t) sessionStorage.setItem(MASTER_PIN_KEY, t);
            else sessionStorage.removeItem(MASTER_PIN_KEY);
        } catch (e) {}
    }

    function resolveCacheKey(hash, mode) {
        return `cpm_angels_resolve2_${mode}_${hash}`;
    }

    function readResolveCache(hash, mode) {
        try {
            const raw = sessionStorage.getItem(resolveCacheKey(hash, mode));
            if (!raw) return null;
            return JSON.parse(raw);
        } catch (e) {
            return null;
        }
    }

    function writeResolveCache(hash, mode, data) {
        sessionStorage.setItem(resolveCacheKey(hash, mode), JSON.stringify(data));
    }

    function downloadHtml(filename, htmlContent) {
        const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    function downloadBlob(filename, blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    /* ——— Mensaje como imagen PNG (para compartir por WhatsApp) ———
       Todo ocurre en el navegador: el correo se dibuja dentro de un SVG (foreignObject) y de ahí a un
       canvas. Las imágenes se incrustan antes como data URL; para eso el servidor debe permitir leerlas
       (CORS). drive.google.com/thumbnail no lo permite, pero su destino lh3.googleusercontent.com sí,
       igual que i.ibb.co. Una imagen que no se pueda leer queda transparente (se ve el color del fondo). */

    const PNG_EMAIL_WIDTH = 680; // 640 px del correo + 20 px de margen a cada lado
    const PNG_SCALE = 2;
    const TRANSPARENT_GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

    /** URL legible desde el navegador para una imagen de Drive (lh3 permite CORS). */
    function corsImageUrl(src) {
        const id = driveFileIdFromUrl(src);
        if (id) return `https://lh3.googleusercontent.com/d/${id}=w1400`;
        return src;
    }

    async function imageToDataUrl(src) {
        const s = String(src || "").trim();
        if (!s) return "";
        if (/^data:image\//i.test(s)) return s;
        try {
            const res = await fetch(corsImageUrl(s), { mode: "cors", credentials: "omit", cache: "force-cache" });
            if (!res.ok) return "";
            const blob = await res.blob();
            if (!/^image\//i.test(blob.type)) return "";
            return await new Promise((resolve) => {
                const fr = new FileReader();
                fr.onload = () => resolve(String(fr.result || ""));
                fr.onerror = () => resolve("");
                fr.readAsDataURL(blob);
            });
        } catch (e) {
            return "";
        }
    }

    /**
     * Correo (HTML completo) → PNG. Quita la línea de «agrega este correo a tus contactos» (no tiene
     * sentido en una imagen). Devuelve { blob, missing } (missing = imágenes que no se pudieron incluir).
     */
    async function emailHtmlToPng(html) {
        const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
        doc.querySelectorAll("script, title, iframe, object, embed").forEach((n) => n.remove());
        doc.querySelectorAll("p").forEach((p) => {
            if (/agrega este correo a tus contactos/i.test(p.textContent || "")) p.remove();
        });
        let missing = 0;
        await Promise.all(
            [...doc.querySelectorAll("img")].map(async (img) => {
                const data = await imageToDataUrl(img.getAttribute("src"));
                if (data) {
                    img.setAttribute("src", data);
                } else {
                    missing++;
                    img.setAttribute("src", TRANSPARENT_GIF);
                }
                img.removeAttribute("srcset");
            })
        );

        /* Se mide en un iframe sin scripts del mismo ancho que la imagen; con 10 px de alto, el
           min-height:100vh del correo no estira la medida. */
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-same-origin");
        frame.setAttribute("aria-hidden", "true");
        frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${PNG_EMAIL_WIDTH}px;height:10px;border:0;visibility:hidden;`;
        document.body.appendChild(frame);
        try {
            await new Promise((resolve) => {
                frame.onload = resolve;
                frame.srcdoc = "<!DOCTYPE html>" + doc.documentElement.outerHTML;
            });
            const fdoc = frame.contentDocument;
            if (fdoc.fonts && fdoc.fonts.ready) await fdoc.fonts.ready;
            const height = Math.max(200, Math.ceil(fdoc.documentElement.scrollHeight));
            const xhtml = new XMLSerializer().serializeToString(fdoc.documentElement);
            const svg =
                `<svg xmlns="http://www.w3.org/2000/svg" width="${PNG_EMAIL_WIDTH}" height="${height}">` +
                `<foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
            const img = new Image();
            img.decoding = "sync";
            await new Promise((resolve, reject) => {
                img.onload = resolve;
                img.onerror = () => reject(new Error("No se pudo dibujar el mensaje como imagen."));
                img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
            });
            const canvas = document.createElement("canvas");
            canvas.width = PNG_EMAIL_WIDTH * PNG_SCALE;
            canvas.height = height * PNG_SCALE;
            const ctx = canvas.getContext("2d");
            ctx.scale(PNG_SCALE, PNG_SCALE);
            ctx.drawImage(img, 0, 0, PNG_EMAIL_WIDTH, height);
            const blob = await new Promise((resolve, reject) => {
                try {
                    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo crear el PNG."))), "image/png");
                } catch (err) {
                    reject(new Error("Este navegador no permite crear la imagen. Prueba con Chrome o Edge."));
                }
            });
            return { blob, missing };
        } finally {
            frame.remove();
        }
    }

    /**
     * Comparte el PNG: menú de compartir del sistema (celular; Chrome/Edge en computadora) o, si no
     * existe, lo descarga y lo copia al portapapeles para pegarlo en WhatsApp Web.
     * Devuelve "shared" | "cancelled" | "copied" | "downloaded".
     */
    async function sharePng(blob, filename) {
        const file = new File([blob], filename, { type: "image/png" });
        if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({ files: [file] });
                return "shared";
            } catch (e) {
                if (e && e.name === "AbortError") return "cancelled";
            }
        }
        let copied = false;
        try {
            if (navigator.clipboard && window.ClipboardItem) {
                await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
                copied = true;
            }
        } catch (e) {
            copied = false;
        }
        downloadBlob(filename, blob);
        return copied ? "copied" : "downloaded";
    }

    /* ——— Overlay de proceso + modal de aviso: un solo camino para «esperando servidor»
       y «resultado», de modo que el usuario nunca pueda disparar dos veces la misma acción. ——— */

    function setBusyOverlay(on, title, text) {
        const el = document.getElementById("angels-busy");
        if (!el) return;
        if (on) {
            const t = document.getElementById("angels-busy-title");
            const x = document.getElementById("angels-busy-text");
            if (t) t.textContent = title || "Procesando…";
            if (x) x.textContent = text || "Espera un momento, no cierres ni recargues esta ventana.";
            el.hidden = false;
        } else {
            el.hidden = true;
        }
    }

    /** Aviso modal con un único botón «Aceptar»; resuelve cuando el usuario lo pulsa. */
    function showNoticeModal(opts) {
        const o = opts || {};
        const el = document.getElementById("angels-notice");
        if (!el) {
            window.alert(o.text || "");
            return Promise.resolve();
        }
        const icon = document.getElementById("angels-notice-icon");
        const title = document.getElementById("angels-notice-title");
        const text = document.getElementById("angels-notice-text");
        const detail = document.getElementById("angels-notice-detail");
        const btn = document.getElementById("angels-notice-accept");
        const isError = o.variant === "error";
        el.classList.toggle("angels-notice--error", isError);
        if (icon) icon.innerHTML = angIcon(o.icon || (isError ? "aviso" : "ok"));
        if (title) title.textContent = o.title || (isError ? "No se pudo completar" : "Listo");
        if (text) text.textContent = o.text || "";
        if (detail) {
            detail.textContent = o.detail ? `Detalle técnico: ${o.detail}` : "";
            detail.hidden = !o.detail;
        }
        if (btn) btn.textContent = o.acceptLabel || "Aceptar";
        el.hidden = false;
        return new Promise((resolve) => {
            const close = () => {
                btn?.removeEventListener("click", close);
                el.hidden = true;
                resolve();
            };
            btn?.addEventListener("click", close);
            btn?.focus();
        });
    }

    /* Tras un window.location.reload() la app vuelve siempre a la primera pestaña; este par
       de helpers recuerda a cuál debe saltar para que el usuario aterrice donde le importa. */
    function pendingTabKey(scope, hash) {
        return `angels_pending_tab_${scope}_${String(hash || "")}`;
    }

    function setPendingTab(scope, hash, tab) {
        try {
            sessionStorage.setItem(pendingTabKey(scope, hash), tab);
        } catch (e) {}
    }

    function takePendingTab(scope, hash) {
        try {
            const k = pendingTabKey(scope, hash);
            const v = sessionStorage.getItem(k) || "";
            if (v) sessionStorage.removeItem(k);
            return v;
        } catch (e) {
            return "";
        }
    }

    function adminUnlockKey(hash) {
        return `angels_admin_unlock_${hash}`;
    }

    function isAdminUnlocked(hash) {
        return sessionStorage.getItem(adminUnlockKey(hash)) === "1";
    }

    function setAdminUnlocked(hash) {
        sessionStorage.setItem(adminUnlockKey(hash), "1");
    }

    function fillFontSelects() {
        const opts = SAFE_FONTS.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join("");
        ["adm-font-g", "adm-font-b", "adm-font-s", "adm-footer-msg-font"].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = opts;
        });
    }

    function updateAdminGradientRows() {
        [
            ["adm-bg-grad", "row-grad-bg"],
            ["adm-h-grad", "row-grad-h"],
            ["adm-c-grad", "row-grad-c"],
            ["adm-f-grad", "row-grad-f"],
            ["adm-tg-g", "row-tgrad-g"],
            ["adm-tg-b", "row-tgrad-b"],
            ["adm-tg-s", "row-tgrad-s"],
            ["adm-tg-f", "row-tgrad-f"]
        ].forEach(([chkId, rowId]) => {
            const row = document.getElementById(rowId);
            const chk = document.getElementById(chkId);
            if (row) row.hidden = !chk?.checked;
        });
    }

    /** Gradiente de texto de una tipografía (sufijo g, b, s o f en los ids del formulario). */
    function textGradFromForm(key) {
        return {
            gradient: Boolean(document.getElementById(`adm-tg-${key}`)?.checked),
            color2: document.getElementById(`adm-color-${key}2`)?.value || "#ffffff",
            orient: document.getElementById(`adm-tg-${key}-orient`)?.value || "linear-right"
        };
    }

    function designFromAdminForm() {
        const d = normalizeDesign(defaultDesign());
        d.subject = String(document.getElementById("adm-subject")?.value || d.subject);
        d.bg.solid = document.getElementById("adm-bg1")?.value || d.bg.solid;
        d.bg.gradient = Boolean(document.getElementById("adm-bg-grad")?.checked);
        d.bg.color2 = document.getElementById("adm-bg2")?.value || d.bg.color2;
        d.bg.orient = document.getElementById("adm-bg-orient")?.value || d.bg.orient;
        d.header.barColor = document.getElementById("adm-h-bg")?.value || d.header.barColor;
        if (!d.header.bg) d.header.bg = { solid: d.header.barColor, gradient: false, color2: d.header.barColor, orient: "linear-diag" };
        d.header.bg.solid = document.getElementById("adm-h-bg")?.value || d.header.bg.solid;
        d.header.bg.gradient = Boolean(document.getElementById("adm-h-grad")?.checked);
        d.header.bg.color2 = document.getElementById("adm-h-bg2")?.value || d.header.bg.color2;
        d.header.bg.orient = document.getElementById("adm-h-orient")?.value || d.header.bg.orient;
        d.header.heightPx = Math.max(
            50,
            Math.min(400, Number(document.getElementById("adm-h-height")?.value) || 120)
        );
        d.header.imageUrl = String(document.getElementById("adm-h-image-url")?.value || "").trim();
        if (!d.sections.content) d.sections.content = defaultDesign().sections.content;
        d.sections.content.solid = document.getElementById("adm-c-bg")?.value || d.sections.content.solid;
        d.sections.content.gradient = Boolean(document.getElementById("adm-c-grad")?.checked);
        d.sections.content.color2 = document.getElementById("adm-c-bg2")?.value || d.sections.content.color2;
        d.sections.content.orient = document.getElementById("adm-c-orient")?.value || d.sections.content.orient;
        d.sections.contentBg = d.sections.content.solid;
        if (!d.sections.footer) d.sections.footer = defaultDesign().sections.footer;
        d.sections.footer.solid = document.getElementById("adm-f-bg")?.value || d.sections.footer.solid;
        d.sections.footer.gradient = Boolean(document.getElementById("adm-f-grad")?.checked);
        d.sections.footer.color2 = document.getElementById("adm-f-bg2")?.value || d.sections.footer.color2;
        d.sections.footer.orient = document.getElementById("adm-f-orient")?.value || d.sections.footer.orient;
        d.sections.footerBg = d.sections.footer.solid;
        d.sections.footer.message = String(document.getElementById("adm-footer-msg")?.value || d.sections.footer.message);
        d.sections.footer.messageFont = {
            family: document.getElementById("adm-footer-msg-font")?.value || "Arial",
            size: Math.max(
                8,
                Math.min(40, Number(document.getElementById("adm-footer-msg-size")?.value) || 12)
            ),
            color: document.getElementById("adm-color-f")?.value || "#cfd8dc",
            ...textGradFromForm("f")
        };
        d.fonts.greeting = {
            family: document.getElementById("adm-font-g")?.value || "Georgia",
            size: Math.max(8, Math.min(40, Number(document.getElementById("adm-size-g")?.value) || 18)),
            color: document.getElementById("adm-color-g")?.value || "#e8eaf6",
            ...textGradFromForm("g")
        };
        d.fonts.body = {
            family: document.getElementById("adm-font-b")?.value || "Arial",
            size: Math.max(8, Math.min(40, Number(document.getElementById("adm-size-b")?.value) || 15)),
            color: document.getElementById("adm-color-b")?.value || "#eceff1",
            ...textGradFromForm("b")
        };
        d.fonts.signature = {
            family: document.getElementById("adm-font-s")?.value || "Georgia",
            size: Math.max(8, Math.min(40, Number(document.getElementById("adm-size-s")?.value) || 14)),
            color: document.getElementById("adm-color-s")?.value || "#b39ddb",
            ...textGradFromForm("s")
        };
        d.fonts.link = {
            color: document.getElementById("adm-color-link")?.value || "#80deea",
            visited: document.getElementById("adm-color-link-v")?.value || "#b39ddb"
        };
        d.fonts.footer = d.sections.footer.messageFont;
        d.darkMode = { protect: Boolean(document.getElementById("adm-dark-protect")?.checked) };
        return d;
    }

    function applyDesignToForm(design) {
        const d = normalizeDesign(design || {});
        const mapOrient = (v) => (v === "linear" || !v ? "linear-diag" : v);
        const set = (id, val, prop) => {
            const el = document.getElementById(id);
            if (!el) return;
            if (prop === "checked") el.checked = Boolean(val);
            else el.value = val != null ? val : "";
        };
        set("adm-subject", d.subject);
        set("adm-bg1", d.bg.solid);
        set("adm-bg-grad", d.bg.gradient, "checked");
        set("adm-bg2", d.bg.color2);
        set("adm-bg-orient", mapOrient(d.bg.orient));
        const hb = d.header.bg || {};
        set("adm-h-bg", hb.solid || d.header.barColor);
        set("adm-h-grad", hb.gradient, "checked");
        set("adm-h-bg2", hb.color2);
        set("adm-h-orient", mapOrient(hb.orient));
        set("adm-h-height", d.header.heightPx);
        const lbl = document.getElementById("adm-h-height-lbl");
        if (lbl) lbl.textContent = String(d.header.heightPx);
        const hi = document.getElementById("adm-h-image-url");
        if (hi) hi.value = String(d.header.imageUrl || "").trim();
        syncAdmHeaderPreviewImg();
        const c = d.sections.content || {};
        set("adm-c-bg", c.solid || d.sections.contentBg);
        set("adm-c-grad", c.gradient, "checked");
        set("adm-c-bg2", c.color2);
        set("adm-c-orient", mapOrient(c.orient));
        const f = d.sections.footer || {};
        set("adm-f-bg", f.solid || d.sections.footerBg);
        set("adm-f-grad", f.gradient, "checked");
        set("adm-f-bg2", f.color2);
        set("adm-f-orient", mapOrient(f.orient));
        const ta = document.getElementById("adm-footer-msg");
        if (ta) ta.value = String(f.message || "");
        const mf = f.messageFont || d.fonts.footer || { family: "Arial", size: 12, color: "#cfd8dc" };
        set("adm-footer-msg-font", mf.family);
        set("adm-footer-msg-size", mf.size);
        set("adm-color-f", mf.color || "#cfd8dc");
        set("adm-font-g", d.fonts.greeting.family);
        set("adm-size-g", d.fonts.greeting.size);
        set("adm-color-g", d.fonts.greeting.color || "#e8eaf6");
        set("adm-font-b", d.fonts.body.family);
        set("adm-size-b", d.fonts.body.size);
        set("adm-color-b", d.fonts.body.color || "#eceff1");
        set("adm-font-s", d.fonts.signature.family);
        set("adm-size-s", d.fonts.signature.size);
        set("adm-color-s", d.fonts.signature.color || "#b39ddb");
        const lnk = d.fonts.link || { color: "#80deea", visited: "#b39ddb" };
        set("adm-color-link", lnk.color || "#80deea");
        set("adm-color-link-v", lnk.visited || "#b39ddb");
        [
            ["g", d.fonts.greeting],
            ["b", d.fonts.body],
            ["s", d.fonts.signature],
            ["f", mf]
        ].forEach(([key, font]) => {
            set(`adm-tg-${key}`, font && font.gradient, "checked");
            set(`adm-color-${key}2`, cssColor(font && font.color2, "#ffffff"));
            set(`adm-tg-${key}-orient`, (font && font.orient) || "linear-right");
        });
        set("adm-dark-protect", d.darkMode && d.darkMode.protect, "checked");
        updateAdminGradientRows();
    }

    /** simMode: "" (vista normal), "full" o "partial" — ver applyDarkModeSimulation. */
    function wirePreviewIframe(iframe, design, bodyHtml, simMode) {
        if (!iframe) return;
        const doc = buildEmailDocument(design, bodyHtml);
        iframe.onload = simMode
            ? () => {
                  try {
                      applyDarkModeSimulation(iframe.contentDocument, simMode);
                  } catch (e) {}
              }
            : null;
        iframe.srcdoc = doc;
    }

    /* Cuadro de carga de las secciones (#a, #u): ocupa el área de contenido, sin tapar los menús.
       Permanece al menos medio segundo para que una carga breve no parpadee; la salida suave vive en el CSS. */
    const SECTION_LOADER_MIN_MS = 500;
    let sectionLoaderDepth = 0;
    let sectionLoaderSince = 0;
    let sectionLoaderTimer = 0;

    function setSectionLoader(on) {
        sectionLoaderDepth = Math.max(0, sectionLoaderDepth + (on ? 1 : -1));
        const el = document.getElementById("ang-carga");
        if (!el) return;
        clearTimeout(sectionLoaderTimer);
        if (sectionLoaderDepth > 0) {
            if (!el.classList.contains("is-on")) sectionLoaderSince = Date.now();
            el.classList.add("is-on");
            return;
        }
        const wait = Math.max(0, SECTION_LOADER_MIN_MS - (Date.now() - sectionLoaderSince));
        sectionLoaderTimer = setTimeout(() => el.classList.remove("is-on"), wait);
    }

    /* Cambio de pestaña suave (#a, #u): marca la sección que sale para que se desvanezca en su sitio.
       Corre en captura, antes de los manejadores de cada pestaña, y no altera cuándo se cargan los datos. */
    const TAB_LEAVE_MS = 280;
    const TAB_ENTER_MS = 320;

    function wireSoftTabs() {
        const root = document.getElementById("angels-root");
        if (!root) return;
        const timers = new WeakMap();
        root.addEventListener(
            "click",
            (e) => {
                const tab = e.target.closest(".angels-tab");
                if (!tab || tab.classList.contains("is-active")) return;
                if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
                const box = tab.closest("#angels-user-wrap, #angels-admin-app")?.querySelector(".angels-tab-panels");
                if (!box || box.classList.contains("ang-cambia")) return;
                const old = box.querySelector(":scope > .angels-tab-panel.is-active");
                if (!old) return;
                const fab = document.getElementById("usr-preview-fab");
                const fabLeaves =
                    fab && fab.classList.contains("is-visible") && fab.getAttribute("aria-expanded") !== "true";
                clearTimeout(timers.get(box));
                box.classList.remove("ang-entra");
                box.classList.add("ang-cambia");
                old.classList.add("ang-sale");
                if (fabLeaves) fab.classList.add("ang-sale");
                timers.set(
                    box,
                    setTimeout(() => {
                        old.classList.remove("ang-sale");
                        if (fabLeaves) fab.classList.remove("ang-sale");
                        box.classList.remove("ang-cambia");
                        box.classList.add("ang-entra");
                        timers.set(box, setTimeout(() => box.classList.remove("ang-entra"), TAB_ENTER_MS));
                    }, TAB_LEAVE_MS)
                );
            },
            true
        );
    }

    /** Spinner solo sobre el panel (no body.cpm-app-loading: evita opacity 0.02 en #main-content y bloqueo de pestañas). */
    async function withLocalPanelLoading(panelEl, fn) {
        if (typeof fn !== "function") return;
        if (!panelEl) {
            await fn();
            return;
        }
        panelEl.classList.add("angels-panel--data-loading");
        setSectionLoader(true);
        try {
            await fn();
        } finally {
            panelEl.classList.remove("angels-panel--data-loading");
            setSectionLoader(false);
        }
    }

    function initAngelsApp(ctx) {
        const api = window.CPMAngelsApi;
        if (!api) {
            console.error("CPMAngelsApi no disponible");
            return Promise.resolve();
        }
        const showMessage = ctx.showMessage || (() => {});
        const page = ctx.page;
        const angels = ctx.angels;
        const label = document.getElementById("angels-route-label");
        const superEl = document.getElementById("angels-super");
        const adminWrap = document.getElementById("angels-admin-wrap");
        const userWrap = document.getElementById("angels-user-wrap");
        const publicBar = document.getElementById("angels-public-bar");
        const heroBlock = document.getElementById("angels-hero-block");
        const publicMode = document.getElementById("angels-public-bar-mode");
        const angelsRoot = document.getElementById("angels-root");

        superEl.hidden = true;
        adminWrap.hidden = true;
        userWrap.hidden = true;
        if (publicBar) publicBar.hidden = true;
        if (heroBlock) heroBlock.hidden = false;
        if (angelsRoot) angelsRoot.classList.toggle("angels-root--dash", page === "angels-dashboard");

        if (page === "angels-dashboard") {
            if (label) label.textContent = "Proyectos Ángeles Secretos — panel Maestro";
            superEl.hidden = false;
            return initSuperDashboard(api, showMessage);
        }

        if (page === "angels" && angels?.mode === "u" && angels?.hash) {
            if (label) label.textContent = "Participante — solo requieres el enlace";
            if (publicBar) publicBar.hidden = false;
            wireSoftTabs();
            if (publicMode) publicMode.textContent = "Participante";
            if (heroBlock) heroBlock.hidden = true;
            userWrap.hidden = false;
            return initUserFlow(api, showMessage, angels.hash, "u");
        }

        if (page === "angels" && angels?.mode === "a" && angels?.hash) {
            if (label) label.textContent = "Organizador — enlace + contraseña del proyecto";
            if (publicBar) publicBar.hidden = false;
            wireSoftTabs();
            if (publicMode) publicMode.textContent = "Organizador";
            if (heroBlock) heroBlock.hidden = true;
            adminWrap.hidden = false;
            return initAdminFlow(api, showMessage, angels.hash);
        }

        if (label) label.textContent = "Ruta no reconocida";
        return Promise.resolve();
    }

    function buildIndexSnippet() {
        const cur = typeof window !== "undefined" ? String(window.CPM_ANGELS_MASTER_GAS_URL || "").trim() : "";
        const sample =
            cur || "https://script.google.com/macros/s/TU_DEPLOYMENT_ID/exec";
        return `<script>\n    window.CPM_ANGELS_MASTER_GAS_URL = "${sample}";\n</script>`;
    }

    async function copyTextToClipboard(text, showMessage, okMsg) {
        const t = String(text || "");
        try {
            await navigator.clipboard.writeText(t);
            showMessage(okMsg || "Copiado al portapapeles.", "success");
        } catch (e) {
            showMessage("No se pudo copiar automáticamente. Selecciona el texto manualmente.", "error");
        }
    }

    /** GET al /exec del Maestro: comprueba que el despliegue incluye las acciones del repo. */
    function warnIfStaleMasterDeploy(showMessage) {
        const base = typeof window !== "undefined" ? String(window.CPM_ANGELS_MASTER_GAS_URL || "").trim() : "";
        if (!base) return;
        const u = base + (base.indexOf("?") >= 0 ? "&" : "?") + "_cpm_ts=" + Date.now();
        fetch(u, { method: "GET", mode: "cors", cache: "no-store" })
            .then((r) => r.text())
            .then((t) => {
                let j;
                try {
                    j = JSON.parse(String(t || "").trim());
                } catch (e) {
                    return;
                }
                const actions = j.data && j.data.actionsSupported;
                if (!Array.isArray(actions)) {
                    showMessage(
                        "El Maestro de la URL en index.html no devuelve actionsSupported (despliegue antiguo o URL que no es el Maestro). Abre esa URL /exec en el navegador: si no ves la lista de acciones, haz clasp push y una nueva implementación Web.",
                        "error"
                    );
                    return;
                }
                const need = ["super_list_projects", "super_delete_project"];
                const miss = need.filter((a) => actions.indexOf(a) === -1);
                if (miss.length) {
                    showMessage(
                        "El Web App del Maestro no declara estas acciones: " +
                            miss.join(", ") +
                            ". Publica de nuevo el Maestro o corrige CPM_ANGELS_MASTER_GAS_URL.",
                        "error"
                    );
                }
            })
            .catch(() => {});
    }

    function initSuperDashboard(api, showMessage) {
        const superRoot = document.getElementById("angels-super");
        if (!superRoot) return Promise.resolve();
        if (superRoot.dataset.cpmSuperInit === "1") {
            const pinEl = document.getElementById("angels-master-pin");
            if (pinEl && getMasterPin()) pinEl.value = getMasterPin();
            document.querySelectorAll(".hub-nav-btn[data-hub-view]").forEach((b) => b.classList.remove("is-active"));
            document.querySelectorAll(".angels-hub-pane").forEach((pane) => {
                pane.hidden = pane.getAttribute("data-hub-pane") !== "projects";
            });
            return loadProjectsTable(api, showMessage);
        }

        fillFontSelects();
        let lastEmisorSetup = null;
        let lastCreated = null;
        let wizardStep = 1;
        let cachedEmisorScript = null;

        const guideIndexPre = document.getElementById("angels-guide-index-pre");
        const pinInput = document.getElementById("angels-master-pin");
        const stepLabel = document.getElementById("angels-wizard-step-label");
        const track = document.getElementById("angels-wizard-track");
        const btnNext = document.getElementById("angels-wizard-next");
        const btnBack = document.getElementById("angels-wizard-back");
        const btnFinish = document.getElementById("angels-wizard-finish");
        const emisorStatus = document.getElementById("angels-emisor-script-status");
        const wizardEmisorStatus = document.getElementById("angels-wizard-emisor-copy-status");

        const stepTitles = [
            "Código Maestro",
            "Emisor (código y Web App)",
            "Datos del evento",
            "Crear en hoja",
            "Emisor y enlaces"
        ];

        if (guideIndexPre) guideIndexPre.textContent = buildIndexSnippet();
        if (pinInput && getMasterPin()) pinInput.value = getMasterPin();

        async function copyEmisorFullScript(statusEl) {
            const status = statusEl || emisorStatus;
            if (status) status.textContent = "Cargando…";
            try {
                if (!cachedEmisorScript) {
                    const res = await fetch(EMISOR_SCRIPT_ASSET, { cache: "no-cache" });
                    if (!res.ok) throw new Error("No se pudo cargar el archivo del script.");
                    cachedEmisorScript = await res.text();
                }
                await copyTextToClipboard(
                    cachedEmisorScript,
                    showMessage,
                    "Código del Emisor copiado. Pégalo en Apps Script como Código.js."
                );
                if (status) status.textContent = "Listo.";
            } catch (e) {
                if (status) status.textContent = "";
                showMessage(e.message || "Error al cargar el script", "error");
            }
        }

        function showHubPane(view, opts) {
            const withDataLoader = Boolean(opts && opts.withDataLoader);
            document.querySelectorAll(".hub-nav-btn[data-hub-view]").forEach((btn) => {
                btn.classList.toggle("is-active", btn.getAttribute("data-hub-view") === view);
            });
            document.querySelectorAll(".angels-hub-pane").forEach((pane) => {
                const id = pane.getAttribute("data-hub-pane");
                pane.hidden = id !== view;
            });
            if (view === "guide" && guideIndexPre) guideIndexPre.textContent = buildIndexSnippet();
            if (view === "projects") {
                const hubProj = document.querySelector('[data-hub-pane="projects"]');
                if (withDataLoader) {
                    return withLocalPanelLoading(hubProj, () => loadProjectsTable(api, showMessage));
                }
                return loadProjectsTable(api, showMessage);
            }
            return Promise.resolve();
        }

        function renderTrack() {
            if (!track) return;
            track.innerHTML = stepTitles
                .map((title, i) => {
                    const n = i + 1;
                    let cls = "";
                    if (n === wizardStep) cls = "is-current";
                    else if (n < wizardStep) cls = "is-done";
                    return `<li class="${cls}">${n}. ${title}</li>`;
                })
                .join("");
        }

        function showWizardPanel(n) {
            document.querySelectorAll(".angels-wizard-panel[data-wizard-step]").forEach((el) => {
                const sn = Number(el.getAttribute("data-wizard-step"));
                el.hidden = sn !== n;
            });
            if (stepLabel) {
                stepLabel.textContent = `Paso ${n} de ${stepTitles.length}: ${stepTitles[n - 1]}`;
            }
            renderTrack();
            if (btnNext) {
                btnNext.hidden = n >= 4;
                btnNext.textContent = n < 3 ? "Siguiente" : n === 3 ? "Ir a crear proyecto" : "Siguiente";
            }
            if (btnBack) btnBack.hidden = n === 1 || n === 5;
            if (btnFinish) btnFinish.hidden = n !== 5;
        }

        function openWizardFromHub(step) {
            showHubPane("wizard");
            wizardStep = step || 1;
            if (guideIndexPre) guideIndexPre.textContent = buildIndexSnippet();
            showWizardPanel(wizardStep);
        }

        function resetWizardArtifacts() {
            lastCreated = null;
            lastEmisorSetup = null;
            const pre = document.getElementById("angels-create-result");
            if (pre) {
                pre.hidden = true;
                pre.textContent = "";
            }
            [
                "angels-run-emisor-setup",
                "angels-copy-create-json",
                "angels-copy-secret-only",
                "angels-copy-user-link",
                "angels-copy-admin-link"
            ].forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.setAttribute("hidden", "hidden");
            });
        }

        function closeWizardToMenu() {
            wizardStep = 1;
            resetWizardArtifacts();
            showWizardPanel(1);
            void showHubPane("projects", { withDataLoader: true });
        }

        document.querySelectorAll(".hub-nav-btn[data-hub-view]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const v = btn.getAttribute("data-hub-view");
                if (v === "wizard") openWizardFromHub(1);
                else void showHubPane(v, { withDataLoader: true });
            });
        });

        document.getElementById("angels-wizard-to-menu")?.addEventListener("click", () => closeWizardToMenu());

        document.getElementById("angels-master-pin-save")?.addEventListener("click", () => {
            setMasterPin(pinInput?.value || "");
            showMessage("Código Maestro guardado en esta pestaña (se usa en todos los proyectos).", "success");
        });

        btnNext?.addEventListener("click", () => {
            if (wizardStep === 1) {
                const pin = (getMasterPin() || pinInput?.value || "").trim();
                if (!pin) {
                    showMessage(
                        "Escribe el Código Maestro en la barra superior y pulsa «Guardar código maestro», o introdúcelo y continúa (se guardará al avanzar).",
                        "error"
                    );
                    return;
                }
                if (pinInput?.value && pin) setMasterPin(pin);
            }
            if (wizardStep === 2) {
                const url = (document.getElementById("angels-new-sender-url")?.value || "").trim();
                if (!url || url.indexOf("/exec") === -1) {
                    showMessage(
                        "Completa la URL del Emisor (debe ser la de la implementación Web y terminar en /exec). Sigue las instrucciones del paso 2 si aún no la tienes.",
                        "error"
                    );
                    return;
                }
            }
            if (wizardStep === 3) {
                const name = (document.getElementById("angels-new-name")?.value || "").trim();
                const fecha = (document.getElementById("angels-new-start")?.value || "").trim();
                const admin = document.getElementById("angels-new-admin-pass")?.value || "";
                if (!name || !fecha || !admin) {
                    showMessage("Completa nombre del proyecto, fecha de inicio y contraseña del organizador.", "error");
                    return;
                }
                wizardStep = 4;
                showWizardPanel(4);
                return;
            }
            if (wizardStep < 4) {
                wizardStep += 1;
                showWizardPanel(wizardStep);
            }
        });
        btnBack?.addEventListener("click", () => {
            if (wizardStep > 1) {
                wizardStep -= 1;
                showWizardPanel(wizardStep);
            }
        });
        btnFinish?.addEventListener("click", () => closeWizardToMenu());

        document.getElementById("angels-copy-emisor-script")?.addEventListener("click", () => copyEmisorFullScript(emisorStatus));

        document.getElementById("angels-wizard-copy-emisor-full")?.addEventListener("click", () =>
            copyEmisorFullScript(wizardEmisorStatus)
        );

        document.getElementById("angels-create-project")?.addEventListener("click", async () => {
            const masterPin = getMasterPin() || pinInput?.value || "";
            if (!masterPin) {
                showMessage("Indica el Código Maestro en la barra superior (y «Guardar código maestro») o escríbelo en el campo antes de crear.", "error");
                return;
            }
            const projectName = (document.getElementById("angels-new-name")?.value || "").trim();
            const fechaInicio = (document.getElementById("angels-new-start")?.value || "").trim();
            const senderExec = (document.getElementById("angels-new-sender-url")?.value || "").trim();
            const adminPlain = document.getElementById("angels-new-admin-pass")?.value || "";
            if (!projectName || !fechaInicio || !senderExec || !adminPlain) {
                showMessage("Faltan datos: vuelve al paso 2 (URL /exec) o al 3 (nombre, fecha, contraseña organizador).", "error");
                return;
            }
            if (senderExec.indexOf("/exec") === -1) {
                showMessage("La URL del Emisor debe ser la de la Web App y terminar en /exec.", "error");
                return;
            }
            const payload = {
                action: "super_create_project",
                masterPin,
                project_name: projectName,
                fecha_inicio: fechaInicio,
                sender_exec_url: senderExec,
                sender_account_email: document.getElementById("angels-new-sender-email")?.value || "",
                admin_password_plain: adminPlain
            };
            try {
                const res = await api.postMaster(payload);
                const data = res.data || res;
                lastCreated = { data, payload };
                const pre = document.getElementById("angels-create-result");
                if (pre) {
                    pre.hidden = false;
                    pre.textContent = JSON.stringify(data, null, 2);
                }
                lastEmisorSetup = {
                    senderUrl: payload.sender_exec_url,
                    body: data.emisor_setup || null
                };
                const btnSetup = document.getElementById("angels-run-emisor-setup");
                if (btnSetup) btnSetup.hidden = !lastEmisorSetup.body;
                document.getElementById("angels-copy-create-json")?.removeAttribute("hidden");
                document.getElementById("angels-copy-secret-only")?.removeAttribute("hidden");
                document.getElementById("angels-copy-user-link")?.removeAttribute("hidden");
                document.getElementById("angels-copy-admin-link")?.removeAttribute("hidden");
                showMessage("Proyecto creado. Completa el paso 5 (Emisor y enlaces).", "success");
                wizardStep = 5;
                showWizardPanel(5);
                {
                    const hubProj = document.querySelector('[data-hub-pane="projects"]');
                    void withLocalPanelLoading(hubProj, () => loadProjectsTable(api, showMessage));
                }
            } catch (e) {
                showMessage(e.message || "Error", "error");
            }
        });

        document.getElementById("angels-run-emisor-setup")?.addEventListener("click", async () => {
            if (!lastEmisorSetup || !lastEmisorSetup.body || !lastEmisorSetup.senderUrl) {
                showMessage("No hay datos de setup recientes.", "error");
                return;
            }
            try {
                await api.postSender(lastEmisorSetup.senderUrl, lastEmisorSetup.body.projectSecret, lastEmisorSetup.body);
                showMessage("Emisor configurado (hojas + hash admin).", "success");
            } catch (e) {
                showMessage(
                    e.message ||
                        "Falló setup. ¿PROJECT_SECRET ya está en el Emisor y coincide con el secret del proyecto?",
                    "error"
                );
            }
        });

        document.getElementById("angels-copy-create-json")?.addEventListener("click", () => {
            if (!lastCreated?.data) return;
            copyTextToClipboard(JSON.stringify(lastCreated.data, null, 2), showMessage, "JSON copiado.");
        });
        document.getElementById("angels-copy-secret-only")?.addEventListener("click", () => {
            if (!lastCreated?.data?.secret) return;
            copyTextToClipboard(String(lastCreated.data.secret), showMessage, "Secret copiado.");
        });
        document.getElementById("angels-copy-user-link")?.addEventListener("click", () => {
            if (!lastCreated?.data?.hash_user) return;
            const base =
                typeof window !== "undefined" ? String(window.location.origin + window.location.pathname) : "";
            copyTextToClipboard(`${base}#u/${lastCreated.data.hash_user}`, showMessage, "Enlace participantes copiado.");
        });
        document.getElementById("angels-copy-admin-link")?.addEventListener("click", () => {
            if (!lastCreated?.data?.hash_admin) return;
            const base =
                typeof window !== "undefined" ? String(window.location.origin + window.location.pathname) : "";
            copyTextToClipboard(`${base}#a/${lastCreated.data.hash_admin}`, showMessage, "Enlace organizador copiado.");
        });

        document.getElementById("angels-reload-projects")?.addEventListener("click", () => {
            const hubProj = document.querySelector('[data-hub-pane="projects"]');
            void withLocalPanelLoading(hubProj, () => loadProjectsTable(api, showMessage));
        });

        const editModal = document.getElementById("angels-edit-modal");
        const editRunSetup = document.getElementById("angels-edit-run-setup");
        const editRunSetupHint = document.getElementById("angels-edit-run-setup-hint");

        function closeEditModal() {
            if (editModal) editModal.hidden = true;
            if (editRunSetup) editRunSetup.hidden = true;
            if (editRunSetupHint) editRunSetupHint.hidden = true;
        }

        async function openProjectEditModal(projectId) {
            const masterPin = getMasterPin() || document.getElementById("angels-master-pin")?.value || "";
            if (!masterPin) {
                showMessage("Requieres el Código Maestro guardado en la barra superior (o escríbelo en el campo y guarda).", "error");
                return;
            }
            try {
                const res = await api.postMaster({
                    action: "super_get_project",
                    masterPin,
                    project_id: projectId
                });
                const d = res.data || res;
                const pidEl = document.getElementById("angels-edit-project-id");
                const pidStr = String(d.project_id || projectId);
                if (pidEl) pidEl.value = pidStr;
                const dispId = document.getElementById("angels-edit-display-id");
                if (dispId) dispId.textContent = pidStr;
                const huEl = document.getElementById("angels-edit-hash-u");
                const haEl = document.getElementById("angels-edit-hash-a");
                if (huEl) huEl.textContent = String(d.hash_user || "—");
                if (haEl) haEl.textContent = String(d.hash_admin || "—");
                const setv = (id, v) => {
                    const el = document.getElementById(id);
                    if (el) el.value = v || "";
                };
                setv("angels-edit-name", d.project_name);
                setv("angels-edit-start", normalizeDateInputValue(d.fecha_inicio));
                setv("angels-edit-sender-url", d.sender_exec_url);
                setv("angels-edit-sender-email", d.sender_account_email);
                setv("angels-edit-admin-pass", "");
                try {
                    const ref = localStorage.getItem(sheetRefStorageKey(pidStr)) || "";
                    setv("angels-edit-sheet-ref", ref);
                } catch (e) {
                    setv("angels-edit-sheet-ref", "");
                }
                if (editRunSetup) editRunSetup.hidden = true;
                if (editRunSetupHint) editRunSetupHint.hidden = true;
                if (editModal) editModal.hidden = false;
            } catch (e) {
                showMessage(e.message || "No se pudo cargar el proyecto", "error");
            }
        }

        function bindEditModalControl(id, event, fn) {
            const el = document.getElementById(id);
            if (!el || el.dataset.cpmBound === "1") return;
            el.dataset.cpmBound = "1";
            el.addEventListener(event, fn);
        }

        bindEditModalControl("angels-edit-cancel", "click", closeEditModal);
        bindEditModalControl("angels-edit-modal-backdrop", "click", closeEditModal);

        bindEditModalControl("angels-edit-copy-id", "click", () => {
            const t = document.getElementById("angels-edit-display-id")?.textContent || "";
            if (t) copyTextToClipboard(t.trim(), showMessage, "ID copiado.");
        });
        bindEditModalControl("angels-edit-copy-hu", "click", () => {
            const t = document.getElementById("angels-edit-hash-u")?.textContent || "";
            if (t && t !== "—") copyTextToClipboard(t.trim(), showMessage, "Hash participante copiado.");
        });
        bindEditModalControl("angels-edit-copy-ha", "click", () => {
            const t = document.getElementById("angels-edit-hash-a")?.textContent || "";
            if (t && t !== "—") copyTextToClipboard(t.trim(), showMessage, "Hash admin copiado.");
        });

        bindEditModalControl("angels-edit-save", "click", async () => {
            if (angelsEditSaveLocked) return;
            const masterPin = getMasterPin() || document.getElementById("angels-master-pin")?.value || "";
            const pid = document.getElementById("angels-edit-project-id")?.value || "";
            if (!masterPin || !pid) return;
            const name = (document.getElementById("angels-edit-name")?.value || "").trim();
            const fechaRaw = document.getElementById("angels-edit-start")?.value || "";
            const fecha = normalizeDateInputValue(fechaRaw);
            const senderExec = (document.getElementById("angels-edit-sender-url")?.value || "").trim();
            const senderEmail = (document.getElementById("angels-edit-sender-email")?.value || "").trim();
            const adminPlain = document.getElementById("angels-edit-admin-pass")?.value || "";
            if (!name) {
                showMessage("Indica el nombre del proyecto.", "error");
                return;
            }
            if (!fecha) {
                showMessage("Indica una fecha de inicio válida (calendario).", "error");
                return;
            }
            if (!senderExec || senderExec.indexOf("/exec") === -1) {
                showMessage("La URL del Emisor debe contener /exec.", "error");
                return;
            }
            const payload = {
                action: "super_update_project",
                masterPin,
                project_id: pid,
                project_name: name,
                fecha_inicio: fecha,
                sender_exec_url: senderExec,
                sender_account_email: senderEmail,
                admin_password_plain: adminPlain
            };
            angelsEditSaveLocked = true;
            try {
                const res = await api.postMaster(payload);
                const d = res.data || res;
                const em = d.emisor_setup;
                try {
                    const ref = (document.getElementById("angels-edit-sheet-ref")?.value || "").trim();
                    if (ref) localStorage.setItem(sheetRefStorageKey(pid), ref);
                    else localStorage.removeItem(sheetRefStorageKey(pid));
                } catch (e) {}
                if (em && payload.sender_exec_url) {
                    lastEmisorSetup = { senderUrl: String(payload.sender_exec_url).trim(), body: em };
                    if (editRunSetup) editRunSetup.hidden = false;
                    if (editRunSetupHint) editRunSetupHint.hidden = false;
                    showMessage(
                        "Proyecto actualizado. Si cambiaste fecha u organizador, pulsa «Ejecutar setup en Emisor».",
                        "success"
                    );
                } else {
                    closeEditModal();
                    showMessage("Proyecto actualizado.", "success");
                }
                {
                    const hubProj = document.querySelector('[data-hub-pane="projects"]');
                    await withLocalPanelLoading(hubProj, () => loadProjectsTable(api, showMessage));
                }
            } catch (e) {
                showMessage(e.message || "No se pudo guardar", "error");
            } finally {
                angelsEditSaveLocked = false;
            }
        });

        bindEditModalControl("angels-edit-run-setup", "click", async () => {
            if (angelsEditSetupLocked) return;
            if (!lastEmisorSetup?.body || !lastEmisorSetup.senderUrl) return;
            angelsEditSetupLocked = true;
            try {
                await api.postSender(lastEmisorSetup.senderUrl, lastEmisorSetup.body.projectSecret, lastEmisorSetup.body);
                showMessage("Emisor sincronizado (setup_project).", "success");
                closeEditModal();
            } catch (e) {
                showMessage(e.message || "Falló setup en el Emisor.", "error");
            } finally {
                angelsEditSetupLocked = false;
            }
        });

        document.getElementById("angels-projects-table")?.addEventListener("click", (ev) => {
            const t = ev.target;
            if (!(t instanceof HTMLElement)) return;
            const copyAngel = t.closest("[data-copy-angel-link]");
            if (copyAngel) {
                ev.preventDefault();
                const raw = copyAngel.getAttribute("data-copy-angel-link");
                if (raw) copyTextToClipboard(raw, showMessage, "Enlace copiado.");
                return;
            }
            const openUrlBtn = t.closest("[data-open-url]");
            if (openUrlBtn) {
                ev.preventDefault();
                const raw = openUrlBtn.getAttribute("data-open-url");
                if (raw) window.open(raw, "_blank", "noopener");
                return;
            }
            const editBtn = t.closest("[data-proj-edit]");
            const delBtn = t.closest("[data-proj-delete]");
            if (editBtn) {
                const id = editBtn.getAttribute("data-proj-edit");
                if (id) openProjectEditModal(id);
                return;
            }
            if (delBtn) {
                const id = delBtn.getAttribute("data-proj-delete");
                if (!id) return;
                if (
                    !window.confirm(
                        "¿Eliminar este proyecto del Maestro? La fila se borrará y la carpeta de Drive irá a la papelera."
                    )
                ) {
                    return;
                }
                const masterPin = getMasterPin() || document.getElementById("angels-master-pin")?.value || "";
                if (!masterPin) {
                    showMessage("Requieres el Código Maestro (barra superior).", "error");
                    return;
                }
                (async () => {
                    try {
                        await api.postMaster(
                            { action: "super_delete_project", masterPin, project_id: id },
                            { timeoutMs: 120000 }
                        );
                        showMessage("Proyecto eliminado.", "success");
                        const hubProj = document.querySelector('[data-hub-pane="projects"]');
                        await withLocalPanelLoading(hubProj, () => loadProjectsTable(api, showMessage));
                    } catch (e) {
                        showMessage(e.message || "No se pudo eliminar", "error");
                    }
                })();
            }
        });

        superRoot.dataset.cpmSuperInit = "1";
        warnIfStaleMasterDeploy(showMessage);
        return showHubPane("projects", { withDataLoader: false });
    }

    async function loadProjectsTable(api, showMessage) {
        const masterPin = getMasterPin() || document.getElementById("angels-master-pin")?.value || "";
        if (!masterPin) {
            showMessage("Guarda el Código Maestro en la barra superior para listar proyectos.", "info");
            return;
        }
        try {
            const res = await api.postMaster({ action: "super_list_projects", masterPin });
            const rows = res.data?.projects || res.projects || [];
            const html = rows
                .map((p) => {
                    const base =
                        typeof window !== "undefined" ? String(window.location.origin + window.location.pathname) : "";
                    const hu = encodeURIComponent(String(p.hash_user || ""));
                    const ha = encodeURIComponent(String(p.hash_admin || ""));
                    const u = `${base}#u/${hu}`;
                    const a = `${base}#a/${ha}`;
                    const uEsc = escAttr(u);
                    const aEsc = escAttr(a);
                    const pid = escAttr(p.project_id);
                    const linksCell = `<div class="angels-link-box" role="group" aria-label="Enlaces del proyecto">
  <div class="angels-link-pair">
    <button type="button" class="angels-link-main-btn" data-open-url="${uEsc}">Usuario</button>
    <button type="button" class="angels-link-copy-mini" data-copy-angel-link="${uEsc}" title="Copiar enlace participante" aria-label="Copiar enlace participante">📋</button>
  </div>
  <div class="angels-link-pair">
    <button type="button" class="angels-link-main-btn" data-open-url="${aEsc}">Admin</button>
    <button type="button" class="angels-link-copy-mini" data-copy-angel-link="${aEsc}" title="Copiar enlace organizador" aria-label="Copiar enlace organizador">📋</button>
  </div>
</div>`;
                    return `<tr><td>${esc(p.project_id)}</td><td>${esc(p.project_name)}</td><td class="angels-links-cell">${linksCell}</td><td class="angels-table-actions"><button type="button" class="angels-btn angels-btn--sm" data-proj-edit="${pid}">Editar</button> <button type="button" class="angels-btn angels-btn--sm angels-btn--danger" data-proj-delete="${pid}">Borrar</button></td></tr>`;
                })
                .join("");
            const tb = document.querySelector("#angels-projects-table tbody");
            if (tb) tb.innerHTML = html;
        } catch (e) {
            showMessage(e.message || "No se pudieron listar proyectos", "error");
        }
    }

    async function resolveProject(api, hash, role) {
        const cached = readResolveCache(hash, role);
        if (cached && cached.sender_exec_url && (cached.relay || cached.secret)) return cached;
        const res = await api.postMaster({
            action: "resolve_by_hash",
            hash,
            role
        });
        let data = res.data || res;
        if (data.relay) {
            /* Maestro con intermediario: el secret no llega al navegador; las llamadas al Emisor
               pasan por el Maestro con el hash del enlace (ver CPMAngelsApi.postSender). */
            data = Object.assign({}, data, { sender_exec_url: (api.relayPrefix || "relay:") + hash, secret: "" });
        } else if (!data.sender_exec_url || !data.secret) {
            throw new Error("Resolución incompleta: falta emisor o secret.");
        }
        writeResolveCache(hash, role, data);
        return data;
    }

    function initUserFlow(api, showMessage, hash, role) {
        let resolved = null;
        let design = defaultDesign();
        let angelesList = [];
        let designLoadedAt = 0;
        const DESIGN_CACHE_TTL_MS = 3 * 60 * 1000;
        /* Estado por Ángel en la semana en curso: el que ya tiene mensaje queda bloqueado
           en el selector (el Emisor rechaza un segundo mensaje de la misma semana). */
        let angelWeekStatus = {};
        let angelStatusLoadedAt = 0;
        const ANGEL_STATUS_TTL_MS = 45 * 1000;
        const bootTab = takePendingTab("user", hash);

        function formatReplySummaryTitle(it) {
            const base = it.title || "Respuesta";
            /* W0 (correo anterior a la fecha de inicio) no lleva prefijo de semana. */
            return weekNumFromKey(it.week) >= 1 ? `${weekDisplayLabel(it.week)} - ${base}` : base;
        }

        function syncUserSaveButtonState() {
            const sel = document.getElementById("usr-angel-select");
            const btn = document.getElementById("usr-save-msg");
            if (!btn || !sel) return;
            const opt = sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
            btn.disabled = !resolved || sel.value === "" || Boolean(opt && opt.disabled);
        }

        /** null si el Ángel aún puede redactar; si no, cómo mostrar su mensaje ya alojado. */
        function angelDoneInfo(nombreAngel) {
            const st = String(angelWeekStatus[String(nombreAngel || "")] || "").toUpperCase();
            if (!st || st === "MISSING") return null;
            if (st === "SENT" || st === "ENVIADO" || st === "SENT_SISTEMA") {
                return { key: "1", label: "mensaje enviado" };
            }
            if (st === "FAILED" || st === "BOUNCED_INVALID") {
                return { key: "error", label: "mensaje registrado (falló el envío)" };
            }
            return { key: "1", label: "mensaje en cola" };
        }

        function renderAngelDoneNote(rows, doneNames) {
            const note = document.getElementById("usr-angel-done-note");
            if (!note) return;
            if (!doneNames.length) {
                note.hidden = true;
                note.textContent = "";
                return;
            }
            note.hidden = false;
            note.textContent =
                doneNames.length === rows.length
                    ? "Todos los Ángeles ya tienen su mensaje de esta semana. No queda nada por redactar; revisa «Status semanal» para ver el detalle."
                    : `Ya tienen su mensaje de esta semana: ${doneNames.join(", ")}. Aparecen marcados en la lista y no se pueden volver a seleccionar.`;
        }

        function applyAngelesListToSelect(list) {
            const sel = document.getElementById("usr-angel-select");
            const lbl = document.getElementById("usr-angelado-lbl");
            if (!sel) return;
            const rows = Array.isArray(list) ? list : [];
            const prev = sel.value;
            const placeholder =
                '<option value="" disabled selected>Selecciona un Ángel</option>';
            const doneNames = [];
            sel.innerHTML =
                placeholder +
                rows
                    .map((r, i) => {
                        const done = angelDoneInfo(r.nombre_angel);
                        if (done) doneNames.push(r.nombre_angel);
                        const attrs = done ? ` disabled data-done="${done.key}"` : "";
                        const suffix = done ? ` — ${done.label}` : "";
                        return `<option value="${i}" data-email="${esc(r.email_angelado)}"${attrs}>${esc(
                            r.nombre_angel
                        )}${esc(suffix)}</option>`;
                    })
                    .join("");
            /* Conserva la selección previa salvo que ese Ángel acabe de quedar bloqueado. */
            if (prev !== "") {
                const keep = Array.prototype.find.call(
                    sel.options,
                    (o) => o.value === prev && !o.disabled
                );
                if (keep) sel.value = prev;
            }
            renderAngelDoneNote(rows, doneNames);
            const upd = () => {
                const ix = Number(sel.value);
                const row = Number.isFinite(ix) && ix >= 0 ? rows[ix] : null;
                if (lbl) lbl.textContent = row ? row.nombre_angelado : "—";
                syncUserSaveButtonState();
            };
            sel.onchange = upd;
            upd();
        }

        function updateUserHeadOffset() {
            const head = document.getElementById("angels-user-head");
            if (head) {
                document.documentElement.style.setProperty(
                    "--angels-user-head-bottom",
                    `${head.getBoundingClientRect().bottom}px`
                );
            }
            const fab = document.getElementById("usr-preview-fab");
            const mq = window.matchMedia("(max-width: 900px)");
            if (fab && fab.classList.contains("is-visible") && mq.matches) {
                document.documentElement.style.setProperty(
                    "--angels-user-fab-bottom",
                    `${fab.getBoundingClientRect().bottom}px`
                );
            } else {
                document.documentElement.style.removeProperty("--angels-user-fab-bottom");
            }
        }

        /* En el teléfono, con el teclado abierto, el navegador desplaza solo la parte visible
           (visual viewport) y los elementos fijos se quedan arriba, fuera de la pantalla. Se
           compensa ese desplazamiento para que «Vista Previa» y las pestañas sigan a la vista. */
        function syncUserVisualViewportOffset() {
            const vv = window.visualViewport;
            const wrap = document.getElementById("angels-user-wrap");
            const active = vv && wrap && !wrap.hidden && userPreviewIsMobile();
            const off = active ? Math.max(0, Math.round(vv.offsetTop)) : 0;
            document.documentElement.style.setProperty("--angels-vv-top", `${off}px`);
            if (active && document.getElementById("usr-preview-box")?.classList.contains("is-open")) {
                updateUserHeadOffset();
            }
        }

        function syncUserPreviewFabVisibility() {
            const fab = document.getElementById("usr-preview-fab");
            if (!fab) return;
            const writeActive = document
                .querySelector('[data-upanel="write"]')
                ?.classList.contains("is-active");
            const mq = window.matchMedia("(max-width: 900px)");
            fab.classList.toggle("is-visible", Boolean(writeActive && mq.matches));
        }

        function userPreviewIsMobile() {
            return window.matchMedia("(max-width: 900px)").matches;
        }

        let userPreviewScrollLockY = 0;

        function setUserPreviewBackgroundScrollLocked(lock) {
            const html = document.documentElement;
            const body = document.body;
            if (lock) {
                if (!userPreviewIsMobile()) return;
                if (body.classList.contains("cpm-angels-user-preview-scroll-lock")) return;
                userPreviewScrollLockY = window.scrollY || window.pageYOffset || 0;
                body.classList.add("cpm-angels-user-preview-scroll-lock");
                html.classList.add("cpm-angels-user-preview-scroll-lock");
                body.style.top = `-${userPreviewScrollLockY}px`;
                body.style.position = "fixed";
                body.style.left = "0";
                body.style.right = "0";
                body.style.width = "100%";
            } else {
                if (!body.classList.contains("cpm-angels-user-preview-scroll-lock")) return;
                body.classList.remove("cpm-angels-user-preview-scroll-lock");
                html.classList.remove("cpm-angels-user-preview-scroll-lock");
                body.style.removeProperty("top");
                body.style.removeProperty("position");
                body.style.removeProperty("left");
                body.style.removeProperty("right");
                body.style.removeProperty("width");
                const y = userPreviewScrollLockY;
                userPreviewScrollLockY = 0;
                window.scrollTo(0, y);
            }
        }

        function setUserPreviewPanelOpen(open) {
            const box = document.getElementById("usr-preview-box");
            const col = document.querySelector('[data-upanel="write"] .angels-preview-col');
            const fab = document.getElementById("usr-preview-fab");
            const mobile = userPreviewIsMobile();
            if (!mobile) {
                col?.classList.remove("angels-preview-col--floating-open");
                if (fab) fab.setAttribute("aria-expanded", "false");
                setUserPreviewBackgroundScrollLocked(false);
                return;
            }
            /* Al abrir la vista previa se cierra el teclado: el panel ocupa la pantalla completa. */
            if (open) {
                const act = document.activeElement;
                if (act && act !== document.body && act.closest?.('[data-upanel="write"]')) act.blur();
            }
            box?.classList.toggle("is-open", open);
            col?.classList.toggle("angels-preview-col--floating-open", open);
            fab?.setAttribute("aria-expanded", open ? "true" : "false");
            setUserPreviewBackgroundScrollLocked(open);
            if (open) {
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        updateUserHeadOffset();
                        if (typeof updateUserPreview === "function") updateUserPreview();
                    });
                });
            } else {
                updateUserHeadOffset();
            }
        }

        function toggleUserPreviewPanel() {
            if (!userPreviewIsMobile()) return;
            const box = document.getElementById("usr-preview-box");
            const next = !box?.classList.contains("is-open");
            setUserPreviewPanelOpen(next);
        }

        async function refreshUserDesignFromServer(opts) {
            if (!resolved) return;
            const force = Boolean(opts && opts.force);
            if (
                !force &&
                designLoadedAt &&
                Date.now() - designLoadedAt < DESIGN_CACHE_TTL_MS
            ) {
                updateUserPreview();
                return;
            }
            try {
                const cfg = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "get_config"
                });
                design = normalizeDesign((cfg.data && cfg.data.design) || cfg.design || {});
                designLoadedAt = Date.now();
                updateUserPreview();
            } catch (e) {
                /* silencioso */
            }
        }

        /** Guarda el estado semanal por Ángel y repinta el selector (solo la semana en curso). */
        function absorbWeekStatusRows(rows, requestedWeek, currentWeek) {
            const req = String(requestedWeek || "");
            const cur = String(currentWeek || "");
            if (req && cur && req !== cur) return;
            const map = {};
            (rows || []).forEach((r) => {
                map[String(r.angel || "")] = String(r.status || "MISSING").toUpperCase();
            });
            angelWeekStatus = map;
            angelStatusLoadedAt = Date.now();
            applyAngelesListToSelect(angelesList);
        }

        async function refreshUserAngelLocks(opts) {
            if (!resolved) return;
            const force = Boolean(opts && opts.force);
            if (!force && angelStatusLoadedAt && Date.now() - angelStatusLoadedAt < ANGEL_STATUS_TTL_MS) {
                return;
            }
            try {
                const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "user_week_status",
                    week: ""
                });
                const data = res.data || res;
                absorbWeekStatusRows(data.rows || [], data.requested_week, data.current_week);
            } catch (e) {
                /* Silencioso: si no se puede consultar, el selector queda abierto y manda el Emisor. */
            }
        }

        async function refreshUserAngels() {
            if (!resolved) return;
            const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                action: "user_list_angeles"
            });
            angelesList = res.data?.angeles || res.angeles || [];
            applyAngelesListToSelect(angelesList);
        }

        async function loadUserSessionInitial() {
            if (!resolved) return false;
            try {
                const boot = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "user_bootstrap"
                });
                const data = boot.data || boot;
                if (data.design) {
                    design = normalizeDesign(data.design);
                    designLoadedAt = Date.now();
                }
                if (data.angeles) {
                    angelesList = data.angeles;
                    applyAngelesListToSelect(angelesList);
                }
                updateUserPreview();
                syncUserSaveButtonState();
                return true;
            } catch (e) {
                return false;
            }
        }

        async function loadUserSessionFallback() {
            if (!resolved) return;
            const [cfg, angelsRes] = await Promise.all([
                api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "get_config"
                }),
                api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "user_list_angeles"
                })
            ]);
            design = normalizeDesign((cfg.data && cfg.data.design) || cfg.design || {});
            designLoadedAt = Date.now();
            angelesList = angelsRes.data?.angeles || angelsRes.angeles || [];
            applyAngelesListToSelect(angelesList);
            updateUserPreview();
            syncUserSaveButtonState();
        }

        async function refreshUserStatus() {
            if (!resolved) return;
            const selWeek = document.getElementById("usr-status-week");
            const reqWeek = selWeek && !selWeek.disabled ? selWeek.value : "";
            const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                action: "user_week_status",
                week: reqWeek
            });
            const rows = res.data?.rows || res.rows || [];
            const currentWeek = res.data?.current_week || res.current_week || "W0";
            const reqWk = res.data?.requested_week || res.requested_week || currentWeek;
            absorbWeekStatusRows(rows, reqWk, currentWeek);

            if (selWeek && !selWeek.dataset.filled) {
                fillWeekSelect(selWeek, currentWeek, reqWk);
                selWeek.dataset.filled = "1";
                selWeek.onchange = () =>
                    withLocalPanelLoading(document.querySelector('[data-upanel="status"]'), refreshUserStatus);
            }

            const titulo = document.getElementById("ang-st-titulo");
            if (titulo) titulo.textContent = weekDisplayLabel(reqWk);
            renderCircuit(document.getElementById("ang-st-mapa"), weekNumFromKey(reqWk) < 1 ? [] : rows, {});

            const tb = document.querySelector("#usr-status-table tbody");
            if (!tb) return;
            if (weekNumFromKey(reqWk) < 1) {
                tb.innerHTML =
                    '<tr><td colspan="2">El proceso aún no ha iniciado: todavía no hay semanas con mensajes.</td></tr>';
                return;
            }
            tb.innerHTML = rows
                .map((r) => `<tr><td>${esc(r.angel)}</td><td>${weekStatusHtml(r.status)}</td></tr>`)
                .join("");
        }

        async function refreshReplies() {
            if (!resolved) return;
            /* La semana en curso sirve para ubicar el envío citado cuando el Emisor no manda fecha. */
            const [res, statusRes] = await Promise.all([
                api.postSender(resolved.sender_exec_url, resolved.secret, { action: "fetch_inbox_replies" }),
                api
                    .postSender(resolved.sender_exec_url, resolved.secret, { action: "user_week_status", week: "" })
                    .catch(() => null)
            ]);
            const currentWeek = statusRes?.data?.current_week || statusRes?.current_week || "";
            const items = (res.data?.items || res.items || []).map((it) => ({
                ...it,
                week: replyWeekKey(it, currentWeek)
            }));
            const acc = document.getElementById("usr-replies-acc");
            if (!acc) return;
            /* Más reciente primero (el Emisor anterior no manda fecha y conserva su orden). */
            items.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
            acc.innerHTML =
                items
                    .map((it) => {
                        const when = formatReplyDate(it.date);
                        const body = replyPlainText(it);
                        const meta = when ? `<p class="angels-reply-meta">Recibida el ${esc(when)}</p>` : "";
                        const text = body
                            ? `<div class="angels-reply-text">${esc(body)}</div>`
                            : '<p class="angels-reply-meta">La respuesta no trae texto (puede ser solo una imagen o un adjunto).</p>';
                        return `<details class="angels-acc-item"><summary>${angIcon("chat")}<span>${esc(
                            formatReplySummaryTitle(it)
                        )}</span></summary><div class="angels-acc-body">${meta}${text}</div></details>`;
                    })
                    .join("") || "<p>Todavía no hay respuestas.</p>";
        }

        async function refreshBuddies() {
            if (!resolved) return;
            const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                action: "user_list_buddies"
            });
            const list = res.data?.pairs || res.pairs || [];
            const ul = document.getElementById("usr-buddies-list");
            if (ul) {
                ul.innerHTML = list
                    .map(
                        (p) =>
                            `<li><span>${esc(p.a)}</span><span class="ang-sr"> ↔ </span><span class="ang-par" aria-hidden="true"></span><span>${esc(p.b)}</span></li>`
                    )
                    .join("") || "<li>—</li>";
            }
        }

        function showUserTab(id) {
            document.querySelectorAll("[data-utab]").forEach((b) => {
                b.classList.toggle("is-active", b.getAttribute("data-utab") === id);
            });
            document.querySelectorAll("[data-upanel]").forEach((p) => {
                p.classList.toggle("is-active", p.getAttribute("data-upanel") === id);
            });
            syncUserPreviewFabVisibility();
            if (id !== "write") {
                setUserPreviewPanelOpen(false);
            } else {
                updateUserHeadOffset();
            }
        }

        async function loadUserTabData(id) {
            const fullPanel = document.querySelector(`[data-upanel="${id}"]`);
            const editorCol = document.querySelector('[data-upanel="write"] .angels-editor-col');
            const panel = id === "write" && editorCol ? editorCol : fullPanel;
            try {
                if (id === "write") {
                    await withLocalPanelLoading(panel, async () => {
                        await refreshUserDesignFromServer();
                        await refreshUserAngelLocks();
                    });
                } else if (id === "replies") await withLocalPanelLoading(panel, () => refreshReplies());
                else if (id === "buddies") await withLocalPanelLoading(panel, () => refreshBuddies());
                else if (id === "status") await withLocalPanelLoading(panel, () => refreshUserStatus());
            } catch (e) {
                /* errores ya vía showMessage en cada refresh */
            }
        }

        document.querySelectorAll("[data-utab]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const id = btn.getAttribute("data-utab");
                showUserTab(id);
                void loadUserTabData(id);
            });
        });

        window.addEventListener(
            "resize",
            () => {
                syncUserPreviewFabVisibility();
                if (!userPreviewIsMobile()) {
                    document
                        .querySelector('[data-upanel="write"] .angels-preview-col')
                        ?.classList.remove("angels-preview-col--floating-open");
                    document.getElementById("usr-preview-box")?.classList.remove("is-open");
                    document.getElementById("usr-preview-fab")?.setAttribute("aria-expanded", "false");
                    setUserPreviewBackgroundScrollLocked(false);
                } else if (document.getElementById("usr-preview-box")?.classList.contains("is-open")) {
                    updateUserHeadOffset();
                }
            },
            { passive: true }
        );

        if (window.visualViewport) {
            window.visualViewport.addEventListener("scroll", syncUserVisualViewportOffset, { passive: true });
            window.visualViewport.addEventListener("resize", syncUserVisualViewportOffset, { passive: true });
        }
        window.addEventListener("scroll", syncUserVisualViewportOffset, { passive: true });
        syncUserVisualViewportOffset();

        window.addEventListener(
            "scroll",
            () => {
                if (
                    userPreviewIsMobile() &&
                    document.getElementById("usr-preview-box")?.classList.contains("is-open")
                ) {
                    updateUserHeadOffset();
                }
            },
            { passive: true, capture: true }
        );

        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState !== "visible" || !resolved) return;
            const writeOpen = document.querySelector('[data-upanel="write"]')?.classList.contains("is-active");
            if (writeOpen) refreshUserDesignFromServer({ force: true });
        });

        const ed = document.getElementById("usr-editor");
        const greetKey = `cpm_angels_user_greeting_${String(hash || "").trim()}`;
        const greetEl = document.getElementById("usr-greeting");
        if (greetEl) {
            let gv = "";
            try {
                gv = localStorage.getItem(greetKey) || "";
            } catch (e) {}
            greetEl.value = gv;
            greetEl.addEventListener("input", () => {
                try {
                    localStorage.setItem(greetKey, greetEl.value);
                } catch (e2) {}
                updateUserPreview();
            });
        }

        let savedSelection = null;
        function saveSelection() {
            const sel = window.getSelection();
            if (sel.getRangeAt && sel.rangeCount) {
                savedSelection = sel.getRangeAt(0);
            }
        }
        function restoreSelection() {
            if (savedSelection) {
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(savedSelection);
            }
        }

        document.querySelectorAll(".angels-rt-toolbar [data-cmd]").forEach((b) => {
            b.addEventListener("click", () => {
                const cmd = b.getAttribute("data-cmd");
                document.execCommand(cmd, false, null);
                ed?.focus();
            });
        });

        const dlgLink = document.getElementById("usr-link-dialog");

        document.getElementById("usr-link-btn")?.addEventListener("click", () => {
            saveSelection();
            dlgLink.hidden = false;
            const textInput = document.getElementById("usr-link-text");
            const selText = window.getSelection().toString();
            textInput.value = selText || "";
            document.getElementById("usr-link-url").value = "";
            textInput.focus();
        });

        document.getElementById("usr-link-cancel")?.addEventListener("click", () => {
            dlgLink.hidden = true;
            restoreSelection();
        });

        document.getElementById("usr-link-insert")?.addEventListener("click", () => {
            const text = document.getElementById("usr-link-text")?.value || "";
            const url = document.getElementById("usr-link-url")?.value || "";
            dlgLink.hidden = true;
            if (!url) return;
            restoreSelection();
            ed?.focus();
            if (text && text !== window.getSelection().toString()) {
                document.execCommand("insertHTML", false, `<a href="${escAttr(url)}" target="_blank" rel="noopener">${esc(text)}</a>`);
            } else {
                document.execCommand("createLink", false, url);
            }
            updateUserPreview();
        });

        const usrImgBtn = document.getElementById("usr-img-btn");
        const usrImgFileInput = document.getElementById("usr-img-file");
        const usrImgBtnDefaultHtml = usrImgBtn ? usrImgBtn.innerHTML : angIcon("img");
        const usrImgBtnDefaultTitle = "Subir imagen (ImgBB)";

        usrImgBtn?.addEventListener("click", () => {
            dlgLink.hidden = true;
            saveSelection();
            usrImgFileInput?.click();
        });

        usrImgFileInput?.addEventListener("change", async () => {
            const file = usrImgFileInput.files && usrImgFileInput.files[0];
            usrImgFileInput.value = "";
            if (!file || !ed) return;
            if (usrImgBtn) {
                usrImgBtn.disabled = true;
                usrImgBtn.innerHTML = angIcon("giro");
                usrImgBtn.title = "Subiendo…";
                usrImgBtn.setAttribute("aria-busy", "true");
            }
            try {
                const directUrl = await uploadImageToImgBB(file);
                restoreSelection();
                insertUserEditorImageHtml(ed, directUrl);
                updateUserPreview();
                showMessage("Imagen insertada correctamente.", "success");
            } catch (err) {
                showMessage(err.message || "No se pudo subir la imagen.", "error");
            } finally {
                if (usrImgBtn) {
                    usrImgBtn.disabled = false;
                    usrImgBtn.innerHTML = usrImgBtnDefaultHtml;
                    usrImgBtn.title = usrImgBtnDefaultTitle;
                    usrImgBtn.removeAttribute("aria-busy");
                }
            }
        });

        function userDesignForPreview() {
            const g = document.getElementById("usr-greeting");
            const line = g ? String(g.value || "").trim() : "";
            if (!line) return design;
            return Object.assign({}, design, { greetingUserLine: line });
        }

        function updateUserPreview() {
            wirePreviewIframe(
                document.getElementById("usr-preview-frame"),
                userDesignForPreview(),
                ed?.innerHTML || "<p>(vacío)</p>"
            );
        }
        /* Emojis dañados en la caja: se quitan al momento (no llegan ni a la vista previa ni al
           correo) y el Ángel ve un aviso para elegir otro. */
        const emojiNote = document.getElementById("usr-emoji-note");
        let emojiNoteTimer = 0;
        function showEmojiNote() {
            if (!emojiNote) return;
            emojiNote.textContent =
                "Quitamos un emoji que este dispositivo entregó dañado: en el correo se vería como «�». Prueba con otro emoji.";
            emojiNote.hidden = false;
            window.clearTimeout(emojiNoteTimer);
            emojiNoteTimer = window.setTimeout(() => {
                emojiNote.hidden = true;
            }, 10000);
        }
        function cleanBrokenCharsInEditor() {
            if (!ed) return false;
            BROKEN_CHAR_RE.lastIndex = 0;
            if (!BROKEN_CHAR_RE.test(ed.textContent || "")) return false;
            const sel = window.getSelection();
            const caretNode = sel && sel.rangeCount ? sel.focusNode : null;
            const caretOff = sel && sel.rangeCount ? sel.focusOffset : 0;
            let caretTarget = null;
            let caretPos = 0;
            const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
            const nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);
            nodes.forEach((node) => {
                const v = node.nodeValue || "";
                const c = removeBrokenChars(v);
                if (c === v) return;
                if (node === caretNode) {
                    caretTarget = node;
                    caretPos = removeBrokenChars(v.slice(0, caretOff)).length;
                }
                node.nodeValue = c;
            });
            if (caretTarget && sel) {
                try {
                    const r = document.createRange();
                    r.setStart(caretTarget, Math.min(caretPos, caretTarget.nodeValue.length));
                    r.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(r);
                } catch (e) {}
            }
            return true;
        }
        ed?.addEventListener("input", (e) => {
            /* Durante la composición del teclado (móviles) un emoji puede estar a medio escribir. */
            if (!(e && e.isComposing) && cleanBrokenCharsInEditor()) showEmojiNote();
            updateUserPreview();
        });
        ed?.addEventListener("compositionend", () => {
            if (cleanBrokenCharsInEditor()) {
                showEmojiNote();
                updateUserPreview();
            }
        });

        /* Pegar y soltar texto siempre sin formato: lo copiado de WhatsApp, Word o una página web
           trae colores, tamaños y fuentes que no se pueden editar en la caja. Solo entra el texto;
           los saltos de línea se conservan. Imágenes u otros contenidos sin texto siguen como antes. */
        function insertUserPlainText(text) {
            if (removeBrokenChars(text) !== String(text || "")) showEmojiNote();
            const clean = removeBrokenChars(text)
                .replace(/\r\n?/g, "\n")
                .replace(/[​-‍⁠﻿]/g, "")
                .replace(/ /g, " ");
            if (!clean) return;
            if (!document.execCommand("insertText", false, clean)) {
                const sel = window.getSelection();
                if (!sel || !sel.rangeCount) return;
                const range = sel.getRangeAt(0);
                range.deleteContents();
                const frag = document.createDocumentFragment();
                clean.split("\n").forEach((line, i) => {
                    if (i) frag.appendChild(document.createElement("br"));
                    if (line) frag.appendChild(document.createTextNode(line));
                });
                const last = frag.lastChild;
                range.insertNode(frag);
                if (last) {
                    range.setStartAfter(last);
                    range.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(range);
                }
                updateUserPreview();
            }
        }
        ed?.addEventListener("paste", (e) => {
            const text = e.clipboardData && e.clipboardData.getData("text/plain");
            if (!text) return;
            e.preventDefault();
            insertUserPlainText(text);
        });
        ed?.addEventListener("drop", (e) => {
            const text = e.dataTransfer && e.dataTransfer.getData("text/plain");
            if (!text) return;
            e.preventDefault();
            if (document.caretRangeFromPoint) {
                const r = document.caretRangeFromPoint(e.clientX, e.clientY);
                if (r) {
                    const sel = window.getSelection();
                    sel.removeAllRanges();
                    sel.addRange(r);
                }
            }
            insertUserPlainText(text);
        });

        document.getElementById("usr-preview-fab")?.addEventListener("click", toggleUserPreviewPanel);
        syncUserPreviewFabVisibility();
        updateUserHeadOffset();

        document.getElementById("usr-download-html")?.addEventListener("click", () => {
            const ed = document.getElementById("usr-editor");
            const html = buildEmailDocument(userDesignForPreview(), ed?.innerHTML || "");
            downloadHtml("email-preview-user.html", html);
        });

        /* El Emisor tarda varios segundos: mientras responde se bloquea la pantalla para que
           «Enviar a cola» no pueda dispararse dos veces, y el resultado se confirma en modal. */
        let userSaveInFlight = false;

        const isUnconfirmedError = (err) =>
            Boolean(api.isUnconfirmedError && api.isUnconfirmedError(err));

        /**
         * Tras un fallo sin respuesta legible, pregunta al Emisor si el mensaje del Ángel ya está en la
         * semana actual. true = guardado · false = no está · null = no se pudo comprobar.
         * Si el fallo fue por tiempo agotado, el guardado puede seguir en curso: se reintenta el «no está».
         */
        async function checkUserMessageSaved(row, cause) {
            const wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
            const angel = String(row.nombre_angel || "");
            let answer = null;
            for (let i = 0; i < 3; i++) {
                if (i) await wait(cause && cause.kind === "timeout" ? 4000 : 1500);
                try {
                    const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                        action: "user_week_status",
                        week: ""
                    });
                    const data = res.data || res;
                    const rows = data.rows || [];
                    absorbWeekStatusRows(rows, data.requested_week, data.current_week);
                    const hit = rows.find((r) => String(r.angel || "") === angel);
                    const st = String((hit && hit.status) || "MISSING").toUpperCase();
                    if (st !== "MISSING") return true;
                    answer = false;
                    if (!(cause && cause.kind === "timeout")) return false;
                } catch (err) {
                    /* se reintenta; si nunca responde, queda en «no se pudo comprobar» */
                }
            }
            return answer;
        }

        async function finishUserSaveOk(row) {
            setBusyOverlay(false);
            if (ed) ed.innerHTML = "";
            updateUserPreview();
            await showNoticeModal({
                title: "Mensaje en cola",
                text:
                    "Tu mensaje para " +
                    row.nombre_angelado +
                    " quedó guardado correctamente y está en cola para el envío programado. Al aceptar recargaremos la página y te llevaremos a «Status semanal» para que veas su estado."
            });
            setPendingTab("user", hash, "status");
            window.location.reload();
        }

        document.getElementById("usr-save-msg")?.addEventListener("click", async () => {
            if (userSaveInFlight) return;
            if (!resolved) {
                showMessage("Espera la carga del proyecto.", "error");
                return;
            }
            const sel = document.getElementById("usr-angel-select");
            if (!sel || sel.value === "") {
                showMessage("Selecciona un Ángel antes de enviar.", "error");
                return;
            }
            const selOpt = sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
            if (selOpt && selOpt.disabled) {
                showMessage("Ese Ángel ya tiene su mensaje de esta semana.", "error");
                syncUserSaveButtonState();
                return;
            }
            if (greetEl && !String(greetEl.value || "").trim()) {
                if (
                    !window.confirm(
                        "No escribiste un saludo personalizado. Se enviará con el saludo por defecto «Hola Angelado». ¿Continuar?"
                    )
                ) {
                    return;
                }
            }

            const btn = document.getElementById("usr-save-msg");
            userSaveInFlight = true;
            if (btn) btn.disabled = true;
            setBusyOverlay(
                true,
                "Enviando a cola…",
                "Estamos guardando tu mensaje en el sistema. Puede tardar unos segundos: no cierres ni recargues esta ventana."
            );
            let row = null;
            let saveAttempted = false;
            try {
                await refreshUserDesignFromServer({ force: true });
                const ix = Number(sel.value);
                let list = angelesList;
                if (!list.length) {
                    const resList = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                        action: "user_list_angeles"
                    });
                    list = resList.data?.angeles || resList.angeles || [];
                    angelesList = list;
                }
                row = list[ix];
                if (!row) throw new Error("Selecciona un Ángel antes de enviar.");
                if (cleanBrokenCharsInEditor()) showEmojiNote();
                const html = shieldEmailForSending(buildEmailDocument(userDesignForPreview(), ed?.innerHTML || ""));
                saveAttempted = true;
                /* Sin reintento automático: si el primer envío llegó y se perdió la respuesta,
                   un segundo envío solo traería «ya se ha alojado el mensaje semanal». */
                await api.postSender(
                    resolved.sender_exec_url,
                    resolved.secret,
                    {
                        action: "user_save_message",
                        nombre_angel: row.nombre_angel,
                        nombre_angelado: row.nombre_angelado,
                        email_angelado: row.email_angelado,
                        html_mensaje: html
                    },
                    { noRetry: true }
                );
                await finishUserSaveOk(row);
            } catch (e) {
                /* En Apps Script el guardado ocurre antes de que Google entregue la respuesta; si esa
                   entrega falla (p. ej. pestañas privadas o de incógnito), el mensaje puede estar en
                   cola aunque aquí llegue un error. Se comprueba el estado real antes de avisar. */
                if (saveAttempted && row && isUnconfirmedError(e)) {
                    setBusyOverlay(
                        true,
                        "Comprobando tu mensaje…",
                        "Google no devolvió la confirmación. Estamos revisando si tu mensaje quedó en cola; no cierres esta ventana."
                    );
                    const saved = await checkUserMessageSaved(row, e);
                    if (saved === true) {
                        await finishUserSaveOk(row);
                        return;
                    }
                    setBusyOverlay(false);
                    if (saved === false) {
                        await showNoticeModal({
                            variant: "error",
                            title: "Tu mensaje no se guardó",
                            text:
                                "La conexión con Google se interrumpió y el mensaje no quedó en cola. Lo que escribiste sigue aquí: espera un minuto y vuelve a pulsar «Enviar a cola». Si estás en una pestaña privada o de incógnito y se repite, abre el enlace en una pestaña normal.",
                            detail: e.detail || ""
                        });
                    } else {
                        await showNoticeModal({
                            variant: "error",
                            title: "No pudimos confirmar el envío",
                            text:
                                "Google no devolvió la confirmación y tampoco pudimos comprobar el estado de tu mensaje. Antes de volver a enviarlo, revisa «Status semanal»: si tu Ángel aparece como Envío pendiente, ya está en cola. Lo que escribiste sigue aquí.",
                            detail: e.detail || "",
                            acceptLabel: "Ver Status semanal"
                        });
                        showUserTab("status");
                        void loadUserTabData("status");
                    }
                    return;
                }
                setBusyOverlay(false);
                /* Si el rechazo fue porque ya había mensaje, el selector debe reflejarlo al volver. */
                void refreshUserAngelLocks({ force: true });
                await showNoticeModal({
                    variant: "error",
                    title: "No se pudo enviar a cola",
                    text: e.message || "Error al guardar el mensaje. Vuelve a intentarlo en unos minutos.",
                    detail: e.detail || ""
                });
            } finally {
                userSaveInFlight = false;
                syncUserSaveButtonState();
            }
        });

        updateUserPreview();

        if (bootTab && bootTab !== "write") showUserTab(bootTab);

        return (async () => {
            try {
                resolved = await resolveProject(api, hash, role);
                syncUserSaveButtonState();
                const bootOk = await loadUserSessionInitial();
                if (!bootOk) {
                    await loadUserSessionFallback();
                }
                updateUserPreview();
                /* Sin await: el estado semanal solo pinta bloqueos, no debe retrasar la carga. */
                if (bootTab && bootTab !== "write") void loadUserTabData(bootTab);
                else void refreshUserAngelLocks({ force: true });
            } catch (e) {
                showMessage(e.message || "No se pudo cargar el proyecto", "error");
            }
        })();
    }

    function initAdminFlow(api, showMessage, hash) {
        fillFontSelects();
        let resolved = null;
        const bootAdminTab = takePendingTab("admin", hash);
        const gate = document.getElementById("angels-admin-gate");
        const gateErr = document.getElementById("angels-admin-gate-err");
        const app = document.getElementById("angels-admin-app");

        /** Autorización del capitán ante el Maestro: sesión (intermediario) o, con Maestro antiguo, el secret. */
        function adminMasterAuth() {
            if (resolved && resolved.relay && api.relayAuth) return api.relayAuth(hash);
            return { project_id: resolved.project_id, projectSecret: resolved.secret };
        }

        /** Vuelve a la pantalla de contraseña (sesión de capitán vencida o inexistente). */
        function showAdminGate(msg) {
            if (api.clearSession) api.clearSession(hash);
            app.hidden = true;
            gate.hidden = false;
            if (msg) {
                gateErr.textContent = msg;
                gateErr.hidden = false;
            }
        }

        async function loadAdminDesign() {
            if (!resolved) return;
            const cfg = await api.postSender(resolved.sender_exec_url, resolved.secret, { action: "get_config" });
            const design = normalizeDesign((cfg.data && cfg.data.design) || cfg.design || {});
            applyDesignToForm(design);
            refreshAdminPreview();
        }

        document.getElementById("angels-admin-pass-submit")?.addEventListener("click", async () => {
            gateErr.hidden = true;
            const pass = document.getElementById("angels-admin-pass-input")?.value || "";
            if (!resolved) {
                try {
                    resolved = await resolveProject(api, hash, "a");
                } catch (e) {
                    gateErr.textContent = e.message || "Error";
                    gateErr.hidden = false;
                    return;
                }
            }
            try {
                await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "admin_login",
                    password: pass
                });
                setAdminUnlocked(hash);
                gate.hidden = true;
                app.hidden = false;
                await withLocalPanelLoading(app, () => loadAdminDesign());
                showMessage("Acceso concedido.", "success");
            } catch (e) {
                gateErr.textContent = e.message || "Contraseña incorrecta";
                gateErr.hidden = false;
            }
        });

        const admHH = document.getElementById("adm-h-height");
        const syncHLbl = (e) => {
            const lbl = document.getElementById("adm-h-height-lbl");
            if (lbl) lbl.textContent = String(e.target?.value ?? admHH?.value ?? "");
            syncAdmHeaderPreviewImg();
        };
        admHH?.addEventListener("input", syncHLbl);
        admHH?.addEventListener("change", syncHLbl);

        ["adm-bg-grad", "adm-h-grad", "adm-c-grad", "adm-f-grad", "adm-tg-g", "adm-tg-b", "adm-tg-s", "adm-tg-f"].forEach((id) => {
            document.getElementById(id)?.addEventListener("change", updateAdminGradientRows);
        });

        (function wireHeaderDropzone() {
            const drop = document.getElementById("adm-h-drop");
            const fileInput = document.getElementById("adm-h-file");
            if (!drop || !fileInput) return;
            ["dragenter", "dragover", "dragleave", "drop"].forEach((ev) => {
                drop.addEventListener(ev, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                });
            });
            drop.addEventListener("dragover", () => drop.classList.add("angels-dropzone--active"));
            drop.addEventListener("dragleave", () => drop.classList.remove("angels-dropzone--active"));
            drop.addEventListener("drop", (e) => {
                drop.classList.remove("angels-dropzone--active");
                const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                if (f && String(f.type).indexOf("image/") === 0) {
                    const dt = new DataTransfer();
                    dt.items.add(f);
                    fileInput.files = dt.files;
                    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
                }
            });
        })();

        function refreshAdminPreview() {
            const design = designFromAdminForm();
            wirePreviewIframe(
                document.getElementById("adm-preview-frame"),
                design,
                "<p>Vista previa de prueba — texto fijo de transformación establecido.</p>",
                document.getElementById("adm-preview-mode")?.value || ""
            );
            const warn = document.getElementById("adm-dark-warn");
            if (warn) {
                const parts = darkModeRiskParts(design);
                warn.hidden = !parts.length;
                warn.textContent = parts.length
                    ? `Este diseño usa gradiente en ${parts.join(", ")}. En Gmail con tema oscuro los gradientes no cambian de color, pero los textos y fondos sólidos sí, y el mensaje puede quedar ilegible. Activa la protección y revisa la simulación en la vista previa.`
                    : "";
            }
        }
        document
            .querySelectorAll(
                '#angels-admin-app [data-adpanel="design"] input, #angels-admin-app [data-adpanel="design"] select, #angels-admin-app [data-adpanel="design"] textarea'
            )
            .forEach((el) => {
                el.addEventListener("change", refreshAdminPreview);
                el.addEventListener("input", refreshAdminPreview);
            });

        document.getElementById("adm-preview-toggle")?.addEventListener("click", () => {
            document.getElementById("adm-preview-box")?.classList.toggle("is-open");
        });

        document.getElementById("adm-download-html")?.addEventListener("click", () => {
            const html = buildEmailDocument(
                designFromAdminForm(),
                "<p>Vista previa de prueba — texto fijo de transformación establecido.</p>"
            );
            downloadHtml("email-preview-admin.html", html);
        });

        document.getElementById("adm-save-design")?.addEventListener("click", async () => {
            if (!resolved) return;
            try {
                await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "save_design",
                    design: designFromAdminForm()
                });
                showMessage("Diseño guardado.", "success");
                await withLocalPanelLoading(app, () => loadAdminDesign());
            } catch (e) {
                showMessage(e.message || "Error", "error");
            }
        });

        document.getElementById("adm-h-upload")?.addEventListener("click", async () => {
            const file = document.getElementById("adm-h-file")?.files?.[0];
            if (!file || !resolved) {
                showMessage("Selecciona imagen.", "error");
                return;
            }
            const reader = new FileReader();
            reader.onload = async () => {
                const dataUrl = String(reader.result || "");
                const base64 = dataUrl.split(",")[1] || "";
                try {
                    const up = await api.postMaster({
                        action: "upload_header_image",
                        ...adminMasterAuth(),
                        mime_type: file.type || "image/png",
                        image_base64: base64
                    });
                    const url = (up.data && up.data.public_url) || up.public_url;
                    if (url) {
                        const d = designFromAdminForm();
                        d.header.imageUrl = url;
                        applyDesignToForm(d);
                        refreshAdminPreview();
                        showMessage("Imagen subida.", "success");
                    }
                } catch (e) {
                    showMessage(e.message || "Error al subir", "error");
                }
            };
            reader.readAsDataURL(file);
        });

        document.getElementById("adm-add-angel-row")?.addEventListener("click", () => {
            const tb = document.querySelector("#adm-angeles-table tbody");
            if (!tb) return;
            const tr = document.createElement("tr");
            tr.innerHTML =
                '<td><input class="angels-input" data-f="angel" /></td>' +
                '<td><input class="angels-input" data-f="angelado" /></td>' +
                '<td><input class="angels-input" data-f="email" type="email" /></td>' +
                `<td><button type="button" class="angels-btn angels-btn--sm adm-del-row" title="Quitar fila" aria-label="Quitar fila">${angIcon("x")}</button></td>`;
            tb.appendChild(tr);
            tr.querySelector(".adm-del-row")?.addEventListener("click", () => tr.remove());
        });

        async function loadAngelesTable() {
            if (!resolved) return;
            const res = await api.postSender(resolved.sender_exec_url, resolved.secret, { action: "get_angeles" });
            const rows = res.data?.angeles || res.angeles || [];
            const tb = document.querySelector("#adm-angeles-table tbody");
            if (!tb) return;
            tb.innerHTML = "";
            rows.forEach((r) => {
                const tr = document.createElement("tr");
                tr.innerHTML = `<td><input class="angels-input" data-f="angel" value="${esc(r.nombre_angel)}" /></td>
          <td><input class="angels-input" data-f="angelado" value="${esc(r.nombre_angelado)}" /></td>
          <td><input class="angels-input" data-f="email" type="email" value="${esc(r.email_angelado)}" /></td>
          <td><button type="button" class="angels-btn angels-btn--sm adm-del-row" title="Quitar fila" aria-label="Quitar fila">${angIcon("x")}</button></td>`;
                tr.querySelector(".adm-del-row")?.addEventListener("click", () => tr.remove());
                tb.appendChild(tr);
            });

            try {
                const sch = await api.postSender(resolved.sender_exec_url, resolved.secret, { action: "get_sender_info" });
                const d = sch.data || sch;
                const hint = document.getElementById("adm-sender-hint");
                if (hint) {
                    const tz = String(d.timezone || "");
                    const wk = String(d.computed_week || "");
                    const nowLocal = String(d.now_local || "");
                    const trig = Boolean(d.trigger_installed);
                    const ritmo = d.send_mode
                        ? ` · Ritmo: uno a uno, con unos minutos entre cada uno${d.goteo_activo ? " (envío en curso)" : ""}`
                        : d.queue_sleep_ms != null
                          ? ` · Pausa cola: ${esc(String(d.queue_sleep_ms))} ms`
                          : "";
                    const pausa = d.gmail_paused_until
                        ? `<br>${angIcon("pausa")} El Gmail del proyecto descansa hasta ${esc(formatTimestampLabel(d.gmail_paused_until))}${
                              d.gmail_pause_reason ? ` (${esc(d.gmail_pause_reason)})` : ""
                          }: mientras tanto los mensajes salen por Sistema desde ${esc(d.system_sender || SYSTEM_SENDER)}.`
                        : "";
                    const plan = d.schedule;
                    const envio = plan
                        ? `El envío automático se configura en la pestaña «Envío automático». ${
                              !plan.activo
                                  ? "Ahora está apagado."
                                  : plan.proxima
                                    ? `Próximo envío: ${esc(formatScheduleNext(plan.proxima))}`
                                    : ""
                          }`
                        : "Envío automático: activador semanal los <strong>miércoles</strong> en Apps Script.";
                    const trigTxt = plan ? "" : ` · Trigger: ${trig ? "instalado" : "no instalado"}`;
                    hint.innerHTML = `Semanas jueves→miércoles (W1 desde fecha de inicio). ${envio}${plan ? " ·" : ""} Zona: ${esc(tz || "—")} · Semana actual: ${esc(wk || "—")} · Reloj: ${esc(nowLocal || "—")}${trigTxt}${ritmo}${pausa}`;
                }
            } catch (e) {
                const hint = document.getElementById("adm-sender-hint");
                if (hint) {
                    hint.textContent =
                        "No se pudo cargar el estado del Emisor. Semanas jueves→miércoles; configura el activador semanal (miércoles) en el proyecto Apps Script.";
                }
            }
        }

        /* ——— Pestaña «Envío automático»: día y horarios en que el Emisor manda los mensajes listos ——— */
        const SCHEDULE_MAX_TIMES = 8;
        let admSchSaving = false;

        function setScheduleError(text) {
            const el = document.getElementById("adm-sch-error");
            if (!el) return;
            el.textContent = text || "";
            el.hidden = !text;
        }

        function setScheduleStatus(lines) {
            const box = document.getElementById("adm-sch-status");
            if (box) box.innerHTML = lines.map((t) => `<p>${esc(t)}</p>`).join("");
        }

        function syncScheduleAddButton() {
            const add = document.getElementById("adm-sch-add");
            const list = document.getElementById("adm-sch-times");
            if (add && list) add.disabled = list.children.length >= SCHEDULE_MAX_TIMES;
        }

        function addScheduleTimeRow(value) {
            const list = document.getElementById("adm-sch-times");
            if (!list || list.children.length >= SCHEDULE_MAX_TIMES) return null;
            const row = document.createElement("div");
            row.className = "angels-row";
            row.innerHTML =
                `<input type="time" class="angels-input" value="${escAttr(value || "")}" />` +
                `<button type="button" class="angels-btn angels-btn--sm">${angIcon("x")}</button>`;
            row.querySelector("button").addEventListener("click", () => {
                row.remove();
                labelScheduleRows();
                syncScheduleAddButton();
                document.getElementById("adm-sch-add")?.focus();
            });
            list.appendChild(row);
            labelScheduleRows();
            syncScheduleAddButton();
            return row;
        }

        function labelScheduleRows() {
            document.querySelectorAll("#adm-sch-times > div").forEach((row, i) => {
                row.querySelector("input")?.setAttribute("aria-label", `Horario ${i + 1}`);
                row.querySelector("button")?.setAttribute("aria-label", `Quitar horario ${i + 1}`);
                row.querySelector("button")?.setAttribute("title", `Quitar horario ${i + 1}`);
            });
        }

        function scheduleStatusLines(plan) {
            const lines = [];
            if (!plan.activo) {
                lines.push("El envío automático está apagado: los mensajes solo salen con Ejecutar cola ahora.");
            } else if (plan.proxima) {
                lines.push(`Próximo envío: ${formatScheduleNext(plan.proxima)}`);
            }
            const ready = Number(plan.listos) || 0;
            const sent = Number(plan.enviados) || 0;
            const total = Number(plan.total) || 0;
            lines.push(
                `Esta semana: ${ready} ${ready === 1 ? "listo" : "listos"} para enviar, ${sent} ${
                    sent === 1 ? "enviado" : "enviados"
                }, de ${total} ${total === 1 ? "Ángel" : "Ángeles"}`
            );
            return lines;
        }

        function renderSchedule(plan) {
            const form = document.getElementById("adm-sch-form");
            const list = document.getElementById("adm-sch-times");
            if (!form || !list) return;
            document.getElementById("adm-sch-active").checked = Boolean(plan.activo);
            document.getElementById("adm-sch-day").value = String(plan.dia ?? 3);
            list.innerHTML = "";
            (Array.isArray(plan.horas) ? plan.horas : []).forEach((h) => addScheduleTimeRow(String(h)));
            syncScheduleAddButton();
            setScheduleStatus(scheduleStatusLines(plan));
            form.hidden = false;
            admPlan = plan;
            paintNextSend();
        }

        async function loadSchedule() {
            if (!resolved || admSchSaving) return;
            const form = document.getElementById("adm-sch-form");
            const own = document.getElementById("adm-sch-own");
            const intro = document.getElementById("adm-sch-intro");
            if (form) form.hidden = true;
            if (own) own.hidden = true;
            if (intro) intro.hidden = false;
            setScheduleError("");
            setScheduleStatus([]);
            try {
                const res = await api.postSender(resolved.sender_exec_url, resolved.secret, { action: "get_sender_info" });
                const plan = (res.data || res).schedule;
                if (!plan) {
                    if (own) own.hidden = false;
                    if (intro) intro.hidden = true;
                    return;
                }
                renderSchedule(plan);
            } catch (e) {
                setScheduleStatus([`No se pudo cargar el horario: ${e.message || "error de conexión"}`]);
            }
        }

        document.getElementById("adm-sch-add")?.addEventListener("click", () => {
            addScheduleTimeRow("")?.querySelector("input")?.focus();
        });

        document.getElementById("adm-sch-save")?.addEventListener("click", async () => {
            if (!resolved || admSchSaving) return;
            const form = document.getElementById("adm-sch-form");
            const btn = document.getElementById("adm-sch-save");
            const activo = document.getElementById("adm-sch-active").checked;
            const dia = Number(document.getElementById("adm-sch-day").value);
            const horas = Array.from(document.querySelectorAll("#adm-sch-times input"), (inp) => inp.value);
            if (horas.some((h) => !h)) {
                setScheduleError("Completa cada horario o quítalo con ✕.");
                return;
            }
            if (new Set(horas).size !== horas.length) {
                setScheduleError("Hay horarios repetidos: deja solo uno de cada uno.");
                return;
            }
            if (activo && !horas.length) {
                setScheduleError("Para encender el envío automático se requiere al menos un horario.");
                return;
            }
            horas.sort();
            setScheduleError("");
            admSchSaving = true;
            form.disabled = true;
            btn.textContent = "Guardando…";
            try {
                const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "save_schedule",
                    schedule: { activo, dia, horas }
                });
                const plan = (res.data || res).schedule;
                if (!plan) throw new Error("El Emisor no confirmó el horario guardado.");
                renderSchedule(plan);
                showMessage("Horarios guardados.", "success");
            } catch (e) {
                setScheduleError(`No se pudo guardar: ${e.message || "revisa la conexión y vuelve a intentarlo."}`);
            } finally {
                admSchSaving = false;
                form.disabled = false;
                btn.textContent = "Guardar horarios";
            }
        });

        /* ——— Pestaña «Mensajes»: Ángeles + estado semanal + vista previa del correo redactado ——— */
        let admMsgWeek = "";
        let admMsgRows = [];
        let admMsgAngeladoByAngel = {};
        let admMsgSelectedAngel = "";
        let admMsgHtml = "";

        /* «Próximo envío» en la cabecera de Mensajes: dato de solo lectura, una vez por sesión. */
        let admPlan;
        let admPlanAsked = false;

        function paintNextSend() {
            const p = document.getElementById("ang-msg-proximo");
            if (!p) return;
            const text = admPlan && admPlan.activo && admPlan.proxima ? formatScheduleNext(admPlan.proxima) : "";
            p.hidden = !text;
            p.innerHTML = text ? `Próximo envío: <strong>${esc(text)}</strong>` : "";
        }

        async function loadNextSend() {
            if (admPlanAsked || !resolved) return;
            admPlanAsked = true;
            try {
                const res = await api.postSender(resolved.sender_exec_url, resolved.secret, { action: "get_sender_info" });
                if (admPlan === undefined) admPlan = (res.data || res).schedule || null;
                paintNextSend();
            } catch (e) {
                /* sin plan visible y sin aviso */
            }
        }

        function renderAdmMsgMap(rows) {
            renderCircuit(document.getElementById("ang-msg-mapa"), rows, {
                selected: admMsgSelectedAngel,
                /* El nodo pulsa el botón de sobre de su fila: es exactamente la misma acción. */
                onOpen: (angel) =>
                    Array.from(document.querySelectorAll("#adm-msg-table .adm-msg-open"))
                        .find((b) => b.getAttribute("data-angel") === String(angel || ""))
                        ?.click()
            });
        }

        function admMsgPanel() {
            return document.querySelector('[data-adpanel="messages"]');
        }

        /** En móvil la Vista Previa es un desplegable, igual que en «Diseño email». */
        function setAdmMsgPreviewOpen(open) {
            const box = document.getElementById("adm-msg-preview-box");
            if (!box) return;
            box.classList.toggle("is-open", open);
            if (open && window.matchMedia("(max-width: 900px)").matches) {
                box.scrollIntoView({ behavior: "smooth", block: "start" });
            }
        }

        /** `state` = "message" (pinta el HTML del correo) | "empty" (texto explicativo). */
        function setAdmMsgPreview(state, opts) {
            const o = opts || {};
            const frame = document.getElementById("adm-msg-preview-frame");
            const empty = document.getElementById("adm-msg-preview-empty");
            const meta = document.getElementById("adm-msg-preview-meta");
            const dl = document.getElementById("adm-msg-download-html");
            if (meta) meta.textContent = o.meta || "Selecciona un Ángel de la lista.";
            if (meta && o.status) meta.insertAdjacentHTML("beforeend", ` ${weekStatusHtml(o.status)}`);
            if (state === "message") {
                admMsgHtml = String(o.html || "");
                if (frame) {
                    /* Lo guardado en la hoja ya es el documento de correo completo: se pinta tal cual. */
                    frame.srcdoc = admMsgHtml;
                    frame.hidden = false;
                }
                if (empty) empty.hidden = true;
                if (dl) dl.disabled = false;
                const shr = document.getElementById("adm-msg-share");
                if (shr) shr.disabled = false;
                return;
            }
            admMsgHtml = "";
            if (frame) {
                frame.srcdoc = "";
                frame.hidden = true;
            }
            if (empty) {
                empty.hidden = false;
                empty.innerHTML = `<p>${esc(
                    o.text || "Selecciona un Ángel de la lista para ver aquí su mensaje."
                )}</p>`;
            }
            if (dl) dl.disabled = true;
            const shr = document.getElementById("adm-msg-share");
            if (shr) shr.disabled = true;
        }

        function renderAdmMsgList() {
            const tb = document.querySelector("#adm-msg-table tbody");
            if (!tb) return;
            renderAdmMsgMap(admMsgRows);
            if (!admMsgRows.length) {
                tb.innerHTML =
                    '<tr><td colspan="4">Sin Ángeles para esta semana. Revisa la pestaña «Ángeles».</td></tr>';
                return;
            }
            tb.innerHTML = admMsgRows
                .map((r) => {
                    const angel = String(r.angel || "");
                    const isSel = angel && angel === admMsgSelectedAngel ? " is-selected" : "";
                    const btn =
                        `<button type="button" class="angels-icon-btn adm-msg-open" data-angel="${escAttr(angel)}"` +
                        ` title="Ver el mensaje de ${escAttr(angel)}" aria-label="Ver el mensaje de ${escAttr(
                            angel
                        )}">${angIcon("correo")}</button>`;
                    const hasMsg = String(r.status || "MISSING").toUpperCase() !== "MISSING";
                    const share = hasMsg
                        ? `<button type="button" class="angels-icon-btn adm-msg-share-row" data-angel="${escAttr(angel)}"` +
                          ` title="Compartir por WhatsApp como imagen (sin el nombre del Ángel)" aria-label="Compartir por WhatsApp el mensaje de ${escAttr(
                              angel
                          )}">${angIcon("comp")}</button>`
                        : "";
                    const angelado = String(admMsgAngeladoByAngel[angel] || "");
                    return `<tr class="adm-msg-row${isSel}"><td>${esc(angel)}</td><td>${esc(angelado || "—")}</td><td>${weekStatusHtml(
                        r.status
                    )}</td><td><div style="display:flex;gap:6px;">${btn}${share}</div></td></tr>`;
                })
                .join("");
        }

        async function openAdminMessage(angel) {
            if (!resolved) return;
            const name = String(angel || "").trim();
            if (!name) return;
            admMsgSelectedAngel = name;
            renderAdmMsgList();
            const weekLbl = weekDisplayLabel(admMsgWeek);
            const angelado = admMsgAngeladoByAngel[name] || "";
            try {
                const res = await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "admin_get_message",
                    week: admMsgWeek,
                    nombre_angel: name,
                    nombre_angelado: angelado
                });
                const d = res.data || res;
                if (!d.found) {
                    setAdmMsgPreview("empty", {
                        meta: `${name} · ${weekLbl}`,
                        text: `${name} todavía no ha redactado su mensaje de ${weekLbl.toLowerCase()}.`
                    });
                    return;
                }
                const stamp = formatTimestampLabel(d.sent_at || d.created_at || "");
                setAdmMsgPreview("message", {
                    html: d.html,
                    status: d.msg_status,
                    meta:
                        `${name} → ${d.angelado || angelado || "—"} · ${weekDisplayLabel(d.week || admMsgWeek)}` +
                        `${stamp ? ` · ${stamp}` : ""}` +
                        (d.detalle && String(d.msg_status || "").toUpperCase() !== "SENT" ? ` · ${d.detalle}` : "")
                });
            } catch (e) {
                const msg = String(e && e.message ? e.message : e);
                setAdmMsgPreview("empty", {
                    meta: `${name} · ${weekLbl}`,
                    text: /no reconocida/i.test(msg)
                        ? "El Emisor de este proyecto no tiene aún la acción «admin_get_message». Copia otra vez el script del Emisor desde el panel Maestro y vuelve a publicar el Web App."
                        : msg
                });
            }
        }

        async function loadAdminMessages() {
            if (!resolved) return;
            const sel = document.getElementById("adm-msg-week");
            const reqWeek = sel && !sel.disabled ? sel.value : "";
            const [statusRes, angelesRes] = await Promise.all([
                api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "user_week_status",
                    week: reqWeek
                }),
                api.postSender(resolved.sender_exec_url, resolved.secret, { action: "get_angeles" })
            ]);
            const rows = statusRes.data?.rows || statusRes.rows || [];
            const currentWeek = statusRes.data?.current_week || statusRes.current_week || "W0";
            const reqWk = statusRes.data?.requested_week || statusRes.requested_week || currentWeek;
            admMsgWeek = reqWk;
            const titulo = document.getElementById("ang-msg-titulo");
            if (titulo) titulo.textContent = weekDisplayLabel(reqWk);

            if (sel && !sel.dataset.filled) {
                fillWeekSelect(sel, currentWeek, reqWk);
                sel.dataset.filled = "1";
                sel.onchange = () => withLocalPanelLoading(admMsgPanel(), loadAdminMessages);
            }

            admMsgAngeladoByAngel = {};
            (angelesRes.data?.angeles || angelesRes.angeles || []).forEach((a) => {
                admMsgAngeladoByAngel[String(a.nombre_angel || "")] = String(a.nombre_angelado || "");
            });

            const hint = document.getElementById("adm-msg-hint");
            if (weekNumFromKey(reqWk) < 1) {
                admMsgRows = [];
                admMsgSelectedAngel = "";
                renderAdmMsgMap([]);
                if (hint) {
                    hint.textContent = "El proceso aún no ha iniciado: todavía no hay semanas con mensajes.";
                }
                const tbEmpty = document.querySelector("#adm-msg-table tbody");
                if (tbEmpty) {
                    tbEmpty.innerHTML =
                        '<tr><td colspan="3">El proceso aún no ha iniciado: todavía no hay semanas con mensajes.</td></tr>';
                }
                setAdmMsgPreview("empty", { meta: "—", text: "El proceso aún no ha iniciado." });
                return;
            }
            if (hint) {
                hint.innerHTML = `${esc(
                    weekDisplayLabel(reqWk)
                )} · pulsa ${angIcon("correo")}<span class="ang-sr">el sobre</span> en un Ángel para ver en la Vista Previa el mensaje que tiene preparado o que ya se envió.`;
            }
            admMsgRows = rows;
            if (admMsgSelectedAngel && !rows.some((r) => String(r.angel || "") === admMsgSelectedAngel)) {
                admMsgSelectedAngel = "";
            }
            renderAdmMsgList();
            void loadNextSend();
            if (admMsgSelectedAngel) await openAdminMessage(admMsgSelectedAngel);
            else setAdmMsgPreview("empty", {});
        }

        /* ——— Compartir por WhatsApp como imagen: nunca lleva el nombre del Ángel (ni en la imagen ni
           en el nombre del archivo); solo el correo, firmado «Tu Ángel Secreto». ——— */
        let shareBlob = null;
        let shareName = "";
        let shareUrl = "";

        function closeShareModal() {
            const el = document.getElementById("angels-share");
            if (el) el.hidden = true;
            if (shareUrl) URL.revokeObjectURL(shareUrl);
            shareUrl = "";
            shareBlob = null;
        }

        async function openShareModal() {
            if (!admMsgHtml) return;
            const el = document.getElementById("angels-share");
            const imgEl = document.getElementById("angels-share-img");
            const status = document.getElementById("angels-share-status");
            setBusyOverlay(true, "Creando la imagen…", "Estamos convirtiendo el mensaje en imagen. Tarda unos segundos.");
            let out;
            try {
                out = await emailHtmlToPng(admMsgHtml);
            } catch (e) {
                setBusyOverlay(false);
                await showNoticeModal({ variant: "error", title: "No se pudo crear la imagen", text: e.message || String(e) });
                return;
            }
            setBusyOverlay(false);
            closeShareModal();
            const n = weekNumFromKey(admMsgWeek);
            shareBlob = out.blob;
            shareName = `mensaje-angel-secreto${n >= 1 ? `-semana-${n}` : ""}.png`;
            shareUrl = URL.createObjectURL(out.blob);
            if (imgEl) imgEl.src = shareUrl;
            if (status) {
                status.textContent = out.missing
                    ? `${out.missing === 1 ? "Una imagen del mensaje no se pudo incluir" : `${out.missing} imágenes del mensaje no se pudieron incluir`}; en su lugar se ve el color de fondo.`
                    : "";
            }
            if (el) el.hidden = false;
            document.getElementById("angels-share-send")?.focus();
        }

        document.getElementById("angels-share-close")?.addEventListener("click", closeShareModal);
        document.querySelector("#angels-share .angels-modal__backdrop")?.addEventListener("click", closeShareModal);
        document.getElementById("angels-share-download")?.addEventListener("click", () => {
            if (shareBlob) downloadBlob(shareName, shareBlob);
        });
        document.getElementById("angels-share-send")?.addEventListener("click", async () => {
            if (!shareBlob) return;
            const status = document.getElementById("angels-share-status");
            const r = await sharePng(shareBlob, shareName);
            if (!status) return;
            if (r === "shared") {
                closeShareModal();
                showMessage("Imagen lista para enviar por WhatsApp.", "success", 6000);
            } else if (r === "copied") {
                status.innerHTML =
                    'La imagen se descargó y quedó copiada. Abre el chat en WhatsApp o en <a href="https://web.whatsapp.com/" target="_blank" rel="noopener">WhatsApp Web</a> y pégala con <strong>Ctrl + V</strong>.';
            } else if (r === "downloaded") {
                status.innerHTML =
                    'La imagen se descargó. Abre el chat en WhatsApp o en <a href="https://web.whatsapp.com/" target="_blank" rel="noopener">WhatsApp Web</a> y adjúntala desde Descargas.';
            }
        });

        document.getElementById("adm-msg-share")?.addEventListener("click", () => {
            void openShareModal();
        });

        document.querySelector("#adm-msg-table")?.addEventListener("click", async (ev) => {
            const shareBtn = ev.target.closest(".adm-msg-share-row");
            if (shareBtn && resolved) {
                setAdmMsgPreviewOpen(true);
                await withLocalPanelLoading(admMsgPanel(), () => openAdminMessage(shareBtn.getAttribute("data-angel") || ""));
                if (admMsgHtml) await openShareModal();
                return;
            }
            const btn = ev.target.closest(".adm-msg-open");
            if (!btn || !resolved) return;
            setAdmMsgPreviewOpen(true);
            void withLocalPanelLoading(admMsgPanel(), () =>
                openAdminMessage(btn.getAttribute("data-angel") || "")
            );
        });

        document.getElementById("adm-msg-reload")?.addEventListener("click", () =>
            withLocalPanelLoading(admMsgPanel(), loadAdminMessages)
        );

        document.getElementById("adm-msg-preview-toggle")?.addEventListener("click", () => {
            const box = document.getElementById("adm-msg-preview-box");
            setAdmMsgPreviewOpen(!box?.classList.contains("is-open"));
        });

        document.getElementById("adm-msg-download-html")?.addEventListener("click", () => {
            if (!admMsgHtml) return;
            const n = weekNumFromKey(admMsgWeek);
            /* Sin el nombre del Ángel: el archivo podría reenviarse al Angelado. */
            downloadHtml(`mensaje-angel-secreto${n >= 1 ? `-semana-${n}` : ""}.html`, admMsgHtml);
        });

        document.querySelectorAll("[data-adtab]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                document.querySelectorAll("[data-adtab]").forEach((b) => b.classList.remove("is-active"));
                btn.classList.add("is-active");
                const id = btn.getAttribute("data-adtab");
                document.querySelectorAll("[data-adpanel]").forEach((p) => {
                    p.classList.toggle("is-active", p.getAttribute("data-adpanel") === id);
                });
                const adPanel = document.querySelector(`[data-adpanel="${id}"]`);
                if (id === "angeles" && resolved) await withLocalPanelLoading(adPanel, () => loadAngelesTable());
                if (id === "messages" && resolved) await withLocalPanelLoading(adPanel, () => loadAdminMessages());
                if (id === "schedule" && resolved) await withLocalPanelLoading(adPanel, () => loadSchedule());
                if (id === "maint" && resolved) await withLocalPanelLoading(adPanel, () => loadPendientes());
            });
        });

        /* Guardar reescribe la hoja completa: dos envíos solapados la dejan con filas repetidas.
           Por eso se bloquea la pantalla durante la petición y al confirmar se recarga la app,
           de modo que la tabla siempre se repinta desde lo que quedó realmente en la hoja. */
        let admSaveAngelesInFlight = false;

        document.getElementById("adm-save-angeles")?.addEventListener("click", async () => {
            if (!resolved || admSaveAngelesInFlight) return;
            const rows = [];
            document.querySelectorAll("#adm-angeles-table tbody tr").forEach((tr) => {
                const ins = tr.querySelectorAll("[data-f]");
                const obj = {};
                ins.forEach((inp) => {
                    obj[inp.getAttribute("data-f")] = inp.value;
                });
                if (obj.angel || obj.email) rows.push(obj);
            });

            const btn = document.getElementById("adm-save-angeles");
            const addBtn = document.getElementById("adm-add-angel-row");
            admSaveAngelesInFlight = true;
            if (btn) btn.disabled = true;
            if (addBtn) addBtn.disabled = true;
            setBusyOverlay(
                true,
                "Guardando tabla…",
                "Estamos escribiendo la lista de Ángeles en la hoja. Puede tardar unos segundos: no cierres ni recargues esta ventana."
            );
            try {
                await api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "save_angeles",
                    rows
                });
                setBusyOverlay(false);
                await showNoticeModal({
                    title: "Tabla guardada",
                    text:
                        "Se guardaron " +
                        rows.length +
                        (rows.length === 1 ? " fila" : " filas") +
                        " en la hoja de Ángeles. Al aceptar recargaremos la app y volveremos a esta pestaña con los datos releídos desde la hoja, para que no queden filas duplicadas."
                });
                setPendingTab("admin", hash, "angeles");
                window.location.reload();
            } catch (e) {
                setBusyOverlay(false);
                await showNoticeModal({
                    variant: "error",
                    title: "No se pudo guardar la tabla",
                    text: e.message || "Error al guardar. Revisa la conexión con el Emisor y vuelve a intentarlo."
                });
            } finally {
                admSaveAngelesInFlight = false;
                if (btn) btn.disabled = false;
                if (addBtn) addBtn.disabled = false;
            }
        });

        document.getElementById("adm-run-queue-now")?.addEventListener("click", async () => {
            if (!resolved) return;
            const pass = window.prompt("Contraseña admin (ejecución de emergencia):") || "";
            if (!pass.trim()) return;
            await withLocalPanelLoading(document.querySelector('[data-adpanel="maint"]'), async () => {
                const res = await api.postSender(resolved.sender_exec_url, resolved.secret, { action: "admin_run_queue_now", password: pass });
                const d = res.data || res;
                if (d.started != null) {
                    showMessage(
                        d.started
                            ? `Envío en curso: ${d.queued || 0} mensaje(s) en cola. Salen uno a uno, con unos minutos entre cada uno; refresca la tabla para ver el avance.`
                            : "No hay mensajes en cola para enviar.",
                        "success",
                        11000
                    );
                } else {
                    showMessage(`Cola ejecutada. Enviados: ${d.sent || 0}. Errores: ${d.errors || 0}.`, "success", 9000);
                }
                await loadPendientes();
            });
        });

        let allPendRows = [];

        function renderPendientesTable() {
            const tb = document.querySelector("#adm-pend-table tbody");
            if (!tb) return;
            const wFilter = (document.getElementById("adm-filter-week")?.value || "").toLowerCase();
            const aFilter = (document.getElementById("adm-filter-angel")?.value || "").toLowerCase();
            const anFilter = (document.getElementById("adm-filter-angelado")?.value || "").toLowerCase();

            const filtered = allPendRows.filter(r => {
                if (wFilter && String(r.week).toLowerCase() !== wFilter) return false;
                if (aFilter && String(r.angel).toLowerCase().indexOf(aFilter) === -1) return false;
                if (anFilter && String(r.angelado).toLowerCase().indexOf(anFilter) === -1) return false;
                return true;
            });

            tb.innerHTML = filtered
                .map((r) => {
                    const st = String(r.status || "");
                    const btnDel = `<button type="button" class="angels-btn angels-btn--sm angels-btn--danger adm-delete-row" data-row="${r.row_index}">Eliminar</button>`;
                    const btnEmerg = admEmergAvailable
                        ? `<button type="button" class="angels-btn angels-btn--sm adm-emerg-row" data-row="${r.row_index}" title="Envía este mensaje otra vez desde angelessecretos@chinopcmaster.com">Envío Alterno</button>`
                        : "";
                    const prev = emergSentFor(r);
                    /* Los envíos automáticos por Sistema ya se ven en el estado; la nota es para los manuales. */
                    const emergNote = prev && prev.origen !== "automático"
                        ? `<small title="Enviado otra vez desde angelessecretos@chinopcmaster.com">${angIcon("buzon")} Envío Alterno hecho${
                              prev.sent_at ? ` · ${esc(formatTimestampLabel(prev.sent_at))}` : ""
                          }</small>`
                        : "";
                    return `<tr><td>${esc(weekDisplayLabel(r.week))}</td><td>${esc(r.angel)}</td><td>${esc(r.angelado)}</td><td>${pendStatusHtml(r)}${emergNote}</td><td><div style="display:flex;gap:8px;">${btnEmerg}${btnDel}</div></td></tr>`;
                })
                .join("");
        }

        /* Envío Alterno (desde angelessecretos@): lo hace el Maestro (cuenta con el alias angelessecretos@), igual para todos los proyectos. */
        let admEmergAvailable = true;
        let admEmergLog = [];

        function emergSentFor(r) {
            const hits = admEmergLog.filter(
                (x) =>
                    String(x.week) === String(r.week) &&
                    String(x.angel) === String(r.angel) &&
                    (!x.angelado || !r.angelado || String(x.angelado) === String(r.angelado))
            );
            return hits.length ? hits[hits.length - 1] : null;
        }

        async function loadEmergencyLog() {
            try {
                const res = await api.postMaster({
                    action: "emergency_log",
                    ...adminMasterAuth()
                });
                const d = res.data || res;
                admEmergLog = d.rows || [];
                admEmergAvailable = true;
                const hint = document.getElementById("adm-emerg-hint");
                if (hint) hint.hidden = false;
                const warn = document.getElementById("adm-emerg-alias-warn");
                if (warn) {
                    warn.hidden = d.alias_ok !== false;
                    warn.textContent =
                        " Por ahora no está disponible: el Maestro todavía no tiene angelessecretos@chinopcmaster.com en «Enviar correo como».";
                }
            } catch (e) {
                admEmergLog = [];
                // Maestro sin la acción todavía: se ocultan los botones para no confundir al organizador.
                admEmergAvailable = !/no reconocida/i.test(String(e && e.message ? e.message : e));
                const hint = document.getElementById("adm-emerg-hint");
                if (hint) hint.hidden = !admEmergAvailable;
            }
        }

        async function sendEmergency(row) {
            const angel = String(row.angel || "");
            const angelado = String(row.angelado || "");
            const prev = emergSentFor(row);
            const ok = window.confirm(
                `Envío Alterno: se enviará otra vez desde angelessecretos@chinopcmaster.com\n\n` +
                    `Semana: ${weekDisplayLabel(row.week)}\nDe: ${angel}\nPara: ${angelado || "—"} (correo de la tabla Ángeles)` +
                    (prev ? `\n\nOjo: este mensaje ya tuvo un Envío Alterno antes.` : "")
            );
            if (!ok) return;
            let d;
            try {
                // El Maestro toma el HTML, el asunto y el correo del Emisor del proyecto: aquí solo va qué mensaje.
                const res = await api.postMaster(
                    {
                        action: "emergency_send",
                        ...adminMasterAuth(),
                        week: row.week,
                        angel,
                        angelado
                    },
                    { noRetry: true, timeoutMs: 90000 }
                );
                d = res.data || res;
            } catch (e) {
                const unsure = api.isUnconfirmedError && api.isUnconfirmedError(e);
                await showNoticeModal({
                    variant: "error",
                    title: unsure ? "Envío Alterno sin confirmar" : "No se pudo hacer el Envío Alterno",
                    text: unsure
                        ? "No llegó la respuesta del Maestro; el correo pudo haberse enviado. Refresca la tabla antes de volver a intentarlo."
                        : e.message || "Error en el Envío Alterno.",
                    detail: e.detail || ""
                });
                return;
            }
            showMessage(`Envío Alterno hecho${d && d.to ? `: ${d.to}` : ""} desde angelessecretos@chinopcmaster.com.`, "success", 9000);
        }

        async function loadPendientes() {
            if (!resolved) return;
            const [res] = await Promise.all([
                api.postSender(resolved.sender_exec_url, resolved.secret, {
                    action: "list_pendientes"
                }),
                loadEmergencyLog()
            ]);
            allPendRows = res.data?.rows || res.rows || [];

            const selW = document.getElementById("adm-filter-week");
            if (selW && selW.options.length <= 1) {
                const weeks = [...new Set(allPendRows.map((r) => r.week))].sort(
                    (a, b) => weekNumFromKey(b) - weekNumFromKey(a)
                );
                selW.innerHTML =
                    '<option value="">Todas</option>' +
                    weeks
                        .map((w) => `<option value="${escAttr(w)}">${esc(weekDisplayLabel(w))}</option>`)
                        .join("");
            }
            
            renderPendientesTable();
        }

        ["adm-filter-week", "adm-filter-angel", "adm-filter-angelado"].forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("input", renderPendientesTable);
                el.addEventListener("change", renderPendientesTable);
            }
        });

        document.getElementById("adm-reload-pend")?.addEventListener("click", () => withLocalPanelLoading(document.querySelector('[data-adpanel="maint"]'), loadPendientes));
        
        document.querySelector("#adm-pend-table")?.addEventListener("click", async (e) => {
            if (!resolved) return;

            const btnEmerg = e.target.closest(".adm-emerg-row");
            if (btnEmerg) {
                const rowIx = String(btnEmerg.getAttribute("data-row"));
                const row = allPendRows.find((r) => String(r.row_index) === rowIx);
                if (!row) return;
                const panel = document.querySelector('[data-adpanel="maint"]');
                await withLocalPanelLoading(panel, async () => {
                    try {
                        await sendEmergency(row);
                    } catch (err) {
                        await showNoticeModal({ variant: "error", text: err.message || "Error", detail: err.detail || "" });
                    }
                    await loadEmergencyLog();
                    renderPendientesTable();
                });
                return;
            }

            const btnDel = e.target.closest(".adm-delete-row");
            if (btnDel) {
                if (!window.confirm("¿Seguro que deseas eliminar este mensaje? Esta acción no se puede deshacer.")) return;
                const rowIx = btnDel.getAttribute("data-row");
                await withLocalPanelLoading(document.querySelector('[data-adpanel="maint"]'), async () => {
                    await api.postSender(resolved.sender_exec_url, resolved.secret, { 
                        action: "admin_delete_pending",
                        row_index: rowIx
                    });
                    showMessage("Mensaje eliminado.", "success");
                    await loadPendientes();
                });
            }
        });

        return (async () => {
            try {
                resolved = await resolveProject(api, hash, "a");
                const hasSession = !resolved.relay || Boolean(api.sessionToken && api.sessionToken(hash));
                if (isAdminUnlocked(hash) && hasSession) {
                    gate.hidden = true;
                    app.hidden = false;
                    await loadAdminDesign();
                    if (bootAdminTab) {
                        document.querySelector('[data-adtab="' + bootAdminTab + '"]')?.click();
                    }
                }
            } catch (e) {
                if (e && e.code === "SESSION_EXPIRED") {
                    showAdminGate(e.message);
                    return;
                }
                showMessage(e.message || "No se pudo resolver el enlace", "error");
            }
        })();
    }

    window.initAngelsApp = initAngelsApp;
})();
