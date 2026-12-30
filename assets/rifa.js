/**
 * Sistema de Rifa multi-proyecto — hub (#rifa) + rifa de quien la organiza (#r/<hash>)
 *
 * El link #r/<hash> es una mini app pensada para el teléfono: asistente de primera vez,
 * números, compradores, compartir (imagen + mensaje) y ajustes. El estilo elegido, el
 * asistente y el mensaje se guardan dentro de banner_json, así no hace falta tocar el
 * Apps Script para guardarlos.
 */
(function () {
    const MASTER_PIN_KEY = "cpm_rifa_master_pin";
    const DEFAULT_ICON = {
        whatsapp: "imagenes/WhatsApp Icon.png",
        sinpe: "imagenes/SINPE Icon.png",
        tomado: "imagenes/Tomado.png"
    };

    const BANNER_FONT_OPTIONS = [
        { value: "Inter, sans-serif", label: "Inter" },
        { value: "Montserrat, sans-serif", label: "Montserrat" },
        { value: "Poppins, sans-serif", label: "Poppins" },
        { value: "Roboto, sans-serif", label: "Roboto" },
        { value: "'Open Sans', sans-serif", label: "Open Sans" },
        { value: "Lato, sans-serif", label: "Lato" },
        { value: "Nunito, sans-serif", label: "Nunito" },
        { value: "Raleway, sans-serif", label: "Raleway" },
        { value: "'Source Sans 3', sans-serif", label: "Source Sans 3" },
        { value: "Orbitron, sans-serif", label: "Orbitron" },
        { value: "'Roboto Mono', monospace", label: "Roboto Mono" },
        { value: "'Playfair Display', serif", label: "Playfair Display" },
        { value: "Merriweather, serif", label: "Merriweather" },
        { value: "Georgia, serif", label: "Georgia" }
    ];

    const TYPO_KEYS = [
        "titulo",
        "premio1",
        "premio2",
        "premio3",
        "precio",
        "modalidadFecha",
        "whatsapp",
        "sinpe"
    ];

    // Título y manifest del sitio: la rifa los cambia para su acceso directo y se restauran al salir
    const SITIO_TITULO = document.title;
    const SITIO_MANIFEST = document.querySelector('link[rel="manifest"]')?.getAttribute("href") || "site.webmanifest";

    function restaurarSitio() {
        document.title = SITIO_TITULO;
        const link = document.querySelector('link[rel="manifest"]');
        if (link) link.setAttribute("href", SITIO_MANIFEST);
    }

    let showMessage = (msg) => console.log(msg);
    let navigateHome = () => {
        window.location.hash = "";
        window.location.reload();
    };
    let api = null;
    let mode = "hub";
    let adminHash = "";
    let project = null;
    /** @type {Record<string,{estado:string,nombre:string,telefono:string,contacto:string,rev:string,precio_venta:number,vendido_en:string,pagado_en:string,op:string}>} */
    let datos = {};
    /** Solo quien organiza una rifa grupal: [{id,nombre,whatsapp,hash,activo}]; null = no aplica. */
    let vendedores = null;
    let filtroVendio = "todos";
    let vendOcupado = false;
    let vendOp = null; // { firma, op } del último «Agregar vendedor» sin confirmar
    let entregaOp = null; // { firma, op } de la última entrega sin confirmar
    let seleccion = new Set();
    let rngBusy = false;
    let rngOp = null; // { premio, op } del sorteo sin confirmar
    let rngTimer = 0;
    let bannerBusy = false;

    /* Guardado de números */
    let guardando = false;
    let pendiente = null; // última petición sin confirmar: { firma, op }
    let ultimoCambio = null; // para «Deshacer»: { hash, nums, antes, revs }
    let hashAbierto = ""; // enlace de la rifa abierta (botón Atrás)
    let nivelVisto = 0; // capas anotadas en el historial
    let bienvenidaVista = false;
    const opsSinConfirmar = new Set();
    let hoja = null; // hoja del número: { modo, nums, vistas, mixta, choque, deBarra }
    let borrador = null; // datos del comprador mientras elige otro número

    /* Actualización automática */
    let version = ""; // huella del servidor; vacía = servidor sin actualización automática
    let epoca = 0; // cambia con cada guardado o cambio de rifa
    let generacion = 0; // cambia con cada rifa que se abre
    let vigilando = false;
    let hashVigilado = "";
    let raizVigilada = null;
    let temporizador = 0;
    let consultando = false;
    let ultimaConsulta = 0;
    let ultimoToque = 0;
    let fallos = 0;
    let globalesListos = false;
    let huellaCfg = "";

    function $(id) {
        return document.getElementById(id);
    }

    /* La llave maestra vive solo en esta pestaña; se borra la copia permanente de versiones anteriores. */
    try {
        localStorage.removeItem(MASTER_PIN_KEY);
    } catch (e) {
        /* ignore */
    }

    function getMasterPin() {
        try {
            return String(sessionStorage.getItem(MASTER_PIN_KEY) || "").trim();
        } catch (e) {
            return "";
        }
    }

    function setMasterPin(v) {
        try {
            sessionStorage.setItem(MASTER_PIN_KEY, String(v || "").trim());
        } catch (e) {
            /* ignore */
        }
    }

    function defaultTypography(baseFont) {
        const f = baseFont || "Inter, sans-serif";
        return {
            titulo: { size: 56, font: f },
            premio1: { size: 36, font: f },
            premio2: { size: 30, font: f },
            premio3: { size: 30, font: f },
            precio: { size: 40, font: f },
            modalidadFecha: { size: 26, font: f },
            whatsapp: { size: 30, font: f },
            sinpe: { size: 30, font: f }
        };
    }

    function defaultBanner() {
        const font = "Inter, sans-serif";
        return {
            bg: { color1: "#EEEEEE", color2: "#EEEEEE", gradient: false, orient: "to bottom" },
            font,
            head: { mode: "text", title: "", logoUrl: "" },
            typography: defaultTypography(font),
            textColors: {
                titulo: "#222222",
                premio1: "#222222",
                premio2: "#444444",
                premio3: "#444444",
                costo: "#222222",
                modalidadFecha: "#444444",
                whatsapp: "#222222",
                sinpe: "#222222"
            },
            numberColors: {
                disponibleText: "#222222",
                disponibleBg: "#FFFFFF",
                tomadoText: "#777777",
                tomadoBg: "#DDDDDD"
            },
            icons: {
                whatsapp: { enabled: true, url: "" },
                sinpe: { enabled: true, url: "" },
                tomado: { enabled: false, url: "" }
            }
        };
    }

    function clampBannerPx(n, fallback) {
        const v = Number(n);
        if (!Number.isFinite(v)) return fallback;
        return Math.min(400, Math.max(8, Math.round(v)));
    }

    function mergeTypography(rawTypo, legacyFont, defaults) {
        const baseFont = legacyFont || defaults.titulo.font;
        const out = defaultTypography(baseFont);
        TYPO_KEYS.forEach((key) => {
            const src = rawTypo && typeof rawTypo === "object" ? rawTypo[key] : null;
            if (!src || typeof src !== "object") {
                out[key] = {
                    size: defaults[key].size,
                    font: baseFont
                };
                return;
            }
            out[key] = {
                size: clampBannerPx(src.size, defaults[key].size),
                font: String(src.font || baseFont || defaults[key].font)
            };
        });
        return out;
    }

    /** Campos de los diseños terminados. Sin ellos la imagen es la clásica y no se agrega nada. */
    function estiloDe(b) {
        if (b?.estilo !== "moderno") return {};
        return { estilo: b.estilo, celda: b.celda || "cuadro", marca: b.marca || "tachado", paleta: b.paleta || "" };
    }

    function mergeBanner(raw) {
        const d = defaultBanner();
        if (!raw || typeof raw !== "object") return d;
        const font = raw.font || d.font;
        return {
            ...estiloDe(raw),
            bg: Object.assign({}, d.bg, raw.bg || {}),
            font,
            head: Object.assign({}, d.head, raw.head || {}),
            typography: mergeTypography(raw.typography, font, d.typography),
            textColors: Object.assign({}, d.textColors, raw.textColors || {}),
            numberColors: Object.assign({}, d.numberColors, raw.numberColors || {}),
            icons: {
                whatsapp: Object.assign({}, d.icons.whatsapp, (raw.icons && raw.icons.whatsapp) || {}),
                sinpe: Object.assign({}, d.icons.sinpe, (raw.icons && raw.icons.sinpe) || {}),
                tomado: Object.assign({}, d.icons.tomado, (raw.icons && raw.icons.tomado) || {})
            }
        };
    }

    function ensureFontSelectOptions(sel, currentValue) {
        if (!sel) return;
        const value = String(currentValue || "Inter, sans-serif");
        if (!sel.options.length) {
            BANNER_FONT_OPTIONS.forEach((opt) => {
                const o = document.createElement("option");
                o.value = opt.value;
                o.textContent = opt.label;
                sel.appendChild(o);
            });
        }
        const exists = Array.from(sel.options).some((o) => o.value === value);
        if (!exists && value) {
            const o = document.createElement("option");
            o.value = value;
            o.textContent = value.split(",")[0].replace(/['"]/g, "");
            sel.appendChild(o);
        }
        sel.value = value;
    }

    /** Los ceros de Georgia parecen letras «o»: precio, teléfonos y cantidades van en Inter. */
    function letraCifras(font) {
        return /Georgia/.test(font) ? "Inter, sans-serif" : font;
    }

    function typoOf(b, key) {
        const t = b?.typography?.[key];
        const d = defaultTypography(b?.font)[key];
        return {
            size: clampBannerPx(t?.size, d.size),
            font: String(t?.font || b?.font || d.font)
        };
    }

    function validateFechaModalidad(modalidad, fechaIso) {
        const mod = String(modalidad || "").trim();
        const f = String(fechaIso || "").trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return "Fecha inválida.";
        const [y, m, d] = f.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        if (Number.isNaN(dt.getTime())) return "Fecha inválida.";
        const day = dt.getDay();
        if (mod === "Chances" && day !== 2 && day !== 5) {
            return "Chances juega solo martes y viernes.";
        }
        if (mod === "Loteria Nacional" && day !== 0) {
            return "La Lotería Nacional juega solo domingos.";
        }
        return "";
    }

    function fechaHint(modalidad) {
        if (modalidad === "Chances") return "Debe ser martes o viernes · 7:30 p.m.";
        if (modalidad === "Loteria Nacional") return "Debe ser domingo · 7:30 p.m.";
        return "Cualquier fecha: la app saca el ganador.";
    }

    function formatColonPrice(value) {
        let s = String(value == null ? "" : value).trim();
        s = s.replace(/^[₡\s]+/g, "").replace(/₡/g, "").trim();
        if (!s) return "₡";
        return "₡" + s;
    }

    function wirePrecioInput(el) {
        if (!el || el.dataset.colonWired === "1") return;
        el.dataset.colonWired = "1";
        const sync = () => {
            const start = el.selectionStart;
            const before = el.value;
            el.value = formatColonPrice(el.value);
            if (document.activeElement === el && typeof start === "number") {
                const delta = el.value.length - before.length;
                const pos = Math.max(1, start + delta);
                try {
                    el.setSelectionRange(pos, pos);
                } catch (e) {
                    /* ignore */
                }
            }
        };
        el.addEventListener("input", sync);
        el.addEventListener("blur", () => {
            el.value = formatColonPrice(el.value);
            if (el.value === "₡") el.value = "";
        });
        if (el.value) el.value = formatColonPrice(el.value);
    }

    function adminLink(hash) {
        const h = String(hash || "").trim();
        try {
            const u = new URL(window.location.href);
            u.hash = "";
            // Entrada SPA: si estamos en una ruta .html distinta, preferir index.html en la misma carpeta
            let path = u.pathname || "/";
            if (/\.html$/i.test(path) && !/index\.html$/i.test(path)) {
                path = path.replace(/[^/]+$/, "index.html");
            }
            u.pathname = path;
            return `${u.origin}${u.pathname}${u.search}#r/${h}`;
        } catch (e) {
            const base = String(window.location.href || "").split("#")[0];
            return `${base}#r/${h}`;
        }
    }

    const ICON_OPEN =
        '<svg class="rifa-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
    const ICON_COPY =
        '<svg class="rifa-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9h11v11H9zM15 5V4H4v11h1"/></svg>';
    const ICON_ARCHIVE =
        '<svg class="rifa-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18v4H3zM5 8v12h14V8M12 11v6M9 14.5l3 3 3-3"/></svg>';
    const ICON_CALENDAR =
        '<svg class="rifa-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v16H4zM4 10h16M8 3v4M16 3v4"/></svg>';
    const ICON_EDIT =
        '<svg class="rifa-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>';
    const ICON_TRASH =
        '<svg class="rifa-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            showMessage("Link copiado.", "success");
        } catch (e) {
            window.prompt("Copia este link:", text);
        }
    }

    function numerosFromApi(list) {
        const map = {};
        const fila = (row) => ({
            estado: row.estado || "Disponible",
            nombre: String(row.nombre || ""),
            telefono: String(row.telefono || ""),
            contacto: String(row.contacto || ""),
            rev: String(row.rev || ""),
            precio_venta: Number(row.precio_venta) || 0,
            vendido_en: row.vendido_en || "",
            pagado_en: row.pagado_en || "",
            op: String(row.op || ""),
            vendedor: String(row.vendedor || ""),
            dinero: String(row.dinero || "")
        });
        (list || []).forEach((row) => {
            map[numTxt(row.numero != null ? row.numero : "")] = fila(row);
        });
        // En las de 1 000 la respuesta omite los libres sin nada guardado
        todosLosNumeros().forEach((n) => {
            if (!map[n]) map[n] = fila({});
        });
        return map;
    }

    /* ---------- Cantidad de números: 100 (00–99) o 1 000 (000–999) ---------- */
    function esMil(p = project) {
        return p?.cantidad_numeros === 1000;
    }

    function totalNumeros(p = project) {
        return esMil(p) ? 1000 : 100;
    }

    /** El número como se escribe en la rifa abierta: 2 o 3 cifras, sin recortar. "" sigue siendo "". */
    function numTxt(n) {
        const s = String(n);
        return s && s.padStart(esMil() ? 3 : 2, "0");
    }

    function todosLosNumeros() {
        return Array.from({ length: totalNumeros() }, (_, i) => numTxt(i));
    }

    /** Miles con espacio, como en los montos. */
    function miles(n) {
        return colones(n).slice(1);
    }

    /** 1 000 números con Chances o Lotería: el ganador sale del resultado oficial. */
    function conLoteria(p = project) {
        return esMil(p) && (p.modalidad === "Chances" || p.modalidad === "Loteria Nacional");
    }

    const REGLA_LOTERIA = "Gana el número más la última cifra de la serie";

    function textoSinPagar() {
        return project?.sin_ganador === "nadie"
            ? "Si nadie pagó el número ganador, el premio queda sin ganador."
            : "Si nadie pagó el número ganador, la app saca un ganador entre los pagados.";
    }

    /** Textos y controles que cambian con la cantidad de números. */
    function pintarCantidad() {
        const mil = esMil();
        const raiz = $("rifa-admin");
        raiz.querySelectorAll("[data-solo-100]").forEach((el) => (el.hidden = mil));
        raiz.querySelectorAll("[data-solo-mil]").forEach((el) => (el.hidden = !mil));
    }

    function countStats() {
        let disponible = 0;
        let reservado = 0;
        let pagado = 0;
        let ajeno = 0; // vendido por otra persona (enlace de vendedor)
        Object.keys(datos).forEach((k) => {
            const e = datos[k].estado;
            if (e === "Reservado") reservado++;
            else if (e === "Pagado") pagado++;
            else if (e === "Vendido") ajeno++;
            else disponible++;
        });
        return { disponible, reservado, pagado, ajeno };
    }

    function updateStatsUI() {
        const s = countStats();
        document.querySelectorAll("[data-stat]").forEach((el) => {
            const key = el.getAttribute("data-stat");
            if (key && s[key] != null) el.textContent = miles(s[key]);
        });
    }

    /** Solo lo que viene del servidor o de la conexión se muestra tal cual; lo demás queda en consola. */
    function mensajeError(e) {
        if (e?.code || e?.tipo) return e.message;
        console.error(e);
        return "No se pudo completar. Intente de nuevo.";
    }

    /** Espera a que dejen de teclear; Enter busca de una vez. */
    function alEscribir(input, fn, conEspera = () => true) {
        if (!input) return;
        let t = 0;
        input.addEventListener("input", () => {
            clearTimeout(t);
            const gen = generacion;
            if (!conEspera()) return fn();
            t = setTimeout(() => gen === generacion && fn(), 150);
        });
        input.addEventListener("keydown", (ev) => {
            if (ev.key !== "Enter") return;
            clearTimeout(t);
            fn();
        });
    }

    function finalizeSplash(ok) {
        const app = $("rifa-app");
        const splash = $("rifa-splash");
        if (!app) return;
        app.classList.remove("rifa-booting");
        app.classList.add("rifa-ready");
        app.classList.toggle("rifa-init-error", !ok);
        if (splash) splash.setAttribute("aria-busy", "false");
        window.setTimeout(() => {
            app.classList.add("rifa-splash-done");
        }, 1500);
    }

    /* ========== HUB ========== */
    let hubProjects = [];
    let hubArchiveSupported = false;
    let hubTipoSupported = null; // null = aún no se sabe (falta cargar la lista)
    let hubMilSupported = null; // rifas de 1 000 números: Apps Script v9
    const hubConvirtiendo = new Set();
    let hubListView = "activas";

    function showHubPane(view) {
        document.querySelectorAll(".hub-nav-btn[data-hub-view]").forEach((b) => {
            b.classList.toggle("is-active", b.getAttribute("data-hub-view") === view);
        });
        document.querySelectorAll(".rifa-hub-pane").forEach((p) => {
            const match = p.getAttribute("data-hub-pane") === view;
            p.hidden = !match;
        });
        if (view === "nuevo") quitarCreada();
        if (view === "lista") void loadProjectsTable();
    }

    /** «+ Nuevo» siempre empieza con el formulario. */
    function quitarCreada() {
        $("rifa-new-form")?.classList.remove("is-creada");
        if ($("rifa-new-result")) $("rifa-new-result").hidden = true;
    }

    function showHubList(view) {
        hubListView = view === "archivadas" ? "archivadas" : "activas";
        document.querySelectorAll("[data-hub-list]").forEach((b) => {
            const on = b.getAttribute("data-hub-list") === hubListView;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-selected", String(on));
        });
        document.querySelectorAll("[data-hub-list-pane]").forEach((p) => {
            p.hidden = p.getAttribute("data-hub-list-pane") !== hubListView;
        });
        const warn = $("rifa-hub-archive-warning");
        if (warn) warn.hidden = !(hubListView === "archivadas" && !hubArchiveSupported && hubProjects.length);
    }

    function syncPremioFields(selectId, attr) {
        const n = Number($(selectId)?.value) || 1;
        document.querySelectorAll(`[${attr}]`).forEach((el) => {
            const idx = Number(el.getAttribute(attr));
            el.hidden = idx > n;
        });
    }

    function hoyIso() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    function sumarDias(iso, dias) {
        const f = String(iso || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return "";
        const [y, m, d] = f.split("-").map(Number);
        const dt = new Date(y, m - 1, d + Number(dias || 0));
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    }

    /**
     * Al crear la rifa solo se elige la hoja y el archivado; lo demás lo llena el cliente en el
     * asistente. El Apps Script exige premio, modalidad y fecha válidos para crearla, así que se
     * guardan estos valores de relleno y se reconocen como «falta configurar».
     */
    const PREMIO_PENDIENTE = "Por definir";

    function configIncompleta(p) {
        if (!p) return false;
        const premio = String(p.premio_1 || "").trim();
        return (
            !premio ||
            premio === PREMIO_PENDIENTE ||
            !String(p.precio || "").replace(/\D/g, "") ||
            String(p.sinpe || "").replace(/\D/g, "").length < 8
        );
    }

    /**
     * «Una semana después del sorteo»: al crear la rifa todavía no hay sorteo, así que se guarda
     * esta fecha marcadora (el Apps Script la acepta y nunca vence). Cuando el cliente elige el
     * sorteo, se reemplaza por sorteo + 7 días: lo hace el hub al cargar la lista y, desde la
     * versión con ese cambio, también el Apps Script al guardar el asistente.
     */
    const ARCHIVO_SEMANA = "2099-12-31";
    const DIAS_ARCHIVO = 7;

    function archivoPendiente(p) {
        return String(p?.fecha_archivo || "").slice(0, 10) === ARCHIVO_SEMANA;
    }

    /** Fecha real de archivado para un sorteo: una semana después, nunca antes de hoy. */
    function archivoDeSorteo(fechaSorteo) {
        const f = sumarDias(fechaSorteo, DIAS_ARCHIVO);
        return f && f >= hoyIso() ? f : hoyIso();
    }

    /** Fecha de archivado elegida en «Nueva rifa»: "" = sin fecha. */
    function fechaArchivoNueva() {
        return ($("rifa-new-archivo-modo")?.value || "semana") === "none" ? "" : ARCHIVO_SEMANA;
    }

    function syncNuevaArchivo() {
        const hint = $("rifa-new-archivo-hint");
        if (!hint) return;
        hint.textContent =
            ($("rifa-new-archivo-modo")?.value || "semana") === "none"
                ? "Quedará activa hasta que la archives a mano."
                : "Se archiva al terminar el día, una semana después del sorteo que elija el cliente.";
    }

    function tipoTexto(tipo) {
        return tipo === "grupal" ? "Grupal" : "Individual";
    }

    /** Se oculta solo si se comprobó que el Apps Script es anterior a la versión 4. */
    /** Lo que se cobra por cada rifa, según la cantidad de números y el tipo. */
    const PRECIOS_RIFA = {
        100: { individual: 2000, grupal: 5000 },
        1000: { individual: 10000, grupal: 15000 }
    };

    function pintarPreciosNueva() {
        const mil = hubMilSupported !== false && !!document.querySelector('input[name="rifa-new-cantidad"][value="1000"]:checked');
        document.querySelectorAll("[data-precio-tipo]").forEach((el) => {
            el.textContent = colones(PRECIOS_RIFA[mil ? 1000 : 100][el.dataset.precioTipo]);
        });
    }

    function syncNuevaTipo() {
        const field = $("rifa-new-tipo-field");
        if (field) field.hidden = hubTipoSupported === false;
        const cantidad = $("rifa-new-cantidad-field");
        if (cantidad) cantidad.hidden = hubMilSupported === false;
        pintarPreciosNueva();
    }

    /** Texto corto de cuándo se archiva, para la lista del hub. */
    function archivoCorto(p) {
        if (archivoPendiente(p)) return "1 semana después del sorteo";
        return p.fecha_archivo || "";
    }

    function sorteoCorto(p) {
        if (configIncompleta(p)) return "—";
        const mod = p.modalidad === "RNG" ? "App" : p.modalidad === "Loteria Nacional" ? "Lotería" : p.modalidad || "";
        return `${mod}${p.fecha_sorteo ? " · " + p.fecha_sorteo : ""}`;
    }

    function premiosCorto(p) {
        if (configIncompleta(p)) return "Esperando que el cliente la configure";
        return [p.premio_1, p.premio_2, p.premio_3]
            .filter(Boolean)
            .slice(0, p.cantidad_premios || 1)
            .join(" · ");
    }

    function renderHubTables() {
        const tbody = $("rifa-projects-tbody");
        const tArch = $("rifa-archived-tbody");
        const activas = hubProjects.filter((p) => p.activo && !p.vencida);
        const archivadas = hubProjects.filter((p) => !p.activo || p.vencida);
        const cA = $("rifa-count-activas");
        const cR = $("rifa-count-archivadas");
        if (cA) cA.textContent = String(activas.length);
        if (cR) cR.textContent = hubArchiveSupported ? String(archivadas.length) : "";

        if (tbody) {
            if (!activas.length) {
                tbody.innerHTML = '<tr><td colspan="8" class="rifa-muted">Aún no hay rifas activas. Usa + Nuevo.</td></tr>';
            } else {
                tbody.innerHTML = "";
                activas.forEach((p) => {
                    const tr = document.createElement("tr");
                    const link = adminLink(p.hash_admin);
                    const vig = p.fecha_archivo
                        ? `<span class="rifa-vig">${escapeHtml(archivoCorto(p))}</span>`
                        : '<span class="rifa-muted">Sin fecha</span>';
                    const pasar =
                        hubTipoSupported && p.tipo !== "grupal"
                            ? `<button type="button" class="rifa-btn rifa-btn--sm" data-grupal-id="${escapeAttr(p.project_id)}"${hubConvirtiendo.has(p.project_id) ? " disabled" : ""}>Pasar a grupal</button>`
                            : "";
                    tr.innerHTML = `
                        <td><strong>${escapeHtml(p.sheet_name)}</strong><br/><span class="rifa-muted">${escapeHtml(p.nombre_display || "")}</span></td>
                        <td>
                            <div class="rifa-link-actions">
                                <span>${tipoTexto(p.tipo)}${esMil(p) ? " · 1 000 números" : ""}</span>
                                ${pasar}
                            </div>
                        </td>
                        <td>${escapeHtml(premiosCorto(p))}</td>
                        <td>
                            <div class="rifa-link-actions">
                                <span>${escapeHtml(sorteoCorto(p))}</span>
                                ${configIncompleta(p) ? "" : `<button type="button" class="rifa-icon-btn" data-sorteo-id="${escapeAttr(p.project_id)}" title="Cambiar el sorteo (el cliente no puede)" aria-label="Cambiar el sorteo">${ICON_EDIT}</button>`}
                            </div>
                        </td>
                        <td>${escapeHtml(p.precio)}</td>
                        <td>
                            <div class="rifa-link-actions">
                                ${vig}
                                ${hubArchiveSupported ? `<button type="button" class="rifa-icon-btn" data-vigencia-id="${escapeAttr(p.project_id)}" title="Cambiar fecha de archivado" aria-label="Cambiar fecha de archivado">${ICON_CALENDAR}</button>` : ""}
                            </div>
                        </td>
                        <td>
                            <div class="rifa-link-actions">
                                <a class="rifa-icon-btn rifa-icon-btn--primary" href="${escapeAttr(link)}" target="_blank" rel="noopener noreferrer" data-external="1" title="Abrir la rifa en otra pestaña" aria-label="Abrir rifa">${ICON_OPEN}</a>
                                <button type="button" class="rifa-btn rifa-btn--sm rf-copiar" data-copy-link="${escapeAttr(link)}">${ICON_COPY} Copiar link</button>
                            </div>
                        </td>
                        <td>
                            <div class="rifa-link-actions">
                                <button type="button" class="rifa-icon-btn rifa-icon-btn--warn" data-archive-id="${escapeAttr(p.project_id)}" title="Archivar ahora" aria-label="Archivar">${ICON_ARCHIVE}</button>
                                ${hubArchiveSupported ? "" : `<button type="button" class="rifa-icon-btn rifa-icon-btn--danger" data-del-id="${escapeAttr(p.project_id)}" title="Eliminar permanentemente" aria-label="Eliminar">${ICON_TRASH}</button>`}
                            </div>
                        </td>`;
                    tbody.appendChild(tr);
                });
            }
        }

        if (tArch) {
            if (!hubArchiveSupported) {
                tArch.innerHTML = '<tr><td colspan="6" class="rifa-muted">Disponible con la versión 2 del Apps Script.</td></tr>';
            } else if (!archivadas.length) {
                tArch.innerHTML = '<tr><td colspan="6" class="rifa-muted">No hay rifas archivadas.</td></tr>';
            } else {
                tArch.innerHTML = "";
                archivadas.forEach((p) => {
                    const tr = document.createElement("tr");
                    const motivo = p.fecha_archivo
                        ? `Venció el ${escapeHtml(p.fecha_archivo)}`
                        : "Archivada a mano";
                    tr.innerHTML = `
                        <td><strong>${escapeHtml(p.sheet_name)}</strong><br/><span class="rifa-muted">${escapeHtml(p.nombre_display || "")}</span></td>
                        <td>${tipoTexto(p.tipo)}${esMil(p) ? " · 1 000 números" : ""}</td>
                        <td>${escapeHtml(premiosCorto(p))}</td>
                        <td>${escapeHtml(sorteoCorto(p))}</td>
                        <td>${motivo}</td>
                        <td>
                            <div class="rifa-link-actions">
                                <button type="button" class="rifa-btn rifa-btn--sm rifa-btn--primary" data-reactivate-id="${escapeAttr(p.project_id)}">Reactivar</button>
                                <button type="button" class="rifa-icon-btn rifa-icon-btn--danger" data-del-id="${escapeAttr(p.project_id)}" title="Eliminar permanentemente" aria-label="Eliminar">${ICON_TRASH}</button>
                            </div>
                        </td>`;
                    tArch.appendChild(tr);
                });
            }
        }
        showHubList(hubListView);
    }

    async function loadProjectsTable() {
        const tbody = $("rifa-projects-tbody");
        if (!tbody) return;
        const pin = getMasterPin() || $("rifa-master-pin")?.value || "";
        if (!pin) {
            hubTipoSupported = null;
            hubMilSupported = null;
            syncNuevaTipo();
            tbody.innerHTML =
                '<tr><td colspan="8" class="rifa-muted">Guarda la Llave Maestra para listar proyectos.</td></tr>';
            return;
        }
        tbody.innerHTML = '<tr><td colspan="8" class="rifa-muted">Cargando…</td></tr>';
        try {
            const res = await api.post({ action: "super_list_projects", masterPin: pin, include_inactive: true });
            hubProjects = res.data?.projects || res.projects || [];
            // La versión 1 del Apps Script ignora include_inactive y no informa archive_supported
            hubArchiveSupported = !!res.data?.archive_supported;
            hubTipoSupported = Number(res.data?.version) >= 4;
            hubMilSupported = Number(res.data?.version) >= 9;
            syncNuevaTipo();
            renderHubTables();
            void fijarArchivosPendientes(pin);
        } catch (e) {
            // Se conserva lo ya sabido: un fallo de red no debe ocultar el tipo elegido
            tbody.innerHTML = `<tr><td colspan="8" class="rifa-error">${escapeHtml(e.message || String(e))}</td></tr>`;
        }
    }

    /**
     * Rifas creadas con «una semana después del sorteo» cuyo cliente ya eligió el sorteo:
     * se cambia la fecha marcadora por la real. Con el Apps Script nuevo ya llega puesta.
     */
    async function fijarArchivosPendientes(pin) {
        const listas = hubProjects.filter((p) => p.activo && archivoPendiente(p) && !configIncompleta(p) && p.fecha_sorteo);
        if (!listas.length) return;
        let cambios = 0;
        for (const p of listas) {
            const fecha = archivoDeSorteo(p.fecha_sorteo);
            try {
                await api.post({ action: "super_update_project", masterPin: pin, project_id: p.project_id, fecha_archivo: fecha });
                p.fecha_archivo = fecha;
                cambios++;
            } catch (e) {
                /* se reintenta la próxima vez que se cargue la lista */
            }
        }
        if (cambios) {
            renderHubTables();
            showMessage(
                cambios === 1
                    ? "Se fijó la fecha de archivado de 1 rifa: una semana después de su sorteo."
                    : `Se fijó la fecha de archivado de ${cambios} rifas: una semana después de su sorteo.`,
                "success"
            );
        }
    }

    function escapeHtml(s) {
        return String(s || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function escapeAttr(s) {
        return escapeHtml(s).replace(/'/g, "&#39;");
    }

    /** Diálogo «Vigencia»: devuelve la fecha elegida ("" = sin fecha) o null si se cancela. */
    function pedirVigencia(project, titulo) {
        const dlg = $("rifa-vigencia-dialog");
        if (!dlg || typeof dlg.showModal !== "function") {
            const v = window.prompt(
                `${titulo}\nFecha de archivado (AAAA-MM-DD) o vacío para sin fecha:`,
                project.fecha_archivo || ""
            );
            return Promise.resolve(v == null ? null : v.trim());
        }
        $("rifa-vigencia-title").textContent = titulo;
        $("rifa-vigencia-desc").textContent = `${project.nombre_display || project.sheet_name} · sorteo ${project.fecha_sorteo || "—"}`;
        const fecha = $("rifa-vig-fecha");
        const sugerida =
            project.fecha_archivo && project.fecha_archivo >= hoyIso() && !archivoPendiente(project)
                ? project.fecha_archivo
                : sumarDias(project.fecha_sorteo >= hoyIso() ? project.fecha_sorteo : hoyIso(), DIAS_ARCHIVO);
        fecha.value = sugerida;
        fecha.min = hoyIso();
        const radios = dlg.querySelectorAll('input[name="rifa-vig-modo"]');
        radios.forEach((r) => (r.checked = r.value === (project.fecha_archivo || titulo.startsWith("Reactivar") ? "fecha" : "none")));
        return new Promise((resolve) => {
            dlg.addEventListener(
                "close",
                () => {
                    if (dlg.returnValue !== "ok") return resolve(null);
                    const modo = dlg.querySelector('input[name="rifa-vig-modo"]:checked')?.value || "fecha";
                    resolve(modo === "none" ? "" : String(fecha.value || "").slice(0, 10));
                },
                { once: true }
            );
            dlg.returnValue = "";
            dlg.showModal();
        });
    }

    /** Solo desde el hub se cambia el sorteo de una rifa ya configurada. Devuelve null si se cancela. */
    function pedirSorteo(p) {
        const dlg = $("rifa-sorteo-dialog");
        if (!dlg || typeof dlg.showModal !== "function") {
            showMessage("Este navegador no permite abrir el cuadro para cambiar el sorteo.", "error");
            return Promise.resolve(null);
        }
        const mod = $("rifa-sorteo-modalidad");
        const fecha = $("rifa-sorteo-fecha");
        const hint = $("rifa-sorteo-hint");
        // Si se archiva una semana después del sorteo, el archivado se mueve junto con el sorteo
        const sigue = archivoPendiente(p) || (p.fecha_archivo && p.fecha_archivo === sumarDias(p.fecha_sorteo, DIAS_ARCHIVO));
        const archivoTxt = sigue
            ? " · se archiva una semana después del sorteo"
            : p.fecha_archivo
              ? ` · se archiva el ${p.fecha_archivo}`
              : "";
        $("rifa-sorteo-desc").textContent = `${p.nombre_display || p.sheet_name}${archivoTxt}`;
        mod.value = p.modalidad || "Chances";
        fecha.value = (p.fecha_sorteo || "").slice(0, 10);
        fecha.max = sigue ? "" : p.fecha_archivo || "";
        const sync = () => {
            const err = fecha.value ? validateFechaModalidad(mod.value, fecha.value) : "";
            const tarde =
                !sigue && p.fecha_archivo && fecha.value > p.fecha_archivo
                    ? "Queda después de la fecha de archivado: cambia también el archivado."
                    : "";
            hint.textContent = err || tarde || fechaHint(mod.value);
        };
        mod.onchange = sync;
        fecha.onchange = sync;
        sync();
        return new Promise((resolve) => {
            const form = $("rifa-sorteo-form");
            const onSubmit = (ev) => {
                if (ev.submitter?.value !== "ok") return;
                const err = validateFechaModalidad(mod.value, fecha.value);
                if (err) {
                    ev.preventDefault();
                    hint.textContent = err;
                }
            };
            form.addEventListener("submit", onSubmit);
            dlg.addEventListener(
                "close",
                () => {
                    form.removeEventListener("submit", onSubmit);
                    resolve(
                        dlg.returnValue === "ok"
                            ? { modalidad: mod.value, fecha: fecha.value, fechaArchivo: sigue ? archivoDeSorteo(fecha.value) : undefined }
                            : null
                    );
                },
                { once: true }
            );
            dlg.returnValue = "";
            dlg.showModal();
        });
    }

    /** Confirmación para pasar una rifa individual a grupal. Devuelve false si se cancela. */
    function pedirGrupal(p) {
        const dlg = $("rifa-grupal-dialog");
        const nombre = p.nombre_display || p.sheet_name;
        const precios = PRECIOS_RIFA[totalNumeros(p)];
        const diferencia = colones(precios.grupal - precios.individual);
        if (!dlg || typeof dlg.showModal !== "function") {
            return Promise.resolve(
                window.confirm(
                    `Pasar a grupal: ${nombre}\nDiferencia por cobrar: ${diferencia}.\nLas ventas y el enlace de quien organiza quedan igual.\nUna rifa grupal no se puede devolver a individual.`
                )
            );
        }
        $("rifa-grupal-desc").textContent = nombre;
        $("rifa-grupal-precio").textContent = diferencia;
        return new Promise((resolve) => {
            dlg.addEventListener("close", () => resolve(dlg.returnValue === "ok"), { once: true });
            dlg.returnValue = "";
            dlg.showModal();
        });
    }

    function initHub() {
        generacion++;
        detenerVigilancia();
        restaurarSitio();
        $("rifa-hub").hidden = false;
        $("rifa-admin").hidden = true;
        document.body.classList.remove("cpm-rifa-standalone");
        const pinEl = $("rifa-master-pin");
        if (pinEl) pinEl.value = getMasterPin();
        const pinActual = () => getMasterPin() || pinEl?.value || "";
        document.querySelectorAll('input[name="rifa-new-cantidad"]').forEach((r) => r.addEventListener("change", pintarPreciosNueva));

        document.querySelectorAll("[data-hub-view]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const v = btn.getAttribute("data-hub-view");
                if (v) showHubPane(v);
            });
        });
        document.querySelectorAll("[data-hub-list]").forEach((btn) => {
            btn.addEventListener("click", () => showHubList(btn.getAttribute("data-hub-list")));
        });

        $("rifa-master-pin-save")?.addEventListener("click", () => {
            const v = pinEl?.value || "";
            setMasterPin(v);
            showMessage(v ? "Llave maestra guardada en esta pestaña." : "Escriba la Llave Maestra y toque Guardar.", v ? "success" : "error");
            void loadProjectsTable();
        });

        $("rifa-new-archivo-modo")?.addEventListener("change", syncNuevaArchivo);
        syncNuevaArchivo();

        $("rifa-new-form")?.addEventListener("submit", async (ev) => {
            ev.preventDefault();
            const pin = pinActual();
            if (!pin) {
                showMessage("Guarda la Llave Maestra antes de crear.", "error");
                return;
            }
            const sheet = $("rifa-new-sheet").value.trim();
            if (!/^[A-Za-z0-9_-]{2,20}$/.test(sheet)) {
                showMessage("Nombre de hoja inválido. Usa 2–20 caracteres: letras, números, _ o - (sin espacios).", "error");
                return;
            }
            const fechaArchivo = fechaArchivoNueva();
            // Valores de relleno que el Apps Script acepta; el cliente los reemplaza en el asistente.
            const payload = {
                action: "super_create_project",
                masterPin: pin,
                sheet_name: sheet,
                nombre_display: sheet,
                cantidad_premios: 1,
                premio_1: PREMIO_PENDIENTE,
                premio_2: "",
                premio_3: "",
                modalidad: "RNG",
                fecha_sorteo: hoyIso(),
                fecha_archivo: fechaArchivo,
                sinpe: "",
                whatsapp: "",
                precio: ""
            };
            if (hubTipoSupported !== false) {
                payload.tipo = document.querySelector('input[name="rifa-new-tipo"]:checked')?.value || "individual";
            }
            if (hubMilSupported !== false) {
                payload.cantidad_numeros = Number(document.querySelector('input[name="rifa-new-cantidad"]:checked')?.value) || 100;
            }
            const submit = $("rifa-new-submit");
            if (submit) submit.disabled = true;
            try {
                const res = await api.post(payload, { timeoutMs: 45000 });
                const hash = res.data?.hash_admin || res.data?.project?.hash_admin;
                const link = adminLink(hash);
                const envio = `¡Hola! Aquí está el enlace de su rifa:\n${link}\n\nLa primera vez que lo abra, un asistente le guía paso a paso para poner los premios, el precio, la fecha del sorteo y sus datos de pago. Guárdelo bien: es la llave de su rifa, no lo comparta con los compradores.`;
                const archivoTxt = fechaArchivo ? "Se archiva una semana después del sorteo." : "Sin fecha de archivado.";
                const tipo = res.data?.project?.tipo;
                const mil = esMil(res.data?.project);
                const tipoTxt = (tipo ? `Tipo: ${tipoTexto(tipo)}. ` : "") + (mil ? "1 000 números. " : "");
                const box = $("rifa-new-result");
                if (box) {
                    box.hidden = false;
                    box.innerHTML = `<strong>Rifa creada.</strong> ${escapeHtml(tipoTxt + archivoTxt)}<br/>Link para quien organiza:<br/><code class="rifa-admin-link-text">${escapeHtml(link)}</code>
                        <div class="rf-creada">
                            <a class="rifa-btn rifa-btn--primary" href="${escapeAttr(waUrl("", envio))}" target="_blank" rel="noopener noreferrer" data-external="1">Enviar por WhatsApp</a>
                            <button type="button" class="rifa-btn" data-copy-link="${escapeAttr(link)}">${ICON_COPY} Copiar link</button>
                            <a class="rifa-btn" href="${escapeAttr(link)}" target="_blank" rel="noopener noreferrer" data-external="1">Abrir la rifa</a>
                            <button type="button" class="rifa-btn" data-crear-otra>Crear otra</button>
                            <button type="button" class="rifa-btn" data-ir-lista>Ir a la lista</button>
                        </div>`;
                    $("rifa-new-form").classList.add("is-creada");
                    quitarAviso(); // un aviso anterior taparía la tarjeta
                    box.focus();
                }
                if (payload.tipo === "grupal" && tipo !== "grupal") {
                    showMessage("La rifa se creó como individual: el Apps Script publicado todavía no admite rifas grupales.", "error");
                } else if (payload.cantidad_numeros === 1000 && !mil) {
                    showMessage("La rifa se creó con 100 números: el Apps Script publicado todavía no admite 1 000.", "error");
                }
                $("rifa-new-form").reset();
                pintarPreciosNueva();
                syncNuevaArchivo();
            } catch (e) {
                showMessage(e.message || String(e), "error");
            } finally {
                if (submit) submit.disabled = false;
            }
        });

        const onTableClick = async (ev) => {
            const copyBtn = ev.target.closest("[data-copy-link]");
            if (copyBtn) {
                ev.preventDefault();
                await copyText(copyBtn.getAttribute("data-copy-link"));
                return;
            }
            const findP = (id) => hubProjects.find((p) => p.project_id === id) || { project_id: id };

            const grupalBtn = ev.target.closest("[data-grupal-id]");
            if (grupalBtn) {
                const p = findP(grupalBtn.getAttribute("data-grupal-id"));
                if (hubConvirtiendo.has(p.project_id) || !(await pedirGrupal(p))) return;
                // El Set mantiene el botón deshabilitado aunque la tabla se vuelva a pintar
                hubConvirtiendo.add(p.project_id);
                grupalBtn.disabled = true;
                try {
                    await api.post(
                        { action: "super_convertir_grupal", masterPin: pinActual(), project_id: p.project_id },
                        { timeoutMs: 45000 }
                    );
                    showMessage(`${p.nombre_display || p.sheet_name} ahora es grupal.`, "success");
                    await loadProjectsTable();
                    hubConvirtiendo.delete(p.project_id);
                } catch (e) {
                    hubConvirtiendo.delete(p.project_id);
                    showMessage(e.message || String(e), "error");
                    renderHubTables();
                }
                return;
            }

            const sorteoBtn = ev.target.closest("[data-sorteo-id]");
            if (sorteoBtn) {
                const p = findP(sorteoBtn.getAttribute("data-sorteo-id"));
                const r = await pedirSorteo(p);
                if (!r) return;
                try {
                    await api.post({
                        action: "super_update_project",
                        masterPin: pinActual(),
                        project_id: p.project_id,
                        modalidad: r.modalidad,
                        fecha_sorteo: r.fecha,
                        ...(r.fechaArchivo ? { fecha_archivo: r.fechaArchivo } : {})
                    });
                    showMessage(
                        r.fechaArchivo ? `Sorteo actualizado. Se archivará al terminar el ${r.fechaArchivo}.` : "Sorteo actualizado.",
                        "success"
                    );
                    void loadProjectsTable();
                } catch (e) {
                    showMessage(e.message || String(e), "error");
                }
                return;
            }

            const vigBtn = ev.target.closest("[data-vigencia-id]");
            if (vigBtn) {
                const p = findP(vigBtn.getAttribute("data-vigencia-id"));
                const fecha = await pedirVigencia(p, "Cambiar fecha de archivado");
                if (fecha == null) return;
                try {
                    await api.post({
                        action: "super_update_project",
                        masterPin: pinActual(),
                        project_id: p.project_id,
                        fecha_archivo: fecha
                    });
                    showMessage(fecha ? `Se archivará al terminar el ${fecha}.` : "La rifa quedó sin fecha de archivado.", "success");
                    void loadProjectsTable();
                } catch (e) {
                    showMessage(e.message || String(e), "error");
                }
                return;
            }

            const reBtn = ev.target.closest("[data-reactivate-id]");
            if (reBtn) {
                const p = findP(reBtn.getAttribute("data-reactivate-id"));
                const fecha = await pedirVigencia(p, "Reactivar rifa");
                if (fecha == null) return;
                try {
                    await api.post({
                        action: "super_reactivate_project",
                        masterPin: pinActual(),
                        project_id: p.project_id,
                        fecha_archivo: fecha
                    });
                    showMessage("Rifa reactivada: su link vuelve a funcionar.", "success");
                    showHubList("activas");
                    void loadProjectsTable();
                } catch (e) {
                    showMessage(e.message || String(e), "error");
                }
                return;
            }

            const nombreDe = (id) => {
                const p = findP(id);
                const otro = p.nombre_display && p.nombre_display !== p.sheet_name ? ` (${p.nombre_display})` : "";
                return `«${p.sheet_name || id}»${otro}`;
            };

            const archiveBtn = ev.target.closest("[data-archive-id]");
            if (archiveBtn) {
                const id = archiveBtn.getAttribute("data-archive-id");
                if (
                    !confirm(
                        `¿Archivar ${nombreDe(id)} ahora?\nSu link deja de funcionar. Los números se conservan y la podrás reactivar o eliminar desde «Archivadas».`
                    )
                ) {
                    return;
                }
                try {
                    await api.post({
                        action: "super_delete_project",
                        masterPin: pinActual(),
                        project_id: id,
                        hard: false
                    });
                    showMessage("Rifa archivada.", "success");
                    void loadProjectsTable();
                } catch (e) {
                    showMessage(e.message || String(e), "error");
                }
                return;
            }
            const delBtn = ev.target.closest("[data-del-id]");
            if (delBtn) {
                const id = delBtn.getAttribute("data-del-id");
                if (
                    !confirm(
                        `¿Eliminar ${nombreDe(id)} de forma permanente?\nSe borrará la fila en Proyectos y la hoja de números. Esta acción no se puede deshacer.`
                    )
                ) {
                    return;
                }
                try {
                    await api.post({
                        action: "super_delete_project",
                        masterPin: pinActual(),
                        project_id: id,
                        hard: true
                    });
                    showMessage("Rifa eliminada.", "success");
                    void loadProjectsTable();
                } catch (e) {
                    showMessage(e.message || String(e), "error");
                }
            }
        };
        $("rifa-projects-tbody")?.addEventListener("click", onTableClick);
        $("rifa-archived-tbody")?.addEventListener("click", onTableClick);

        $("rifa-new-result")?.addEventListener("click", async (ev) => {
            if (ev.target.closest("[data-crear-otra]")) {
                quitarCreada();
                $("rifa-new-sheet").focus();
                return;
            }
            if (ev.target.closest("[data-ir-lista]")) return showHubPane("lista");
            const copyBtn = ev.target.closest("[data-copy-link]");
            if (!copyBtn) return;
            ev.preventDefault();
            await copyText(copyBtn.getAttribute("data-copy-link"));
        });

        showHubPane("lista");
        finalizeSplash(true);
    }


    /* ---------- Tabla completa, CSV ---------- */
    const CAMPOS_FILA = {
        estado: ".rifa-lista-estado",
        nombre: ".rifa-lista-nombre",
        telefono: ".rifa-lista-tel",
        contacto: ".rifa-lista-contacto"
    };

    function leerFila(tr) {
        const out = {};
        Object.keys(CAMPOS_FILA).forEach((k) => (out[k] = tr.querySelector(CAMPOS_FILA[k]).value.trim()));
        return out;
    }

    /** `tr.pintado` guarda la rev y los valores que la persona tiene a la vista. */
    function pintarFila(tr) {
        const info = datos[tr.dataset.num];
        Object.keys(CAMPOS_FILA).forEach((k) => (tr.querySelector(CAMPOS_FILA[k]).value = info[k]));
        tr.pintado = Object.assign({}, info);
        tr.classList.remove("is-choque");
    }

    /** Repinta sin pisar lo que se está escribiendo: ni filas modificadas ni la fila con el foco. */
    function renderLista() {
        const tbody = $("rifa-lista-tbody");
        if (!tbody || esMil() || !datos["00"] || esVendedor()) return;
        if (!tbody.rows.length) {
            for (let i = 0; i < 100; i++) {
                const n = numTxt(i);
                const tr = document.createElement("tr");
                tr.dataset.num = n;
                tr.innerHTML = `
                <td>${n}</td>
                <td>
                    <select class="rifa-input rifa-lista-estado" data-num="${n}" aria-label="Estado del ${n}">
                        <option value="Disponible">Disponible</option>
                        <option value="Reservado">Reservado</option>
                        <option value="Pagado">Pagado</option>
                    </select>
                </td>
                <td><input type="text" class="rifa-input rifa-lista-nombre" data-num="${n}" aria-label="Nombre del ${n}" /></td>
                <td><input type="text" class="rifa-input rifa-lista-tel" data-num="${n}" aria-label="Teléfono del ${n}" /></td>
                <td><input type="text" class="rifa-input rifa-lista-contacto" data-num="${n}" aria-label="Nota del ${n}" /></td>
            `;
                tbody.appendChild(tr);
            }
        }
        Array.from(tbody.rows).forEach((tr) => {
            if (tr.pintado && (tr.contains(document.activeElement) || difiere(leerFila(tr), tr.pintado))) return;
            pintarFila(tr);
        });
        const saveBtn = $("rifa-lista-guardar");
        if (saveBtn && !guardando) saveBtn.disabled = false;
        syncTraer();
    }

    function syncTraer() {
        const btn = $("rifa-lista-traer");
        if (btn) btn.hidden = !document.querySelector("#rifa-lista-tbody tr.is-choque");
    }

    function traerFilasEnChoque() {
        document.querySelectorAll("#rifa-lista-tbody tr.is-choque").forEach(pintarFila);
        syncTraer();
    }

    async function guardarListaCompleta() {
        const tbody = $("rifa-lista-tbody");
        if (!tbody || guardando) return;
        const filas = Array.from(tbody.rows).filter((tr) => tr.pintado && difiere(leerFila(tr), tr.pintado));
        if (!filas.length) {
            showMessage("No hay cambios para guardar.", "info");
            return;
        }
        const vistas = {};
        const cambios = filas.map((tr) => {
            const num = tr.dataset.num;
            const vista = tr.pintado;
            vistas[num] = vista;
            const c = Object.assign({ num }, leerFila(tr), { rev: vista.rev });
            if (c.estado === "Disponible" && vista.estado !== "Disponible") c.nombre = c.telefono = c.contacto = "";
            return c;
        });
        const delicados = cambiosDelicados(cambios, vistas);
        if (delicados.length && !confirm(delicados.map((d) => d.resumen).join("\n") + "\n\n¿Guardar los cambios?")) return;
        // Al liberar, la fila muestra lo que realmente se envía
        cambios.forEach((c, i) => {
            Object.keys(CAMPOS_FILA).forEach((k) => (filas[i].querySelector(CAMPOS_FILA[k]).value = c[k]));
            filas[i].classList.remove("is-choque");
        });
        syncTraer();
        try {
            const enviado = await enviarCambios(cambios, { boton: $("rifa-lista-guardar"), etiqueta: "Guardar cambios" });
            if (!enviado) return;
            cambios.forEach((c, i) => {
                // Si siguió escribiendo mientras se guardaba, se conserva lo escrito
                if (difiere(leerFila(filas[i]), c)) filas[i].pintado = Object.assign({}, datos[c.num]);
                else pintarFila(filas[i]);
            });
            refrescarVistas();
            showMessage("Lista guardada.", "success");
        } catch (e) {
            if (e.code !== "CONFLICTO") {
                showMessage(mensajeError(e), "error");
                return;
            }
            const choques = (e.data?.conflictos || []).map(numTxt);
            const vendidos = choques.filter((n) => vistas[n]?.estado === "Disponible" && datos[n].estado !== "Disponible");
            choques.forEach((n) => tbody.querySelector(`tr[data-num="${n}"]`)?.classList.add("is-choque"));
            refrescarVistas();
            syncTraer();
            const que = vendidos.length
                ? `${elNumeros(vendidos)} ya ${vendidos.length > 1 ? "se vendieron" : "se vendió"}`
                : `${elNumeros(choques)} ${choques.length > 1 ? "cambiaron" : "cambió"} desde otro teléfono`;
            showMessage(`${que}. No se guardó nada: toque «Traer los números al día».`, "error");
        }
    }

    function descargarCsv() {
        const grupal = esGrupal();
        const lines = ["numero,estado,nombre,telefono,contacto,precio" + (grupal ? ",vendedor,vendido_en" : "") + (dineroActivo() ? ",dinero" : "")];
        for (const n of todosLosNumeros()) {
            const info = datos[n] || {};
            const precio = info.estado && info.estado !== "Disponible" ? precioDe(info) || "" : "";
            const fila = [n, info.estado || "", info.nombre || "", info.telefono || "", info.contacto || "", precio];
            if (grupal) {
                const vendido = info.estado && info.estado !== "Disponible";
                fila.push(vendido ? nombreVendedor(claveVendedor(info)) : "", vendido ? info.vendido_en || "" : "");
            }
            if (dineroActivo()) {
                let dinero = "";
                if (esPorConfirmar(info)) dinero = "Por confirmar";
                else if (info.estado === "Pagado") {
                    dinero = info.dinero === "vendedor" ? `Lo tiene ${nombreVendedor(claveVendedor(info))}` : "Lo tengo";
                }
                fila.push(dinero);
            }
            const cells = fila.map((c) => `"${String(c).replace(/"/g, '""')}"`);
            lines.push(cells.join(","));
        }
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `rifa_${project?.sheet_name || "export"}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    /* ---------- Imagen de la rifa (afiche 1080×1920) ---------- */
    function syncIconUploadPanels() {
        const pairs = [
            ["bn-i-wa", "whatsapp"],
            ["bn-i-sinpe", "sinpe"],
            ["bn-i-tomado", "tomado"]
        ];
        pairs.forEach(([checkId, panel]) => {
            const on = Boolean($(checkId)?.checked);
            document.querySelectorAll(`[data-icon-panel="${panel}"]`).forEach((el) => {
                el.hidden = !on;
            });
        });
    }

    function fillBannerForm(banner) {
        const b = mergeBanner(banner);
        $("bn-bg1").value = b.bg.color1;
        $("bn-bg2").value = b.bg.color2;
        $("bn-grad").checked = !!b.bg.gradient;
        $("bn-orient").value = b.bg.orient || "to bottom";
        $("bn-head-mode").value = b.head.mode || "text";
        $("bn-title").value = b.head.title || project?.nombre_display || project?.sheet_name || "";
        $("bn-logo-url").value = b.head.logoUrl || "";

        const ty = b.typography;
        $("bn-sz-titulo").value = ty.titulo.size;
        $("bn-sz-p1").value = ty.premio1.size;
        $("bn-sz-p2").value = ty.premio2.size;
        $("bn-sz-p3").value = ty.premio3.size;
        $("bn-sz-precio").value = ty.precio.size;
        $("bn-sz-mod").value = ty.modalidadFecha.size;
        $("bn-sz-wa").value = ty.whatsapp.size;
        $("bn-sz-sinpe").value = ty.sinpe.size;
        ensureFontSelectOptions($("bn-f-titulo"), ty.titulo.font);
        ensureFontSelectOptions($("bn-f-p1"), ty.premio1.font);
        ensureFontSelectOptions($("bn-f-p2"), ty.premio2.font);
        ensureFontSelectOptions($("bn-f-p3"), ty.premio3.font);
        ensureFontSelectOptions($("bn-f-precio"), ty.precio.font);
        ensureFontSelectOptions($("bn-f-mod"), ty.modalidadFecha.font);
        ensureFontSelectOptions($("bn-f-wa"), ty.whatsapp.font);
        ensureFontSelectOptions($("bn-f-sinpe"), ty.sinpe.font);

        $("bn-c-titulo").value = b.textColors.titulo || "#222222";
        $("bn-c-p1").value = b.textColors.premio1;
        $("bn-c-p2").value = b.textColors.premio2;
        $("bn-c-p3").value = b.textColors.premio3;
        $("bn-c-costo").value = b.textColors.costo;
        $("bn-c-mod").value = b.textColors.modalidadFecha;
        $("bn-c-wa").value = b.textColors.whatsapp;
        $("bn-c-sinpe").value = b.textColors.sinpe;
        $("bn-n-dt").value = b.numberColors.disponibleText;
        $("bn-n-db").value = b.numberColors.disponibleBg;
        $("bn-n-tt").value = b.numberColors.tomadoText;
        $("bn-n-tb").value = b.numberColors.tomadoBg;
        $("bn-i-wa").checked = !!b.icons.whatsapp.enabled;
        $("bn-i-sinpe").checked = !!b.icons.sinpe.enabled;
        $("bn-i-tomado").checked = !!b.icons.tomado.enabled;
        $("bn-i-wa-url").value = b.icons.whatsapp.url || "";
        $("bn-i-sinpe-url").value = b.icons.sinpe.url || "";
        $("bn-i-tomado-url").value = b.icons.tomado.url || "";
        // Una sola letra para todo, salvo que el diseño guardado ya use letras distintas
        const fuentes = new Set(TYPO_FONT_IDS.map((id) => $(id)?.value));
        ensureFontSelectOptions($("bn-font-all"), ty.titulo.font);
        $("bn-font-each").checked = fuentes.size > 1;
        syncHeadMode();
        syncIconUploadPanels();
        syncCustomUi();
    }

    const TYPO_FONT_IDS = ["bn-f-titulo", "bn-f-p1", "bn-f-p2", "bn-f-p3", "bn-f-precio", "bn-f-mod", "bn-f-wa", "bn-f-sinpe"];

    /** Estado visual de «Personalizar»: botones elegidos, campos que aplican y valores en px. */
    function syncCustomUi() {
        const grad = !!$("bn-grad")?.checked;
        document.querySelectorAll("[data-bg-modo]").forEach((b) => {
            const on = (b.getAttribute("data-bg-modo") === "degradado") === grad;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-checked", String(on));
        });
        document.querySelectorAll("[data-solo-degradado]").forEach((el) => (el.hidden = !grad));
        const bg1 = $("bn-bg1-label");
        if (bg1) bg1.textContent = grad ? "Primer color" : "Color del fondo";

        document.querySelectorAll("[data-sz-out]").forEach((o) => {
            o.textContent = `${$(o.getAttribute("data-sz-out"))?.value || ""}`;
        });
        $("bn-sizes")?.classList.toggle("is-font-each", !!$("bn-font-each")?.checked);

        const n = project?.cantidad_premios || 1;
        document.querySelectorAll("[data-bn-premio]").forEach((el) => {
            el.hidden = Number(el.getAttribute("data-bn-premio")) > n;
        });

        const url = $("bn-logo-url")?.value || "";
        const thumb = $("bn-logo-thumb");
        if (thumb) {
            thumb.innerHTML = url ? `<img src="${escapeAttr(url)}" alt="Logotipo" />` : "<span>Sin logotipo</span>";
        }
        const clear = $("bn-logo-clear");
        if (clear) clear.hidden = !url;
        const pick = $("bn-logo-pick-label");
        if (pick) pick.textContent = url ? "Cambiar imagen" : "Elegir imagen";

        document.querySelectorAll("[data-icon-reset]").forEach((b) => {
            const kind = b.getAttribute("data-icon-reset");
            b.hidden = !$(ICON_URL_IDS[kind])?.value;
        });
    }

    const ICON_URL_IDS = { whatsapp: "bn-i-wa-url", sinpe: "bn-i-sinpe-url", tomado: "bn-i-tomado-url" };

    function syncHeadMode() {
        const modeH = $("bn-head-mode")?.value;
        const tw = $("bn-head-text-wrap");
        const lw = $("bn-head-logo-wrap");
        if (tw) tw.hidden = modeH !== "text";
        if (lw) lw.hidden = modeH !== "logo";
        document.querySelectorAll("[data-head-modo]").forEach((b) => {
            const on = b.getAttribute("data-head-modo") === modeH;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-checked", String(on));
        });

        const tituloCell = document.querySelector('.rf-size[data-typo="titulo"]');
        const label = $("bn-typo-titulo-label");
        const fontSel = $("bn-f-titulo");
        const isLogo = modeH === "logo";
        if (tituloCell) tituloCell.classList.toggle("is-logo-mode", isLogo);
        if (label) label.textContent = isLogo ? "Alto del logotipo" : "Encabezado";
        if (fontSel) fontSel.hidden = isLogo;
        // El color del encabezado no aplica a un logotipo
        const colorTitulo = $("bn-c-titulo-wrap");
        if (colorTitulo) colorTitulo.hidden = isLogo;
    }

    function setHeadMode(modeH) {
        const sizeEl = $("bn-sz-titulo");
        // Al pasar a logo, si el tamaño sigue siendo el de texto por defecto, usar altura típica de logo
        if (modeH === "logo" && sizeEl && Number(sizeEl.value) === 56) {
            sizeEl.value = "160";
        } else if (modeH === "text" && sizeEl && Number(sizeEl.value) === 160) {
            sizeEl.value = "56";
        }
        $("bn-head-mode").value = modeH;
        syncHeadMode();
        syncCustomUi();
        desdeFormulario();
    }

    /** Las opciones avanzadas cambiaron: ese pasa a ser el diseño. */
    function desdeFormulario() {
        const activo = document.activeElement?.id || "";
        cambiarDiseno(readBannerFromForm(diseno), { clave: activo, desdeForm: true });
    }

    function readTypographyFromForm() {
        const defaults = defaultTypography();
        return {
            titulo: {
                size: clampBannerPx($("bn-sz-titulo")?.value, defaults.titulo.size),
                font: $("bn-f-titulo")?.value || defaults.titulo.font
            },
            premio1: {
                size: clampBannerPx($("bn-sz-p1")?.value, defaults.premio1.size),
                font: $("bn-f-p1")?.value || defaults.premio1.font
            },
            premio2: {
                size: clampBannerPx($("bn-sz-p2")?.value, defaults.premio2.size),
                font: $("bn-f-p2")?.value || defaults.premio2.font
            },
            premio3: {
                size: clampBannerPx($("bn-sz-p3")?.value, defaults.premio3.size),
                font: $("bn-f-p3")?.value || defaults.premio3.font
            },
            precio: {
                size: clampBannerPx($("bn-sz-precio")?.value, defaults.precio.size),
                font: $("bn-f-precio")?.value || defaults.precio.font
            },
            modalidadFecha: {
                size: clampBannerPx($("bn-sz-mod")?.value, defaults.modalidadFecha.size),
                font: $("bn-f-mod")?.value || defaults.modalidadFecha.font
            },
            whatsapp: {
                size: clampBannerPx($("bn-sz-wa")?.value, defaults.whatsapp.size),
                font: $("bn-f-wa")?.value || defaults.whatsapp.font
            },
            sinpe: {
                size: clampBannerPx($("bn-sz-sinpe")?.value, defaults.sinpe.size),
                font: $("bn-f-sinpe")?.value || defaults.sinpe.font
            }
        };
    }

    function readBannerFromForm(base) {
        const typography = readTypographyFromForm();
        return {
            ...estiloDe(base),
            bg: {
                color1: $("bn-bg1").value,
                color2: $("bn-bg2").value,
                gradient: $("bn-grad").checked,
                orient: $("bn-orient").value
            },
            // Compatibilidad con diseños antiguos: fuente global = título
            font: typography.titulo.font,
            head: {
                mode: $("bn-head-mode").value,
                title: $("bn-title").value,
                logoUrl: $("bn-logo-url").value
            },
            typography,
            textColors: {
                titulo: $("bn-c-titulo")?.value || "#FFFFFF",
                premio1: $("bn-c-p1").value,
                premio2: $("bn-c-p2").value,
                premio3: $("bn-c-p3").value,
                costo: $("bn-c-costo").value,
                modalidadFecha: $("bn-c-mod").value,
                whatsapp: $("bn-c-wa").value,
                sinpe: $("bn-c-sinpe").value
            },
            numberColors: {
                disponibleText: $("bn-n-dt").value,
                disponibleBg: $("bn-n-db").value,
                tomadoText: $("bn-n-tt").value,
                tomadoBg: $("bn-n-tb").value
            },
            icons: {
                whatsapp: { enabled: $("bn-i-wa").checked, url: $("bn-i-wa-url").value },
                sinpe: { enabled: $("bn-i-sinpe").checked, url: $("bn-i-sinpe-url").value },
                tomado: { enabled: $("bn-i-tomado").checked, url: $("bn-i-tomado-url").value }
            }
        };
    }

    function formatFechaLargaEs(iso) {
        const f = String(iso || "").trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return f;
        const [y, m, d] = f.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        if (Number.isNaN(dt.getTime())) return f;
        const dias = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
        const meses = [
            "enero",
            "febrero",
            "marzo",
            "abril",
            "mayo",
            "junio",
            "julio",
            "agosto",
            "septiembre",
            "octubre",
            "noviembre",
            "diciembre"
        ];
        return `${dias[dt.getDay()]} ${d} de ${meses[m - 1]} de ${y}`;
    }

    function premioLabel(i) {
        if (i === 1) return "1er Premio";
        if (i === 2) return "2do Premio";
        return "3er Premio";
    }

    /* ---------- Vista previa: el mismo dibujante de la descarga ---------- */
    const vistas = new Map(); // contenedor → { pedido, pintando }

    function liberarCanvas(caja) {
        caja.querySelectorAll("canvas").forEach((c) => {
            c.width = c.height = 0;
            c.remove();
        });
    }

    /**
     * Dibuja fuera de pantalla y reemplaza, para que no parpadee. Si llegan cambios mientras
     * dibuja, solo se hace uno más con lo último (cuida la memoria de canvas del iPhone).
     */
    async function pintarEn(caja, pedido, alPintar) {
        let v = vistas.get(caja);
        if (!v) vistas.set(caja, (v = {}));
        v.pedido = { pedido, alPintar };
        if (v.pintando) return;
        v.pintando = true;
        const gen = generacion;
        while (v.pedido && gen === generacion) {
            const { pedido: hacer, alPintar: listo } = v.pedido;
            v.pedido = null;
            const { b, ancho, p } = hacer();
            try {
                const dpr = Math.min(2, window.devicePixelRatio || 1);
                const r = await dibujarBanner(b, (ancho * dpr) / 1080, p);
                if (gen !== generacion || v.pedido) {
                    r.canvas.width = r.canvas.height = 0;
                    continue;
                }
                r.canvas.style.width = `${ancho}px`;
                liberarCanvas(caja);
                caja.prepend(r.canvas);
                if (listo) listo(r);
            } catch (e) {
                console.warn("[rifa] vista previa", e);
            }
        }
        v.pintando = false;
    }

    /** Sin ventas no se vería el color de los vendidos: solo al editar, la vista previa marca unos de ejemplo. */
    const VENDIDOS_EJEMPLO = new Set(["04", "17", "23", "38", "46", "52", "69", "75", "81", "90"]);

    function vistaConEjemplo() {
        const editando = $("rf-diseno-det").open && (parteElegida === "numeros" || $("rf-banner-advanced").open);
        return editando && !esVendedor() && !esMil() && libresImagen() === totalNumeros();
    }

    /** El editor de la imagen está abierto: la vista previa acompaña a los controles. */
    function editandoImagen() {
        return $("rf-diseno-det").open && !esVendedor();
    }

    function refreshBannerPreview() {
        const stage = $("rifa-banner-stage");
        if (!stage || !diseno || stage.closest(".rifa-adpanel[hidden]")) return;
        $("rf-ejemplo").hidden = !vistaConEjemplo();
        document.querySelectorAll("[data-solo-cuadricula]").forEach((el) => (el.hidden = esMil()));
        pintarEn(
            stage,
            () => {
                const caja = $("rf-share-preview");
                const movil = window.innerWidth <= 768;
                // Mientras edita, la imagen queda fija: al lado de los controles en la computadora, arriba en el celular
                const editando = editandoImagen();
                caja.classList.toggle("is-editando", editando);
                caja.closest(".rf-share").classList.toggle("is-editor", editando);
                const altoMax = !editando ? (window.innerWidth <= 900 ? 400 : 640) : movil ? Math.min(300, window.innerHeight * 0.4) : window.innerHeight - 60;
                const escala = Math.max(0.1, Math.min(editando ? 0.4 : 0.32, (caja.clientWidth - 22) / 1080, altoMax / 1920));
                return { b: diseno, ancho: Math.round(1080 * escala), p: vistaConEjemplo() ? Object.assign({ ejemplo: true }, project) : project };
            },
            (r) => {
                r.canvas.setAttribute("role", "img");
                r.canvas.setAttribute("aria-label", descripcionImagen(diseno));
                pintarZonas(r.partes);
            }
        );
        if (!esVendedor()) pintarDisenos("rf-themes", disenoActivo(), diseno, project);
    }

    function descripcionImagen(b) {
        const titulo = b.head.title || tituloRifa();
        return [
            `Imagen de la rifa: ${titulo}`,
            precioNumero() ? `Precio: ${colones(precioNumero())} por número` : "",
            esMil() ? `Números del 000 al 999, ${miles(libresImagen())} disponibles` : "",
            textoTabla(project),
            textoSorteo(),
            project?.whatsapp ? `WhatsApp ${telefonoLegible(project.whatsapp)}` : "",
            project?.sinpe ? `SINPE Móvil ${telefonoLegible(project.sinpe)}` : ""
        ]
            .filter(Boolean)
            .join(". ");
    }

    /* ---------- Diseños terminados ---------- */
    function disenoActivo() {
        return diseno?.estilo === "moderno" ? bannerExtras.theme || "" : "";
    }

    /** Un diseño cambia colores, letra, tamaños y celdas; conserva título, logotipo e íconos propios. */
    function aplicarDiseno(base, id) {
        const d = DISENOS.find((x) => x.id === id) || DISENOS[0];
        const b = aplicarPaleta(Object.assign(mergeBanner(base), { estilo: "moderno" }), d.id);
        b.celda = d.celda;
        b.marca = d.marca;
        b.font = d.letra;
        const tam = TAMANOS.moderno;
        const logo = b.head.mode === "logo";
        TYPO_KEYS.forEach((k) => {
            b.typography[k] = { size: (k === "titulo" && logo ? tam.logo : tam[k])[1], font: d.letra };
        });
        b.icons.tomado.enabled = b.icons.tomado.enabled && !!b.icons.tomado.url;
        return b;
    }

    function aplicarPaleta(base, id) {
        const c = PALETAS.find((x) => x.id === id) || PALETAS[0];
        const b = mergeBanner(base);
        const moderno = b.estilo === "moderno";
        b.bg = { color1: c.bg[0], color2: c.bg[1], gradient: c.bg[0] !== c.bg[1], orient: c.bg[2] };
        b.textColors = {
            titulo: c.text,
            // En el moderno el primer premio va sobre un recuadro del color de los números
            premio1: moderno ? c.disp[0] : c.text,
            premio2: c.sub,
            premio3: c.sub,
            costo: c.text,
            modalidadFecha: c.sub,
            whatsapp: c.text,
            sinpe: c.text
        };
        b.numberColors = { disponibleText: c.disp[0], disponibleBg: c.disp[1], tomadoText: c.tom[0], tomadoBg: c.tom[1] };
        if (moderno) b.paleta = c.id;
        return b;
    }

    /** Miniaturas reales con los datos de la rifa; solo se vuelven a dibujar si cambió lo que muestran. */
    function pintarDisenos(containerId, activo, base, p) {
        const box = $(containerId);
        if (!box) return;
        if (!box.children.length) {
            box.innerHTML = DISENOS.map(
                (d) => `<button type="button" class="rf-theme" data-theme="${d.id}" role="radio">
                    <span class="rf-theme__mini"></span>
                    <span class="rf-theme__name">${escapeHtml(d.nombre)}</span>
                </button>`
            ).join("");
        }
        const tomados = Object.keys(datos).filter((n) => estaTomado(datos[n]));
        // El banner guardado no cambia la miniatura y cambia con cada guardado
        const firma = JSON.stringify([base.head, base.icons, Object.assign({}, p, { banner: null }), tomados]);
        box.querySelectorAll("[data-theme]").forEach((btn) => {
            const id = btn.getAttribute("data-theme");
            btn.classList.toggle("is-active", id === activo);
            btn.setAttribute("aria-checked", String(id === activo));
            if (btn.dataset.firma === firma) return;
            btn.dataset.firma = firma;
            pintarEn(btn.querySelector(".rf-theme__mini"), () => ({ b: aplicarDiseno(base, id), ancho: 72, p }));
        });
    }

    /* ---------- Editor de la imagen ---------- */
    function nombreParte(id) {
        return PARTES.find((x) => x[0] === id)?.[1] || "";
    }

    /** Botones sobre la imagen, en % según lo que dibujó cada parte. */
    function pintarZonas(partes) {
        const caja = $("rf-zonas");
        if (!caja.children.length) {
            // El fondo va primero: queda debajo de las demás zonas
            caja.innerHTML = ["fondo", "titulo", "premios", "numeros", "precio", "contacto"]
                .map((id) => `<button type="button" class="rf-zona" data-parte="${id}" tabindex="-1" aria-label="Cambiar ${nombreParte(id)}"></button>`)
                .join("");
        }
        const orden = ["titulo", "premios", "numeros", "precio", "contacto"].filter((id) => partes[id]);
        caja.querySelectorAll("[data-parte]").forEach((z) => {
            const id = z.getAttribute("data-parte");
            z.classList.toggle("is-active", id === parteElegida);
            const i = orden.indexOf(id);
            if (id === "fondo") z.style.cssText = "top:0;bottom:0;left:0;right:0";
            else if (i < 0) z.style.display = "none";
            else {
                // Cada zona llega hasta la mitad del espacio con su vecina, para que sea fácil tocarla
                const [y0, y1] = partes[id];
                const arriba = i ? (partes[orden[i - 1]][1] + y0) / 2 : Math.max(0, y0 - 50);
                const abajo = i < orden.length - 1 ? (partes[orden[i + 1]][0] + y1) / 2 : Math.min(1920, y1 + 50);
                z.style.cssText = `top:${(arriba / 19.2).toFixed(2)}%;height:${((abajo - arriba) / 19.2).toFixed(2)}%;left:3%;right:3%`;
            }
        });
    }

    function segmento(acc, etiqueta, opciones, actual) {
        return `<p class="rf-label">${etiqueta}</p><div class="rf-seg rf-seg--auto" role="group" aria-label="${etiqueta}">${opciones
            .map(
                ([v, t]) =>
                    `<button type="button" data-acc="${acc}" data-val="${v}" class="${v === actual ? "is-active" : ""}" aria-pressed="${v === actual}">${t}</button>`
            )
            .join("")}</div>`;
    }

    function selectorTamano(clave, b) {
        const pasos = TAMANOS[b.estilo === "moderno" ? "moderno" : "clasico"];
        // «contacto» no es un texto: WhatsApp y SINPE van juntos
        const texto = clave === "contacto" ? "whatsapp" : clave;
        const lista = pasos[texto === "titulo" && b.head.mode === "logo" ? "logo" : texto];
        const actual = b.typography[texto].size;
        const cerca = lista.reduce((m, v, i) => (Math.abs(v - actual) < Math.abs(lista[m] - actual) ? i : m), 0);
        return segmento("tamano", "Tamaño", [["0", "Pequeño"], ["1", "Mediano"], ["2", "Grande"]], String(cerca));
    }

    function selectorLetra(actual) {
        const lista = LETRAS.some((f) => f[0] === actual)
            ? LETRAS
            : [[actual, actual.split(",")[0].replace(/['"]/g, "")], ...LETRAS];
        return `<label class="rifa-field"><span class="rifa-field__label">Letra</span><select class="rifa-input" data-campo="letra">${lista
            .map(([v, t]) => `<option value="${escapeAttr(v)}"${v === actual ? " selected" : ""}>${escapeHtml(t)}</option>`)
            .join("")}</select></label>`;
    }

    /** El selector de color del navegador devuelve minúsculas y las paletas van en mayúsculas. */
    function mismoColor(a, b) {
        return String(a).toLowerCase() === String(b).toLowerCase();
    }

    function controlesParte(id, b) {
        const moderno = b.estilo === "moderno";
        if (id === "titulo") {
            const logo = b.head.mode === "logo";
            return (
                segmento("modo", "Arriba va", [["text", "El nombre"], ["logo", "Un logotipo"]], logo ? "logo" : "text") +
                (logo
                    ? `<label class="rifa-btn rf-upload"><span>${b.head.logoUrl ? "Cambiar imagen" : "Subir imagen"}</span><input type="file" accept="image/*" data-campo="logo" /></label>`
                    : `<label class="rifa-field"><span class="rifa-field__label">Texto</span><input type="text" class="rifa-input" maxlength="80" data-campo="titulo" value="${escapeAttr(b.head.title)}" /></label>`) +
                selectorTamano("titulo", b) +
                (logo ? "" : selectorLetra(b.typography.titulo.font))
            );
        }
        if (id === "premios") return selectorTamano("premio1", b) + selectorLetra(b.typography.premio1.font);
        if (id === "numeros") {
            if (esMil()) {
                return '<p class="rf-label">En las rifas de 1 000 números, la imagen muestra cuántos quedan. Cambie sus colores en «Opciones avanzadas», en «Colores de los números».</p>';
            }
            const marca = b.icons.tomado.enabled ? "icono" : moderno ? b.marca || "tachado" : "signo";
            const formas = moderno
                ? [["tachado", "Tachado"], ["x", "Una X"], ["icono", "Un ícono"]]
                : [["signo", "El signo ø"], ["icono", "Un ícono"]];
            const colores = coloresVendidos(b);
            const actual = colores.find((c) => mismoColor(c.tom[0], b.numberColors.tomadoText) && mismoColor(c.tom[1], b.numberColors.tomadoBg));
            return (
                segmento("marca", "Cómo se ven los vendidos", formas, marca) +
                `<p class="rf-label">Color de los vendidos</p><div class="rf-muestras" role="group" aria-label="Color de los vendidos">${colores
                    .map((c) => botonMuestra("color", c.id, c.nombre, c.tom[1], c.tom[0], c === actual))
                    .join("")}</div>`
            );
        }
        if (id === "precio") return selectorTamano("precio", b);
        if (id === "contacto") {
            const con = b.icons.whatsapp.enabled || b.icons.sinpe.enabled;
            return segmento("iconos", "Íconos", [["si", "Con íconos"], ["no", "Sin íconos"]], con ? "si" : "no") + selectorTamano("contacto", b);
        }
        return `<p class="rf-label">Colores de la imagen</p><div class="rf-muestras" role="group" aria-label="Colores de la imagen">${PALETAS.map(
            (c) =>
                botonMuestra(
                    "paleta",
                    c.id,
                    c.nombre,
                    `linear-gradient(${c.bg[2]},${c.bg[0]},${c.bg[1]})`,
                    c.text,
                    mismoColor(b.bg.color1, c.bg[0]) && mismoColor(b.bg.color2, c.bg[1]) && mismoColor(b.numberColors.disponibleBg, c.disp[1])
                )
        ).join("")}</div>`;
    }

    function botonMuestra(acc, val, nombre, fondo, color, activo) {
        return `<button type="button" class="rf-muestra${activo ? " is-active" : ""}" data-acc="${acc}" data-val="${val}" aria-pressed="${!!activo}"><span style="background:${fondo};color:${color}" aria-hidden="true">07</span>${nombre}</button>`;
    }

    function coloresVendidos(b) {
        const del = PALETAS.find((c) => c.id === b.paleta);
        return (del ? [{ id: "diseno", nombre: "Del diseño", tom: del.tom }] : []).concat(COLORES_VENDIDOS);
    }

    function pintarParte() {
        const panel = $("rf-parte");
        panel.hidden = !parteElegida;
        document.querySelectorAll(".rf-partes [data-parte]").forEach((btn) => {
            const on = btn.getAttribute("data-parte") === parteElegida;
            btn.classList.toggle("is-active", on);
            btn.setAttribute("aria-pressed", String(on));
        });
        document.querySelectorAll("#rf-zonas [data-parte]").forEach((z) =>
            z.classList.toggle("is-active", z.getAttribute("data-parte") === parteElegida)
        );
        if (!parteElegida) return;
        $("rf-parte-titulo").textContent = nombreParte(parteElegida);
        const body = $("rf-parte-body");
        const foco = body.contains(document.activeElement) ? document.activeElement : null;
        // No se rehace mientras escribe: se perdería el cursor
        if (foco && foco.matches('input[type="text"]')) return;
        const marca = foco?.dataset.acc ? `[data-acc="${foco.dataset.acc}"][data-val="${foco.dataset.val}"]` : foco?.dataset.campo ? `[data-campo="${foco.dataset.campo}"]` : "";
        body.innerHTML = controlesParte(parteElegida, diseno);
        if (marca) body.querySelector(marca)?.focus({ preventScroll: true });
    }

    function elegirParte(id, desdeImagen) {
        parteElegida = id;
        pintarParte();
        refreshBannerPreview();
        if (!id) return;
        $("rf-diseno-det").open = true;
        const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const movil = window.innerWidth <= 768;
        // En el celular el editor queda justo debajo de la imagen fija; en la computadora, a su lado
        const panel = $("rf-parte");
        panel.style.scrollMarginTop = movil ? `${Math.min(300, window.innerHeight * 0.4) + 36}px` : "16px";
        panel.scrollIntoView({ block: movil ? "start" : "nearest", behavior: quieto ? "auto" : "smooth" });
        if (!desdeImagen) panel.focus({ preventScroll: true });
    }

    /** Un cambio hecho con los controles de la parte elegida. */
    function cambiarParte(acc, val) {
        let b = mergeBanner(diseno);
        const moderno = b.estilo === "moderno";
        const pasos = TAMANOS[moderno ? "moderno" : "clasico"];
        const poner = (clave, i) => (b.typography[clave].size = pasos[clave === "titulo" && b.head.mode === "logo" ? "logo" : clave][i]);
        let clave = "";
        if (acc === "modo") {
            // Texto y logotipo usan escalas distintas: se conserva el mismo escalón
            const antes = pasos[b.head.mode === "logo" ? "logo" : "titulo"];
            const i = antes.reduce((m, v, k) => (Math.abs(v - b.typography.titulo.size) < Math.abs(antes[m] - b.typography.titulo.size) ? k : m), 0);
            b.head.mode = val;
            poner("titulo", i);
        } else if (acc === "tamano") {
            const i = Number(val);
            const claves = {
                titulo: ["titulo"],
                premios: ["premio1", "premio2", "premio3"],
                precio: ["precio", "modalidadFecha"],
                contacto: ["whatsapp", "sinpe"]
            }[parteElegida];
            claves.forEach((k) => poner(k, i));
        } else if (acc === "letra") {
            (parteElegida === "premios" ? ["premio1", "premio2", "premio3"] : ["titulo"]).forEach((k) => (b.typography[k].font = val));
        } else if (acc === "titulo") {
            b.head.title = val;
            clave = "titulo";
        } else if (acc === "logo") {
            b.head.logoUrl = val;
        } else if (acc === "marca") {
            b.icons.tomado.enabled = val === "icono";
            if (moderno && val !== "icono") b.marca = val;
        } else if (acc === "color") {
            const c = coloresVendidos(b).find((x) => x.id === val);
            b.numberColors.tomadoText = c.tom[0];
            b.numberColors.tomadoBg = c.tom[1];
        } else if (acc === "iconos") {
            b.icons.whatsapp.enabled = b.icons.sinpe.enabled = val === "si";
        } else if (acc === "paleta") {
            b = aplicarPaleta(b, val);
        }
        cambiarDiseno(b, { clave });
    }

    /* ---------- Cambios, deshacer y guardado automático ---------- */
    /** Lo guardado pasa por el formulario de opciones avanzadas: así se ve igual que siempre. */
    function adoptarDiseno(banner) {
        const b = mergeBanner(banner);
        fillBannerForm(b);
        diseno = readBannerFromForm(b);
    }

    function cambiarDiseno(nuevo, { clave = "", tema, desdeForm = false } = {}) {
        if (esVendedor() || !diseno) return;
        const antes = { diseno, theme: bannerExtras.theme || "" };
        if (!desdeForm) {
            fillBannerForm(nuevo);
            nuevo = readBannerFromForm(nuevo);
        }
        const theme = tema ?? antes.theme;
        if (theme === antes.theme && JSON.stringify(nuevo) === JSON.stringify(antes.diseno)) return;
        // Lo que había antes de usar el editor se guarda una sola vez
        if (!bannerExtras.original) bannerExtras.original = antes;
        // Escribir o arrastrar seguido cuenta como un solo paso de «Deshacer»
        if (!clave || clave !== pasoClave || Date.now() - pasoHora > 1500) {
            pasos.push(antes);
            if (pasos.length > 30) pasos.shift();
        }
        pasoClave = clave;
        pasoHora = Date.now();
        aplicarCambioDiseno(nuevo, theme);
    }

    function aplicarCambioDiseno(nuevo, theme) {
        diseno = nuevo;
        bannerExtras.theme = theme;
        pintarEditor();
        programarGuardado();
    }

    function deshacer() {
        const paso = pasos.pop();
        if (!paso) return;
        pasoClave = "";
        adoptarDiseno(paso.diseno);
        aplicarCambioDiseno(diseno, paso.theme);
    }

    function volverAlOriginal() {
        const o = bannerExtras.original;
        if (!o || !confirm("¿Volver al diseño que tenía antes?\nSi cambia de idea, toque «Deshacer».")) return;
        pasoClave = "";
        cambiarDiseno(mergeBanner(o.diseno), { tema: o.theme || "" });
    }

    function pintarEditor() {
        $("rf-deshacer").disabled = !pasos.length;
        $("rf-original").disabled = !bannerExtras.original;
        pintarParte();
        refreshBannerPreview();
    }

    function estadoGuardado(texto, conError) {
        const el = $("rf-diseno-estado");
        if (!el) return;
        el.textContent = texto;
        el.classList.toggle("is-error", !!conError);
        $("rf-diseno-reintentar").hidden = !conError;
        if (conError) $("rf-diseno-det").open = true;
    }

    function disenoPendiente() {
        return disenoRev !== disenoGuardado;
    }

    function programarGuardado() {
        disenoRev++;
        estadoGuardado("Guardando…");
        clearTimeout(disenoTimer);
        disenoTimer = setTimeout(guardarDiseno, 800);
    }

    /** Un envío a la vez; lo que cambie mientras tanto sale en el siguiente. */
    async function guardarDiseno() {
        clearTimeout(disenoTimer);
        if (!disenoPendiente() || disenoEnviando) return;
        const gen = generacion;
        const rev = disenoRev;
        disenoEnviando = true;
        estadoGuardado("Guardando…");
        try {
            await guardarBanner(diseno);
            if (gen !== generacion) return;
            disenoGuardado = rev;
            if (!disenoPendiente()) estadoGuardado("Guardado");
            else {
                clearTimeout(disenoTimer);
                disenoTimer = setTimeout(guardarDiseno, 300);
            }
        } catch (e) {
            if (gen === generacion) estadoGuardado("No se guardó", true);
        } finally {
            if (gen === generacion) disenoEnviando = false;
        }
    }

    /** Al cerrar la página o cambiar de rifa: `keepalive` deja que el envío termine solo. */
    function guardarAlSalir() {
        if (!disenoPendiente() || disenoRev === disenoSalida || esVendedor() || !api.gasUrl) return;
        disenoSalida = disenoRev;
        fetch(api.gasUrl(), {
            method: "POST",
            keepalive: true,
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "update_banner", hash: adminHash, banner: Object.assign({}, diseno, bannerExtras) })
        }).catch(() => {});
    }

    async function subirAImgBB(file) {
        const key =
            (typeof window !== "undefined" && window.CPM_IMGBB_API_KEY) ||
            "b0c1f3375bcac127ec096aa006f93b52";
        const fd = new FormData();
        fd.append("image", file);
        const res = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, {
            method: "POST",
            body: fd
        });
        const json = await res.json();
        if (!json?.success || !json?.data?.url) {
            throw new Error(json?.error?.message || "No se pudo subir la imagen a ImgBB.");
        }
        return json.data.url;
    }

    /** Con un mensaje que sirve para seguir; el detalle queda en consola. */
    async function uploadImageToImgBB(file) {
        try {
            return await subirAImgBB(file);
        } catch (e) {
            console.error(e);
            throw Object.assign(new Error("No se pudo subir la imagen. Revise su internet o pruebe con otra foto."), { tipo: "imagen" });
        }
    }

    /** En móvil el <a download> con data: URL no guarda nada: se usa overlay + Web Share. */
    function isMobileLike() {
        if (typeof navigator === "undefined") return false;
        const ua = navigator.userAgent || "";
        const iPadOS = /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
        return /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(ua) || iPadOS;
    }

    function canvasToBlob(canvas, type, quality) {
        return new Promise((resolve, reject) => {
            if (typeof canvas.toBlob === "function") {
                canvas.toBlob(
                    (blob) =>
                        blob ? resolve(blob) : reject(new Error("No se pudo generar la imagen.")),
                    type,
                    quality
                );
                return;
            }
            try {
                const bin = atob(canvas.toDataURL(type, quality).split(",")[1]);
                const arr = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                resolve(new Blob([arr], { type }));
            } catch (e) {
                reject(e);
            }
        });
    }

    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.rel = "noopener";
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            a.remove();
            URL.revokeObjectURL(url);
        }, 30000);
    }

    function closeBannerResult() {
        const prev = $("rifa-banner-result");
        if (!prev) return;
        const abridor = prev.abridor;
        const url = prev.getAttribute("data-object-url");
        if (url) URL.revokeObjectURL(url);
        prev.remove();
        enfocar(abridor);
    }

    /** El portapapeles solo acepta PNG: se convierte la imagen ya mostrada. */
    function imagenAPng(img) {
        return new Promise((resolve, reject) => {
            const pintar = () => {
                try {
                    const c = document.createElement("canvas");
                    c.width = img.naturalWidth || 1080;
                    c.height = img.naturalHeight || 1920;
                    c.getContext("2d").drawImage(img, 0, 0);
                    canvasToBlob(c, "image/png")
                        .then(resolve, reject)
                        .finally(() => (c.width = c.height = 0));
                } catch (e) {
                    reject(e);
                }
            };
            if (img.complete && img.naturalWidth) pintar();
            else {
                img.addEventListener("load", pintar, { once: true });
                img.addEventListener("error", () => reject(new Error("No se pudo leer la imagen.")), { once: true });
            }
        });
    }

    /**
     * Ventana con la imagen ya creada. Cada botón es un toque nuevo: el iPhone solo
     * abre el menú de compartir justo después de un toque, nunca al terminar una espera.
     * Con `text` se ofrece además compartir o copiar el mensaje.
     */
    function openBannerResult(blob, filename, text, abridor = document.activeElement) {
        closeBannerResult();
        quitarAviso();
        const url = URL.createObjectURL(blob);
        const p = plataforma();
        const conMensaje = !!(text && text.trim());
        let file = null;
        try {
            file = new File([blob], filename, { type: blob.type || "image/jpeg" });
        } catch (e) {
            file = null;
        }
        let canShareFile = false;
        try {
            canShareFile = !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
        } catch (e) {
            canShareFile = false;
        }
        const canCopyImg = !!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write);
        // En el iPhone «Descargar» deja el archivo en la app Archivos (y desde el acceso directo no funciona):
        // el menú de compartir tiene «Guardar imagen», que la manda a Fotos.
        const guardarPorMenu = p.iOS && canShareFile;
        const movil = isMobileLike();
        // En computadora el menú de compartir le entrega a WhatsApp la imagen y el texto como dos mensajes.
        // Pegar la imagen y después el texto en su comentario los deja en uno solo.
        const porPasos = conMensaje && !movil && canCopyImg;
        const pegar = /Mac/i.test(navigator.userAgent || "") ? "⌘ + V" : "Ctrl + V";

        let hint;
        const enviarYa = !porPasos && conMensaje && canShareFile;
        if (porPasos) {
            hint = `Para que salgan en un solo mensaje, con el texto debajo de la imagen:<br /><strong>1.</strong> Copie la imagen y péguela en el chat de WhatsApp (${pegar}). No la envíe todavía.<br /><strong>2.</strong> Vuelva aquí, copie el mensaje, péguelo en el espacio de texto que aparece con la imagen y envíe.`;
        } else if (conMensaje && canShareFile) {
            hint = `Toque <strong>«${movil ? "Enviar ahora" : "Compartir imagen y mensaje"}»</strong> y elija WhatsApp u otra app. El mensaje también queda copiado: si solo llega la imagen, péguelo en el chat.`;
        } else if (conMensaje) {
            hint = "Guarde la imagen y copie el mensaje. Luego adjunte la imagen en el chat y pegue el mensaje.";
        } else if (guardarPorMenu) {
            hint = "Toque <strong>Guardar en Fotos</strong> y, en el menú que se abre, elija <strong>«Guardar imagen»</strong>.";
        } else {
            hint = "Imagen lista para guardar o compartir.";
        }
        if (movil && !enviarYa) hint += " También puede mantener presionada la imagen para guardarla.";

        const botones = [];
        if (porPasos) {
            botones.push('<button type="button" class="rifa-btn rifa-btn--primary" data-act="copy-img">1. Copiar imagen</button>');
            botones.push('<button type="button" class="rifa-btn" data-act="copy-text">2. Copiar mensaje</button>');
        } else if (canShareFile) {
            botones.push(
                conMensaje
                    ? '<button type="button" class="rifa-btn rifa-btn--primary" data-act="share-both"' + (movil ? ' aria-label="Enviar ahora: compartir imagen y mensaje">Enviar ahora' : ">Compartir imagen y mensaje") + "</button>"
                    : '<button type="button" class="rifa-btn rifa-btn--primary" data-act="share">Compartir imagen</button>'
            );
        }
        botones.push(
            `<button type="button" class="rifa-btn${!canShareFile && !porPasos ? " rifa-btn--primary" : ""}" data-act="save">${
                guardarPorMenu ? "Guardar en Fotos" : "Descargar imagen"
            }</button>`
        );
        if (canCopyImg && !porPasos) botones.push('<button type="button" class="rifa-btn" data-act="copy-img">Copiar imagen</button>');
        if (conMensaje && !porPasos) botones.push('<button type="button" class="rifa-btn" data-act="copy-text">Copiar mensaje</button>');
        botones.push('<button type="button" class="rifa-btn" data-act="close">Cerrar</button>');

        const ov = document.createElement("div");
        ov.id = "rifa-banner-result";
        ov.className = "rifa-banner-result";
        ov.setAttribute("data-object-url", url);
        ov.innerHTML = `
            <div class="rifa-banner-result__box" role="dialog" aria-modal="true" aria-labelledby="rifa-banner-titulo">
                <h2 class="rifa-banner-result__title" id="rifa-banner-titulo" tabindex="-1">Su imagen está lista</h2>
                <p class="rifa-banner-result__hint">${hint}</p>
                <div class="rifa-banner-result__imgwrap">
                    <img class="rifa-banner-result__img" alt="Imagen de la rifa" src="${escapeAttr(url)}" />
                </div>
                <div class="rifa-banner-result__actions">${botones.join("")}</div>
            </div>`;
        const img = ov.querySelector("img");

        // Por pasos, el botón principal es el que sigue
        const marcarPaso = (act) => {
            if (!porPasos) return;
            ov.querySelectorAll('[data-act^="copy-"]').forEach((b) =>
                b.classList.toggle("rifa-btn--primary", b.getAttribute("data-act") === act)
            );
        };

        const compartir = async (data) => {
            try {
                await navigator.share(data);
                return true;
            } catch (e) {
                if (e?.name === "AbortError") return false;
                showMessage(
                    movil
                        ? "No se pudo abrir el menú de compartir. Mantenga presionada la imagen para guardarla."
                        : "No se pudo abrir el menú de compartir. Use «Descargar imagen».",
                    "error"
                );
                return false;
            }
        };

        ov.addEventListener("click", async (ev) => {
            const btn = ev.target.closest("[data-act]");
            if (!btn) {
                if (ev.target === ov) closeBannerResult();
                return;
            }
            const act = btn.getAttribute("data-act");
            if (act === "close") {
                closeBannerResult();
            } else if (act === "save") {
                if (guardarPorMenu) {
                    // Solo el archivo: si va con texto, el iPhone esconde «Guardar imagen».
                    await compartir({ files: [file] });
                } else {
                    downloadBlob(blob, filename);
                    showMessage("Imagen descargada.", "success");
                }
            } else if (act === "share") {
                await compartir({ files: [file], title: tituloRifa() });
            } else if (act === "share-both") {
                // Se copia sin esperar: el menú de compartir tiene que abrirse en este mismo toque.
                try {
                    navigator.clipboard?.writeText(text).catch(() => {});
                } catch (e) {
                    /* sin portapapeles: el botón «Copiar mensaje» sigue disponible */
                }
                const ok = await compartir({ files: [file], text, title: tituloRifa() });
                if (ok) showMessage("Listo. Si el mensaje no aparece junto a la imagen, péguelo en el chat: ya está copiado.", "success");
            } else if (act === "copy-img") {
                try {
                    // Se pasa la promesa (no el archivo ya hecho) para que Safari acepte la copia en este toque.
                    await navigator.clipboard.write([new ClipboardItem({ "image/png": imagenAPng(img) })]);
                    showMessage(
                        porPasos
                            ? `Imagen copiada. Péguela en el chat (${pegar}) y vuelva por el mensaje.`
                            : "Imagen copiada. Péguela en el chat (por ejemplo en WhatsApp Web).",
                        "success"
                    );
                    marcarPaso("copy-text");
                } catch (e) {
                    showMessage("No se pudo copiar la imagen. Use «Descargar imagen».", "error");
                }
            } else if (act === "copy-text") {
                const listo = porPasos ? "Mensaje copiado. Péguelo junto a la imagen y envíe." : "Mensaje copiado. Péguelo en el chat o grupo.";
                if (await copiarTexto(text, listo)) marcarPaso("copy-text");
            }
        });

        ov.abridor = abridor;
        document.body.appendChild(ov);
        const primero = window.matchMedia("(min-width: 769px)").matches && ov.querySelector("[data-act]");
        (primero || ov.querySelector("#rifa-banner-titulo")).focus({ preventScroll: true });
        anotarCapas();
    }

    function nombreArchivoImagen() {
        const base = String(project?.nombre_display || project?.sheet_name || "rifa")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^A-Za-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "");
        return `Rifa_${base || "numeros"}.jpg`;
    }

    /** Carga una imagen para el canvas; si falla o tarda, se omite en vez de trabar todo. */
    const imagenes = new Map();
    function cargarImagen(src) {
        if (!src) return Promise.resolve(null);
        // La vista previa se redibuja seguido: cada imagen se baja una sola vez
        if (!imagenes.has(src)) {
            imagenes.set(src, pedirImagen(src).then((img) => img || (imagenes.delete(src), null)));
        }
        return imagenes.get(src);
    }

    function pedirImagen(src) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            let listo = false;
            const fin = (ok) => {
                if (listo) return;
                listo = true;
                clearTimeout(t);
                resolve(ok && img.naturalWidth ? img : null);
            };
            const t = setTimeout(() => fin(false), 8000);
            img.onload = () => fin(true);
            img.onerror = () => fin(false);
            img.src = src;
        });
    }

    /** Espera las fuentes del afiche, con tope: sin ellas se dibuja con la de respaldo. */
    function cargarFuentes(specs) {
        if (!document.fonts || typeof document.fonts.load !== "function") return Promise.resolve();
        const todas = Promise.all(specs.map((s) => document.fonts.load(s).catch(() => null)));
        return Promise.race([todas, new Promise((r) => setTimeout(r, 4000))]);
    }

    /** Parte el texto en líneas que caben en `ancho` (como word-break: break-word). */
    function partirLineas(ctx, texto, ancho) {
        const out = [];
        String(texto || "")
            .split("\n")
            .forEach((par) => {
                let linea = "";
                par.split(/\s+/)
                    .filter(Boolean)
                    .forEach((pal) => {
                        const prueba = linea ? linea + " " + pal : pal;
                        if (!linea || ctx.measureText(prueba).width <= ancho) {
                            linea = prueba;
                        } else {
                            out.push(linea);
                            linea = pal;
                        }
                        // Palabra más ancha que el espacio: se corta por letras
                        while (linea.length > 1 && ctx.measureText(linea).width > ancho) {
                            let i = linea.length - 1;
                            while (i > 1 && ctx.measureText(linea.slice(0, i)).width > ancho) i--;
                            out.push(linea.slice(0, i));
                            linea = linea.slice(i);
                        }
                    });
                out.push(linea);
            });
        return out;
    }

    /** Tamaño máximo de cada texto; se guarda por canvas porque se consulta con muchos `k`. */
    const topesTexto = new WeakMap();
    const CRECE_MAX = 1.8;

    /** Con k<=1 escala normal; con k>1 crece sin sumar líneas ni cortar palabras, y nunca baja de `base`. */
    function crecer(ctx, texto, base, k, peso, font, ancho) {
        if (k <= 1) return base * k;
        if (!topesTexto.has(ctx)) topesTexto.set(ctx, new Map());
        const topes = topesTexto.get(ctx);
        const clave = [texto, base, peso, font, ancho].join("|");
        if (!topes.has(clave)) {
            // Agrandar la letra equivale a partir el texto, en su tamaño base, con menos ancho
            ctx.font = `${peso} ${base}px ${font}`;
            const filas = partirLineas(ctx, texto, ancho).length;
            const larga = String(texto).split(/\s+/).reduce((m, x) => Math.max(m, ctx.measureText(x).width), 1);
            let f = Math.min(CRECE_MAX, ancho / larga);
            while (f > 1 && partirLineas(ctx, texto, ancho / f).length > filas) f -= 0.02;
            topes.set(clave, Math.max(1, f - 0.005));
        }
        return base * Math.min(k, topes.get(clave));
    }

    /** El mayor `k` que cabe, en pasos de 0.04; parte el rango a la mitad para medir pocas veces. */
    function mayorK(min, max, cabe) {
        if (cabe(max)) return max;
        let mal = Math.ceil((max - min) / 0.04);
        let bien = 0;
        while (mal - bien > 1) {
            const medio = (bien + mal) >> 1;
            if (cabe(min + medio * 0.04)) bien = medio;
            else mal = medio;
        }
        return min + bien * 0.04;
    }

    /** Quien eligió un tamaño menor que «Mediano» lo conserva: ese texto no crece. */
    function kDe(b, clave, k) {
        const mediano = TAMANOS[b.estilo === "moderno" ? "moderno" : "clasico"][clave][1];
        return k > 1 && typoOf(b, clave).size < mediano ? 1 : k;
    }

    /** Equivalente a object-fit: contain dentro de la caja (x, y, w, h). */
    function dibujarContenida(ctx, img, x, y, w, h) {
        const r = Math.min(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * r;
        const dh = img.naturalHeight * r;
        ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    }

    function rectRedondeado(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    /** Degradado con la misma dirección que el CSS (to bottom, to right o grados). */
    function fondoBanner(ctx, b, W, H) {
        if (!b.bg.gradient) return b.bg.color1;
        const o = String(b.bg.orient || "to bottom").trim();
        let deg = 180;
        if (o === "to right") deg = 90;
        else if (o === "to left") deg = 270;
        else if (o === "to top") deg = 0;
        else if (/^-?\d+(\.\d+)?deg$/.test(o)) deg = parseFloat(o);
        const a = (deg * Math.PI) / 180;
        const dx = Math.sin(a);
        const dy = -Math.cos(a);
        const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
        const cx = W / 2;
        const cy = H / 2;
        const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
        g.addColorStop(0, b.bg.color1);
        g.addColorStop(1, b.bg.color2);
        return g;
    }

    /** Teléfono como se dicta: 8888-0000. */
    function telefonoLegible(t) {
        const d = String(t || "").replace(/\D/g, "");
        return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4)}` : String(t || "").trim();
    }

    function libresImagen() {
        return totalNumeros() - Object.keys(datos).filter((n) => estaTomado(datos[n])).length;
    }

    /**
     * En las rifas de 1 000 la cuadrícula no se lee en el teléfono: un recuadro con el rango,
     * cuántos quedan y la barra de avance. Crece hasta `max` si sobra alto.
     */
    function bloqueMil({ ctx, b, font, mt, mb, base, max }) {
        font = letraCifras(font);
        const libres = libresImagen();
        const colorTexto = b.numberColors.disponibleText;
        return {
            parte: "numeros",
            h: mt + base + mb,
            max: mt + max + mb,
            draw(y) {
                const W = 1080;
                const INNER = 1000;
                const x0 = (W - INNER) / 2;
                const y0 = y + mt;
                const alto = this.h - mt - mb;
                ctx.fillStyle = b.numberColors.disponibleBg;
                rectRedondeado(ctx, x0, y0, INNER, alto, 32);
                ctx.fill();
                // [texto, tamaño, espacio antes]
                const filas = [["Números del 000 al 999", 68, 0]].concat(
                    libres
                        ? [[miles(libres), 230, 24], [libres === 1 ? "disponible" : "disponibles", 70, 0]]
                        : [["¡Todos vendidos!", 110, 60]]
                );
                const SEP = 44;
                const BARRA = 44;
                const natural = filas.reduce((t, [, tam, antes]) => t + antes + tam * 1.2, 0) + SEP + BARRA;
                const s = Math.min(1.3, (alto - 70) / natural);
                let yy = y0 + (alto - natural * s) / 2;
                ctx.fillStyle = colorTexto;
                filas.forEach(([txt, tam, antes]) => {
                    yy += antes * s;
                    ctx.font = `700 ${tam * s}px ${font}`;
                    const ancho = ctx.measureText(txt).width;
                    if (ancho > INNER - 80) ctx.font = `700 ${(tam * s * (INNER - 80)) / ancho}px ${font}`;
                    ctx.fillText(txt, W / 2, yy + tam * s * 0.6);
                    yy += tam * s * 1.2;
                });
                yy += SEP * s;
                const largo = INNER - 120;
                const grueso = BARRA * s;
                // Fondo de la barra: el mismo color del texto, muy suave, para que siempre contraste
                ctx.globalAlpha = 0.18;
                rectRedondeado(ctx, x0 + 60, yy, largo, grueso, grueso / 2);
                ctx.fill();
                ctx.globalAlpha = 1;
                const vendidos = 1000 - libres;
                if (vendidos) {
                    rectRedondeado(ctx, x0 + 60, yy, Math.max(grueso, (largo * vendidos) / 1000), grueso, grueso / 2);
                    ctx.fill();
                }
            }
        };
    }

    /**
     * Composición de los diseños terminados. `k` agranda o reduce todo hasta que quepa; los
     * tamaños guardados son el punto de partida.
     */
    function bloquesModernos({ ctx, b, p, logo, icoWa, icoSinpe, icoTomado }, k) {
        const W = 1080;
        const INNER = 1000;
        const bloques = [];
        const m = Math.min(1, k); // Los márgenes no crecen
        const letra = (peso, size, font) => (ctx.font = `${peso} ${size}px ${font}`);
        /** Líneas centradas; una palabra que no cabe reduce la letra antes de cortarse. */
        const lineas = (txt, size, peso, font, ancho) => {
            letra(peso, size, font);
            const larga = String(txt).split(/\s+/).reduce((m, x) => Math.max(m, ctx.measureText(x).width), 0);
            if (larga > ancho) size = Math.max(12, (size * ancho) / larga);
            letra(peso, size, font);
            return { size, peso, font, filas: partirLineas(ctx, txt, ancho) };
        };
        const escribir = (l, color, y) => {
            letra(l.peso, l.size, l.font);
            ctx.fillStyle = color;
            l.filas.forEach((t, i) => ctx.fillText(t, W / 2, y + (i + 0.5) * l.size * 1.2));
        };
        const alto = (l) => l.filas.length * l.size * 1.2;
        const medida = (txt, clave, peso, font, ancho, factor = 1, max = Infinity) => {
            const size = crecer(ctx, txt, typoOf(b, clave).size * factor, kDe(b, clave, k), peso, font, ancho);
            return lineas(txt, Math.min(size, max), peso, font, ancho);
        };
        const texto = (parte, txt, clave, peso, color, mt, factor, font = typoOf(b, clave).font, max) => {
            const l = medida(txt, clave, peso, font, INNER, factor, max);
            bloques.push({ parte, h: mt * m + alto(l), draw: (y) => escribir(l, color, y + mt * m) });
            return l.size;
        };

        // Título o logotipo
        if (b.head.mode === "logo" && logo) {
            const h = Math.min(typoOf(b, "titulo").size * m, 420);
            bloques.push({
                parte: "titulo",
                h,
                draw(y) {
                    const w = Math.min(INNER, (logo.naturalWidth / logo.naturalHeight) * h);
                    dibujarContenida(ctx, logo, (W - w) / 2, y, w, h);
                }
            });
        } else {
            const titulo = b.head.title || p?.nombre_display || p?.sheet_name || "Rifa";
            // Si eligió logotipo y aún no lo sube, el tamaño es de imagen: se limita para texto
            const factor = b.head.mode === "logo" ? Math.min(1, 80 / typoOf(b, "titulo").size) : 1;
            texto("titulo", titulo, "titulo", 700, b.textColors.titulo, 0, factor);
        }

        // Premio 1 en recuadro; los demás debajo
        const n = p?.cantidad_premios || 1;
        if (p?.premio_1) {
            const font = typoOf(b, "premio1").font;
            const rotulo = medida(n > 1 ? "1er premio" : "Premio", "premio1", 600, font, INNER - 60, 0.55);
            const premio = medida(p.premio_1, "premio1", 700, font, INNER - 60);
            const dentro = alto(rotulo) + alto(premio);
            const margen = 14 * m;
            bloques.push({
                parte: "premios",
                h: 20 * m + dentro + margen * 2,
                draw(y) {
                    const yy = y + 20 * m;
                    ctx.fillStyle = b.numberColors.disponibleBg;
                    rectRedondeado(ctx, (W - INNER) / 2, yy, INNER, dentro + margen * 2, 22);
                    ctx.fill();
                    escribir(rotulo, b.textColors.premio1, yy + margen);
                    escribir(premio, b.textColors.premio1, yy + margen + alto(rotulo));
                }
            });
        }
        if (n >= 2 && p?.premio_2) texto("premios", `2do premio: ${p.premio_2}`, "premio2", 600, b.textColors.premio2, 10);
        if (n >= 3 && p?.premio_3) texto("premios", `3er premio: ${p.premio_3}`, "premio3", 600, b.textColors.premio3, 6);

        // Cuadrícula 10×10: solo se encoge si el texto ya se redujo mucho
        const lado = INNER * Math.min(1, Math.max(0.6, k + 0.25));
        const GAP = 6;
        const celda = (lado - GAP * 9) / 10;
        const radio = b.celda === "circulo" ? celda / 2 : b.celda === "suave" ? celda * 0.28 : celda * 0.1;
        let cuerpo = Math.round(celda * 0.5);
        letra(700, cuerpo, typoOf(b, "titulo").font);
        cuerpo *= Math.min(1, (celda * 0.72) / ctx.measureText("88").width);
        const equis = (x, y, unaSola) => {
            const borde = celda * 0.24;
            ctx.strokeStyle = b.numberColors.tomadoText;
            ctx.lineWidth = celda * (unaSola ? 0.07 : 0.085);
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x + borde, y + celda - borde);
            ctx.lineTo(x + celda - borde, y + borde);
            if (!unaSola) {
                ctx.moveTo(x + borde, y + borde);
                ctx.lineTo(x + celda - borde, y + celda - borde);
            }
            ctx.stroke();
        };
        const cuadricula = {
            parte: "numeros",
            h: 24 * m + lado,
            draw(y) {
                const x0 = (W - lado) / 2;
                const y0 = y + 24 * m;
                for (let i = 0; i < 100; i++) {
                    const num = numTxt(i);
                    const tomado = estaTomado(datos[num] || { estado: "Disponible" }) || (p?.ejemplo && VENDIDOS_EJEMPLO.has(num));
                    const x = x0 + (i % 10) * (celda + GAP);
                    const yy = y0 + Math.floor(i / 10) * (celda + GAP);
                    ctx.fillStyle = tomado ? b.numberColors.tomadoBg : b.numberColors.disponibleBg;
                    rectRedondeado(ctx, x, yy, celda, celda, radio);
                    ctx.fill();
                    if (tomado && b.icons.tomado.enabled && icoTomado) {
                        dibujarContenida(ctx, icoTomado, x + celda * 0.15, yy + celda * 0.15, celda * 0.7, celda * 0.7);
                        continue;
                    }
                    // Sin el ícono (no cargó) se marca con X: nunca queda como libre
                    if (tomado && (b.icons.tomado.enabled || b.marca === "x")) {
                        equis(x, yy, false);
                        continue;
                    }
                    letra(700, cuerpo, typoOf(b, "titulo").font);
                    ctx.fillStyle = tomado ? b.numberColors.tomadoText : b.numberColors.disponibleText;
                    ctx.fillText(num, x + celda / 2, yy + celda / 2);
                    if (tomado) equis(x, yy, true);
                }
            }
        };
        bloques.push(
            esMil(p)
                ? bloqueMil({ ctx, b, font: typoOf(b, "titulo").font, mt: 24 * m, mb: 0, base: 520 * Math.min(1, Math.max(0.75, k)), max: 780 })
                : cuadricula
        );

        // Precio grande y cuándo se sortea
        const precio = Number(String(p?.precio || "").replace(/\D/g, ""));
        if (precio) texto("precio", `${colones(precio)} por número`, "precio", 700, b.textColors.costo, 26, 1, letraCifras(typoOf(b, "precio").font));
        const tabla = textoTabla(p);
        if (tabla) texto("precio", tabla, "modalidadFecha", 700, b.textColors.costo, 8, 1, letraCifras(typoOf(b, "modalidadFecha").font));
        const fecha = formatFechaLargaEs(p?.fecha_sorteo || "");
        let tamFecha; // Lo que sigue a la fecha no la supera en tamaño
        if (fecha) {
            tamFecha = texto("precio", `Se sortea el ${fecha.charAt(0).toLowerCase()}${fecha.slice(1)}`, "modalidadFecha", 700, b.textColors.modalidadFecha, 8);
        }
        const juega = { Chances: "Con Chances", "Loteria Nacional": "Con la Lotería Nacional", RNG: "Sorteo en la app" }[p?.modalidad];
        if (juega) texto("precio", juega, "modalidadFecha", 400, b.textColors.modalidadFecha, 0, 1, undefined, tamFecha);
        if (conLoteria(p)) texto("precio", REGLA_LOTERIA, "modalidadFecha", 700, b.textColors.modalidadFecha, 8);

        // Contacto: WhatsApp y SINPE lado a lado, con el número bien grande
        const kc = Math.min(1, Math.max(0.8, k));
        const datosContacto = [
            ["Aparte su número", p?.whatsapp, "whatsapp", icoWa, b.textColors.whatsapp],
            ["SINPE Móvil", p?.sinpe, "sinpe", icoSinpe, b.textColors.sinpe]
        ].filter(([, numero]) => String(numero || "").trim());
        if (!datosContacto.length) return bloques;
        const solo = datosContacto.length === 1;
        const col = solo ? INNER : (INNER - 30) / 2;
        /** Tamaño reducido para que el texto (más un ícono de `icono` letras y 14 px) quepa. */
        const caber = (txt, size, peso, font, ancho, icono = 0) => {
            letra(peso, size, font);
            const total = ctx.measureText(txt).width + size * icono;
            const libre = ancho - (icono ? 14 : 0);
            return total > libre ? (size * libre) / total : size;
        };
        const items = datosContacto.map(([rotulo, numero, clave, ico, color]) => {
            const font = letraCifras(typoOf(b, clave).font);
            const base = typoOf(b, clave).size * kc * (solo ? 1.25 : 1);
            const num = telefonoLegible(numero);
            const icono = ico ? 1.1 : 0;
            return {
                rotulo,
                num,
                ico,
                color,
                font,
                sr: caber(rotulo, base * 0.85, 600, font, col, icono),
                sn: caber(num, base * 1.9, 700, font, col),
                fila: caber(`${rotulo}: ${num}`, base * 1.6, 600, font, INNER, icono)
            };
        });
        /** Ícono (si lo hay) y texto, centrados en `cx`. */
        const conIcono = (txt, ico, size, cx, cy) => {
            const icono = ico ? size * 1.1 : 0;
            const total = (ico ? icono + 14 : 0) + ctx.measureText(txt).width;
            let x = cx - total / 2;
            if (ico) {
                dibujarContenida(ctx, ico, x, cy - icono / 2, icono, icono);
                x += icono + 14;
            }
            ctx.textAlign = "left";
            ctx.fillText(txt, x, cy);
            ctx.textAlign = "center";
        };
        const mt = 26 * m;
        // Un dato largo (no es un teléfono) se ve mejor en su propia fila a todo el ancho
        const enFilas = !solo && items.some((x) => !/^\+?[\d\s()-]{7,16}$/.test(x.num) && x.sn < x.fila);
        if (enFilas) {
            const sep = 6 * m;
            bloques.push({
                parte: "contacto",
                h: mt + items.reduce((t, x) => t + x.fila * 1.3, sep),
                draw(y) {
                    let yy = y + mt;
                    items.forEach((x) => {
                        letra(600, x.fila, x.font);
                        ctx.fillStyle = x.color;
                        conIcono(`${x.rotulo}: ${x.num}`, x.ico, x.fila, W / 2, yy + x.fila * 0.65);
                        yy += x.fila * 1.3 + sep;
                    });
                }
            });
            return bloques;
        }
        const sn = Math.min(...items.map((x) => x.sn));
        const altoRotulo = Math.max(...items.map((x) => x.sr)) * 1.3;
        bloques.push({
            parte: "contacto",
            h: mt + altoRotulo + sn * 1.2,
            draw(y) {
                items.forEach((x, i) => {
                    const cx = solo ? W / 2 : (W - INNER) / 2 + col / 2 + i * (col + 30);
                    ctx.fillStyle = x.color;
                    letra(600, x.sr, x.font);
                    conIcono(x.rotulo, x.ico, x.sr, cx, y + mt + altoRotulo / 2);
                    letra(700, sn, x.font);
                    ctx.fillText(x.num, cx, y + mt + altoRotulo + sn * 0.6);
                });
            }
        });
        return bloques;
    }

    /**
     * Dibuja el afiche 1080×1920 en un canvas; es el único dibujante (vista previa y descarga).
     * `escala` reduce el canvas y `p` permite ver datos todavía sin guardar.
     * Devuelve el canvas y la franja vertical [desde, hasta] de cada parte.
     * Antes se fotografiaba el HTML con html2canvas, pero en el iPhone esa copia a veces se
     * quedaba esperando para siempre y el botón no volvía a responder hasta cerrar la pestaña.
     */
    async function dibujarBanner(b, escala = 1, p = project) {
        const moderno = b.estilo === "moderno";
        const W = 1080;
        const H = 1920;
        const INNER = 1000;
        const n = p?.cantidad_premios || 1;
        const tTitulo = typoOf(b, "titulo");
        const conCifras = (t) => ({ ...t, font: letraCifras(t.font) });
        const tPrecio = conCifras(typoOf(b, "precio"));
        const tMod = typoOf(b, "modalidadFecha");
        const tWa = conCifras(typoOf(b, "whatsapp"));
        const tSinpe = conCifras(typoOf(b, "sinpe"));
        const baseFont = tTitulo.font || b.font || "Inter, sans-serif";

        const premios = [];
        [1, 2, 3].forEach((i) => {
            const t = p?.[`premio_${i}`];
            if (n >= i && t) {
                premios.push({ txt: `${premioLabel(i)}: ${t}`, c: b.textColors[`premio${i}`], clave: `premio${i}`, typo: typoOf(b, `premio${i}`) });
            }
        });

        const usaLogo = b.head.mode === "logo" && b.head.logoUrl;
        const [logo, icoWa, icoSinpe, icoTomado] = await Promise.all([
            usaLogo ? cargarImagen(b.head.logoUrl) : null,
            b.icons.whatsapp.enabled ? cargarImagen(b.icons.whatsapp.url || DEFAULT_ICON.whatsapp) : null,
            b.icons.sinpe.enabled ? cargarImagen(b.icons.sinpe.url || DEFAULT_ICON.sinpe) : null,
            b.icons.tomado.enabled ? cargarImagen(b.icons.tomado.url || DEFAULT_ICON.tomado) : null,
            cargarFuentes([
                `700 ${tTitulo.size}px ${tTitulo.font}`,
                `700 26px ${baseFont}`,
                `700 ${tPrecio.size}px ${tPrecio.font}`,
                `400 ${tMod.size}px ${tMod.font}`,
                `700 ${tMod.size}px ${letraCifras(tMod.font)}`,
                `400 ${tMod.size}px ${letraCifras(tMod.font)}`,
                `400 ${tWa.size}px ${tWa.font}`,
                `400 ${tSinpe.size}px ${tSinpe.font}`,
                ...premios.map((x) => `700 ${x.typo.size}px ${x.typo.font}`),
                ...(moderno
                    ? [tWa, tSinpe].flatMap((t) => [`600 ${t.size}px ${t.font}`, `700 ${t.size}px ${t.font}`])
                    : [])
            ])
        ]);

        const canvas = document.createElement("canvas");
        canvas.width = Math.round(W * escala);
        canvas.height = Math.round(H * escala);
        const ctx = canvas.getContext("2d");
        if (escala !== 1) ctx.scale(canvas.width / W, canvas.height / H);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const fuente = (peso, t) => `${peso} ${t.size}px ${t.font}`;

        // Cada bloque mide su alto primero; luego todo se centra en vertical como el flex del HTML.
        const bloquesClasicos = (k, kContacto) => {
            const bloques = [];
            const texto = (parte, txt, clave, t, peso, color, lh, mt, mb) => {
                const size = crecer(ctx, txt, t.size, kDe(b, clave, k), peso, t.font, INNER);
                t = { ...t, size };
                ctx.font = fuente(peso, t);
                const lineas = partirLineas(ctx, txt, INNER);
                const alto = lineas.length * t.size * lh;
                bloques.push({
                    parte,
                    h: mt + alto + mb,
                    draw(y) {
                        ctx.font = fuente(peso, t);
                        ctx.fillStyle = color;
                        lineas.forEach((l, i) => ctx.fillText(l, W / 2, y + mt + (i + 0.5) * t.size * lh));
                    }
                });
            };
            // Contacto: crece más que el resto, sin pasar de 110 px ni del ancho útil
            const tamContacto = (txt, t, clave, ico) => {
                const kk = kDe(b, clave, kContacto);
                if (kk <= 1) return t.size;
                ctx.font = fuente(400, t);
                const porPx = ctx.measureText(txt).width / t.size + (ico ? 1 : 0);
                const tope = Math.min(110, (INNER - (ico ? 12 : 0)) / porPx);
                return Math.max(t.size, Math.min(t.size * (1 + (kk - 1) * 2.4), tope));
            };
            let sizeWa = tamContacto(p?.whatsapp || "", tWa, "whatsapp", icoWa);
            let sizeSinpe = tamContacto(p?.sinpe || "", tSinpe, "sinpe", icoSinpe);
            if (tWa.size === tSinpe.size) sizeWa = sizeSinpe = Math.min(sizeWa, sizeSinpe);
            const fila = (txt, t, ico, color, mt) => {
                const alto = Math.max(ico ? t.size : 0, t.size * 1.2);
                bloques.push({
                    parte: "contacto",
                    h: mt + alto,
                    draw(y) {
                        ctx.font = fuente(400, t);
                        ctx.fillStyle = color;
                        const tw = ctx.measureText(txt).width;
                        const total = (ico ? t.size + 12 : 0) + tw;
                        let x = (W - total) / 2;
                        const cy = y + mt + alto / 2;
                        if (ico) {
                            dibujarContenida(ctx, ico, x, cy - t.size / 2, t.size, t.size);
                            x += t.size + 12;
                        }
                        ctx.textAlign = "left";
                        ctx.fillText(txt, x, cy);
                        ctx.textAlign = "center";
                    }
                });
            };

            // Encabezado: logotipo o título
            if (usaLogo) {
                const h = tTitulo.size;
                bloques.push({
                    parte: "titulo",
                    h: h + 16,
                    draw(y) {
                        if (!logo) return;
                        // Ancho según la proporción del logotipo, hasta el ancho útil (1080 - 2×40 de margen)
                        const w = Math.min(W - 80, (logo.naturalWidth / logo.naturalHeight) * h);
                        dibujarContenida(ctx, logo, (W - w) / 2, y, w, h);
                    }
                });
            } else {
                const title = b.head.title || p?.nombre_display || p?.sheet_name || "Rifa";
                texto("titulo", title, "titulo", tTitulo, 700, b.textColors.titulo || "#FFFFFF", 1.15, 0, 16);
            }

            // Premios (separados 4 px, con 12 px antes de la cuadrícula)
            premios.forEach((x, i) =>
                texto("premios", x.txt, x.clave, x.typo, 700, x.c, 1.2, 4, i === premios.length - 1 ? 4 + 12 : 0)
            );
            if (!premios.length) bloques.push({ h: 12, draw() {} });

            // Cuadrícula 10×10
            const GAP = 6;
            const celda = (INNER - GAP * 9) / 10;
            ctx.font = `700 44px ${baseFont}`;
            const cuerpo = 44 * Math.min(1, (celda * 0.72) / ctx.measureText("88").width);
            const cuadricula = {
                parte: "numeros",
                h: 12 + INNER + 20,
                draw(y) {
                    const x0 = (W - INNER) / 2;
                    const y0 = y + 12;
                    ctx.font = `700 ${cuerpo}px ${baseFont}`;
                    for (let i = 0; i < 100; i++) {
                        const num = String(i).padStart(2, "0");
                        const info = datos[num] || { estado: "Disponible" };
                        const taken = estaTomado(info) || (p?.ejemplo && VENDIDOS_EJEMPLO.has(num));
                        const x = x0 + (i % 10) * (celda + GAP);
                        const yy = y0 + Math.floor(i / 10) * (celda + GAP);
                        ctx.fillStyle = taken ? b.numberColors.tomadoBg : b.numberColors.disponibleBg;
                        rectRedondeado(ctx, x, yy, celda, celda, 6);
                        ctx.fill();
                        if (taken && b.icons.tomado.enabled) {
                            if (icoTomado) dibujarContenida(ctx, icoTomado, x + celda * 0.15, yy + celda * 0.15, celda * 0.7, celda * 0.7);
                            continue;
                        }
                        ctx.fillStyle = taken ? b.numberColors.tomadoText : b.numberColors.disponibleText;
                        ctx.fillText(taken ? "ø" : num, x + celda / 2, yy + celda / 2);
                    }
                }
            };
            bloques.push(esMil(p) ? bloqueMil({ ctx, b, font: baseFont, mt: 12, mb: 20, base: 520, max: 780 }) : cuadricula);
            bloques.push({ h: 28, draw() {} });

            // Precio, modalidad y fecha, WhatsApp y SINPE
            const fechaLarga = formatFechaLargaEs(p?.fecha_sorteo || "");
            texto("precio", `Precio: ${formatColonPrice(p?.precio || "")}`, "precio", tPrecio, 700, b.textColors.costo, 1.2, 8, 0);
            const tabla = textoTabla(p);
            if (tabla) texto("precio", tabla, "modalidadFecha", conCifras(tMod), 400, b.textColors.modalidadFecha, 1.25, 8, 0);
            texto("precio", `${p?.modalidad || ""}${fechaLarga ? ": " + fechaLarga : ""}`, "modalidadFecha", tMod, 400, b.textColors.modalidadFecha, 1.25, 8, 0);
            if (conLoteria(p)) texto("precio", REGLA_LOTERIA, "modalidadFecha", tMod, 700, b.textColors.modalidadFecha, 1.25, 8, 0);
            fila(p?.whatsapp || "", { ...tWa, size: sizeWa }, icoWa, b.textColors.whatsapp, 12);
            fila(p?.sinpe || "", { ...tSinpe, size: sizeSinpe }, icoSinpe, b.textColors.sinpe, 8);
            return bloques;
        };

        const sumar = (lista) => lista.reduce((s, x) => s + x.h, 0);
        let lista;
        if (moderno) {
            const recursos = { ctx, b, p, logo, icoWa, icoSinpe, icoTomado };
            const k = mayorK(0.14, 1.5, (x) => sumar(bloquesModernos(recursos, x)) <= H - 80);
            lista = bloquesModernos(recursos, k);
        } else {
            // Primero crece el contacto y luego el resto; con 1 queda como siempre, nunca se encoge
            const cabe = (k, kContacto) => sumar(bloquesClasicos(k, kContacto)) <= H - 88;
            const kContacto = mayorK(1, CRECE_MAX, (x) => cabe(1, x));
            lista = bloquesClasicos(mayorK(1, CRECE_MAX, (x) => cabe(x, kContacto)), kContacto);
        }

        const mil = esMil(p) && lista.find((x) => x.parte === "numeros");
        if (mil) mil.h += Math.max(0, Math.min(mil.max - mil.h, H - 88 - sumar(lista)));

        ctx.fillStyle = fondoBanner(ctx, b, W, H);
        ctx.fillRect(0, 0, W, H);
        const total = sumar(lista);
        let y = 40 + (H - 40 - 48 - total) / 2;
        const partes = {};
        lista.forEach((x) => {
            x.draw(y);
            if (x.parte) partes[x.parte] = [partes[x.parte] ? partes[x.parte][0] : y, y + x.h];
            y += x.h;
        });
        return { canvas, partes };
    }

    function estaTomado(info) {
        return info.estado === "Reservado" || info.estado === "Pagado" || info.estado === "Vendido";
    }

    /** Dibuja el afiche a 1080×1920 y lo devuelve como JPG. */
    async function generarBannerBlob() {
        if (bannerBusy) throw Object.assign(new Error("La imagen se está creando. Espere un momento."), { tipo: "imagen" });
        bannerBusy = true;
        const buttons = Array.from(document.querySelectorAll('[data-share-act="both"], [data-share-act="download"]'));
        buttons.forEach((btn) => (btn.disabled = true));
        showMessage("Creando la imagen…", "info");
        let canvas = null;
        try {
            canvas = (await dibujarBanner(diseno)).canvas;
            return await canvasToBlob(canvas, "image/jpeg", 0.92);
        } finally {
            // El iPhone limita la memoria total de los canvas: se libera en cuanto hay JPG.
            if (canvas) canvas.width = canvas.height = 0;
            buttons.forEach((btn) => (btn.disabled = false));
            bannerBusy = false;
        }
    }

    /** La imagen completa, tal como se comparte, en la misma ventana de siempre. */
    async function verImagenGrande() {
        const abridor = document.activeElement;
        try {
            openBannerResult(await generarBannerBlob(), nombreArchivoImagen(), "", abridor);
        } catch (e) {
            showMessage(mensajeError(e), "error");
        }
    }

    async function descargarBannerJpg() {
        if (bannerBusy) return;
        const abridor = document.activeElement;
        try {
            const blob = await generarBannerBlob();
            const filename = nombreArchivoImagen();
            if (isMobileLike()) {
                openBannerResult(blob, filename, "", abridor);
            } else {
                downloadBlob(blob, filename);
                showMessage("Imagen descargada.", "success");
            }
        } catch (e) {
            showMessage(mensajeError(e), "error");
        }
    }

    /* ---------- Sorteo en la app: lo hace el servidor, solo entre números pagados ---------- */
    const ORDINAL_PREMIO = { 1: "1.er", 2: "2.º", 3: "3.er" };
    const MSG_SORTEADA = "La rifa ya se sorteó. No se pueden vender más números.";

    function sorteosRifa() {
        return ((project?.modalidad === "RNG" || esMil()) && project.sorteos) || [];
    }

    /** El primer premio sin sorteo; 0 = ya salieron todos. */
    function premioSiguiente() {
        const hechos = new Set(sorteosRifa().map((s) => Number(s.premio)));
        const total = Number(project?.cantidad_premios) || 1;
        for (let i = 1; i <= total; i++) if (!hechos.has(i)) return i;
        return 0;
    }

    function pagadosNums() {
        return numerosVendidos().filter((n) => datos[n].estado === "Pagado");
    }

    /** Cuántos entran en el próximo sorteo: tras el primero la lista queda fija y la lleva el servidor. */
    function participanCuantos() {
        return sorteosRifa().length ? Number(project.sorteo_quedan) || 0 : pagadosNums().length;
    }

    function cuantosNumeros(n, verbo, verbos) {
        return `${n === 1 ? verbo : verbos} ${miles(n)} ${n === 1 ? "número" : "números"}`;
    }

    function ultimoSorteo() {
        return sorteosRifa().reduce((u, s) => (!u || String(s.fecha) >= String(u.fecha) ? s : u), null);
    }

    /** Sin número: con «sin ganador», nadie pagó el oficial o ese número ya había ganado. */
    function textoSinGanador(s) {
        const repetido = sorteosRifa().some((o) => Number(o.premio) !== Number(s.premio) && o.numero === s.oficial);
        return repetido ? `Sin ganador: el ${s.oficial} ya ganó otro premio` : `Sin ganador: nadie pagó el ${s.oficial}`;
    }

    function anuncioSorteo(s) {
        if (!s.numero) return `${textoSinGanador(s)}.`;
        return `Ganó el ${numTxt(s.numero)}${s.nombre ? ": " + s.nombre : ""}.`;
    }

    /** Con «sin ganador», del 2.º premio en adelante se anota aunque no queden participantes. */
    function puedeSortear(quedan) {
        return !!quedan || (conLoteria() && project.sin_ganador === "nadie" && sorteosRifa().length > 0);
    }

    /* ---------- Resultado de la lotería (rifas de 1 000) ---------- */
    function leerResultado() {
        const numero = $("rf-lot-numero").value;
        const serie = $("rf-lot-serie").value;
        const oficial = /^\d{2}$/.test(numero) && /^\d{1,3}$/.test(serie) ? numero + serie.slice(-1) : "";
        return { numero, serie, oficial };
    }

    /** Lo que pasará con ese número oficial; la última palabra la tiene el servidor. */
    function textoResultado(oficial) {
        const sorteos = sorteosRifa();
        const info = datos[oficial];
        const repetido = sorteos.some((s) => s.numero === oficial);
        // La lista de participantes queda fija con el primer sorteo: un pago posterior no entra
        const primero = sorteos.reduce((f, s) => (!f || String(s.fecha) < f ? String(s.fecha) : f), "");
        const tarde = !!primero && String(info?.pagado_en || "") > primero;
        if (!repetido && !tarde && info?.estado === "Pagado") {
            return `Gana el ${oficial}${info.nombre ? ": " + info.nombre : ""}, pagado.`;
        }
        const motivo = repetido
            ? `El ${oficial} ya ganó otro premio.`
            : tarde
              ? `El ${oficial} se pagó después del primer sorteo y no participa.`
              : `El ${oficial} no está pagado.`;
        if (project.sin_ganador === "nadie") return `${motivo} El premio queda sin ganador.`;
        const n = participanCuantos();
        return `${motivo} La app sacará el ganador entre ${miles(n)} ${n === 1 ? "número pagado" : "números pagados"}.`;
    }

    function pintarLoteria(premio) {
        const form = $("rf-loteria");
        const ver = conLoteria() && !esVendedor() && !!premio;
        form.hidden = !ver;
        if (!ver) return;
        const campos = [$("rf-lot-numero"), $("rf-lot-serie")];
        // Si el premio cambió (se anotó desde otro teléfono), lo escrito era para el anterior
        if (form.dataset.premio && form.dataset.premio !== String(premio)) campos.forEach((c) => (c.value = ""));
        form.dataset.premio = String(premio);
        if (rngOp) {
            campos[0].value = rngOp.numero;
            campos[1].value = rngOp.serie;
        }
        campos.forEach((c) => (c.disabled = !!rngOp));
        $("rf-lot-titulo").textContent = `Resultado del ${ORDINAL_PREMIO[premio]} premio`;
        const { oficial } = leerResultado();
        const quedan = participanCuantos();
        const puede = puedeSortear(quedan);
        const fecha = String(project.fecha_sorteo || "").slice(0, 10);
        const antes = !rngOp && !!fecha && hoyIso() < fecha;
        let vista = "";
        if (!puede) vista = sorteosRifa().length ? "No quedan números participantes para sortear." : "Todavía no hay números pagados.";
        else if (oficial) vista = textoResultado(oficial);
        const caja = $("rf-lot-vista");
        // Solo si cambia: así un lector de pantalla no lo repite
        if (caja.textContent !== vista) caja.textContent = vista;
        $("rf-lot-fecha").hidden = !antes;
        $("rf-lot-fecha").textContent = antes
            ? `Podrá anotar el resultado a partir del ${formatFechaLargaEs(fecha).toLowerCase()}.`
            : "";
        const btn = $("rf-lot-guardar");
        btn.disabled = !rngOp && (!oficial || antes || !puede);
        btn.textContent = rngOp ? "Intentar de nuevo" : "Guardar el resultado";
    }

    /** «29 de diciembre, 7:30 p. m.» */
    function fechaSorteoHecho(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(iso || ""));
        if (!m) return "";
        const dia = new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString("es-CR", { day: "numeric", month: "long" });
        const h = +m[4];
        return `${dia}, ${h % 12 || 12}:${m[5]} ${h < 12 ? "a. m." : "p. m."}`;
    }

    function apartadosSinPagar() {
        return numerosVendidos().filter((n) => datos[n].estado === "Reservado" && !esPorConfirmar(datos[n])).length;
    }

    function pintarAvisosSorteo() {
        const box = $("rf-sorteo-avisos");
        const ver = !esVendedor() && !sorteosRifa().length;
        const apartados = ver ? apartadosSinPagar() : 0;
        const conf = ver && dineroActivo() ? porConfirmar().length : 0;
        const huella = JSON.stringify([apartados, conf]);
        if (box.dataset.huella === huella) return;
        box.dataset.huella = huella;
        const aviso = (texto, accion, alTocar) => {
            const card = crear("div", "rf-card");
            card.append(crear("p", "", texto), boton(accion, "rifa-btn", alTocar));
            return card;
        };
        const cards = [];
        if (apartados) {
            const texto = apartados === 1 ? "1 apartado sin pagar. No participa." : `${apartados} apartados sin pagar. No participan.`;
            cards.push(aviso(texto, "Cobrarles", () => irACompradores("deben")));
        }
        if (conf) {
            const texto =
                conf === 1
                    ? "1 pago por confirmar. No participa hasta que lo confirme."
                    : `${conf} pagos por confirmar. No participan hasta que los confirme.`;
            cards.push(aviso(texto, "Confirmar", () => showAdTab("equipo")));
        }
        box.replaceChildren(...cards);
    }

    function pintarGanadores() {
        const ul = $("rifa-rng-winners");
        const sorteos = sorteosRifa();
        const varios = (Number(project.cantidad_premios) || 1) > 1;
        const conNumero = sorteos.filter((s) => s.numero);
        const reciente = conNumero.reduce((u, s) => (!u || String(s.fecha) >= String(u.fecha) ? s : u), null);
        const items = sorteos.map((s) => {
                const li = crear("li");
                if (s.numero) li.append(crear("strong", "", numTxt(s.numero)));
                if (s.nombre) li.append(document.createTextNode(s.nombre));
                const premio = [varios ? `${ORDINAL_PREMIO[s.premio] || s.premio} premio` : "", s.premio_texto].filter(Boolean).join(": ");
                if (premio) li.append(crear("span", "", premio));
                if (s.resultado) {
                    const [salio, serie] = String(s.resultado).split("-");
                    li.append(crear("span", "", `Salió el ${salio}, serie ${serie}`));
                    if (!s.numero) li.append(crear("span", "", textoSinGanador(s)));
                }
                const n = Number(s.cantidad) || 0;
                li.append(crear("span", "", [fechaSorteoHecho(s.fecha), cuantosNumeros(n, "Participó", "Participaron")].filter(Boolean).join(" · ")));
                if (s.numero && !esVendedor()) li.append(accionesGanador(s, varios, s === reciente));
                return li;
        });
        // Solo si cambia: así no se pierde el foco en cada actualización
        if (ul.innerHTML !== items.map((li) => li.outerHTML).join("")) ul.replaceChildren(...items);
    }

    /** Anunciar, escribirle al ganador y copiar. El anuncio lleva solo el primer nombre. */
    function accionesGanador(s, varios, principal) {
        const n = numTxt(s.numero);
        const info = datos[n] || {};
        const nombre = String(s.nombre || info.nombre || "").trim().split(/\s+/)[0];
        const premio = s.premio_texto ? ` Premio: ${s.premio_texto}.` : "";
        const cual = varios ? `¡Ganador del ${ORDINAL_PREMIO[s.premio]} premio` : "¡Ya hay ganador";
        const anuncio = `🎉 ${cual} en la rifa «${tituloRifa()}»! Salió el ${n}${nombre ? ": " + nombre : ""}.${premio} ¡Gracias por apoyar!`;
        const caja = crear("div", "rf-anuncio");
        caja.append(
            boton("Anunciar al ganador", "rifa-btn" + (principal ? " rifa-btn--primary" : ""), () => window.open(waUrl("", anuncio), "_blank", "noopener"))
        );
        const tel = telefonoWa(info.telefono);
        caja.dataset.clave = `${tel} ${anuncio}`; // si cambia el teléfono, se repinta
        if (tel) {
            const texto = `¡Hola${nombre ? " " + nombre : ""}! 🎉 Su número ${n} ganó en la rifa «${tituloRifa()}».${premio} ¡Felicidades!`;
            caja.append(boton(nombre ? `Escribirle a ${nombre}` : "Escribirle al ganador", "rifa-btn", () => window.open(waUrl(tel, texto), "_blank", "noopener")));
        }
        caja.append(boton("Copiar anuncio", "rf-linkbtn", () => void copiarTexto(anuncio, "Anuncio copiado. Péguelo en el chat o grupo.")));
        return caja;
    }

    /** Repinta el panel. Durante el giro no, para no adelantar el resultado. */
    function pintarSorteo() {
        const btn = $("rifa-rng-btn");
        if (!project || !btn || rngBusy) return;
        const sorteos = sorteosRifa();
        const estado = $("rf-sorteo-estado");
        if (rngOp) {
            const hecho = sorteos.find((s) => Number(s.premio) === rngOp.premio);
            if (hecho) {
                rngOp = null;
                estado.textContent = anuncioSorteo(hecho);
            }
        }
        const premio = premioSiguiente();
        const quedan = participanCuantos();
        let texto;
        if (sorteos.length) {
            const n = Number(sorteos[0].cantidad) || 0;
            texto = `${cuantosNumeros(n, "Participó", "Participaron")} ${n === 1 ? "pagado" : "pagados"}.`;
            if (premio && !puedeSortear(quedan) && !esVendedor()) texto += " No quedan números participantes para sortear.";
        } else {
            texto = quedan
                ? `${cuantosNumeros(quedan, "Participa", "Participan")} ${quedan === 1 ? "pagado" : "pagados"}.`
                : "Todavía no hay números pagados.";
        }
        $("rf-sorteo-participan").textContent = texto;
        pintarAvisosSorteo();
        const ultimo = ultimoSorteo();
        const display = $("rifa-rng-display");
        display.textContent = ultimo?.numero ? numTxt(ultimo.numero) : esMil() ? "---" : "--";
        // Con lotería no hay giro que esperar: el número grande solo aparece si ya hay ganador
        const loteria = conLoteria();
        display.hidden = loteria && !ultimo?.numero;
        $("rf-sorteo-intro").hidden = loteria;
        $("rf-sorteo-intro-loteria").hidden = !loteria;
        pintarGanadores();
        pintarLoteria(premio);
        btn.hidden = esVendedor() || !premio || loteria;
        btn.disabled = !rngOp && !quedan;
        btn.textContent = rngOp
            ? "Intentar de nuevo"
            : (Number(project.cantidad_premios) || 1) > 1 && premio
              ? `Sortear el ${ORDINAL_PREMIO[premio]} premio`
              : "Sortear el ganador";
    }

    /** Antes del primer sorteo: lo apartado y lo que está por confirmar queda fuera. */
    function lineasFuera() {
        if (sorteosRifa().length) return [];
        const apartados = apartadosSinPagar();
        const conf = dineroActivo() ? porConfirmar().length : 0;
        const fuera = [
            apartados ? `${apartados} ${apartados === 1 ? "apartado" : "apartados"} sin pagar` : "",
            conf ? `${conf} ${conf === 1 ? "pago" : "pagos"} por confirmar` : ""
        ].filter(Boolean);
        if (!fuera.length) return [];
        const uno = apartados + conf === 1;
        return [`${uno ? "Queda" : "Quedan"} ${fuera.join(" y ")}: no ${uno ? "participa" : "participan"}.`];
    }

    function preguntaResultado({ numero, serie, oficial }) {
        return [
            "¿Guardar este resultado?",
            `Número ${numero}, serie ${serie}. Número ganador: ${oficial}.`,
            textoResultado(oficial),
            ...lineasFuera(),
            "Después no se puede cambiar."
        ].join("\n");
    }

    function preguntaSorteo() {
        const n = participanCuantos();
        const lineas = [
            "¿Sortear ahora?",
            `${cuantosNumeros(n, "Participa", "Participan")} ${n === 1 ? "pagado" : "pagados"}. El resultado queda guardado y no se puede repetir.`
        ];
        lineas.push(...lineasFuera());
        const fecha = String(project.fecha_sorteo || "").slice(0, 10);
        if (fecha && hoyIso() < fecha) {
            lineas.push(`La fecha del sorteo es el ${formatFechaLargaEs(fecha).toLowerCase()}. Todavía no llega.`);
        }
        return lineas.join("\n");
    }

    /**
     * Gira mientras llega el ganador; luego frena y se detiene en él. Con temporizadores y por
     * reloj: también termina con la pestaña del navegador oculta.
     */
    function girarSorteo(posibles, gen) {
        const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const inicio = Date.now();
        let ganador = "";
        let freno = 0;
        let listo;
        const fin = new Promise((r) => (listo = r));
        const mostrar = (t) => {
            const d = $("rifa-rng-display");
            if (d) d.textContent = t;
        };
        function paso() {
            if (gen !== generacion) return;
            const ahora = Date.now();
            let espera = 80;
            if (ganador) {
                if (!freno && ahora - inicio >= 3000) freno = ahora;
                if (quieto || document.hidden || (freno && ahora - freno >= 3000)) {
                    mostrar(ganador);
                    listo();
                    return;
                }
                if (freno) espera = 80 + 420 * Math.pow((ahora - freno) / 3000, 2);
            }
            // Math.random solo decora: el ganador lo decide el servidor
            mostrar(quieto ? "…" : posibles[Math.floor(Math.random() * posibles.length)]);
            rngTimer = setTimeout(paso, espera);
        }
        paso();
        return {
            terminar(numero) {
                ganador = numero;
                if (quieto) {
                    clearTimeout(rngTimer);
                    paso();
                }
                return fin;
            },
            detener() {
                clearTimeout(rngTimer);
            }
        };
    }

    /** Mismo op en cada intento: si ya se sorteó, el servidor devuelve ese resultado. */
    async function enviarSorteo(cuerpo, gen) {
        const pausas = [1500, 4000];
        for (let intento = 0; ; intento++) {
            try {
                return await api.post(cuerpo, { timeoutMs: 25000 });
            } catch (e) {
                const dudoso = ["red", "tiempo", "respuesta"].includes(e.tipo) || e.code === "OCUPADO";
                if (!dudoso) throw e;
                e.sinConfirmar = true;
                if (intento >= pausas.length || gen !== generacion) throw e;
                await new Promise((r) => setTimeout(r, pausas[intento]));
                if (gen !== generacion) throw e;
            }
        }
    }

    /** El sorteo en la app y, en las de 1 000 con lotería, anotar el resultado: mismo envío. */
    async function sortear() {
        if (rngBusy || guardando || esVendedor()) return;
        const loteria = conLoteria();
        let op = rngOp;
        if (!op) {
            const premio = premioSiguiente();
            if (!premio || !puedeSortear(participanCuantos())) return;
            let resultado = null;
            if (loteria) {
                resultado = leerResultado();
                const fecha = String(project.fecha_sorteo || "").slice(0, 10);
                if (!resultado.oficial || (fecha && hoyIso() < fecha)) return;
                if (!confirm(preguntaResultado(resultado))) return;
            } else if (!confirm(preguntaSorteo())) {
                return;
            }
            op = { premio, op: nuevoOp() };
            if (resultado) Object.assign(op, { numero: resultado.numero, serie: resultado.serie });
        }
        const gen = generacion;
        const ganados = new Set(sorteosRifa().map((s) => numTxt(s.numero)));
        const pagados = pagadosNums();
        let posibles = pagados.filter((n) => !ganados.has(n));
        if (!posibles.length) posibles = todosLosNumeros();
        rngBusy = true;
        // Sin botones de anuncio durante el giro; vuelven al repintar
        $("rifa-rng-winners").querySelectorAll(".rf-anuncio").forEach((el) => el.remove());
        guardando = true;
        epoca++;
        rngOp = op;
        const btn = $(loteria ? "rf-lot-guardar" : "rifa-rng-btn");
        btn.disabled = true;
        btn.textContent = loteria ? "Guardando…" : "Sorteando…";
        if (loteria) ["rf-lot-numero", "rf-lot-serie"].forEach((id) => ($(id).disabled = true));
        $("rf-sorteo-estado").textContent = "";
        let giro = loteria ? null : girarSorteo(posibles, gen);
        let d = null;
        let error = null;
        try {
            const cuerpo = { action: "sortear", hash: adminHash, premio: op.premio, participantes: pagados, op: op.op };
            if (loteria) Object.assign(cuerpo, { numero: op.numero, serie: op.serie });
            const res = await enviarSorteo(cuerpo, gen);
            d = res.data || res;
        } catch (e) {
            error = e;
        }
        if (gen !== generacion) return;
        const sorteado = d?.sorteado;
        const numero = sorteado?.numero ? numTxt(sorteado.numero) : "";
        // Con lotería solo hay giro cuando el ganador lo sacó la app
        if (loteria && numero && numero !== sorteado.oficial) {
            $("rifa-rng-display").hidden = false;
            giro = girarSorteo(posibles, gen);
        }
        if (giro) {
            if (numero) await giro.terminar(numero);
            else giro.detener();
        }
        if (gen !== generacion) return;
        rngBusy = false;
        guardando = false;
        epoca++;

        const vista = d || error?.data;
        if (!error?.sinConfirmar) rngOp = null;
        if (vista?.numeros) {
            aplicarNovedades(vista);
            version = vista.version || version;
            marcarAlDia();
        }
        pintarSorteo();
        if (sorteado) {
            const hecho = sorteosRifa().find((s) => Number(s.premio) === Number(sorteado.premio));
            $("rf-sorteo-estado").textContent = anuncioSorteo(hecho || sorteado);
        } else if (error?.sinConfirmar) {
            $("rf-sorteo-estado").textContent = loteria
                ? "No pudimos confirmar que se guardó. Toque «Intentar de nuevo»: si ya se guardó, verá el mismo resultado."
                : "No pudimos confirmar el sorteo. Toque «Intentar de nuevo»: si ya se hizo, verá el mismo resultado.";
            if (btn.offsetParent) btn.scrollIntoView({ block: "center" });
            consultarPronto();
        } else {
            showMessage(error ? mensajeError(error) : "No se pudo hacer el sorteo.", "error");
        }
    }

    /* ========== RIFA DE QUIEN LA ORGANIZA (#r/<hash>) ========== */

    /** Estilos listos para la imagen: un toque y queda armonizada. */
    /* Paletas completas: texto ≥ 4.5 sobre el fondo, número libre ≥ 4.5 y marca de vendido ≥ 3.
       bg = [color1, color2, dirección]; disp y tom = [texto, fondo] de la celda libre y vendida. */
    const PALETAS = [
        { id: "claro", nombre: "Claro", bg: ["#F7F7F7", "#E4E4E4", "to bottom"], text: "#1F1F1F", sub: "#4A4A4A", disp: ["#1F1F1F", "#FFFFFF"], tom: ["#4A4A4A", "#C9C9C9"] },
        { id: "noche", nombre: "Noche", bg: ["#0B1D3A", "#16161A", "to bottom"], text: "#FFFFFF", sub: "#A9C7FF", disp: ["#0B1D3A", "#FFFFFF"], tom: ["#D5DEF0", "#3B4A66"] },
        { id: "navidad", nombre: "Navidad", bg: ["#B3121D", "#0F5132", "to bottom"], text: "#FFFFFF", sub: "#FFE9A8", disp: ["#B3121D", "#FFFFFF"], tom: ["#FFFFFF", "#0B3D26"] },
        { id: "fiesta", nombre: "Fiesta", bg: ["#6A1FE0", "#B8006E", "135deg"], text: "#FFFFFF", sub: "#FFE3F6", disp: ["#5B14C9", "#FFFFFF"], tom: ["#FFFFFF", "#3D0A5C"] },
        { id: "oceano", nombre: "Océano", bg: ["#006F8E", "#00405C", "to bottom"], text: "#FFFFFF", sub: "#E0F7FF", disp: ["#005F86", "#FFFFFF"], tom: ["#FFFFFF", "#022C40"] },
        { id: "dorado", nombre: "Dorado", bg: ["#141414", "#3A2F12", "to bottom"], text: "#F5D77A", sub: "#E8E0C8", disp: ["#141414", "#F5D77A"], tom: ["#D9CFA8", "#4F4628"] },
        { id: "jardin", nombre: "Jardín", bg: ["#F4F9EC", "#DCEBC8", "to bottom"], text: "#1E3D1A", sub: "#3E5A2E", disp: ["#1E3D1A", "#FFFFFF"], tom: ["#FFFFFF", "#4F7A3A"] },
        { id: "neon", nombre: "Neón", bg: ["#0D0221", "#1B0B3B", "to bottom"], text: "#4DF3FF", sub: "#FFB8F0", disp: ["#0D0221", "#4DF3FF"], tom: ["#FF8AE2", "#2E1A57"] },
        { id: "vino", nombre: "Vino", bg: ["#6B0F2A", "#2B0410", "to bottom"], text: "#FFFFFF", sub: "#F6C9D4", disp: ["#6B0F2A", "#FFFFFF"], tom: ["#F6C9D4", "#4A0A1D"] },
        { id: "sol", nombre: "Sol", bg: ["#FFF6CC", "#FFD166", "to bottom"], text: "#3A2200", sub: "#5C3A00", disp: ["#3A2200", "#FFFFFF"], tom: ["#FFFFFF", "#8A5A00"] }
    ];

    /* Diseños terminados: usan la paleta del mismo id */
    const DISENOS = [
        { id: "claro", nombre: "Claro", letra: "Inter, sans-serif", celda: "cuadro", marca: "tachado" },
        { id: "noche", nombre: "Noche", letra: "Inter, sans-serif", celda: "circulo", marca: "x" },
        { id: "navidad", nombre: "Navidad", letra: "Georgia, serif", celda: "suave", marca: "x" },
        { id: "fiesta", nombre: "Fiesta", letra: "Inter, sans-serif", celda: "circulo", marca: "tachado" },
        { id: "oceano", nombre: "Océano", letra: "Inter, sans-serif", celda: "suave", marca: "tachado" },
        { id: "dorado", nombre: "Dorado", letra: "Georgia, serif", celda: "cuadro", marca: "x" },
        { id: "jardin", nombre: "Jardín", letra: "Inter, sans-serif", celda: "suave", marca: "tachado" },
        { id: "neon", nombre: "Neón", letra: "Orbitron, sans-serif", celda: "cuadro", marca: "x" }
    ];

    /* Tamaños Pequeño, Mediano y Grande de cada texto */
    const TAMANOS = {
        moderno: {
            titulo: [68, 88, 112],
            logo: [130, 190, 260],
            premio1: [52, 64, 78],
            premio2: [34, 40, 48],
            premio3: [34, 40, 48],
            precio: [64, 80, 96],
            modalidadFecha: [32, 38, 44],
            whatsapp: [36, 42, 50],
            sinpe: [36, 42, 50]
        },
        clasico: {
            titulo: [44, 56, 72],
            logo: [110, 160, 220],
            premio1: [28, 36, 44],
            premio2: [24, 30, 36],
            premio3: [24, 30, 36],
            precio: [32, 40, 50],
            modalidadFecha: [22, 26, 32],
            whatsapp: [24, 30, 38],
            sinpe: [24, 30, 38]
        }
    };

    /* Solo letras que el sitio carga o que traen los teléfonos */
    const LETRAS = [
        ["Inter, sans-serif", "Inter"],
        ["Georgia, serif", "Clásica"],
        ["Orbitron, sans-serif", "Moderna"],
        ["'Roboto Mono', monospace", "De máquina"]
    ];

    const COLORES_VENDIDOS = [
        { id: "rojo", nombre: "Rojo", tom: ["#FFFFFF", "#B3261E"] },
        { id: "verde", nombre: "Verde", tom: ["#FFFFFF", "#1E6B3A"] },
        { id: "negro", nombre: "Negro", tom: ["#FFFFFF", "#1F1F1F"] }
    ];

    const PARTES = [
        ["titulo", "Título o logotipo"],
        ["premios", "Premios"],
        ["numeros", "Números"],
        ["precio", "Precio y fecha"],
        ["contacto", "Contacto"],
        ["fondo", "Fondo"]
    ];

    const MSG_DEFAULTS = {
        saludo: "¡Hola! Les comparto mi rifa 🎉",
        despedida: "¡Gracias por apoyar! 🙏",
        incluir: { premios: true, precio: true, sorteo: true, libres: false, vendidos: false, pago: true, contacto: true }
    };

    /** Lo que guardamos dentro de banner_json además del diseño: estilo, asistente y mensaje. */
    let bannerExtras = {};
    let filtroNumeros = "todos";
    let grupoActivo = 0; // rifas de 1 000: centena a la vista
    let numAzar = ""; // último número que marcó «Al azar»
    let filtroCompradores = "todos";
    /** Clave → cuántos debía: quien se acaba de cobrar no se mueve ni sale de «Deben». */
    const cobrados = new Map();
    let pasoSiguiente = null;
    let hitoVisto = null;
    let hitoTimer = 0;
    let sheetEstado = "Reservado";
    let msgTocado = false;
    let wzStep = 0;
    let wzPremios = 1;
    let wzTheme = ""; // diseño elegido en el asistente; vacío = dejar la imagen como está
    let wzObligatorio = false;

    /* Editor de la imagen */
    let diseno = null; // diseño que se ve y se descarga
    let parteElegida = "";
    let pasos = []; // «Deshacer» de esta sesión
    let pasoClave = "";
    let pasoHora = 0;
    let disenoRev = 0;
    let disenoGuardado = 0;
    let disenoSalida = 0;
    let disenoEnviando = false;
    let disenoTimer = 0;

    function extrasDe(raw) {
        const r = raw && typeof raw === "object" ? raw : {};
        return {
            theme: typeof r.theme === "string" ? r.theme : "",
            setup: r.setup && typeof r.setup === "object" ? r.setup : null,
            mensaje: r.mensaje && typeof r.mensaje === "object" ? r.mensaje : null,
            // { diseno, theme } de antes de usar el editor; `diseno` no lleva extras
            ...(r.original?.diseno ? { original: r.original } : {})
        };
    }

    /** Guarda el diseño sin perder estilo/asistente/mensaje. */
    async function guardarBanner(banner, extrasNuevos) {
        if (esVendedor()) return banner;
        bannerExtras = Object.assign({}, bannerExtras, extrasNuevos || {});
        const completo = Object.assign({}, banner, bannerExtras);
        const gen = generacion;
        epoca++;
        const res = await api.post({ action: "update_banner", hash: adminHash, banner: completo });
        if (gen !== generacion) return completo;
        epoca++;
        project = res.data?.project || project;
        if (project) project.banner = completo;
        return completo;
    }

    /** Un solo juego de iconos, definido en rifa.html; siempre van junto a su palabra. */
    function icono(nombre, clase) {
        return `<svg class="rf-ico${clase ? " " + clase : ""}" viewBox="0 0 24 24" aria-hidden="true"><use href="#rf-i-${nombre}"/></svg>`;
    }

    /* ---------- Datos derivados ---------- */
    function precioNumero() {
        const d = String(project?.precio || "").replace(/[^\d]/g, "");
        return d ? Number(d) : 0;
    }

    /** Filas de la tabla por cantidad; [] si no hay o si ya no calza con el precio de un número. */
    function tablaPrecios(p = project) {
        if (!Array.isArray(p?.precios) || !p.precios.length) return [];
        return revisarTabla(p.precios, Number(String(p.precio || "").replace(/[^\d]/g, ""))).precios;
    }

    /** Mismas reglas y textos que el servidor. `fila` y `parte` dicen qué hay que corregir. */
    function revisarTabla(entrada, unitario) {
        const falla = (error, fila, parte) => ({ precios: [], error, fila, parte });
        if (!unitario) return falla("Escriba primero el precio de un número.");
        const filas = entrada.map((f, fila) => ({ fila, cantidad: Number(f?.cantidad), total: Number(f?.total) }));
        for (const f of filas) {
            if (!Number.isInteger(f.cantidad) || f.cantidad < 2 || f.cantidad > 100) {
                return falla("La cantidad debe ser un número entre 2 y 100.", f.fila, "c");
            }
            if (!(f.total > 0)) return falla(`Escriba el precio de ${f.cantidad} números.`, f.fila, "t");
        }
        filas.sort((x, y) => x.cantidad - y.cantidad);
        for (let j = 0; j < filas.length; j++) {
            const f = filas[j];
            const menor = j ? filas[j - 1] : { cantidad: 1, total: unitario };
            if (f.cantidad === menor.cantidad) return falla(`La cantidad ${f.cantidad} está repetida.`, f.fila, "c");
            const aparte = totalCompra(f.cantidad, unitario, filas.slice(0, j));
            if (f.total > aparte) {
                return falla(`${f.cantidad} números no pueden costar más que por separado (${colones(aparte)}).`, f.fila, "t");
            }
            if (f.total <= menor.total) return falla(`${f.cantidad} números deben costar más que ${menor.cantidad}.`, f.fila, "t");
        }
        return { precios: filas.map(({ cantidad, total }) => ({ cantidad, total })), error: "" };
    }

    /** Menor precio posible de n números combinando el unitario y las filas de la tabla. */
    function totalCompra(n, unitario, precios) {
        const mejor = [0];
        for (let i = 1; i <= n; i++) {
            mejor[i] = mejor[i - 1] + unitario;
            precios.forEach((f) => {
                if (i >= f.cantidad) mejor[i] = Math.min(mejor[i], mejor[i - f.cantidad] + f.total);
            });
        }
        return mejor[n];
    }

    function textoTabla(p) {
        return tablaPrecios(p)
            .map((f) => `${f.cantidad} por ${colones(f.total)}`)
            .join(" · ");
    }

    /** Lo vendido conserva su precio; 0 = precio actual. */
    function precioDe(info) {
        return Number(info?.precio_venta) > 0 ? Number(info.precio_venta) : precioNumero();
    }

    function colones(n) {
        return "₡" + String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    }

    function claveNombre(s) {
        return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
    }

    function ultimosTel(tel) {
        return String(tel || "").replace(/\D/g, "").slice(-8);
    }

    /** Cada comprador es nombre + teléfono; un número sin teléfono se une al único de ese nombre. */
    function compradores(vendio) {
        const vendidos = numerosVendidos().filter((n) => datos[n].nombre && datos[n].estado !== "Vendido");
        const telefonos = new Map();
        vendidos.forEach((n) => {
            const k = claveNombre(datos[n].nombre);
            if (!telefonos.has(k)) telefonos.set(k, new Set());
            const t = ultimosTel(datos[n].telefono);
            if (t) telefonos.get(k).add(t);
        });
        const map = new Map();
        vendidos.forEach((n) => {
            const info = datos[n];
            const k = claveNombre(info.nombre);
            const unicos = telefonos.get(k);
            const clave = k + "|" + (ultimosTel(info.telefono) || (unicos.size === 1 ? [...unicos][0] : ""));
            if (!map.has(clave)) map.set(clave, { clave, nombre: info.nombre.trim(), telefono: "", contacto: "", nums: [] });
            const g = map.get(clave);
            if (!g.telefono && info.telefono) g.telefono = info.telefono;
            if (!g.contacto && info.contacto) g.contacto = info.contacto;
            g.nums.push({ n, estado: info.estado });
        });
        let grupos = [...map.values()];
        // Se agrupa con todo y luego se recorta: la misma persona conserva su clave con o sin filtro
        if (vendio && vendio !== "todos") {
            grupos.forEach((g) => (g.nums = g.nums.filter((x) => claveVendedor(datos[x.n]) === vendio)));
            grupos = grupos.filter((g) => g.nums.length);
        }
        return grupos.map(resumirGrupo);
    }

    function resumirGrupo(g) {
        const apartados = g.nums.filter((x) => x.estado === "Reservado").map((x) => x.n);
        const pagados = g.nums.filter((x) => x.estado === "Pagado").map((x) => x.n);
        const debe = apartados.reduce((s, n) => s + precioDe(datos[n]), 0);
        // «pend» es lo que de verdad falta cobrar; fuera de las grupales es igual a «apartados»
        const avisados = apartados.filter((n) => esPorConfirmar(datos[n]));
        const pend = apartados.filter((n) => !avisados.includes(n));
        return Object.assign(g, { apartados, pagados, debe, avisados, pend });
    }

    /** Los números de la hoja como un solo comprador; null si no hay venta o son de personas distintas. */
    function grupoDeNums(nums) {
        const con = nums.filter((n) => ["Reservado", "Pagado"].includes(datos[n].estado) && datos[n].nombre);
        if (!con.length || new Set(con.map((n) => claveNombre(datos[n].nombre))).size !== 1) return null;
        return resumirGrupo({
            clave: "hoja",
            nombre: datos[con[0]].nombre.trim(),
            telefono: con.map((n) => datos[n].telefono).find(Boolean) || "",
            nums: con.map((n) => ({ n, estado: datos[n].estado }))
        });
    }

    function numerosLibres() {
        const out = [];
        for (const n of todosLosNumeros()) {
            if ((datos[n]?.estado || "Disponible") === "Disponible") out.push(n);
        }
        return out;
    }

    function numerosVendidos() {
        const out = [];
        for (const n of todosLosNumeros()) {
            if ((datos[n]?.estado || "Disponible") !== "Disponible") out.push(n);
        }
        return out;
    }

    function listaNumerosTexto(nums) {
        if (nums.length <= 3) return nums.join(", ").replace(/, ([^,]*)$/, " y $1");
        return nums.join(", ");
    }

    /** Números agrupados por decena, para que el mensaje se lea fácil en WhatsApp. */
    function numerosEnFilas(nums) {
        const filas = [];
        for (let d = 0; d < 10; d++) {
            const fila = nums.filter((n) => n.charAt(0) === String(d));
            if (fila.length) filas.push(fila.join("  "));
        }
        return filas.join("\n");
    }

    function telefonoWa(tel) {
        let d = String(tel || "").replace(/[^\d]/g, "");
        if (!d) return "";
        if (d.length === 8) d = "506" + d;
        return d.length >= 10 ? d : "";
    }

    /**
     * WhatsApp con el mensaje listo; sin teléfono, deja elegir el chat.
     * No usa wa.me: su redirección cambia los emojis por un signo de pregunta en computadora.
     */
    function waUrl(telefono, texto) {
        const base = isMobileLike() ? "https://api.whatsapp.com/send" : "https://web.whatsapp.com/send";
        return `${base}?${telefono ? `phone=${telefono}&` : ""}text=${encodeURIComponent(String(texto || ""))}`;
    }

    function tituloRifa() {
        return project?.nombre_display || project?.sheet_name || "Rifa";
    }

    function textoSorteo(p = project) {
        const f = formatFechaLargaEs(p?.fecha_sorteo || "");
        if (!f) return "";
        const fl = f.charAt(0).toLowerCase() + f.slice(1);
        const regla = conLoteria(p) ? ` ${REGLA_LOTERIA}` : "";
        if (p?.modalidad === "Chances") return `Juega con los Chances del ${fl}, 7:30 p.m.${regla}`;
        if (p?.modalidad === "Loteria Nacional") return `Juega con la Lotería Nacional del ${fl}, 7:30 p.m.${regla}`;
        return `Sorteo el ${fl}`;
    }

    /* ---------- Resumen ---------- */
    /** Mapa decorativo de toda la rifa: 100 celdas; en las de 1 000, cada una reúne diez números. */
    function pintarMapa() {
        const mapa = $("rf-mapa");
        if (!mapa) return;
        while (mapa.children.length < 100) mapa.appendChild(document.createElement("i"));
        const nums = todosLosNumeros();
        const porCelda = nums.length / 100;
        Array.from(mapa.children).forEach((celda, i) => {
            const grupo = nums.slice(i * porCelda, (i + 1) * porCelda).map((n) => datos[n] || {});
            if (porCelda === 1) {
                const info = grupo[0] || {};
                const clase = { Pagado: "pagado", Reservado: "apartado", Vendido: "vendido" }[info.estado];
                celda.className = esPorConfirmar(info) ? "is-avisado" : clase ? "is-" + clase : "";
                return;
            }
            let suma = 0;
            // Límites acumulados del relleno: pagados, apartados y vendidos por otra persona
            [["--p", "Pagado"], ["--r", "Reservado"], ["--v", "Vendido"]].forEach(([prop, estado]) => {
                suma += grupo.filter((x) => x.estado === estado).length;
                celda.style.setProperty(prop, `${(suma * 100) / porCelda}%`);
            });
            celda.className = "is-parte";
        });
    }

    function renderSummary() {
        const s = countStats();
        updateStatsUI();
        const sold = s.reservado + s.pagado + s.ajeno;
        // El vendedor ve primero lo suyo; el total del grupo va en línea chica
        const mios = s.reservado + s.pagado;
        const soldEl = $("rf-sold");
        if (soldEl) soldEl.textContent = miles(esVendedor() ? mios : sold);
        $("rf-sold-mio").textContent = mios === 1 ? "número vendido por usted" : "números vendidos por usted";
        $("rf-sold-grupo").textContent = `El grupo lleva ${miles(sold)} de ${miles(totalNumeros())}`;
        const total = totalNumeros();
        $("rf-total").textContent = miles(total);
        const p = $("rf-progress-paid");
        const r = $("rf-progress-res");
        if (p) p.style.width = `${(s.pagado * 100) / total}%`;
        if (r) r.style.width = `${(s.reservado * 100) / total}%`;
        const otros = $("rf-progress-otros");
        if (otros) otros.style.width = `${(s.ajeno * 100) / total}%`;
        const suma = (estado) =>
            Object.values(datos).reduce((t, info) => t + (info.estado === estado ? precioDe(info) : 0), 0);
        const pagado = suma("Pagado");
        const porCobrar = suma("Reservado");
        const money = $("rf-money");
        if (money) money.hidden = !(precioNumero() || pagado || porCobrar);
        $("rf-money-paid").textContent = colones(pagado);
        // Al vendedor lo que está por confirmar se le muestra aparte: ya no lo tiene que cobrar
        const porConf = esVendedor() ? sumaPrecios(Object.keys(datos).filter((n) => esPorConfirmar(datos[n]))) : 0;
        $("rf-money-due").textContent = colones(porCobrar - porConf);
        $("rf-money-conf-wrap").hidden = !porConf;
        $("rf-money-conf").textContent = colones(porConf);
        const avisados = Object.keys(datos).filter((n) => esPorConfirmar(datos[n])).length;
        $("rf-leyenda-conf").hidden = !avisados;
        $("rf-leyenda-conf").querySelector("strong").textContent = miles(avisados);
        renderSiguiente();
        pintarBienvenida();
        pintarMapa();
        pintarSorteo();
        programarHito();
    }

    /* ---------- Bienvenida del vendedor ---------- */
    function guardarBienvenida() {
        bienvenidaVista = true;
        try {
            localStorage.setItem("cpm_rifa_bienvenida_" + adminHash, "1");
        } catch (e) {
            /* sin almacenamiento: se recuerda mientras la página siga abierta */
        }
    }

    function bienvenidaLeida() {
        try {
            return !!localStorage.getItem("cpm_rifa_bienvenida_" + adminHash);
        } catch (e) {
            return false;
        }
    }

    /** Hasta «Entendido» o la primera venta. */
    function pintarBienvenida() {
        const card = $("rf-bienvenida");
        if (!card) return;
        let ver = esVendedor() && !sorteosRifa().length && !bienvenidaVista && !bienvenidaLeida();
        if (ver) {
            const s = countStats();
            if (s.reservado + s.pagado) {
                guardarBienvenida();
                ver = false;
            }
        }
        card.hidden = !ver;
        const cobro = $("rf-bienvenida-cobro");
        cobro.hidden = !ver || !dineroActivo();
        cobro.textContent = cobro.hidden
            ? ""
            : project.cobro === "vendedor"
              ? "Usted cobra y luego le entrega el dinero a quien organiza."
              : "El SINPE le llega a quien organiza. Si le pagan en efectivo, usted lo guarda y lo entrega.";
    }

    /* ---------- Siguiente paso: una sola cosa, la primera que aplique ---------- */
    function irACompradores(filtro) {
        setFiltroCompradores(filtro);
        filtroVendio = "todos";
        $("rf-buyer-search").value = "";
        showAdTab("compradores");
    }

    function vendidosTotal() {
        const s = countStats();
        return s.reservado + s.pagado + s.ajeno;
    }

    function siguientePaso() {
        const vendedor = esVendedor();
        const paso = (icon, texto, ir) => ({ icon, texto, ir });
        const equipo = () => showAdTab("equipo");
        const sorteos = sorteosRifa();
        const irSorteo = () => showAdTab("sorteo");
        const premio = premioSiguiente();
        if (sorteos.length && !vendedor && premio && puedeSortear(participanCuantos())) {
            const que = conLoteria() ? "Anote el resultado del" : "Sortee el";
            return paso("sorteo", `${que} ${ORDINAL_PREMIO[premio]} premio`, irSorteo);
        }
        // Ya sorteada, lo apartado no participa: no se propone confirmar ni cobrar
        const confirmar = !sorteos.length && !vendedor && esGrupal() && dineroActivo() ? porConfirmar().length : 0;
        if (confirmar) return paso("confirmar", `Confirme ${confirmar} ${confirmar === 1 ? "pago" : "pagos"}`, equipo);
        const sinCobrar = numerosVendidos().filter((n) => datos[n].estado === "Reservado" && !esPorConfirmar(datos[n]));
        if (sinCobrar.length && !sorteos.length) {
            const personas = compradores().filter((g) => g.pend.length).length;
            const monto = sumaPrecios(sinCobrar);
            const quienes = personas ? ` a ${personas} ${personas === 1 ? "persona" : "personas"}` : "";
            return paso("cobrar", `Cobre${monto ? " " + colones(monto) : ""}${quienes}`, () => irACompradores("deben"));
        }
        if (vendedor) {
            const debe = (dineroActivo() && project.vendedor?.cuenta?.por_entregar) || 0;
            if (debe > 0) return paso("entregar", `Entregue ${colones(debe)} a quien organiza`, () => irACompradores("todos"));
        } else if (esGrupal() && dineroActivo()) {
            const conDinero = vendedores.filter((v) => (v.cuenta?.por_entregar || 0) > 0);
            const total = conDinero.reduce((t, v) => t + v.cuenta.por_entregar, 0);
            if (total) {
                return paso("entregar", `Reciba ${colones(total)} de sus vendedores`, () => {
                    showAdTab("equipo");
                    $("rf-vend-lista").querySelector(`[data-vend-id="${conDinero[0].id}"]`)?.scrollIntoView({ block: "center" });
                });
            }
        }
        if (sorteos.length) {
            const nums = sorteos.filter((s) => s.numero).map((s) => `el ${numTxt(s.numero)}`);
            if (!nums.length) return paso("sorteo", "Ya se sorteó: sin ganador", irSorteo);
            const lista = nums.join(", ").replace(/, ([^,]*)$/, " y $1");
            return paso("sorteo", `Ya se sorteó: ${nums.length === 1 ? "ganó" : "ganaron"} ${lista}`, irSorteo);
        }
        const fechaSorteo = String(project.fecha_sorteo || "").slice(0, 10);
        if (project.modalidad === "RNG" && !vendedor && fechaSorteo && hoyIso() >= fechaSorteo) {
            const n = pagadosNums().length;
            if (n) return paso("sorteo", `Haga el sorteo: ${n === 1 ? "participa 1 número" : `participan ${miles(n)} números`}`, irSorteo);
        }
        if (conLoteria() && !vendedor && fechaSorteo && hoyIso() >= fechaSorteo && pagadosNums().length) {
            return paso("sorteo", "Anote el resultado del sorteo", irSorteo);
        }
        const compartir = () => showAdTab("compartir");
        const vendidos = vendidosTotal();
        if (vendidos === totalNumeros()) {
            const hecho = vendedor ? "" : "Todo vendido y cobrado. ";
            return paso("compartir", `${hecho}Comparta que se vendió completa`, () => void compartirCompleta());
        }
        if (!vendidos) return paso("compartir", "Comparta su rifa para vender el primero", compartir);
        const quedan = totalNumeros() - vendidos;
        return paso("compartir", `${quedan === 1 ? "Queda 1 número" : `Quedan ${miles(quedan)} números`}: comparta su rifa`, compartir);
    }

    function renderSiguiente() {
        const btn = $("rf-siguiente");
        if (!btn || !project) return;
        pasoSiguiente = siguientePaso();
        const html = `${icono(pasoSiguiente.icon)}<span>${escapeHtml(pasoSiguiente.texto)}</span><span aria-hidden="true">›</span>`;
        if (btn.dataset.huella !== html) {
            btn.dataset.huella = html;
            btn.innerHTML = html;
        }
        btn.hidden = false;
    }

    /* ---------- Avisos de avance (25, 50, 75 y 100 % vendido) ---------- */
    function nivelActual() {
        const cuarto = totalNumeros() / 4;
        return Math.floor(vendidosTotal() / cuarto) * cuarto;
    }

    function guardarHito(nivel) {
        hitoVisto = nivel;
        try {
            localStorage.setItem("cpm_rifa_hito_" + adminHash, String(nivel));
        } catch (e) {
            /* sin almacenamiento: se recuerda mientras la página siga abierta */
        }
    }

    /** La primera vez en este teléfono solo se anota dónde va la rifa. */
    function iniciarHito() {
        let visto = null;
        try {
            visto = localStorage.getItem("cpm_rifa_hito_" + adminHash);
        } catch (e) {
            visto = null;
        }
        if (visto === null) guardarHito(nivelActual());
        else hitoVisto = Number(visto) || 0;
        programarHito();
    }

    function programarHito() {
        clearTimeout(hitoTimer);
        hitoTimer = setTimeout(mostrarHito, 600);
    }

    /** Nunca interrumpe: mientras haya algo abierto, a medias o escribiéndose, vuelve a probar luego. */
    function mostrarHito() {
        if (hitoVisto === null || nivelActual() <= hitoVisto || $("rifa-admin")?.hidden !== false) return;
        const ocupado =
            guardando ||
            bannerBusy ||
            seleccion.size ||
            $("rifa-banner-result") ||
            document.querySelector("#rifa-admin .rf-modal:not([hidden]), #rf-wizard:not([hidden])") ||
            document.activeElement?.matches("textarea, input:not([type=radio]):not([type=checkbox])");
        if (ocupado) {
            programarHito();
            return;
        }
        const nivel = nivelActual();
        const vendidos = vendidosTotal();
        const total = totalNumeros();
        const quedan = total - vendidos;
        const completa = nivel === total;
        guardarHito(nivel);
        $("rf-hito-title").textContent = completa ? "¡Vendida completa!" : "¡Qué buen avance!";
        $("rf-hito-num").textContent = miles(vendidos);
        $("rf-hito-txt").textContent = completa
            ? `Se vendieron los ${miles(total)} números.`
            : `números vendidos. ${quedan === 1 ? "Queda 1" : `Quedan ${miles(quedan)}`}.`;
        $("rf-hito-compartir").querySelector("span").textContent = completa ? "Compartir la imagen" : "Compartir la rifa";
        $("rf-hito-seguir").textContent = completa ? "Cerrar" : "Seguir vendiendo";
        openModal("rf-hito");
    }

    function dibujarCompleta(b) {
        const W = 1080;
        const H = 1920;
        const fuente = typoOf(b, "titulo").font || "Inter, sans-serif";
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const premios = [1, 2, 3]
            .filter((i) => (project.cantidad_premios || 1) >= i && project[`premio_${i}`])
            .map((i) => (project.cantidad_premios > 1 ? `${premioLabel(i)}: ` : "") + project[`premio_${i}`]);
        const c = b.textColors;
        // En los diseños nuevos «premio1» es el color sobre su recuadro, no sobre el fondo
        const cPremio = b.estilo === "moderno" ? c.titulo : c.premio1;
        // [texto, tamaño, peso, color, espacio antes]
        const bloques = [
            [tituloRifa(), 72, 700, c.titulo, 0],
            ["¡Vendida completa!", 140, 800, c.titulo, 80],
            ["¡Gracias por apoyar!", 60, 700, c.premio2, 60],
            [premios.length > 1 ? "Premios" : "Premio", 40, 400, c.premio2, 120],
            ...premios.map((p) => [p, 58, 700, cPremio, 24]),
            [textoSorteo(), 46, 400, c.modalidadFecha, 120]
        ].filter((x) => x[0]);
        const medir = (escala) =>
            bloques.map(([txt, tam, peso, color, antes]) => {
                const t = Math.round(tam * escala);
                ctx.font = `${peso} ${t}px ${fuente}`;
                const lineas = partirLineas(ctx, txt, W - 140);
                return { lineas, font: ctx.font, color, antes: antes * escala, lh: t * 1.2 };
            });
        const alto = (lista) => lista.reduce((s, x) => s + x.antes + x.lineas.length * x.lh, 0);
        let escala = 1;
        let lista = medir(escala);
        while (alto(lista) > H - 200 && escala > 0.3) lista = medir((escala -= 0.05));
        ctx.fillStyle = fondoBanner(ctx, b, W, H);
        ctx.fillRect(0, 0, W, H);
        let y = (H - alto(lista)) / 2;
        lista.forEach((x) => {
            y += x.antes;
            ctx.font = x.font;
            ctx.fillStyle = x.color;
            x.lineas.forEach((l) => {
                ctx.fillText(l, W / 2, y);
                y += x.lh;
            });
        });
        return canvas;
    }

    async function compartirCompleta() {
        if (bannerBusy) return;
        bannerBusy = true;
        const gen = generacion;
        showMessage("Creando la imagen…", "info");
        let canvas = null;
        try {
            const b = diseno;
            await cargarFuentes([700, 800, 400].map((p) => `${p} 60px ${typoOf(b, "titulo").font}`));
            if (gen !== generacion) return;
            canvas = dibujarCompleta(b);
            const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
            if (gen !== generacion) return;
            const sorteo = textoSorteo();
            openBannerResult(
                blob,
                nombreArchivoImagen().replace(/\.jpg$/, "_completa.jpg"),
                `¡La rifa «${tituloRifa()}» se vendió completa! Gracias por apoyar. 🎉${sorteo ? " " + sorteo + "." : ""}`
            );
        } catch (e) {
            showMessage(mensajeError(e), "error");
        } finally {
            if (canvas) canvas.width = canvas.height = 0;
            bannerBusy = false;
        }
    }

    /* ---------- Pestañas ---------- */
    function showAdTab(name) {
        document.querySelectorAll(".rf-tab").forEach((t) => {
            const on = t.getAttribute("data-adtab") === name;
            t.classList.toggle("is-active", on);
            if (on) t.setAttribute("aria-current", "page");
            else t.removeAttribute("aria-current");
        });
        document.querySelectorAll(".rifa-adpanel").forEach((p) => {
            const match = p.getAttribute("data-adpanel") === name;
            p.hidden = !match;
            p.classList.toggle("is-active", match);
        });
        if (name !== "numeros") limpiarSeleccion();
        if (name !== "compartir") void guardarDiseno();
        if (name === "compartir") {
            refreshBannerPreview();
            renderMensaje();
            consultarPronto();
        }
        if (name === "compradores") renderCompradores();
        if (name === "equipo") renderEquipo();
        if (name === "sorteo") pintarSorteo();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    /* ---------- Números ---------- */
    function coincideFiltro(n, info) {
        const e = info.estado || "Disponible";
        if (filtroNumeros === "libres" && e !== "Disponible") return false;
        if (filtroNumeros === "apartados" && e !== "Reservado") return false;
        if (filtroNumeros === "pagados" && e !== "Pagado") return false;
        const q = claveNombre($("rf-search")?.value);
        // En las de 1 000, unas cifras buscan los números que empiezan así
        if (q && esMil() && /^\d+$/.test(q)) return n.startsWith(q);
        if (q && !n.includes(q) && !claveNombre(info.nombre).includes(q)) return false;
        return true;
    }

    function renderGrid() {
        const grid = $("rifa-numbers-grid");
        if (!grid) return;
        const conFoco = grid.contains(document.activeElement) ? document.activeElement.dataset.num : "";
        const frag = document.createDocumentFragment();
        if (!hoja) seleccion.forEach((n) => datos[n]?.estado === "Vendido" && seleccion.delete(n));
        const mil = esMil();
        // Buscar, o ver apartados o pagados, recorre los 1 000; si no, se pinta el grupo activo
        const global = mil && (!!claveNombre($("rf-search")?.value) || filtroNumeros === "apartados" || filtroNumeros === "pagados");
        let nums = todosLosNumeros();
        if (global) nums = nums.filter((n) => coincideFiltro(n, datos[n] || { estado: "Disponible", nombre: "" }));
        else if (mil) nums = nums.slice(grupoActivo * 100, grupoActivo * 100 + 100);
        // Lo que estaba libre y ya no: se enciende una vez
        const libresAntes = new Set(Array.from(grid.querySelectorAll(".rf-num.estado-disponible"), (b) => b.dataset.num));
        for (const n of nums) {
            const info = datos[n] || { estado: "Disponible", nombre: "" };
            const estado = info.estado || "Disponible";
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "rf-num estado-" + estado.toLowerCase();
            btn.dataset.num = n;
            const porConfirmar = esPorConfirmar(info);
            if (porConfirmar) btn.classList.add("is-avisado");
            if (estado !== "Disponible" && libresAntes.has(n)) btn.classList.add("is-nuevo");
            if (seleccion.has(n)) btn.classList.add("is-selected");
            if (!coincideFiltro(n, info)) btn.classList.add("is-dim");
            const ajeno = estado === "Vendido";
            const quien = ajeno ? "Vendido" : info.nombre ? info.nombre.trim().split(/\s+/)[0] : "";
            const marca = ajeno ? "" : porConfirmar ? "confirmar" : { Disponible: "libre", Reservado: "apartado", Pagado: "pagado" }[estado];
            btn.innerHTML = `${marca ? icono(marca, "rf-num__i") : ""}<span class="rf-num__n">${n}</span>${quien ? `<span class="rf-num__who">${escapeHtml(quien)}</span>` : ""}`;
            const estadoTxt = ajeno ? "vendido" : porConfirmar ? "por confirmar" : estado === "Pagado" ? "pagado" : estado === "Reservado" ? "apartado" : "libre";
            btn.setAttribute("aria-label", `${n}, ${estadoTxt}${info.nombre ? " por " + info.nombre : ""}`);
            if (!ajeno) btn.setAttribute("aria-pressed", String(seleccion.has(n)));
            frag.appendChild(btn);
        }
        grid.replaceChildren(frag);
        pintarGrupos(global, nums);
        if (conFoco) grid.querySelector(`[data-num="${conFoco}"]`)?.focus({ preventScroll: true });
        renderSummary();
        syncSelbar();
    }

    /** Fila de grupos y «Al azar»: solo en las rifas de 1 000. */
    function pintarGrupos(global, nums) {
        const mil = esMil();
        $("rifa-numbers-grid").setAttribute(
            "aria-label",
            !mil ? "Números del 00 al 99" : global ? "Números del 000 al 999" : `Números del ${nums[0]} al ${nums[nums.length - 1]}`
        );
        $("rf-grid-vacio").hidden = !(global && !nums.length);
        $("rf-mil").hidden = !mil;
        if (!mil) return;
        const caja = $("rf-grupos");
        if (!caja.children.length) {
            for (let i = 0; i < 10; i++) {
                const chip = crear("button", "rf-chip", `${i}00–${i}99`);
                chip.dataset.grupo = String(i);
                caja.appendChild(chip);
            }
        }
        caja.hidden = global;
        Array.from(caja.children).forEach((chip, i) => {
            chip.classList.toggle("is-active", i === grupoActivo);
            chip.setAttribute("aria-pressed", String(i === grupoActivo));
        });
        $("rf-azar").disabled = !libresParaAzar().length;
        // Trae a la vista el grupo activo sin mover la página
        if (!global && caja.dataset.visto !== String(grupoActivo) && caja.clientWidth) {
            const chip = caja.children[grupoActivo];
            caja.scrollLeft += chip.getBoundingClientRect().left - caja.getBoundingClientRect().left - 8;
            caja.dataset.visto = String(grupoActivo);
        }
    }

    function libresParaAzar() {
        return numerosLibres().filter((n) => !seleccion.has(n));
    }

    function alAzar(lista) {
        return lista[Math.floor(Math.random() * lista.length)];
    }

    /** Marca un número libre al azar y muestra su grupo. */
    function venderAlAzar() {
        const libres = libresParaAzar();
        if (!libres.length) return;
        const n = alAzar(libres);
        grupoActivo = Math.floor(Number(n) / 100);
        tocarNumero(n);
        numAzar = n;
    }

    /** Un toque marca o quita el número; se sigue desde la barra flotante. */
    function tocarNumero(n) {
        if (datos[n]?.estado === "Vendido") {
            showMessage(`El ${n} lo vendió otra persona.`, "info");
            return;
        }
        // Ya sorteada no se vende; lo que ya estaba seleccionado sí se puede quitar
        if (sorteosRifa().length && (datos[n]?.estado || "Disponible") === "Disponible" && !seleccion.has(n)) {
            showMessage(MSG_SORTEADA, "info");
            return;
        }
        if (!seleccion.size && guardando) {
            showMessage("Espere un momento, estamos guardando.", "info");
            return;
        }
        if (seleccion.has(n)) seleccion.delete(n);
        else seleccion.add(n);
        if (!seleccion.size) borrador = null;
        renderGrid();
    }

    function limpiarSeleccion() {
        if (!seleccion.size) return;
        seleccion.clear();
        borrador = null;
        renderGrid();
    }

    function syncSelbar() {
        const bar = $("rf-selbar");
        if (!bar) return;
        const nums = [...seleccion].sort();
        bar.hidden = nums.length === 0;
        document.body.classList.toggle("rf-has-selbar", nums.length > 0);
        if (!nums.length) return;
        const caben = esMil() ? 4 : 6; // con 3 cifras caben menos en la barra
        $("rf-selbar-count").textContent =
            nums.length <= caben ? nums.join(", ") : `${nums.slice(0, caben - 1).join(", ")} … (${nums.length})`;
        const tabla = tablaPrecios();
        const conTotal = tabla.length && nums.every((n) => (datos[n]?.estado || "Disponible") === "Disponible");
        const uno = nums.length === 1 ? datos[nums[0]] : null;
        if (uno?.nombre) {
            const como = esPorConfirmar(uno) ? "por confirmar" : uno.estado === "Pagado" ? "pagado" : "apartado";
            $("rf-selbar-nums").textContent = `${uno.nombre} · ${como}`;
            return;
        }
        $("rf-selbar-nums").textContent = conTotal
            ? `Total ${colones(totalCompra(nums.length, precioNumero(), tabla))} · toque otros números`
            : "Toque otros números";
    }

    /* ---------- Hoja del número: vender, ficha, cambiar datos y «Listo» ---------- */
    function setSheetEstado(e) {
        sheetEstado = e;
        document.querySelectorAll(".rf-estado__opt").forEach((b) => {
            const on = b.getAttribute("data-estado") === e;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-checked", String(on));
        });
        const fields = $("rf-sheet-fields");
        if (fields) fields.hidden = e === "Disponible" || !!hoja?.mixta;
        const save = $("rifa-sel-guardar");
        if (save && !guardando) {
            save.textContent = e === "Disponible" ? "Liberar" : "Guardar";
            save.classList.toggle("rifa-btn--danger", e === "Disponible");
        }
        syncHojaDinero();
    }

    function enfocar(el) {
        if (el?.isConnected && el !== document.body && el.getClientRects().length) el.focus({ preventScroll: true });
    }

    function openModal(id) {
        const m = $(id);
        if (!m) return;
        if (m.hidden) m.abridor = document.activeElement;
        m.hidden = false;
        document.body.classList.add("rf-modal-open");
        const first = m.querySelector("input:not([type=hidden]):not([hidden]), button");
        if (first && window.matchMedia("(min-width: 769px)").matches) first.focus();
        // En el teléfono el foco va a la hoja, sin abrir el teclado
        if (!m.contains(document.activeElement)) {
            const caja = m.querySelector(".rf-modal__box");
            caja.tabIndex = -1;
            caja.focus({ preventScroll: true });
        }
    }

    function closeModal(id) {
        const m = $(id);
        if (!m) return;
        const estaba = !m.hidden;
        m.hidden = true;
        if (!document.querySelector(".rf-modal:not([hidden]), .rf-wizard:not([hidden])")) {
            document.body.classList.remove("rf-modal-open");
        }
        if (!estaba) return;
        // La hoja vuelve a su número; lo demás, a lo que la abrió
        const num = id === "rf-sheet" && m.dataset.num && $("rifa-numbers-grid").querySelector(`[data-num="${m.dataset.num}"]`);
        enfocar(num && num.getClientRects().length ? num : m.abridor);
    }

    /** Lo que está encima: el asistente, una hoja o la ventana de la imagen. */
    function capaArriba() {
        if ($("rf-wizard")?.hidden === false) return $("rf-wizard");
        return Array.from(document.querySelectorAll("#rifa-admin .rf-modal:not([hidden])")).pop() || $("rifa-banner-result");
    }

    /** Tab no sale de la capa abierta; el aviso flotante sigue al alcance. */
    function atraparTab(ev) {
        const capa = $("rifa-admin")?.hidden === false && capaArriba();
        if (!capa) return;
        const sel = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex="0"]';
        const lista = [...capa.querySelectorAll(sel), ...document.querySelectorAll("#auth-message.show button")].filter(
            (el) =>
                !el.disabled &&
                el.tabIndex >= 0 &&
                (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length) &&
                !(el.type === "radio" && !el.checked && capa.querySelector(`input[name="${el.name}"]:checked`))
        );
        if (!lista.length) return;
        const i = lista.indexOf(document.activeElement);
        // Entre controles seguidos manda el navegador (la fecha tiene varias partes)
        if (i >= 0 && i !== (ev.shiftKey ? 0 : lista.length - 1) && capa.contains(document.activeElement) && capa.contains(lista[ev.shiftKey ? i - 1 : i + 1])) return;
        ev.preventDefault();
        const sig = ev.shiftKey ? (i <= 0 ? lista.length - 1 : i - 1) : (i + 1) % lista.length;
        lista[sig].focus();
    }

    function difiere(a, b) {
        // «dinero» solo cuenta cuando se está enviando: la lista completa no lo maneja
        return ["estado", "nombre", "telefono", "contacto", "dinero"].some(
            (k) => (k !== "dinero" || k in a) && String(a[k] || "").trim() !== String(b[k] || "").trim()
        );
    }

    /* ---------- Avisos ---------- */
    function quitarAviso() {
        document.querySelector("#auth-message.show .auth-message__close")?.click();
    }

    /** Aviso de éxito con «Deshacer» antes de la ×; actúa una sola vez. */
    function avisoConDeshacer(texto, alDeshacer) {
        showMessage(texto, "success", 9000);
        const cerrar = document.querySelector("#auth-message .auth-message__close");
        if (!cerrar) return;
        let hecho = false;
        cerrar.before(
            boton("Deshacer", "rf-aviso-deshacer", () => {
                if (hecho) return;
                hecho = true;
                quitarAviso();
                alDeshacer();
            })
        );
    }

    /* ---------- Deshacer ventas y cobros ---------- */
    /** Solo ventas, cobros y confirmaciones que nadie ha tocado después; nunca liberar ni bajar de «Pagado». */
    function sePuedeDeshacer() {
        const u = ultimoCambio;
        if (!u || u.hash !== adminHash || sorteosRifa().length) return false;
        const vale = u.nums.every((n) => {
            const antes = u.antes[n];
            const d = datos[n];
            if (!d?.rev || d.rev !== u.revs[n] || bloqueada(d)) return false;
            if (d.estado !== "Reservado" && d.estado !== "Pagado") return false;
            if (antes.estado === "Disponible") return true;
            return antes.estado === "Reservado" && (d.estado === "Pagado" || (antes.dinero || "") !== (d.dinero || ""));
        });
        if (!vale || !esVendedor() || !dineroActivo()) return vale;
        // El servidor no deja que un vendedor deshaga dinero que ya entregó
        const cobrado = u.nums.filter((n) => datos[n].estado === "Pagado" && datos[n].dinero === "vendedor");
        return !cobrado.length || sumaPrecios(cobrado) <= (project.vendedor?.cuenta?.por_entregar || 0);
    }

    function cerrarListo() {
        if (hoja?.modo !== "listo") return;
        hoja = null;
        closeModal("rf-sheet");
    }

    function textoDeshecho(nums, venta) {
        const lista = (ns) => elNumeros(ns).toLowerCase();
        if (venta) return `Deshecho: ${lista(nums)} ${nums.length > 1 ? "están libres" : "está libre"} otra vez.`;
        const grupos = [
            [nums.filter((n) => datos[n].estado === "Disponible"), ["quedó libre", "quedaron libres"]],
            [nums.filter((n) => esPorConfirmar(datos[n])), ["volvió a por confirmar", "volvieron a por confirmar"]],
            [nums.filter((n) => datos[n].estado === "Reservado" && !esPorConfirmar(datos[n])), ["volvió a apartado", "volvieron a apartado"]]
        ];
        const partes = grupos.filter(([ns]) => ns.length).map(([ns, v]) => `${lista(ns)} ${v[ns.length > 1 ? 1 : 0]}`);
        return `Deshecho: ${partes.join("; ")}.`;
    }

    /** Devuelve los números a como estaban; si era una venta, quedan marcados para corregirla. */
    async function deshacerCambio(btn) {
        const u = ultimoCambio;
        if (!u) return;
        if (guardando) {
            showMessage("Espere un momento, estamos guardando.", "info");
            return;
        }
        const yaNo = () => {
            ultimoCambio = null;
            cerrarListo();
            refrescarVistas();
            showMessage("No se puede deshacer: esos números cambiaron. Ya ve cómo están ahora.", "error");
        };
        if (!sePuedeDeshacer()) return yaNo();
        const conDinero = dineroActivo();
        const venta = u.nums.every((n) => u.antes[n].estado === "Disponible");
        const { nombre, telefono, contacto } = datos[u.nums[0]];
        const cambios = u.nums.map((num) => {
            const a = u.antes[num];
            const persona =
                a.estado === "Disponible"
                    ? { nombre: "", telefono: "", contacto: "" }
                    : { nombre: a.nombre, telefono: a.telefono, contacto: a.contacto };
            const c = Object.assign({ num, estado: a.estado }, persona, { rev: datos[num].rev });
            if (conDinero && a.estado === "Reservado") c.dinero = a.dinero === "avisado" ? "avisado" : "";
            return c;
        });
        if (!btn) showMessage("Deshaciendo…", "info", 0);
        try {
            if (!(await enviarCambios(cambios, { boton: btn, etiqueta: btn?.innerHTML }))) return;
        } catch (e) {
            if (e.code === "CONFLICTO") return yaNo();
            showMessage(mensajeError(e), "error");
            return;
        }
        ultimoCambio = null;
        cerrarListo();
        if (venta) {
            showAdTab("numeros");
            seleccion = new Set(u.nums);
            borrador = { nombre, telefono, contacto };
            if (esMil()) grupoActivo = Math.floor(Number(u.nums[0]) / 100);
        }
        refrescarVistas();
        showMessage(textoDeshecho(u.nums, venta), "success");
    }

    /* ---------- Botón Atrás del teléfono ---------- */
    function pestanaActiva() {
        return document.querySelector(".rf-tab.is-active")?.getAttribute("data-adtab") || "numeros";
    }

    /** Cuántas cosas abiertas cierra «Atrás» antes de salir de la rifa. */
    function capas() {
        if ($("rifa-admin")?.hidden !== false) return 0;
        let n = $("rifa-banner-result") ? 1 : 0;
        if (!$("rf-wizard").hidden) n += wzStep === WZ_LAST ? 1 : wzStep;
        n += document.querySelectorAll("#rifa-admin .rf-modal:not([hidden])").length;
        // La hoja abierta desde la barra deja la selección debajo
        if (seleccion.size && (!hoja || hoja.deBarra)) n++;
        if (pestanaActiva() !== "numeros") n++;
        return n;
    }

    function esLaRifaAbierta() {
        return $("rifa-admin")?.hidden === false && window.location.hash === hashAbierto;
    }

    /** Una entrada de historial por capa; solo se llama después de un toque o de Enter. */
    function anotarCapas() {
        // Sin ese oyente, una entrada de más haría que app.js recargue la rifa
        if (!("cpmRifaAtras" in window) || !esLaRifaAbierta()) return;
        const total = capas();
        let nivel = window.history.state?.rfNivel || 0;
        while (nivel < total) window.history.pushState({ ...window.history.state, rfNivel: ++nivel }, "", window.location.href);
        nivelVisto = nivel;
    }

    function cerrarCapa() {
        if ($("rifa-banner-result")) return closeBannerResult();
        const modal = Array.from(document.querySelectorAll("#rifa-admin .rf-modal:not([hidden])")).pop();
        if (modal) return cerrarModalUsuario(modal.id);
        if (!$("rf-wizard").hidden && (wzStep > 0 || pestanaActiva() !== "numeros")) {
            if ($("rf-wz-next").disabled) return; // guardando
            if (wzStep === WZ_LAST || !wzStep) cerrarAsistente();
            else wzShow(wzStep - 1);
            return;
        }
        if (seleccion.size && !hoja) return limpiarSeleccion();
        showAdTab("numeros");
    }

    /** Corre antes que el «popstate» de app.js, que volvería a cargar la página. */
    function alRetroceder(ev) {
        if (!esLaRifaAbierta()) return;
        ev.stopImmediatePropagation();
        const nivel = ev.state?.rfNivel || 0;
        const antes = nivelVisto;
        nivelVisto = nivel;
        if (nivel > antes) return; // «Adelante»
        // Nada que cerrar: era una entrada vieja, se sigue hacia atrás
        if (capas() <= nivel) {
            window.history.back();
            return;
        }
        for (let n = capas(); n > nivel; n = capas()) {
            cerrarCapa();
            if (capas() >= n) break;
        }
    }

    /** «El 25», «El 25 y el 26», «El 25, el 26 y el 27». */
    function elNumeros(nums) {
        const t = nums.map((n) => "el " + n).join(", ").replace(/, ([^,]*)$/, " y $1");
        return t.charAt(0).toUpperCase() + t.slice(1);
    }

    /** Cambios que se confirman antes de guardar: liberar, pagado → apartado y cambio de persona. */
    function cambiosDelicados(cambios, vistas) {
        const out = [];
        const liberados = cambios
            .filter((c) => c.estado === "Disponible" && vistas[c.num].estado !== "Disponible")
            .map((c) => c.num);
        if (liberados.length) {
            const borra = `Se borra el comprador de ${liberados.length === 1 ? "ese número" : "esos números"}.`;
            const lista = listaNumerosTexto(liberados);
            out.push({ pregunta: `¿Liberar ${lista}? ${borra}`, resumen: `${liberados.length === 1 ? "Se libera" : "Se liberan"} ${lista}. ${borra}` });
        }
        const despagados = cambios
            .filter((c) => c.estado === "Reservado" && vistas[c.num].estado === "Pagado")
            .map((c) => c.num);
        if (despagados.length) {
            const varios = despagados.length > 1;
            const hecho = `${elNumeros(despagados)} ya ${varios ? "están pagados" : "está pagado"}`;
            out.push({
                pregunta: `${hecho}. ¿${varios ? "Pasarlos" : "Pasarlo"} a apartado?`,
                resumen: `${hecho}: ${varios ? "pasan" : "pasa"} a apartado.`
            });
        }
        const renombres = new Map();
        cambios.forEach((c) => {
            const v = vistas[c.num];
            if (c.estado === "Disponible" || v.estado === "Disponible" || !v.nombre || !c.nombre) return;
            if (claveNombre(c.nombre) === claveNombre(v.nombre)) return;
            const k = JSON.stringify([v.nombre.trim(), c.nombre]);
            if (!renombres.has(k)) renombres.set(k, []);
            renombres.get(k).push(c.num);
        });
        renombres.forEach((nums, k) => {
            const [antes, ahora] = JSON.parse(k);
            const varios = nums.length > 1;
            const hecho = `${elNumeros(nums)} ${varios ? "son" : "es"} de ${antes}`;
            out.push({
                pregunta: `${hecho}. ¿${varios ? "Cambiarlos" : "Cambiarlo"} a ${ahora}?`,
                resumen: `${hecho}: ${varios ? "cambian" : "cambia"} a ${ahora}.`
            });
        });
        return out;
    }

    function pintarCabeceraHoja() {
        const nums = hoja.nums;
        const uno = nums.length === 1;
        $("rf-sheet-title").textContent =
            hoja.modo === "listo"
                ? "Listo"
                : hoja.modo === "venta"
                  ? `Vender ${uno ? "el " + nums[0] : "los números " + listaNumerosTexto(nums)}`
                  : `${uno ? "Número" : "Números"} ${listaNumerosTexto(nums)}`;
        const varios = hoja.modo === "editar" && nums.length > 1;
        const filas =
            hoja.modo === "listo" ? [] : varios ? nums : nums.filter((n) => hoja.vistas[n].estado !== "Disponible");
        const nota = varios ? `<p class="rf-wz-note">El cambio se hace a los ${nums.length} números. Quite los que no van.</p>` : "";
        const cur = $("rf-sheet-current");
        cur.hidden = !filas.length;
        cur.innerHTML =
            nota +
            filas
                .map((n) => {
                    const d = hoja.vistas[n];
                    const quitar = varios
                        ? `<button type="button" class="rf-linkbtn rf-quitar" data-fuera="${n}" aria-label="Dejar el ${n} fuera del cambio">Quitar</button>`
                        : "";
                    if (d.estado === "Disponible") return `<div>${icono("libre", "rf-est--libre")}<span><strong>${n}</strong> — libre</span>${quitar}</div>`;
                    const e = d.estado === "Pagado" ? "pagado" : "apartado";
                    const porConf = esPorConfirmar(d);
                    const texto = porConf ? "Por confirmar" : e;
                    const venta = esGrupal() ? ` <small>· ${escapeHtml(textoVenta(d))}</small>` : "";
                    const extra = hoja.modo === "ficha" ? [d.telefono || "Sin teléfono", d.contacto].filter(Boolean).join(" · ") : "";
                    return `<div>${icono(porConf ? "confirmar" : e, "rf-est--" + (porConf ? "apartado" : e))}<span><strong>${n}</strong> — ${escapeHtml(d.nombre)} <small>(${texto})</small>${venta}${extra ? `<br /><small>${escapeHtml(extra)}</small>` : ""}</span>${quitar}</div>`;
                })
                .join("");
        pintarDinero();
        pintarAcciones();
    }

    /** El vendedor de una rifa donde cobra quien organiza: hay que decir cómo pagó. */
    function preguntaPago() {
        return dineroActivo() && esVendedor() && project.cobro !== "vendedor";
    }

    /** Botones de la venta: cada uno guarda de una vez, según quién cobra. */
    function opcionesVenta() {
        const op = (estado, dinero, texto, icon, chica) => ({
            estado,
            dinero,
            html: `${icono(icon)}<span>${texto}${chica && preguntaPago() ? `<small>${chica}</small>` : ""}</span>`
        });
        const apartado = op("Reservado", "", "Apartado", "apartado", "Todavía no paga");
        if (!dineroActivo() || !esVendedor()) return [apartado, op("Pagado", "", "Pagado", "pagado")];
        if (project.cobro === "vendedor") return [apartado, op("Pagado", "vendedor", "Pagado", "pagado")];
        return [
            apartado,
            op("Pagado", "organizador", "Ya hizo el SINPE", "confirmar", "Le llegó a quien organiza; falta que confirme"),
            op("Pagado", "vendedor", "Me pagó en efectivo", "cobrar", "Usted lo guarda y lo entrega después")
        ];
    }

    /** «Total: ₡1 800» y la siguiente oferta de la tabla; "" sin tabla. */
    function htmlTotalVenta() {
        const tabla = tablaPrecios();
        if (!tabla.length) return "";
        const n = hoja.nums.length;
        const sigue = tabla.find((f) => f.cantidad > n);
        const oferta = sigue ? `<span> · ${sigue.cantidad} por ${colones(sigue.total)}</span>` : "";
        return `<p class="rf-total"><strong>Total: ${colones(totalCompra(n, precioNumero(), tabla))}</strong>${oferta}</p>`;
    }

    function htmlAcciones() {
        const boton = (atributo, texto, primario) =>
            `<button type="button" class="rifa-btn rifa-btn--lg${primario ? " rifa-btn--primary" : ""}" ${atributo}>${texto}</button>`;
        const otro = '<button type="button" class="rf-linkbtn" data-hoja="otro">+ Otro número</button>';
        if (hoja.modo === "editar") return hoja.nums.every((n) => bloqueada(datos[n])) ? "" : otro;
        if (hoja.modo === "venta") {
            const ventas = opcionesVenta().map((o, i) => boton(`data-vender="${i}"`, o.html, o.estado === "Pagado" && !preguntaPago()));
            const azar =
                hoja.azar && hoja.nums.length === 1 && libresParaAzar().length
                    ? '<button type="button" class="rf-linkbtn rf-otro-azar" data-hoja="azar">Otro al azar</button>'
                    : "";
            const pregunta = preguntaPago() ? '<p class="rf-pregunta">¿Cómo pagó?</p>' : "";
            return `${otro}${azar}${htmlTotalVenta()}<div class="rf-vender">${pregunta}${ventas.join("")}</div>`;
        }
        if (hoja.modo === "ficha") {
            const g = grupoDeNums(hoja.nums);
            const acciones = g ? botonesCobro(g, "hoja") + botonComprobante(g, "hoja") : "";
            const espera = g && esVendedor() && g.avisados.length ? '<p class="rf-wz-note">Quien organiza debe confirmar que llegó.</p>' : "";
            const editar = hoja.nums.every((n) => bloqueada(datos[n])) ? "" : boton('data-hoja="editar"', "Cambiar datos") + boton('data-hoja="liberar"', `${icono("libre")}<span>Liberar número</span>`);
            return `${espera}<div class="rf-vender">${acciones}${editar}</div>`;
        }
        if (hoja.modo === "listo") {
            const g = grupoDeNums(hoja.nums);
            const falta = !!g?.pend.length;
            const que = falta ? "detalle" : "comprobante";
            const enviar = !g
                ? ""
                : telefonoWa(g.telefono)
                  ? boton('data-buyer-wa="hoja"', `${icono("comprobante")}<span>Enviar ${que} por WhatsApp</span>`, true)
                  : boton('data-buyer-copiar="hoja"', `${icono("comprobante")}<span>Copiar ${que}</span>`, true);
            const deshacer = sePuedeDeshacer() ? '<button type="button" class="rf-linkbtn" data-hoja="deshacer">Deshacer</button>' : "";
            return `<p class="rf-listo" role="status">${escapeHtml(hoja.texto)}</p><div class="rf-vender">${enviar}${boton('data-hoja="vender"', "Vender otro")}${boton('data-hoja="cerrar"', "Cerrar")}</div>${deshacer}`;
        }
        return "";
    }

    /** Solo se rehace si cambió: no se pierde «Intentar de nuevo» con una actualización. */
    function pintarAcciones() {
        const box = $("rf-sheet-acciones");
        const html = htmlAcciones();
        if (box.dataset.huella === html) return;
        box.dataset.huella = html;
        box.innerHTML = html;
    }

    function mostrarListo(nums) {
        const estados = nums.map((n) => (esPorConfirmar(datos[n]) ? "confirmar" : datos[n].estado));
        const uno = nums.length === 1;
        const palabras = {
            Pagado: ["pagado", "pagados"],
            Reservado: ["apartado", "apartados"],
            confirmar: ["por confirmar", "por confirmar"]
        };
        const como = new Set(estados).size === 1 ? palabras[estados[0]] : null;
        const g = grupoDeNums(nums);
        seleccion.clear();
        borrador = null;
        hoja = { modo: "listo", nums, vistas: {}, mixta: false, deBarra: false };
        nums.forEach((n) => (hoja.vistas[n] = Object.assign({}, datos[n])));
        hoja.texto = `${elNumeros(nums)} ${uno ? "quedó" : "quedaron"} ${como ? como[uno ? 0 : 1] : uno ? "guardado" : "guardados"}${g ? " a nombre de " + g.nombre : ""}.`;
        if (esVendedor() && estados.includes("confirmar")) hoja.texto += " Quien organiza debe confirmar que le llegó.";
        if (tablaPrecios().length) hoja.texto += ` Total: ${colones(sumaPrecios(nums))}.`;
        $("rf-sheet-mixta").hidden = true;
        pintarCabeceraHoja();
        pintarChoque(null);
        refrescarVistas();
    }

    async function onHojaAccion(ev) {
        const btn = ev.target.closest("button");
        // El segundo clic de un doble toque no cae en el botón que apareció debajo
        if (!btn || !hoja || ev.detail > 1 || guardando) return;
        const que = btn.dataset.hoja;
        if (btn.dataset.vender) {
            const opcion = opcionesVenta()[Number(btn.dataset.vender)];
            if (opcion) await guardarSeleccion(Object.assign({ btn }, opcion));
        } else if (que === "otro") {
            // Lo escrito acompaña a una venta nueva; el nombre de un número vendido no pasa a otro
            if (hoja.modo === "venta") guardarBorrador();
            hoja = null;
            closeModal("rf-sheet");
            renderGrid();
        } else if (que === "azar") {
            const libres = libresParaAzar();
            if (libres.length) reemplazarNumero(hoja.nums[0], alAzar(libres));
        } else if (que === "editar") {
            hoja.modo = "editar";
            $("rf-sheet-nota").open = true;
            pintarCabeceraHoja();
        } else if (que === "liberar") {
            await guardarSeleccion({ estado: "Disponible", btn, html: btn.innerHTML });
        } else if (que === "deshacer") {
            await deshacerCambio(btn);
        } else if (que === "vender") {
            cancelarHoja();
            showAdTab("numeros");
        } else if (que === "cerrar") {
            cancelarHoja();
        } else {
            const accion = ACCIONES_COMPRADOR.find((a) => btn.hasAttribute("data-buyer-" + a));
            const g = grupoDeNums(hoja.nums);
            if (!accion || !g) return;
            if (accion === "wa" || accion === "copiar") {
                enviarComprobante(g, accion);
                return;
            }
            const abierta = hoja;
            const nums = hoja.nums.slice();
            const botones = Array.from($("rf-sheet-acciones").querySelectorAll("button"));
            botones.forEach((b) => (b.disabled = true));
            await onCompradorCobro(g, accion, btn, () => {
                if (accion !== "nollego") {
                    mostrarListo(nums);
                    return;
                }
                refrescarVistas();
                abrirHoja({ deBarra: abierta.deBarra });
                showMessage(`${elNumeros(nums)} volvió a apartado.`, "success");
            });
            if (hoja === abierta) botones.forEach((b) => (b.disabled = !!hoja.choque));
        }
    }

    /* ---------- Dinero en la hoja (rifa grupal) ---------- */
    /** Números de la hoja a los que se les pregunta quién recibió el dinero. */
    function ventasConDinero() {
        if (!hoja || !dineroActivo()) return [];
        return hoja.nums.filter((n) => ventaDeVendedor(hoja.vistas[n]) && !bloqueada(hoja.vistas[n]));
    }

    /** "" = hay que elegir: la venta es de antes de cambiar la forma de cobro y sigue sin pagar. */
    function dineroPorDefecto(info) {
        if (info.dinero === "vendedor" || info.dinero === "organizador") return info.dinero;
        if (info.dinero === "avisado" || info.estado === "Pagado") return "organizador";
        if (info.estado !== "Disponible" && anteriorAlCambio(info)) return "";
        return project.cobro;
    }

    function pintarDinero() {
        const box = $("rf-dinero-opts");
        if (!box) return;
        const nums = ventasConDinero();
        if (nums.length) {
            const defectos = new Set(nums.map((n) => dineroPorDefecto(hoja.vistas[n])));
            const marcado = hoja.elegido || (defectos.size === 1 ? [...defectos][0] : "");
            const nombres = new Set(nums.map((n) => nombreVendedor(claveVendedor(hoja.vistas[n]))));
            const opciones = esVendedor()
                ? [["vendedor", "Yo", ""], ["organizador", "Quien organiza", "Queda por confirmar"]]
                : [["organizador", "Yo", ""], ["vendedor", nombres.size === 1 ? [...nombres][0] : "El vendedor de cada número", ""]];
            box.innerHTML = opciones
                .map(
                    ([valor, texto, nota]) =>
                        `<label class="rf-radio-card"><input type="radio" name="rf-dinero" value="${valor}"${valor === marcado ? " checked" : ""} /><span><strong>${escapeHtml(texto)}</strong>${nota ? `<small>${nota}</small>` : ""}</span></label>`
                )
                .join("");
        } else {
            box.replaceChildren();
        }
        syncHojaDinero();
    }

    function syncHojaDinero() {
        const activo = !!hoja && dineroActivo();
        const cerrados = activo ? hoja.nums.filter((n) => bloqueada(hoja.vistas[n])) : [];
        const todos = cerrados.length > 0 && cerrados.length === hoja.nums.length;
        const editar = hoja?.modo === "editar";
        const bloqueo = $("rf-sheet-bloqueo");
        bloqueo.hidden = !cerrados.length || !(editar || hoja.modo === "ficha");
        bloqueo.textContent = cerrados.length
            ? `${elNumeros(cerrados)} ya ${cerrados.length > 1 ? "están pagados y confirmados" : "está pagado y confirmado"}. Pida el cambio a quien organiza la rifa.`
            : "";
        $("rf-sheet-como").hidden = !editar || todos;
        document.querySelector("#rf-sheet .rf-estado").hidden = !editar || todos;
        $("rf-sheet-fields").hidden = editar ? todos || sheetEstado === "Disponible" || hoja.mixta : hoja?.modo !== "venta";
        $("rf-sheet-editar").hidden = !editar;
        $("rifa-sel-guardar").hidden = todos;
        $("rf-sheet-dinero").hidden = !(editar && sheetEstado === "Pagado" && ventasConDinero().length);
        const avisado = editar && activo && sheetEstado === "Reservado" && hoja.nums.some((n) => esPorConfirmar(hoja.vistas[n]));
        const aviso = $("rf-sheet-aviso");
        aviso.hidden = !avisado;
        aviso.textContent = !avisado
            ? ""
            : hoja.tocoApartado
              ? "Se quita el aviso de pago."
              : "Sigue por confirmar. Toque «Apartado» para quitar el aviso.";
    }

    function abrirHoja({ deBarra = false, editar = false } = {}) {
        if ([...seleccion].some((n) => datos[n]?.estado === "Vendido")) {
            hoja = null;
            closeModal("rf-sheet");
            renderGrid();
        }
        const nums = [...seleccion].sort();
        if (!nums.length) return;
        if (guardando) {
            showMessage("Espere un momento, estamos guardando.", "info");
            return;
        }
        if (!document.querySelector("#auth-message.show.error")) quitarAviso();
        const tomados = nums.filter((n) => datos[n].estado !== "Disponible");
        const modo = editar ? "editar" : !tomados.length ? "venta" : nums.length === 1 ? "ficha" : "editar";
        hoja = { modo, nums, vistas: {}, mixta: false, choque: false, elegido: "", tocoApartado: false };
        // Al cerrar una venta la selección se conserva; la de un solo número vendido se suelta
        hoja.deBarra = deBarra && modo !== "ficha";
        hoja.azar = modo === "venta" && nums.length === 1 && nums[0] === numAzar;
        nums.forEach((n) => (hoja.vistas[n] = Object.assign({}, datos[n])));
        // Prellenar si todos los tomados son de la misma persona
        const lista = compradores();
        const claves = new Set(tomados.map((n) => lista.find((g) => g.nums.some((x) => x.n === n))?.clave || ""));
        hoja.mixta = claves.size > 1;
        const persona = claves.size === 1 ? lista.find((g) => claves.has(g.clave)) : null;
        const de = persona || (tomados.length ? null : borrador);
        $("rifa-sel-nombre").value = de ? de.nombre : "";
        $("rifa-sel-tel").value = de ? de.telefono : "";
        $("rifa-sel-contacto").value = de ? de.contacto : "";
        $("rf-sheet-nota").open = modo === "editar" || !!de?.contacto;
        $("rf-sheet-mixta").hidden = !hoja.mixta || modo !== "editar";
        const editables = nums.filter((n) => !bloqueada(datos[n]));
        const estados = new Set(editables.map((n) => datos[n].estado));
        setSheetEstado(estados.size === 1 && !estados.has("Disponible") ? [...estados][0] : "Reservado");
        delete $("rf-sheet-acciones").dataset.huella;
        pintarCabeceraHoja();
        pintarChoque(null);
        // Autocompletar con compradores existentes
        const dl = $("rf-buyers-datalist");
        if (dl) {
            dl.innerHTML = [...new Set(lista.map((g) => g.nombre))]
                .map((nombre) => `<option value="${escapeAttr(nombre)}"></option>`)
                .join("");
        }
        $("rf-sheet").dataset.num = nums[0];
        openModal("rf-sheet");
        document.querySelector("#rf-sheet .rf-modal__box").scrollTop = 0;
        // Dentro del mismo toque, para que el teléfono abra el teclado
        if (modo === "venta" && !$("rifa-sel-nombre").value) $("rifa-sel-nombre").focus({ preventScroll: true });
    }

    /** Cierre pedido por la persona (X, Cancelar, fondo o Escape). */
    function cancelarHoja() {
        if (guardando) return;
        // Una selección armada en la cuadrícula se conserva; la de un solo toque se suelta
        if (hoja && !hoja.deBarra) seleccion.clear();
        hoja = null;
        borrador = null;
        closeModal("rf-sheet");
        renderGrid();
    }

    function crear(tag, clase, texto) {
        const el = document.createElement(tag);
        if (clase) el.className = clase;
        if (texto) el.textContent = texto;
        if (tag === "button") el.type = "button";
        return el;
    }

    function boton(texto, clase, alTocar) {
        const b = crear("button", clase, texto);
        b.addEventListener("click", alTocar);
        return b;
    }

    /** Compara lo que la persona vio con lo que hay ahora en los números de la hoja. */
    function revisarHoja() {
        if (!hoja || guardando || hoja.modo === "listo" || $("rf-sheet")?.hidden !== false) return;
        pintarAcciones();
        const vendidos = [];
        const cambiados = [];
        hoja.nums.forEach((n) => {
            const visto = hoja.vistas[n];
            const ahora = datos[n];
            const paso = ahora.estado === "Vendido" && visto.estado !== "Vendido";
            if (!paso && (ahora.rev === visto.rev || opsSinConfirmar.has(ahora.op))) return;
            if (paso) vendidos.push(n);
            else if (visto.estado !== "Disponible") cambiados.push(n);
            else if (ahora.estado !== "Disponible") vendidos.push(n);
            else hoja.vistas[n] = Object.assign({}, ahora);
        });
        pintarChoque(vendidos.length || cambiados.length ? { vendidos, cambiados } : null);
    }

    function pintarChoque(choque) {
        const box = $("rf-sheet-choque");
        if (!box) return;
        box.replaceChildren();
        box.hidden = !choque;
        if (hoja) hoja.choque = !!choque;
        const save = $("rifa-sel-guardar");
        if (save) save.disabled = !!choque || guardando;
        $("rf-sheet-acciones").querySelectorAll("button").forEach((b) => (b.disabled = !!choque || guardando));
        if (!choque) return;
        const { vendidos, cambiados } = choque;
        if (vendidos.length) {
            const varios = vendidos.length > 1;
            box.appendChild(crear("strong", "", `${elNumeros(vendidos)} ya ${varios ? "se vendieron" : "se vendió"}`));
            const libres = numerosLibres()
                .filter((n) => !hoja.nums.includes(n))
                .sort((a, b) => Math.abs(a - vendidos[0]) - Math.abs(b - vendidos[0]))
                .slice(0, 8);
            const para = $("rifa-sel-nombre").value.trim();
            box.appendChild(
                crear(
                    "p",
                    "",
                    libres.length
                        ? `Otra persona ${varios ? "los" : "lo"} anotó antes. Elija otro número${para && !hoja.mixta ? " para " + para : ""}:`
                        : `Otra persona ${varios ? "los" : "lo"} anotó antes. Ya no quedan números libres.`
                )
            );
            const chips = crear("div", "rf-filters");
            libres.forEach((n) => chips.appendChild(boton(n, "rf-chip", () => reemplazarNumero(vendidos[0], n))));
            box.appendChild(chips);
            const acciones = crear("div", "rf-filters");
            if (libres.length) acciones.appendChild(boton("Ver todos los libres", "rifa-btn rifa-btn--sm", verLibres));
            const resto = hoja.nums.filter((n) => !vendidos.includes(n));
            if (resto.length && !cambiados.length) {
                acciones.appendChild(
                    // En la venta todavía no se ha dicho cómo queda: se sigue y se toca el botón
                    boton(`${hoja.modo === "venta" ? "Seguir" : "Guardar"} solo ${hoja.modo === "venta" ? "con " : ""}${elNumeros(resto).toLowerCase()}`, "rifa-btn rifa-btn--sm", () => {
                        quitarDeHoja(vendidos);
                        if (hoja.modo === "editar") void guardarSeleccion();
                    })
                );
            }
            box.appendChild(acciones);
        }
        if (cambiados.length) {
            box.appendChild(
                crear("strong", "", `${elNumeros(cambiados)} ${cambiados.length > 1 ? "cambiaron" : "cambió"} desde otro teléfono`)
            );
            cambiados.forEach((n) => {
                const d = datos[n];
                const como =
                    d.estado === "Disponible"
                        ? "libre"
                        : esPorConfirmar(d)
                          ? `por confirmar${d.nombre ? " de " + d.nombre : ""}`
                          : `${d.estado === "Pagado" ? "pagado" : "apartado"}${d.nombre ? " por " + d.nombre : ""}`;
                box.appendChild(crear("p", "", `Ahora el ${n} está ${como}.`));
            });
            box.appendChild(boton("Ver cómo quedó", "rifa-btn rifa-btn--sm", () => abrirHoja({ deBarra: hoja.deBarra })));
        }
        box.scrollIntoView({ block: "nearest" });
    }

    function quitarDeHoja(nums) {
        nums.forEach((n) => {
            seleccion.delete(n);
            delete hoja.vistas[n];
        });
        hoja.nums = hoja.nums.filter((n) => !nums.includes(n));
        // Desde la ficha se pasó a un número libre: ahora es una venta
        if (hoja.modo === "ficha" && hoja.nums.every((n) => hoja.vistas[n].estado === "Disponible")) hoja.modo = "venta";
        pintarCabeceraHoja();
        pintarChoque(null);
        renderGrid();
    }

    /** «Quitar»: el número sale del cambio sin guardar nada. */
    function dejarFuera(n) {
        if (guardando || !hoja || hoja.nums.length < 2) return;
        quitarDeHoja([n]);
        // Si ya solo queda una persona, vuelven sus campos
        const tomados = hoja.nums.filter((x) => hoja.vistas[x].estado !== "Disponible");
        const personas = compradores().filter((g) => g.nums.some((x) => tomados.includes(x.n)));
        if (hoja.mixta && personas.length === 1) {
            hoja.mixta = false;
            $("rifa-sel-nombre").value = personas[0].nombre;
            $("rifa-sel-tel").value = personas[0].telefono;
            $("rifa-sel-contacto").value = personas[0].contacto;
            $("rf-sheet-mixta").hidden = true;
            syncHojaDinero();
        }
        revisarHoja();
        ($("rf-sheet-current").querySelector("[data-fuera]") || $("rifa-sel-guardar")).focus({ preventScroll: true });
    }

    /** Cambia un número ya vendido por uno libre sin perder lo escrito. */
    function reemplazarNumero(vendido, libre) {
        seleccion.add(libre);
        hoja.vistas[libre] = Object.assign({}, datos[libre]);
        hoja.nums = [...hoja.nums, libre].sort();
        quitarDeHoja([vendido]);
        revisarHoja();
    }

    function setFiltroNumeros(filtro) {
        filtroNumeros = filtro;
        document.querySelectorAll("[data-filter]").forEach((c) => {
            c.classList.toggle("is-active", c.getAttribute("data-filter") === filtro);
            c.setAttribute("aria-pressed", String(c.getAttribute("data-filter") === filtro));
        });
        renderGrid();
    }

    function guardarBorrador() {
        borrador = {
            nombre: $("rifa-sel-nombre").value.trim(),
            telefono: $("rifa-sel-tel").value.trim(),
            contacto: $("rifa-sel-contacto").value.trim()
        };
    }

    function verLibres() {
        guardarBorrador();
        hoja.nums.filter((n) => datos[n].estado !== "Disponible" && hoja.vistas[n].estado === "Disponible").forEach((n) => seleccion.delete(n));
        hoja = null;
        closeModal("rf-sheet");
        const q = $("rf-search");
        if (q) q.value = "";
        setFiltroNumeros("libres");
    }

    /** `venta` = {estado, dinero, html, btn} desde un botón de venta; sin él, lo elegido en «Cambiar datos». */
    async function guardarSeleccion(venta) {
        if (guardando || !hoja || hoja.choque || !hoja.nums.length) return;
        const estado = venta ? venta.estado : sheetEstado;
        const nombre = $("rifa-sel-nombre").value.trim();
        const telefono = $("rifa-sel-tel").value.trim();
        const contacto = $("rifa-sel-contacto").value.trim();
        const { vistas, mixta, elegido, tocoApartado } = hoja;
        const nums = hoja.nums.filter((n) => !bloqueada(vistas[n]));
        if (!nums.length) return;
        const conDinero = !venta && estado === "Pagado" ? ventasConDinero() : [];
        if (!elegido && conDinero.some((n) => !dineroPorDefecto(vistas[n]))) {
            showMessage("Elija quién recibió el dinero.", "error");
            return;
        }
        const libres = nums.filter((n) => vistas[n].estado === "Disponible");
        if (mixta && estado !== "Disponible" && libres.length) {
            const varios = libres.length > 1;
            showMessage(
                `${elNumeros(libres)} ${varios ? "están libres" : "está libre"}. ${varios ? "Quítelos de la selección o anótelos" : "Quítelo de la selección o anótelo"} aparte.`,
                "error"
            );
            return;
        }
        if (!mixta && estado !== "Disponible" && !nombre) {
            showMessage("Escriba el nombre de quien compra.", "error");
            $("rifa-sel-nombre").focus();
            return;
        }
        // Un teléfono ya guardado y sin tocar no bloquea
        const cifrasTel = telefono.replace(/\D/g, "").length;
        const telValido = cifrasTel === 8 || (cifrasTel >= 10 && cifrasTel <= 15);
        if (!mixta && estado !== "Disponible" && telefono && !telValido && !compradores().some((g) => g.telefono === telefono)) {
            showMessage("Revise el teléfono: son 8 dígitos.", "error");
            $("rifa-sel-tel").focus();
            return;
        }
        const cambios = nums
            .map((num) => {
                const v = vistas[num];
                const persona =
                    estado === "Disponible"
                        ? { nombre: "", telefono: "", contacto: "" }
                        : mixta
                          ? { nombre: v.nombre, telefono: v.telefono, contacto: v.contacto }
                          : { nombre, telefono, contacto };
                const c = Object.assign({ num, estado }, persona, { rev: v.rev });
                if (venta?.dinero) {
                    c.dinero = venta.dinero;
                } else if (conDinero.includes(num)) {
                    const d = elegido || dineroPorDefecto(v);
                    // En lo ya pagado solo se envía si cambia quién tiene el dinero
                    if (v.estado !== "Pagado" || d !== (v.dinero || "organizador")) c.dinero = d;
                } else if (!venta && estado === "Reservado" && tocoApartado && esPorConfirmar(v)) {
                    c.dinero = "";
                }
                return c;
            })
            .filter((c) => difiere(c, vistas[c.num]));
        if (!cambios.length) {
            showMessage("No hay cambios para guardar.", "info");
            cancelarHoja();
            limpiarSeleccion();
            return;
        }
        if (!cambiosDelicados(cambios, vistas).every((d) => confirm(d.pregunta))) return;
        const botones = Array.from($("rf-sheet-acciones").querySelectorAll("button"));
        botones.forEach((b) => (b.disabled = true));
        const abierta = hoja;
        try {
            const enviado = await enviarCambios(
                cambios,
                venta
                    ? { boton: venta.btn, etiqueta: venta.html }
                    : { boton: $("rifa-sel-guardar"), etiqueta: estado === "Disponible" ? "Liberar" : "Guardar" }
            );
            if (!enviado) return;
        } catch (e) {
            if (e.code === "CONFLICTO") {
                refrescarVistas();
                if (hoja?.choque) return;
            }
            showMessage(mensajeError(e), "error");
            return;
        } finally {
            if (hoja === abierta) botones.forEach((b) => (b.disabled = !!hoja.choque));
        }
        // Una venta o un cobro terminan en «Listo», con el comprobante a un toque
        if (estado !== "Disponible" && cambios.some((c) => "dinero" in c || c.estado !== vistas[c.num].estado)) {
            mostrarListo(nums);
            return;
        }
        borrador = null;
        hoja = null;
        closeModal("rf-sheet");
        seleccion.clear();
        refrescarVistas();
        const quedo = estado === "Disponible" ? ["libre", "libres"] : ["guardado", "guardados"];
        showMessage(
            nums.length === 1 ? `El número ${nums[0]} quedó ${quedo[0]}.` : `Los números ${listaNumerosTexto(nums)} quedaron ${quedo[1]}.`,
            "success"
        );
    }

    /* ---------- Envío de cambios ---------- */
    function nuevoOp() {
        const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        return Array.from(crypto.getRandomValues(new Uint8Array(20)), (x) => abc[x % abc.length]).join("");
    }

    /** Reintenta la misma petición (mismo op) cuando no se sabe si llegó. */
    async function enviarConReintentos(hash, listaCambios) {
        const gen = generacion;
        const firma = JSON.stringify([hash, listaCambios]);
        const op = pendiente?.firma === firma ? pendiente.op : nuevoOp();
        opsSinConfirmar.add(op);
        const pausas = [1500, 4000];
        for (let intento = 0; ; intento++) {
            try {
                const res = await api.post({ action: "update_numbers", hash, op, listaCambios }, { timeoutMs: 25000 });
                opsSinConfirmar.delete(op);
                pendiente = null;
                return res;
            } catch (e) {
                const dudoso = ["red", "tiempo", "respuesta"].includes(e.tipo) || e.code === "OCUPADO";
                if (!dudoso) {
                    opsSinConfirmar.delete(op);
                    pendiente = null;
                    throw e;
                }
                if (intento >= pausas.length || gen !== generacion) {
                    pendiente = { firma, op };
                    e.sinConfirmar = true;
                    e.message = "No pudimos confirmar si se guardó. Revise su internet y toque «Intentar de nuevo».";
                    throw e;
                }
                await new Promise((r) => setTimeout(r, pausas[intento]));
            }
        }
    }

    /**
     * Única vía para escribir números. Actualiza `datos` (también ante un choque); quien llama
     * repinta. Devuelve false si no se envió nada o si ya se salió de la rifa.
     */
    async function enviarCambios(cambios, { boton: btn, etiqueta }) {
        if (guardando) return false;
        guardando = true;
        epoca++;
        const gen = generacion;
        const hash = adminHash;
        let contenido = etiqueta;
        const antes = {};
        cambios.forEach((c) => (antes[c.num] = Object.assign({}, datos[c.num])));
        if (btn) {
            btn.disabled = true;
            btn.textContent = "Guardando…";
        }
        const lento = setTimeout(() => showMessage("El internet está lento. Seguimos guardando…", "info"), 6000);
        try {
            let lista = cambios;
            let reenviado = false;
            for (;;) {
                try {
                    const res = await enviarConReintentos(hash, lista);
                    if (gen !== generacion) return false;
                    datos = numerosFromApi((res.data || res).numeros);
                    tomarVendedores(res.data || res);
                    tomarCuentas(res.data || res);
                    marcarAlDia();
                    const nums = cambios.map((c) => c.num);
                    const revs = {};
                    nums.forEach((n) => (revs[n] = datos[n].rev));
                    ultimoCambio = { hash, nums, antes, revs };
                    return true;
                } catch (e) {
                    if (gen !== generacion) return false;
                    if (e.sinConfirmar) contenido = "Intentar de nuevo";
                    if (e.code === "SORTEADA") consultarPronto(); // trae el resultado
                    if (e.code !== "CONFLICTO" || !e.data?.numeros) throw e;
                    datos = numerosFromApi(e.data.numeros);
                    tomarVendedores(e.data);
                    tomarCuentas(e.data);
                    const choques = (e.data.conflictos || []).map(numTxt);
                    // Si el choque es con una venta propia que sí llegó, se reenvía sobre ella
                    const propio = !reenviado && choques.length && choques.every((n) => opsSinConfirmar.has(datos[n].op));
                    if (!propio) throw e;
                    reenviado = true;
                    choques.forEach((n) => (antes[n] = Object.assign({}, datos[n])));
                    lista = lista.map((c) => (choques.includes(c.num) ? Object.assign({}, c, { rev: datos[c.num].rev }) : c));
                }
            }
        } finally {
            clearTimeout(lento);
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = contenido;
            }
            if (gen === generacion) {
                guardando = false;
                epoca++;
            }
        }
    }

    /** Repinta todo lo que depende de los números o de los datos de la rifa. */
    function refrescarVistas() {
        renderGrid();
        renderLista();
        renderCompradores();
        renderEquipo();
        if (!$("rf-share-preview")?.closest("[hidden]")) refreshBannerPreview();
        renderMensaje();
        syncCobro();
        revisarHoja();
    }

    /* ---------- Actualización automática ---------- */
    function marcarAlDia() {
        const el = $("rf-sync");
        if (!el) return;
        el.hidden = !version;
        const hora = new Date().toLocaleTimeString("es-CR", { hour: "numeric", minute: "2-digit" });
        el.textContent = `Al día · ${hora}`;
    }

    function vigilanciaActiva() {
        return vigilando && !!version && window.location.hash === hashVigilado && !!raizVigilada?.isConnected;
    }

    function detenerVigilancia() {
        vigilando = false;
        clearTimeout(temporizador);
    }

    function iniciarVigilancia() {
        vigilando = true;
        hashVigilado = window.location.hash;
        raizVigilada = $("rifa-admin");
        ultimoToque = ultimaConsulta = Date.now();
        fallos = 0;
        consultando = false;
        marcarAlDia();
        programar();
    }

    function programar(ms) {
        clearTimeout(temporizador);
        if (!vigilanciaActiva() || document.hidden) return;
        let base = ms;
        if (!base) {
            if (fallos) base = [30000, 60000, 120000][Math.min(fallos, 3) - 1];
            else base = Date.now() - ultimoToque > 180000 ? 60000 : 20000;
        }
        temporizador = setTimeout(consultar, base * (0.85 + Math.random() * 0.3));
    }

    /** Al volver a la pantalla o a «Compartir»: de inmediato, con 3 s mínimos entre consultas. */
    function consultarPronto() {
        clearTimeout(temporizador);
        if (!vigilanciaActiva() || document.hidden) return;
        temporizador = setTimeout(consultar, Math.max(0, ultimaConsulta + 3000 - Date.now()));
    }

    async function consultar() {
        if (!vigilanciaActiva()) {
            detenerVigilancia();
            return;
        }
        if (document.hidden) return;
        if (consultando || guardando) {
            programar(3000);
            return;
        }
        consultando = true;
        ultimaConsulta = Date.now();
        const gen = generacion;
        const alPedir = epoca;
        try {
            const res = await api.post({ action: "novedades", hash: adminHash, version }, { timeoutMs: 25000 });
            if (gen !== generacion) return;
            fallos = 0;
            if (alPedir === epoca && !guardando && vigilanciaActiva()) {
                const d = res.data || res;
                if (!d.sin_cambios && d.numeros) aplicarNovedades(d);
                version = d.version || version;
                marcarAlDia();
            }
        } catch (e) {
            if (gen !== generacion) return;
            const el = $("rf-sync");
            if (e.code === "ENLACE") {
                detenerVigilancia();
                if (el) el.textContent = e.message;
                showMessage(e.message, "error");
                return;
            }
            fallos++;
            if (el) el.textContent = "Sin conexión. Los números pueden haber cambiado.";
        } finally {
            if (gen === generacion) {
                consultando = false;
                programar();
            }
        }
    }

    function aplicarNovedades(d) {
        tomarVendedores(d);
        if (d.project) aplicarProyecto(d.project);
        const antes = datos;
        datos = numerosFromApi(d.numeros);
        if ($("rf-sheet")?.hidden !== false) {
            const fuera = [...seleccion].filter(
                (n) => datos[n].estado === "Vendido" || (antes[n].rev !== datos[n].rev && !opsSinConfirmar.has(datos[n].op))
            );
            // Un número libre que sigue libre se queda seleccionado
            const quitar = fuera.filter((n) => antes[n].estado !== "Disponible" || datos[n].estado !== "Disponible");
            if (quitar.length) {
                quitar.forEach((n) => seleccion.delete(n));
                const varios = quitar.length > 1;
                const vendidos = quitar.every((n) => antes[n].estado === "Disponible");
                const ajenos = quitar.every((n) => datos[n].estado === "Vendido");
                const que = ajenos
                    ? `${varios ? "los" : "lo"} vendió otra persona`
                    : vendidos
                      ? `ya ${varios ? "se vendieron" : "se vendió"}`
                      : `${varios ? "cambiaron" : "cambió"} desde otro teléfono`;
                showMessage(`${elNumeros(quitar)} ${que}. ${varios ? "Los" : "Lo"} quitamos de su selección.`, "info");
            }
        }
        aplicarRol();
        refrescarVistas();
    }

    function huellaForm(id) {
        const form = $(id);
        if (!form) return "";
        return JSON.stringify(
            Array.from(form.elements, (el) => (el.type === "checkbox" || el.type === "radio" ? el.checked : el.type === "file" ? "" : el.value))
        );
    }

    /** Datos de la rifa cambiados desde otro teléfono: no se pisa lo que se está editando. */
    function aplicarProyecto(nuevo) {
        if (JSON.stringify(nuevo) === JSON.stringify(project)) return;
        const libre = (id, huella) => !$(id).contains(document.activeElement) && huellaForm(id) === huella;
        const asistente = !$("rf-wizard").hidden;
        const cfgLibre = !asistente && libre("rifa-config-form", huellaCfg);
        // Con cambios sin guardar o un campo en uso, la imagen no se pisa
        const escribiendo = $("rf-share-estilos").contains(document.activeElement) && document.activeElement.matches("input, select");
        const bannerLibre = !asistente && !disenoPendiente() && !escribiendo;
        project = nuevo;
        if (asistente) return;
        prepararAccesoDirecto();
        if (cfgLibre) fillConfigForm();
        else pintarDatosRifa();
        if (bannerLibre) {
            const antes = JSON.stringify(diseno);
            bannerExtras = extrasDe(project.banner);
            adoptarDiseno(project.banner);
            // Cambiado desde otro teléfono: los pasos de «Deshacer» ya no aplican
            if (JSON.stringify(diseno) !== antes) pasos = [];
            pintarEditor();
        }
    }

    /* ---------- Equipo (rifa grupal) ---------- */
    function esVendedor() {
        return project?.rol === "vendedor";
    }

    /** Quien organiza una grupal, con un Apps Script que ya informa los vendedores. */
    function esGrupal() {
        return !esVendedor() && project?.tipo === "grupal" && Array.isArray(vendedores);
    }

    function tomarVendedores(d) {
        if (Array.isArray(d?.vendedores)) vendedores = d.vendedores;
    }

    /** En las grupales cada guardado trae las cuentas al día dentro de los datos de la rifa. */
    function tomarCuentas(d) {
        if (d?.project?.cobro && d.project.tipo === "grupal") aplicarProyecto(d.project);
    }

    /* ---------- Dinero (rifa grupal; con un Apps Script viejo no llega «cobro») ---------- */
    function dineroActivo() {
        return !!project?.cobro && project.tipo === "grupal" && (esVendedor() || Array.isArray(vendedores));
    }

    function esPorConfirmar(info) {
        return info?.estado === "Reservado" && info.dinero === "avisado" && dineroActivo();
    }

    /** Al vendedor no le llega su propio id: todo lo que no es ajeno es suyo. */
    function ventaDeVendedor(info) {
        if (esVendedor()) return info.estado !== "Vendido";
        return !!info.vendedor && info.vendedor !== "organizador";
    }

    /** Pagado que el vendedor ya no puede tocar. */
    function bloqueada(info) {
        return esVendedor() && dineroActivo() && info.estado === "Pagado" && info.dinero !== "vendedor";
    }

    function anteriorAlCambio(info) {
        return !!project.cobro_desde && String(info.vendido_en || "") < project.cobro_desde;
    }

    function sumaPrecios(nums) {
        return nums.reduce((t, n) => t + precioDe(datos[n]), 0);
    }

    /** Ajustes y campos que dependen de la forma de cobro. */
    function syncCobro() {
        const card = $("rf-cobro-card");
        if (!card) return;
        const ver = dineroActivo() && !esVendedor();
        card.hidden = !ver;
        $("rf-vend-sinpe-wrap").hidden = !(ver && project.cobro === "vendedor");
        if (!ver) return;
        const form = $("rf-cobro-form");
        const marcado = form.querySelector("input:checked")?.value;
        // Una elección sin guardar no se pisa
        if (!marcado || marcado === form.dataset.actual) form.querySelector(`input[value="${project.cobro}"]`).checked = true;
        form.dataset.actual = project.cobro;
    }

    /** Con ventas anotadas, cambiar la forma se confirma con las cifras de hoy. */
    function confirmarCobro(nuevo) {
        if (nuevo === project.cobro || !numerosVendidos().length) return true;
        const siguen = numerosVendidos().filter(
            (n) => datos[n].estado === "Reservado" && ventaDeVendedor(datos[n]) && !esPorConfirmar(datos[n])
        );
        const deben = vendedores.reduce((t, v) => t + Math.max(0, v.cuenta?.por_entregar || 0), 0);
        const nombre = nuevo === "vendedor" ? "Cada vendedor cobra y me entrega" : "Todo llega a mi SINPE";
        return confirm(
            [
                `¿Cambiar a «${nombre}»?`,
                "Lo ya pagado no cambia: cada pago conserva quién lo recibió.",
                `Siguen la forma nueva: ${siguen.length} ${siguen.length === 1 ? "número apartado" : "números apartados"} (${colones(sumaPrecios(siguen))}).`,
                `Los vendedores tienen ${colones(deben)} por entregar; eso sigue pendiente.`,
                "Pídales que vuelvan a compartir su imagen, porque cambia el SINPE."
            ].join("\n")
        );
    }

    async function guardarCobro() {
        const form = $("rf-cobro-form");
        const cobro = form.querySelector("input:checked")?.value;
        if (!cobro || !dineroActivo()) return;
        if (!confirmarCobro(cobro)) {
            form.querySelector(`input[value="${project.cobro}"]`).checked = true;
            return;
        }
        const btn = $("rf-cobro-guardar");
        const gen = generacion;
        btn.disabled = true;
        try {
            epoca++;
            const res = await api.post({ action: "update_config", hash: adminHash, config: { cobro } });
            if (gen !== generacion) return;
            epoca++;
            aplicarProyecto(Object.assign({}, project, res.data?.project || { cobro }));
            refrescarVistas();
            showMessage("Forma de cobro guardada.", "success");
        } catch (e) {
            if (gen === generacion) showMessage(mensajeError(e), "error");
        } finally {
            btn.disabled = false;
        }
    }

    function vendedorPorId(id) {
        return (vendedores || []).find((v) => v.id === id);
    }

    /** id del vendedor, "organizador", "anteriores" o "eliminado" (id que ya no está en la lista). */
    function claveVendedor(info) {
        const v = info?.vendedor || "";
        if (!v) return "anteriores";
        if (v === "organizador" || vendedorPorId(v)) return v;
        return "eliminado";
    }

    function nombreVendedor(clave) {
        if (clave === "organizador") return "Usted";
        if (clave === "anteriores") return "Ventas anteriores";
        if (clave === "eliminado") return "Vendedor eliminado";
        return vendedorPorId(clave)?.nombre || "Vendedor eliminado";
    }

    function vendieron(g) {
        return [...new Set(g.nums.map((x) => nombreVendedor(claveVendedor(datos[x.n]))))].join(", ");
    }

    function fechaCorta(iso) {
        const m = /^\d{4}-(\d{2})-(\d{2})/.exec(String(iso || ""));
        const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
        return m ? `${Number(m[2])} ${meses[Number(m[1]) - 1]}` : "";
    }

    function textoVenta(info) {
        const clave = claveVendedor(info);
        if (clave === "anteriores") return "Venta anterior";
        const quien = clave === "organizador" ? "usted" : nombreVendedor(clave);
        const fecha = fechaCorta(info.vendido_en);
        return `Vendió ${quien}${fecha ? " · " + fecha : ""}`;
    }

    /** Muestra u oculta lo que depende de quién abrió el enlace. */
    function aplicarRol() {
        const vendedor = esVendedor();
        const grupal = esGrupal();
        const raiz = $("rifa-admin");
        pintarCantidad();
        raiz.querySelectorAll("[data-solo-organizador]").forEach((el) => (el.hidden = vendedor));
        raiz.querySelectorAll("[data-solo-vendedor]").forEach((el) => (el.hidden = !vendedor));
        raiz.querySelectorAll("[data-txt-vendedor]").forEach((el) => {
            if (el.dataset.txtNormal == null) el.dataset.txtNormal = el.textContent;
            const texto = vendedor ? el.dataset.txtVendedor : el.dataset.txtNormal;
            if (el.textContent !== texto) el.textContent = texto;
        });
        const vende = $("rf-vende");
        if (vende) {
            vende.hidden = !vendedor;
            vende.textContent = vendedor ? `Vende: ${project.vendedor?.nombre || ""}` : "";
        }
        if (vendedor) $("rf-banner-advanced").open = false;
        const tab = $("rf-tab-equipo");
        tab.hidden = !grupal;
        tab.parentElement.classList.toggle("rf-tabs--equipo", grupal);
        $("rf-buyer-vendio-wrap").hidden = !grupal;
        if (!grupal) filtroVendio = "todos";
        syncCobro();
        if (document.querySelector(".rf-tab.is-active[hidden]")) showAdTab("numeros");
    }

    /** Las opciones solo se rehacen si cambiaron, para no cerrar la lista abierta. */
    function syncSelectorVendio() {
        const sel = $("rf-buyer-vendio");
        if (!sel || !esGrupal()) return;
        const opciones = [["todos", "Todos"], ...vendedores.map((v) => [v.id, v.nombre])];
        opciones.push(["organizador", "Usted"], ["anteriores", "Ventas anteriores"]);
        if (numerosVendidos().some((n) => claveVendedor(datos[n]) === "eliminado")) opciones.push(["eliminado", "Vendedor eliminado"]);
        if (!opciones.some((o) => o[0] === filtroVendio)) filtroVendio = "todos";
        const huella = JSON.stringify(opciones);
        if (sel.dataset.huella !== huella) {
            sel.dataset.huella = huella;
            sel.replaceChildren(...opciones.map(([valor, texto]) => new Option(texto, valor)));
        }
        sel.value = filtroVendio;
    }

    /** Vendidos, cobrado y falta cobrar por vendedor; la suma es la del resumen principal. */
    function cifrasVendedores() {
        const vacia = () => ({ vendidos: 0, cobrado: 0, falta: 0, tengo: 0, avisado: 0 });
        const total = vacia();
        const por = new Map();
        numerosVendidos().forEach((n) => {
            const info = datos[n];
            const clave = claveVendedor(info);
            if (!por.has(clave)) por.set(clave, vacia());
            [total, por.get(clave)].forEach((c) => {
                c.vendidos++;
                if (info.estado === "Pagado") {
                    c.cobrado += precioDe(info);
                    if (info.dinero !== "vendedor") c.tengo += precioDe(info);
                } else if (info.estado === "Reservado") {
                    if (esPorConfirmar(info)) c.avisado += precioDe(info);
                    else c.falta += precioDe(info);
                }
            });
        });
        return { total, por, de: (clave) => por.get(clave) || vacia() };
    }

    const CIFRAS_HTML =
        `<div class="rf-money"><div><span>Vendidos</span><strong data-cifra="vendidos"></strong></div><div><span>${icono("pagado")} Cobrado</span><strong data-cifra="cobrado"></strong></div><div><span>${icono("apartado")} Falta cobrar</span><strong data-cifra="falta"></strong></div></div>`;

    function cifrasHtml(pares) {
        return `<div class="rf-money">${pares.map(([k, t]) => `<div><span>${t}</span><strong data-cifra="${k}"></strong></div>`).join("")}</div>`;
    }

    const CIFRAS_TOTAL_HTML = cifrasHtml([
        ["vendidos", "Vendidos"],
        ["tengo", `${icono("pagado")} Ya lo tengo`],
        ["fuera", `${icono("entregar")} Lo tienen los vendedores`],
        ["avisado", `${icono("confirmar")} Dicen que pagaron`],
        ["falta", `${icono("apartado")} Falta cobrar`]
    ]);

    const DINERO_VENDEDOR_HTML = (id) => `<div>
                    <p class="rf-vend-saldo" data-vend-saldo></p>
                    <div class="rf-buyer__actions">
                        <button type="button" class="rifa-btn rifa-btn--sm rifa-btn--primary" data-vend-todo="${id}">${icono("entregar")}Me entregó todo</button>
                        <button type="button" class="rifa-btn rifa-btn--sm" data-vend-parte="${id}">${icono("entregar")}Me entregó una parte</button>
                    </div>
                    <form class="rf-form rf-vend-editar" data-vend-parte-form="${id}" novalidate hidden>
                        <label class="rifa-field"><span class="rifa-field__label">¿Cuánto le entregó?</span><input type="text" class="rifa-input" data-vend-monto inputmode="numeric" maxlength="12" autocomplete="off" /></label>
                        <p class="rf-vend-error" role="alert"></p>
                        <div class="rf-buyer__actions">
                            <button type="submit" class="rifa-btn rifa-btn--sm rifa-btn--primary">Guardar</button>
                            <button type="button" class="rifa-btn rifa-btn--sm" data-vend-parte-cancelar="${id}">Cancelar</button>
                        </div>
                    </form>
                    <details data-vend-historial hidden>
                        <summary class="rf-linkbtn"></summary>
                        <ul class="rf-entregas"></ul>
                    </details>
                </div>`;

    function pintarCifras(el, c) {
        el.querySelectorAll("[data-cifra]").forEach((x) => {
            const k = x.getAttribute("data-cifra");
            x.textContent = k === "vendidos" ? String(c[k]) : colones(c[k]);
        });
    }

    /** Lo que tiene por entregar, sus botones y el historial, sin cerrar lo que esté abierto. */
    function pintarDineroVendedor(el, v) {
        const debe = v.cuenta?.por_entregar || 0;
        const saldo = el.querySelector("[data-vend-saldo]");
        saldo.innerHTML =
            icono(debe > 0 ? "entregar" : "pagado") +
            (debe > 0 ? ` Por entregar ${colones(debe)}` : debe < 0 ? ` Entregó ${colones(-debe)} de más` : " Al día");
        saldo.classList.toggle("is-due", debe > 0);
        el.querySelector("[data-vend-todo]").hidden = debe <= 0;
        el.querySelector("[data-vend-parte]").hidden = debe <= 0;
        const lista = v.entregas || [];
        const det = el.querySelector("[data-vend-historial]");
        det.hidden = !lista.length;
        det.querySelector("summary").textContent = `Entregas (${lista.length})`;
        const ul = det.querySelector("ul");
        const huella = JSON.stringify(lista);
        if (ul.dataset.huella === huella) return;
        ul.dataset.huella = huella;
        ul.innerHTML = lista
            .map(
                (e) =>
                    `<li><span>${escapeHtml(fechaCorta(e.fecha))} · <strong>${colones(e.monto)}</strong></span><button type="button" class="rifa-btn rifa-btn--sm" data-vend-anular="${escapeAttr(e.id)}">Anular</button></li>`
            )
            .join("");
    }

    /** Compradores que dicen que pagaron, separados por quién avisó. */
    function porConfirmar() {
        const out = [];
        compradores().forEach((g) => {
            const porVendedor = new Map();
            g.avisados.forEach((n) => {
                const k = claveVendedor(datos[n]);
                if (!porVendedor.has(k)) porVendedor.set(k, []);
                porVendedor.get(k).push(n);
            });
            porVendedor.forEach((nums, vend) => out.push({ clave: g.clave, vend, nombre: g.nombre.trim(), nums }));
        });
        return out;
    }

    function renderPorConfirmar() {
        const box = $("rf-vend-confirmar");
        const lista = dineroActivo() ? porConfirmar() : [];
        const cuantos = new Set(lista.map((x) => x.clave)).size;
        const badge = $("rf-tab-badge");
        badge.hidden = !cuantos;
        badge.textContent = cuantos ? String(cuantos) : "";
        badge.setAttribute("aria-label", `${cuantos} ${cuantos === 1 ? "comprador" : "compradores"} por confirmar`);
        const html = lista.length
            ? `<section class="rf-card" aria-label="Por confirmar"><h3>${icono("confirmar")} Por confirmar</h3>${lista
                  .map((x) => {
                      const id = `="${escapeAttr(x.clave)}" data-conf-vend="${escapeAttr(x.vend)}"`;
                      return `<div class="rf-conf">
                        <p><strong>${escapeHtml(x.nombre)}</strong> · ${x.nums.join(", ")} · <strong>${colones(sumaPrecios(x.nums))}</strong><br /><small>Avisó ${escapeHtml(nombreVendedor(x.vend))}</small></p>
                        <div class="rf-buyer__actions">
                            <button type="button" class="rifa-btn rifa-btn--sm rifa-btn--primary" data-conf-si${id}>${icono("pagado")}Sí, me llegó</button>
                            <button type="button" class="rifa-btn rifa-btn--sm" data-conf-no${id}>${icono("apartado")}No me llegó</button>
                        </div>
                    </div>`;
                  })
                  .join("")}</section>`
            : "";
        if (box.dataset.huella === html) return;
        box.dataset.huella = html;
        box.innerHTML = html;
    }

    async function onConfirmarClick(ev) {
        const btn = ev.target.closest("[data-conf-vend]");
        if (!btn) return;
        const si = btn.hasAttribute("data-conf-si");
        const clave = btn.getAttribute(si ? "data-conf-si" : "data-conf-no");
        const x = porConfirmar().find((y) => y.clave === clave && y.vend === btn.dataset.confVend);
        if (!x) return;
        await cobrar(x.nombre, x.nums, si ? LLEGO : NO_LLEGO, btn);
    }

    /* ---------- Entregas ---------- */
    async function registrarEntrega(id, monto, btn) {
        // Si la entrega anterior ya se ve guardada, otra igual es una entrega nueva
        const firma = JSON.stringify([adminHash, id, monto, (vendedorPorId(id)?.entregas || []).map((e) => e.id)]);
        if (entregaOp?.firma !== firma) entregaOp = { firma, op: nuevoOp() };
        const d = await enviarVendedor({ action: "entrega_registrar", id, monto, op: entregaOp.op }, btn);
        if (!d) return false;
        entregaOp = null;
        showMessage(`Entrega de ${colones(monto)} guardada.`, "success");
        return true;
    }

    async function entregarTodo(v, btn) {
        const monto = v.cuenta?.por_entregar || 0;
        if (monto <= 0 || vendOcupado) return;
        if (!confirm(`¿${v.nombre} le entregó ${colones(monto)}?`)) return;
        try {
            await registrarEntrega(v.id, monto, btn);
        } catch (e) {
            showMessage(mensajeError(e), "error");
        }
    }

    async function anularEntrega(v, entregaId, btn) {
        const e = (v.entregas || []).find((x) => x.id === entregaId);
        if (!e) return;
        if (!confirm(`¿Anular la entrega de ${colones(e.monto)} de ${v.nombre}?\nEse dinero vuelve a quedar por entregar.`)) return;
        try {
            if (await enviarVendedor({ action: "entrega_anular", entrega_id: entregaId }, btn)) {
                entregaOp = null;
                showMessage("Entrega anulada.", "success");
            }
        } catch (err) {
            showMessage(mensajeError(err), "error");
        }
    }

    async function guardarEntregaParte(form) {
        const id = form.getAttribute("data-vend-parte-form");
        const v = vendedorPorId(id);
        if (!v) return;
        const input = form.querySelector("[data-vend-monto]");
        const error = form.querySelector(".rf-vend-error");
        const texto = input.value.replace(/[\s₡]/g, "");
        const monto = /^\d+$/.test(texto) || /^\d{1,3}([.,]\d{3})+$/.test(texto) ? Number(texto.replace(/[.,]/g, "")) : 0;
        const debe = v.cuenta?.por_entregar || 0;
        error.textContent = !monto
            ? "Escriba cuánto le entregó, solo números."
            : monto > debe
              ? `Tiene ${colones(Math.max(0, debe))} por entregar.`
              : "";
        if (error.textContent) return;
        try {
            if (await registrarEntrega(id, monto, form.querySelector('[type="submit"]'))) {
                input.value = "";
                form.hidden = true;
            }
        } catch (e) {
            error.textContent = mensajeError(e);
        }
    }

    function renderMiDinero() {
        const card = $("rf-mi-dinero");
        if (!card) return;
        const activo = esVendedor() && dineroActivo();
        const debe = (activo && project.vendedor?.cuenta?.por_entregar) || 0;
        const entregado = (activo && project.vendedor?.cuenta?.entregado) || 0;
        const conf = activo ? sumaPrecios(Object.keys(datos).filter((n) => esPorConfirmar(datos[n]))) : 0;
        const lista = (activo && project.vendedor?.entregas) || [];
        card.hidden = !(debe || entregado || conf);
        $("rf-mi-debe-txt").textContent = debe < 0 ? "Entregué de más" : "Tengo que entregar";
        $("rf-mi-debe").textContent = colones(Math.abs(debe));
        $("rf-mi-conf").textContent = colones(conf);
        $("rf-mi-entregado").textContent = colones(entregado);
        $("rf-mi-historial").hidden = !lista.length;
        $("rf-mi-entregas").innerHTML = lista
            .map((e) => `<li><span>${escapeHtml(fechaCorta(e.fecha))}</span><strong>${colones(e.monto)}</strong></li>`)
            .join("");
    }

    function crearTarjetaVendedor(clave, esPersona, conDinero) {
        const id = escapeAttr(clave);
        const el = crear("article", "rf-card rf-vend");
        el.dataset.vendId = clave;
        const verVentas = `<button type="button" class="rifa-btn rifa-btn--sm" data-vend-ver="${id}">Ver ventas</button>`;
        el.innerHTML = esPersona
            ? `<h3><span data-vend-nombre></span> <span data-vend-estado></span></h3>
                <p class="rf-card__sub" data-vend-tel></p>
                ${conDinero ? cifrasHtml([["vendidos", "Vendidos"], ["falta", "Falta cobrar"]]) + DINERO_VENDEDOR_HTML(id) : CIFRAS_HTML}
                <div class="rf-buyer__actions">
                    <button type="button" class="rifa-btn rifa-btn--sm rifa-btn--primary" data-vend-wa="${id}">${icono("compartir")}Enviar enlace por WhatsApp</button>
                    ${verVentas}
                </div>
                <details>
                    <summary class="rf-linkbtn">Más opciones</summary>
                    <div class="rf-buyer__actions">
                        <button type="button" class="rifa-btn rifa-btn--sm" data-vend-copiar="${id}">Copiar enlace</button>
                        <button type="button" class="rifa-btn rifa-btn--sm" data-vend-editar="${id}">Cambiar datos</button>
                        <button type="button" class="rifa-btn rifa-btn--sm" data-vend-enlace="${id}">Enlace nuevo</button>
                        <button type="button" class="rifa-btn rifa-btn--sm" data-vend-activo="${id}"></button>
                    </div>
                    <form class="rf-form rf-vend-editar" data-vend-form="${id}" novalidate hidden>
                        <label class="rifa-field"><span class="rifa-field__label">Nombre</span><input type="text" class="rifa-input" data-vend-campo="nombre" maxlength="60" autocomplete="off" /></label>
                        <label class="rifa-field"><span class="rifa-field__label">WhatsApp</span><input type="tel" class="rifa-input" data-vend-campo="whatsapp" inputmode="tel" maxlength="20" autocomplete="off" /></label>
                        <label class="rifa-field" data-vend-sinpe hidden><span class="rifa-field__label">SINPE Móvil</span><input type="tel" class="rifa-input" data-vend-campo="sinpe" inputmode="tel" maxlength="20" autocomplete="off" placeholder="El mismo del WhatsApp" /></label>
                        <p class="rf-vend-error" role="alert"></p>
                        <div class="rf-buyer__actions">
                            <button type="submit" class="rifa-btn rifa-btn--sm rifa-btn--primary">Guardar datos</button>
                            <button type="button" class="rifa-btn rifa-btn--sm" data-vend-cancelar="${id}">Cancelar</button>
                        </div>
                    </form>
                </details>`
            : `<h3><span data-vend-nombre></span></h3>${CIFRAS_HTML}<div class="rf-buyer__actions">${verVentas}</div>`;
        return el;
    }

    /** Actualiza las tarjetas sin rehacerlas: no se pierde «Más opciones» ni lo que se está escribiendo. */
    function renderEquipo() {
        const lista = $("rf-vend-lista");
        if (!lista || !esGrupal()) return;
        const cifras = cifrasVendedores();
        const conDinero = dineroActivo();
        const modo = conDinero ? "dinero" : "";
        renderPorConfirmar();

        const resumen = $("rf-vend-resumen");
        if (!resumen.firstChild || resumen.dataset.modo !== modo) {
            resumen.dataset.modo = modo;
            resumen.innerHTML = `<section class="rf-card" aria-label="Total de la rifa"><h3>Total</h3>${conDinero ? CIFRAS_TOTAL_HTML : CIFRAS_HTML}</section>`;
        }
        const total = Object.assign({}, cifras.total, { fuera: 0 });
        if (conDinero) {
            vendedores.forEach((v) => {
                total.tengo += v.cuenta?.entregado || 0;
                total.fuera += Math.max(0, v.cuenta?.por_entregar || 0);
            });
        }
        pintarCifras(resumen, total);

        const claves = vendedores.map((v) => v.id);
        ["organizador", "anteriores", "eliminado"].forEach((k) => cifras.por.has(k) && claves.push(k));
        const previas = new Map(Array.from(lista.children, (el) => [el.dataset.vendId, el]));
        previas.forEach((el, k) => !claves.includes(k) && el.remove());
        claves.forEach((clave, i) => {
            const v = vendedorPorId(clave);
            let el = previas.get(clave);
            if (el && el.dataset.modo !== modo) {
                el.remove();
                el = null;
            }
            if (!el) {
                el = crearTarjetaVendedor(clave, !!v, conDinero);
                el.dataset.modo = modo;
            }
            if (lista.children[i] !== el) lista.insertBefore(el, lista.children[i] || null);
            el.querySelector("[data-vend-nombre]").textContent = nombreVendedor(clave);
            pintarCifras(el, cifras.de(clave));
            if (!v) return;
            const activo = v.activo !== false;
            const estado = el.querySelector("[data-vend-estado]");
            estado.textContent = activo ? "Activo" : "Desactivado";
            estado.className = activo ? "rf-buyer__ok" : "rf-buyer__due";
            el.querySelector("[data-vend-tel]").textContent = v.whatsapp;
            el.querySelector("[data-vend-wa]").hidden = !activo;
            el.querySelector("[data-vend-activo]").textContent = activo ? "Desactivar" : "Reactivar";
            el.querySelector("[data-vend-sinpe]").hidden = !(conDinero && project.cobro === "vendedor");
            if (conDinero) pintarDineroVendedor(el, v);
        });
        $("rf-vend-vacio").hidden = vendedores.length > 0;
        // Abierto mientras se arma el equipo; con 3 o más activos se pliega. No se mueve si están escribiendo
        const nuevoBox = $("rf-vend-nuevo");
        const hay = String(vendedores.filter((v) => v.activo !== false).length >= 3);
        if (nuevoBox.dataset.hay !== hay) {
            const escribiendo = Array.from($("rf-vend-form").querySelectorAll("input")).some((i) => i.value || i === document.activeElement);
            if (!escribiendo) nuevoBox.open = hay === "false";
            nuevoBox.dataset.hay = hay;
        }

        const aviso = $("rf-vend-aviso");
        const nuevo = vendedorPorId(aviso.dataset.vendId);
        if (!nuevo || nuevo.activo === false) aviso.hidden = true;
    }

    function enviarEnlaceVendedor(id) {
        const v = vendedorPorId(id);
        if (!v) return;
        const texto = `¡Hola ${String(v.nombre).trim().split(/\s+/)[0]}! Gracias por apoyar con la rifa «${tituloRifa()}». Este es su enlace para vender:\n${adminLink(v.hash)}\n\nToque los números que vendió, luego «Seguir», y escriba el nombre de quien compra. El enlace es solo suyo: no lo comparta con los compradores.`;
        const pago = !dineroActivo()
            ? ""
            : project.cobro === "vendedor"
              ? "\n\nUsted cobra con su SINPE y después me entrega el dinero."
              : "\n\nEl dinero llega a mi SINPE: cuando le paguen, márquelo y yo lo confirmo.";
        window.open(waUrl(telefonoWa(v.whatsapp), texto + pago), "_blank", "noopener");
    }

    function errorDatosVendedor(nombre, whatsapp, sinpe) {
        if (nombre.length < 2) return "Escriba el nombre de la persona.";
        if (whatsapp.replace(/\D/g, "").length < 8) return "Escriba el WhatsApp (mínimo 8 dígitos).";
        const d = String(sinpe || "").replace(/\D/g, "");
        if (sinpe && (d.length < 8 || d.length > 15)) return "El SINPE debe tener entre 8 y 15 dígitos.";
        return "";
    }

    /** Una acción de vendedores a la vez; devuelve null si no se envió o si ya se salió de la rifa. */
    async function enviarVendedor(cuerpo, btn) {
        if (vendOcupado) {
            showMessage("Espere un momento, estamos guardando.", "info");
            return null;
        }
        vendOcupado = true;
        const gen = generacion;
        if (btn) btn.disabled = true;
        try {
            epoca++;
            const res = await api.post(Object.assign({ hash: adminHash }, cuerpo), { timeoutMs: 45000 });
            if (gen !== generacion) return null;
            epoca++;
            const d = res.data || res;
            if (d.numeros && !guardando) {
                aplicarNovedades(d);
                version = d.version || version;
                marcarAlDia();
            } else {
                tomarVendedores(d);
                refrescarVistas();
            }
            return d;
        } catch (e) {
            if (gen !== generacion) return null;
            throw e;
        } finally {
            if (btn) btn.disabled = false;
            if (gen === generacion) vendOcupado = false;
        }
    }

    async function agregarVendedor() {
        if (vendOcupado) return;
        const inNombre = $("rf-vend-nombre");
        const inWa = $("rf-vend-whatsapp");
        const nombre = inNombre.value.trim();
        const whatsapp = inWa.value.trim();
        const error = $("rf-vend-error");
        const inSinpe = $("rf-vend-sinpe");
        const extra = dineroActivo() && project.cobro === "vendedor" ? { sinpe: inSinpe.value.trim() } : {};
        error.textContent = errorDatosVendedor(nombre, whatsapp, extra.sinpe);
        if (error.textContent) return;
        const firma = JSON.stringify([adminHash, nombre, whatsapp, extra.sinpe || ""]);
        if (vendOp?.firma !== firma) vendOp = { firma, op: nuevoOp() };
        const aviso = $("rf-vend-aviso");
        aviso.hidden = true;
        const btn = $("rf-vend-agregar");
        btn.textContent = "Agregando…";
        inNombre.readOnly = inWa.readOnly = inSinpe.readOnly = true;
        const gen = generacion;
        try {
            const d = await enviarVendedor(Object.assign({ action: "vendedor_agregar", nombre, whatsapp, op: vendOp.op }, extra), btn);
            if (!d) return;
            vendOp = null;
            $("rf-vend-form").reset();
            aviso.dataset.vendId = d.vendedor_id || "";
            $("rf-vend-aviso-txt").textContent = `${nombre.split(/\s+/)[0]} ya puede vender.`;
            aviso.hidden = !vendedorPorId(d.vendedor_id);
            if (!aviso.hidden) {
                aviso.scrollIntoView({ block: "center" });
            }
        } catch (e) {
            error.textContent = mensajeError(e);
        } finally {
            if (gen === generacion) {
                btn.textContent = "Agregar vendedor";
                inNombre.readOnly = inWa.readOnly = inSinpe.readOnly = false;
            }
        }
    }

    async function cambiarVendedor(cambios, btn, okMsg) {
        try {
            const d = await enviarVendedor(Object.assign({ action: "vendedor_cambiar" }, cambios), btn);
            if (d) showMessage(okMsg, "success");
            return !!d;
        } catch (e) {
            showMessage(mensajeError(e), "error");
            return false;
        }
    }

    async function onVendedorClick(ev) {
        const btn = ev.target.closest("button");
        if (!btn) return;
        const d = btn.dataset;
        const tarjeta = btn.closest(".rf-vend");
        if (d.vendTodo || d.vendParte || d.vendParteCancelar || d.vendAnular) {
            const vend = vendedorPorId(tarjeta.dataset.vendId);
            if (!vend) return;
            const parte = tarjeta.querySelector("[data-vend-parte-form]");
            if (d.vendTodo) {
                await entregarTodo(vend, btn);
            } else if (d.vendAnular) {
                await anularEntrega(vend, d.vendAnular, btn);
            } else {
                parte.hidden = !d.vendParte;
                parte.querySelector(".rf-vend-error").textContent = "";
                if (d.vendParte) parte.querySelector("input").focus();
                else parte.reset();
            }
            return;
        }
        const id = d.vendWa || d.vendVer || d.vendCopiar || d.vendEditar || d.vendCancelar || d.vendEnlace || d.vendActivo;
        if (!id) return;
        const v = vendedorPorId(id);
        const form = btn.closest(".rf-vend")?.querySelector("[data-vend-form]");
        if (d.vendVer) {
            verVentas(id);
        } else if (!v) {
            return;
        } else if (d.vendWa) {
            enviarEnlaceVendedor(id);
        } else if (d.vendCopiar) {
            await copiarTexto(adminLink(v.hash), "Enlace copiado.");
        } else if (d.vendEditar) {
            form.querySelector('[data-vend-campo="nombre"]').value = v.nombre;
            form.querySelector('[data-vend-campo="whatsapp"]').value = v.whatsapp;
            form.querySelector('[data-vend-campo="sinpe"]').value = v.sinpe || "";
            form.querySelector(".rf-vend-error").textContent = "";
            form.hidden = false;
            form.querySelector("input").focus();
        } else if (d.vendCancelar) {
            form.hidden = true;
        } else if (d.vendEnlace) {
            if (!confirm(`¿Crear un enlace nuevo para ${v.nombre}?\nEl enlace anterior deja de funcionar. Sus ventas se conservan.`)) return;
            await cambiarVendedor({ id, enlace_nuevo: true }, btn, "Enlace nuevo listo. Envíeselo por WhatsApp.");
        } else {
            const activar = v.activo === false;
            if (!activar && !confirm(`¿Desactivar a ${v.nombre}?\nYa no podrá vender. Sus ventas se conservan.`)) return;
            await cambiarVendedor({ id, activo: activar }, btn, activar ? `${v.nombre} ya puede vender.` : `${v.nombre} quedó sin poder vender.`);
        }
    }

    async function onVendedorGuardar(ev) {
        ev.preventDefault();
        const parte = ev.target.closest("[data-vend-parte-form]");
        if (parte && !vendOcupado) {
            await guardarEntregaParte(parte);
            return;
        }
        const form = ev.target.closest("[data-vend-form]");
        if (!form || vendOcupado) return;
        const nombre = form.querySelector('[data-vend-campo="nombre"]').value.trim();
        const whatsapp = form.querySelector('[data-vend-campo="whatsapp"]').value.trim();
        const error = form.querySelector(".rf-vend-error");
        const extra =
            dineroActivo() && project.cobro === "vendedor"
                ? { sinpe: form.querySelector('[data-vend-campo="sinpe"]').value.trim() }
                : {};
        error.textContent = errorDatosVendedor(nombre, whatsapp, extra.sinpe);
        if (error.textContent) return;
        const id = form.getAttribute("data-vend-form");
        if (await cambiarVendedor(Object.assign({ id, nombre, whatsapp }, extra), form.querySelector('[type="submit"]'), "Datos guardados.")) form.hidden = true;
    }

    function setFiltroCompradores(filtro) {
        filtroCompradores = filtro;
        cobrados.clear();
        document.querySelectorAll("[data-bfilter]").forEach((c) => {
            c.classList.toggle("is-active", c.getAttribute("data-bfilter") === filtro);
            c.setAttribute("aria-pressed", String(c.getAttribute("data-bfilter") === filtro));
        });
    }

    function verVentas(clave) {
        filtroVendio = clave;
        setFiltroCompradores("todos");
        $("rf-buyer-search").value = "";
        showAdTab("compradores");
    }

    /* ---------- Compradores ---------- */
    function renderCompradores() {
        const box = $("rf-buyers-list");
        if (!box) return;
        renderMiDinero();
        const activo = box.contains(document.activeElement) ? document.activeElement : null;
        const atributo = activo && ACCIONES_COMPRADOR.map((a) => "data-buyer-" + a).find((a) => activo.hasAttribute(a));
        const claveFoco = atributo ? activo.getAttribute(atributo) : "";
        const q = claveNombre($("rf-buyer-search")?.value);
        syncSelectorVendio();
        const grupal = esGrupal();
        const todos = compradores(filtroVendio);
        let lista = todos;
        if (filtroCompradores === "deben") lista = lista.filter((g) => g.apartados.length || cobrados.has(g.clave));
        if (filtroCompradores === "pagaron") lista = lista.filter((g) => !g.apartados.length);
        if (q) lista = lista.filter((g) => claveNombre(g.nombre).includes(q) || g.nums.some((x) => x.n.includes(q)));
        const peso = (g) => cobrados.get(g.clave) ?? g.apartados.length;
        lista.sort((a, b) => peso(b) - peso(a) || a.nombre.localeCompare(b.nombre, "es"));

        if (!lista.length) {
            const vacio = todos.length
                ? "Nadie coincide con ese filtro."
                : filtroVendio !== "todos"
                  ? "Todavía no hay compradores anotados por esta persona. Toque «Todos» en «Vendió» para ver los demás."
                  : "Todavía no hay compradores. Vaya a «Números», toque un número y anote a quien lo compra.";
            box.innerHTML = `<p class="rf-empty">${vacio}</p>`;
            return;
        }
        box.innerHTML = lista
            .map((g) => {
                const chips = g.nums
                    .map(
                        (x) =>
                            `<span class="rf-chipnum estado-${x.estado.toLowerCase()}">${icono(g.avisados.includes(x.n) ? "confirmar" : x.estado === "Pagado" ? "pagado" : "apartado")}${x.n}</span>`
                    )
                    .join("");
                const debe = g.apartados.length;
                const faltan = g.pend.length;
                const monto = sumaPrecios(g.pend);
                const montoConf = sumaPrecios(g.avisados);
                const estadoTxt = faltan
                    ? `<span class="rf-buyer__due">${icono("apartado")} Debe ${monto ? colones(monto) + " · " : ""}${faltan} ${faltan === 1 ? "número" : "números"}</span>`
                    : debe
                      ? `<span class="rf-buyer__due">${icono("confirmar")} Por confirmar${montoConf ? " · " + colones(montoConf) : ""}</span>`
                      : `<span class="rf-buyer__ok">${icono("pagado")} Pagó todo</span>`;
                const soloConf = debe > 0 && !faltan;
                const notaConf = [
                    g.avisados.length && faltan ? `Por confirmar: ${g.avisados.join(", ")} · ${colones(montoConf)}` : "",
                    soloConf && esVendedor() ? "Quien organiza debe confirmar que llegó." : ""
                ].join("");
                const key = escapeAttr(g.clave);
                return `<article class="rf-buyer${debe ? " is-due" : ""}">
                    <div class="rf-buyer__head">
                        <div>
                            <h3>${escapeHtml(g.nombre)}</h3>
                            <p>${g.telefono ? escapeHtml(g.telefono) : "Sin teléfono"}${g.contacto ? " · " + escapeHtml(g.contacto) : ""}</p>
                        </div>
                        ${estadoTxt}
                    </div>
                    <div class="rf-buyer__nums">${chips}</div>
                    ${grupal ? `<p class="rf-buyer__vendio">Vendió: ${escapeHtml(vendieron(g))}</p>` : ""}
                    ${notaConf ? `<p class="rf-buyer__vendio">${notaConf}</p>` : ""}
                    <div class="rf-buyer__actions">
                        ${botonesCobro(g, key)}
                        ${botonComprobante(g, key)}
                        <button type="button" class="rifa-btn rifa-btn--sm" data-buyer-edit="${key}">Cambiar datos</button>
                    </div>
                </article>`;
            })
            .join("");
        if (atributo) {
            Array.from(box.querySelectorAll(`[${atributo}]`))
                .find((b) => b.getAttribute(atributo) === claveFoco)
                ?.focus({ preventScroll: true });
        }
    }

    function compradorPorClave(clave) {
        return compradores(filtroVendio).find((g) => g.clave === clave);
    }

    const ACCIONES_COMPRADOR = ["pay", "llego", "nollego", "tiene", "aviso", "mio", "wa", "copiar", "edit"];
    const LLEGO = { cambio: { estado: "Pagado", dinero: "organizador" }, hecho: ["quedó pagado", "quedaron pagados"] };
    const NO_LLEGO = { cambio: { estado: "Reservado", dinero: "" }, hecho: ["volvió a apartado", "volvieron a apartado"] };
    const AVISO = { cambio: { estado: "Reservado", dinero: "avisado" }, hecho: ["quedó por confirmar", "quedaron por confirmar"] };
    const COBRADO = { cambio: { estado: "Pagado", dinero: "vendedor" }, hecho: LLEGO.hecho };

    /** Botones de cobro del comprador; fuera de las grupales, solo «Marcar pagado». */
    function botonesCobro(g, key) {
        if (!g.apartados.length) return "";
        const iconos = { pay: "cobrar", llego: "pagado", nollego: "apartado", tiene: "cobrar", aviso: "confirmar", mio: "cobrar" };
        const b = (accion, texto, primario) =>
            `<button type="button" class="rifa-btn rifa-btn--sm${primario ? " rifa-btn--primary" : ""}" data-buyer-${accion}="${key}">${icono(iconos[accion])}${texto}</button>`;
        const cuantos = (nums) => (nums.length > 1 ? ` (${nums.length})` : "");
        const marcar = b("pay", "Marcar pagado" + cuantos(g.apartados), true);
        if (!dineroActivo()) return marcar;
        if (esVendedor()) {
            if (!g.pend.length) return "";
            if (project.cobro !== "vendedor") return b("aviso", "Ya hizo el SINPE", true) + b("mio", "Me pagó en efectivo");
            const antes = g.pend.some((n) => anteriorAlCambio(datos[n]));
            return b("mio", "Marcar pagado" + cuantos(g.pend), true) + (antes ? b("aviso", "Le pagó a quien organiza") : "");
        }
        if (!g.pend.length) return b("llego", "Sí, me llegó", true) + b("nollego", "No me llegó");
        const deVendedor = g.pend.some((n) => ventaDeVendedor(datos[n]));
        if (!deVendedor && !g.avisados.length) return marcar;
        const primero = deVendedor && project.cobro === "vendedor";
        const llego = b("llego", "Ya me llegó", !primero);
        const tiene = deVendedor ? b("tiene", "Lo tiene el vendedor", primero) : "";
        return (primero ? tiene + llego : llego + tiene) + (g.avisados.length ? b("nollego", "No me llegó") : "");
    }

    /** Recordatorio de lo que falta pagar o comprobante; sin teléfono se copia. */
    function botonComprobante(g, key) {
        const falta = g.pend.length > 0;
        const b = (accion, icon, texto) =>
            `<button type="button" class="rifa-btn rifa-btn--sm" data-buyer-${accion}="${key}">${icono(icon)}${texto}</button>`;
        if (telefonoWa(g.telefono)) {
            return falta ? b("wa", "compartir", "Recordar pago por WhatsApp") : b("wa", "comprobante", "Enviar comprobante por WhatsApp");
        }
        return falta ? b("copiar", "compartir", "Copiar recordatorio") : b("copiar", "comprobante", "Copiar comprobante");
    }

    function enviarComprobante(g, accion) {
        const que = !g.pend.length ? "Comprobante" : hoja?.modo === "listo" ? "Detalle" : "Recordatorio";
        if (accion === "copiar") void copiarTexto(mensajeComprador(g), `${que} copiado. Péguelo en el chat.`);
        else window.open(waUrl(telefonoWa(g.telefono), mensajeComprador(g)), "_blank", "noopener");
    }

    /** Guarda el mismo cambio en varios números de un comprador; `alGuardar` reemplaza el aviso. */
    async function cobrar(nombre, nums, { cambio, hecho }, btn, alGuardar) {
        const cambios = nums.map((n) =>
            Object.assign(
                { num: n },
                cambio,
                { nombre: datos[n].nombre, telefono: datos[n].telefono, contacto: datos[n].contacto, rev: datos[n].rev }
            )
        );
        try {
            if (!(await enviarCambios(cambios, { boton: btn, etiqueta: btn.innerHTML }))) return;
            if (alGuardar) {
                alGuardar();
                return;
            }
            refrescarVistas();
            const texto = `${nombre}: ${listaNumerosTexto(nums)} ${hecho[nums.length > 1 ? 1 : 0]}.`;
            if (sePuedeDeshacer()) avisoConDeshacer(texto, () => void deshacerCambio());
            else showMessage(texto, "success");
        } catch (e) {
            if (e.code === "CONFLICTO") {
                refrescarVistas();
                const ajenos = (e.data?.conflictos || []).map(numTxt).filter((n) => datos[n]?.estado === "Vendido");
                showMessage(
                    ajenos.length
                        ? `${elNumeros(ajenos)} ${ajenos.length > 1 ? "los" : "lo"} vendió otra persona. Ya ve cómo están ahora.`
                        : `Los números de ${nombre} cambiaron desde otro teléfono. Ya ve cómo están ahora.`,
                    "error"
                );
            } else {
                showMessage(mensajeError(e), "error");
            }
        }
    }

    async function onCompradorCobro(g, accion, btn, alGuardar) {
        const cobro = (nums, como) => cobrar(g.nombre, nums, como, btn, alGuardar);
        if (accion === "pay") await cobro(g.apartados, { cambio: { estado: "Pagado" }, hecho: LLEGO.hecho });
        else if (accion === "llego") await cobro(g.apartados, LLEGO);
        else if (accion === "nollego") await cobro(g.avisados, NO_LLEGO);
        else if (accion === "tiene") await cobro(g.pend.filter((n) => ventaDeVendedor(datos[n])), COBRADO);
        else if (accion === "aviso") await cobro(g.pend, AVISO);
        else if (accion === "mio") await cobro(g.pend, COBRADO);
    }

    /** Con «cada vendedor cobra», el dinero va al SINPE de quien vendió, también si escribe quien organiza. */
    function textoSinpe(nums) {
        const porSinpe = new Map();
        nums.forEach((n) => {
            const v = !esVendedor() && project?.cobro === "vendedor" && vendedores.find((x) => x.id === datos[n].vendedor);
            const sinpe = (v ? v.sinpe || v.whatsapp : project?.sinpe) || "";
            if (sinpe) porSinpe.set(sinpe, [...(porSinpe.get(sinpe) || []), n]);
        });
        if (!porSinpe.size) return "";
        if (porSinpe.size === 1) return ` Puede pagar por SINPE Móvil al ${[...porSinpe.keys()][0]}.`;
        return ` Puede pagar por SINPE Móvil: ${[...porSinpe].map(([sinpe, ns]) => `${listaNumerosTexto(ns)} al ${sinpe}`).join("; ")}.`;
    }

    /** Recordatorio o comprobante, según lo que falte; lo por confirmar no se da por recibido. */
    function mensajeComprador(g) {
        const nombre = g.nombre.split(/\s+/)[0];
        const cuales = (nums) => `${nums.length > 1 ? "los números" : "el número"} ${listaNumerosTexto(nums)}`;
        const monto = (nums) => (sumaPrecios(nums) ? colones(sumaPrecios(nums)) : "");
        const rifa = `de la rifa «${tituloRifa()}»`;
        const sorteo = textoSorteo() ? ` ${textoSorteo()}.` : "";
        const porConf = g.avisados.length ? ` Por confirmar: ${listaNumerosTexto(g.avisados)}.` : "";
        if (g.pend.length) {
            const total = monto(g.pend) ? ` Por pagar: ${monto(g.pend)}.` : "";
            const sinpe = textoSinpe(g.pend);
            return `¡Hola ${nombre}! Tiene ${g.pend.length > 1 ? "apartados" : "apartado"} ${cuales(g.pend)} ${rifa}.${total}${porConf}${sinpe}${sorteo} ¡Muchas gracias!`;
        }
        if (g.pagados.length) {
            const total = monto(g.pagados) ? ` (${monto(g.pagados)})` : "";
            return `¡Hola ${nombre}! Comprobante: ${cuales(g.pagados)} ${rifa}, ${g.pagados.length > 1 ? "pagados" : "pagado"}${total}.${porConf}${sorteo} ¡Mucha suerte! 🍀`;
        }
        const total = monto(g.avisados) ? `: ${monto(g.avisados)}` : "";
        return `¡Hola ${nombre}! Anoté su aviso de pago por ${cuales(g.avisados)} ${rifa}${total}, por confirmar.${sorteo} ¡Muchas gracias!`;
    }

    /* ---------- Compartir: mensaje ---------- */
    function opcionesMensaje() {
        const incluir = {};
        document.querySelectorAll("[data-msg]").forEach((c) => {
            incluir[c.getAttribute("data-msg")] = c.checked;
        });
        return {
            saludo: $("rf-msg-saludo")?.value.trim() || "",
            despedida: $("rf-msg-despedida")?.value.trim() || "",
            incluir
        };
    }

    function construirMensaje(o) {
        const L = [];
        const inc = o.incluir;
        if (o.saludo) L.push(o.saludo, "");
        L.push(`🎟️ *${tituloRifa()}*`);
        if (inc.premios) {
            const premios = [project?.premio_1, project?.premio_2, project?.premio_3].slice(0, project?.cantidad_premios || 1);
            const medallas = ["🥇", "🥈", "🥉"];
            premios.forEach((p, i) => {
                if (p) L.push(`${medallas[i]} ${premios.length > 1 ? premioLabel(i + 1) + ": " : "Premio: "}${p}`);
            });
        }
        if (inc.precio && project?.precio) {
            L.push(`💵 Cada número: ${formatColonPrice(project.precio)}`);
            if (textoTabla(project)) L.push(`💵 ${textoTabla(project)}`);
        }
        if (inc.sorteo && textoSorteo()) L.push(`📅 ${textoSorteo()}`);
        if (inc.libres) {
            const libres = numerosLibres();
            L.push("");
            if (libres.length && esMil()) {
                const uno = libres.length === 1;
                L.push(`✅ ${uno ? "Queda 1 número disponible" : `Quedan ${miles(libres.length)} números disponibles`}, del 000 al 999`);
            } else if (libres.length) {
                L.push(`✅ *Números disponibles (${libres.length}):*`);
                L.push(numerosEnFilas(libres));
            } else {
                L.push("🎉 *¡Todos los números están vendidos!*");
            }
        }
        if (inc.vendidos) {
            const v = numerosVendidos();
            if (v.length && esMil()) {
                L.push("");
                L.push(`❌ Ya vendidos: ${miles(v.length)}`);
            } else if (v.length) {
                L.push("");
                L.push(`❌ *Ya vendidos (${v.length}):*`);
                L.push(numerosEnFilas(v));
            }
        }
        const pie = [];
        if (inc.pago && project?.sinpe) pie.push(`📲 Pago por SINPE Móvil: ${project.sinpe}`);
        if (inc.contacto && project?.whatsapp) pie.push(`💬 Aparte su número por WhatsApp: ${project.whatsapp}`);
        if (pie.length) L.push("", ...pie);
        if (o.despedida) L.push("", o.despedida);
        return L.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    }

    function renderMensaje(forzar) {
        const ta = $("rf-msg-text");
        if (!ta) return;
        if (msgTocado && !forzar) return;
        ta.value = construirMensaje(opcionesMensaje());
        msgTocado = false;
    }

    function cargarOpcionesMensaje() {
        const m = Object.assign({}, MSG_DEFAULTS, bannerExtras.mensaje || {});
        const incluir = Object.assign({}, MSG_DEFAULTS.incluir, m.incluir || {});
        $("rf-msg-saludo").value = m.saludo != null ? m.saludo : MSG_DEFAULTS.saludo;
        $("rf-msg-despedida").value = m.despedida != null ? m.despedida : MSG_DEFAULTS.despedida;
        document.querySelectorAll("[data-msg]").forEach((c) => {
            c.checked = !!incluir[c.getAttribute("data-msg")];
        });
    }

    async function copiarTexto(text, okMsg) {
        try {
            await navigator.clipboard.writeText(text);
            if (okMsg) showMessage(okMsg, "success");
            return true;
        } catch (e) {
            window.prompt("Copie el mensaje:", text);
            return false;
        }
    }

    async function compartirImagenYMensaje() {
        if (bannerBusy) return;
        const text = $("rf-msg-text")?.value || "";
        const abridor = document.activeElement; // el botón se deshabilita y pierde el foco
        try {
            // Crear la imagen toma unos segundos y el iPhone ya no deja compartir al terminar:
            // se muestra lista y el siguiente toque es el que comparte.
            const blob = await generarBannerBlob();
            openBannerResult(blob, nombreArchivoImagen(), text, abridor);
        } catch (e) {
            showMessage(mensajeError(e), "error");
        }
    }

    /* ---------- Acceso directo (iPhone / Android) ---------- */
    function plataforma() {
        const ua = navigator.userAgent || "";
        const iOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
        const android = /Android/i.test(ua);
        const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(ua);
        const safari = iOS && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(ua) && !inApp;
        const standalone =
            (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
        return { iOS, android, inApp, safari, standalone };
    }

    const ICO_SHARE_IOS =
        '<svg class="rf-ico-inline" viewBox="0 0 24 24" aria-label="Compartir"><path d="M12 3v12M8 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 11H5v9h14v-9h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    const ICO_MENU_ANDROID =
        '<svg class="rf-ico-inline" viewBox="0 0 24 24" aria-label="Menú"><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/></svg>';

    function instruccionesInstalar() {
        const p = plataforma();
        const nombre = escapeHtml(tituloRifa());
        if (p.standalone) {
            return `<p class="rf-install-ok">${icono("pagado")} Ya está usando el acceso directo de «${nombre}». Ábralo desde su pantalla de inicio cada vez que lo requiera.</p>`;
        }
        const prompt = window.__cpmInstallPrompt;
        if (prompt && !p.iOS) {
            return `<p>Su teléfono permite instalarla con un toque:</p>
                <button type="button" class="rifa-btn rifa-btn--primary rf-install-native" data-install-native>Agregar «${nombre}» a mi pantalla de inicio</button>`;
        }
        if (p.iOS) {
            const aviso = !p.safari
                ? `<p class="rf-install-warn">Primero abra este enlace en <strong>Safari</strong>: en el iPhone solo Safari puede crear el acceso directo. Si lo abrió desde WhatsApp, toque el enlace, elija «Abrir en Safari», o copie el enlace y péguelo en Safari.</p>
                   <button type="button" class="rifa-btn" data-install-copy>Copiar el enlace</button>`
                : "";
            return `${aviso}<ol class="rf-install-list">
                    <li>En Safari, toque el botón <strong>Compartir</strong> ${ICO_SHARE_IOS} (el cuadro con una flecha hacia arriba). Si no lo ve, toque primero el menú <strong>«⋯»</strong> de la barra de abajo.</li>
                    <li>Deslice hacia abajo y toque <strong>«Agregar a inicio»</strong>.</li>
                    <li>Toque <strong>«Agregar»</strong>. Aparecerá el ícono «${nombre}» en su pantalla.</li>
                </ol>`;
        }
        if (p.android) {
            const aviso = p.inApp
                ? `<p class="rf-install-warn">Si abrió el enlace desde WhatsApp, Facebook o Instagram, toque ${ICO_MENU_ANDROID} y elija <strong>«Abrir en Chrome»</strong> antes de seguir.</p>`
                : "";
            return `${aviso}<ol class="rf-install-list">
                    <li>En Chrome, toque el menú ${ICO_MENU_ANDROID} (arriba a la derecha).</li>
                    <li>Toque <strong>«Agregar a la pantalla principal»</strong> o <strong>«Instalar app»</strong>.</li>
                    <li>Confirme con <strong>«Agregar»</strong>. Aparecerá el ícono «${nombre}» en su pantalla.</li>
                </ol>`;
        }
        return `<p>En la computadora, guarde esta página en <strong>favoritos</strong> (Ctrl + D, o ⌘ + D en Mac) para volver rápido.</p>
            <p>Para el teléfono, envíese el enlace a usted mismo, ábralo allí y siga este mismo botón.</p>
            <button type="button" class="rifa-btn" data-install-copy>Copiar el enlace</button>`;
    }

    function pintarInstalar(boxId) {
        const box = $(boxId);
        if (box) box.innerHTML = instruccionesInstalar();
    }

    async function onInstalarClick(ev) {
        if (ev.target.closest("[data-install-copy]")) {
            await copiarTexto(window.location.href, "Enlace copiado.");
            return;
        }
        if (ev.target.closest("[data-install-native]")) {
            const prompt = window.__cpmInstallPrompt;
            if (!prompt) return;
            prompt.prompt();
            try {
                const r = await prompt.userChoice;
                if (r?.outcome === "accepted") showMessage("¡Listo! Ya tiene la rifa en su pantalla de inicio.", "success");
            } catch (e) {
                /* ignore */
            }
            window.__cpmInstallPrompt = null;
        }
    }

    /**
     * El acceso directo debe abrir ESTA rifa, no la portada del sitio:
     * manifest propio con start_url = enlace de la rifa y nombre de la rifa.
     */
    function prepararAccesoDirecto() {
        const nombre = tituloRifa();
        const base = new URL("./", window.location.href).href;
        const manifest = {
            name: `Rifa · ${nombre}`,
            short_name: nombre.length > 14 ? nombre.slice(0, 14).trim() : nombre,
            description: "Administración de la rifa: números, compradores y compartir.",
            lang: "es",
            start_url: window.location.href,
            scope: base,
            display: "standalone",
            background_color: "#212121",
            theme_color: "#212121",
            icons: [
                { src: base + "imagenes/branding/icon-192.png", sizes: "192x192", type: "image/png" },
                { src: base + "imagenes/branding/icon-512.png", sizes: "512x512", type: "image/png" },
                { src: base + "imagenes/branding/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
            ]
        };
        let link = document.querySelector('link[rel="manifest"]');
        if (!link) {
            link = document.createElement("link");
            link.rel = "manifest";
            document.head.appendChild(link);
        }
        link.href = "data:application/manifest+json;charset=utf-8," + encodeURIComponent(JSON.stringify(manifest));
        const meta = (name, content) => {
            let m = document.querySelector(`meta[name="${name}"]`);
            if (!m) {
                m = document.createElement("meta");
                m.name = name;
                document.head.appendChild(m);
            }
            m.content = content;
        };
        meta("apple-mobile-web-app-capable", "yes");
        meta("mobile-web-app-capable", "yes");
        meta("apple-mobile-web-app-title", nombre.slice(0, 20));
        meta("apple-mobile-web-app-status-bar-style", "black-translucent");
        document.title = `Rifa · ${nombre}`;
    }

    /* ---------- Ajustes ---------- */
    /** Textos de la rifa que no son campos editables. */
    function pintarDatosRifa() {
        // El sorteo solo se elige en el asistente de primer uso; aquí se muestra sin poder cambiarlo.
        const sorteo = $("cfg-sorteo-txt");
        if (sorteo) sorteo.textContent = configIncompleta(project) ? "Se elige al configurar la rifa." : textoSorteo() || "—";
        const regla = $("cfg-regla-txt");
        if (regla) {
            regla.hidden = configIncompleta(project) || !conLoteria();
            regla.textContent = regla.hidden ? "" : textoSinPagar();
        }
        const rngTab = $("rifa-tab-rng");
        // El vendedor la ve solo si ya hay resultado
        if (rngTab) rngTab.hidden = (project.modalidad !== "RNG" && !conLoteria()) || (esVendedor() && !sorteosRifa().length);
        const note = $("rf-archive-note");
        if (note) {
            note.hidden = !project.fecha_archivo;
            if (archivoPendiente(project)) {
                note.textContent = "Este enlace funciona hasta una semana después del sorteo. Después la rifa se archiva.";
            } else if (project.fecha_archivo) {
                note.textContent = `Este enlace funciona hasta el ${formatFechaLargaEs(project.fecha_archivo).toLowerCase()}. Después la rifa se archiva.`;
            }
        }
        const title = $("rifa-admin-title");
        if (title) title.textContent = tituloRifa();
        pintarSorteo();
    }

    function fillConfigForm() {
        if (!project) return;
        $("cfg-nombre").value = tituloRifa();
        $("cfg-premios-n").value = String(project.cantidad_premios || 1);
        $("cfg-premio1").value = project.premio_1 || "";
        $("cfg-premio2").value = project.premio_2 || "";
        $("cfg-premio3").value = project.premio_3 || "";
        $("cfg-whatsapp").value = project.whatsapp || "";
        $("cfg-sinpe").value = project.sinpe || "";
        $("cfg-precio").value = formatColonPrice(project.precio || "");
        syncPremioFields("cfg-premios-n", "data-cfg-premio");
        wirePrecioInput($("cfg-precio"));
        const tabla = tablaPrecios();
        [1, 2].forEach((i) => {
            const f = tabla[i - 1];
            $(`cfg-tabla-c${i}`).value = f ? String(f.cantidad) : String(i + 1);
            $(`cfg-tabla-t${i}`).value = f ? formatColonPrice(f.total) : "";
            wirePrecioInput($(`cfg-tabla-t${i}`));
        });
        pintarNotaTabla();
        pintarDatosRifa();
        huellaCfg = huellaForm("rifa-config-form");
    }

    /** Tabla escrita en Ajustes; `campo` es el que hay que corregir. */
    function leerTabla() {
        const cifras = (id) => $(id).value.replace(/[^\d]/g, "");
        const usadas = [1, 2].filter((i) => cifras(`cfg-tabla-t${i}`));
        if (!usadas.length) return { precios: [], error: "" };
        const r = revisarTabla(
            usadas.map((i) => ({ cantidad: $(`cfg-tabla-c${i}`).value.trim(), total: cifras(`cfg-tabla-t${i}`) })),
            Number(cifras("cfg-precio"))
        );
        return Object.assign(r, { campo: r.parte ? `cfg-tabla-${r.parte}${usadas[r.fila]}` : "cfg-precio" });
    }

    function pintarNotaTabla() {
        const nota = $("cfg-tabla-nota");
        const { precios, error } = leerTabla();
        let texto = error || "Deje el precio en blanco si cobra igual por cada número.";
        if (!error && precios.length) {
            const unitario = Number($("cfg-precio").value.replace(/[^\d]/g, ""));
            const cantidades = [1, ...precios.map((f) => f.cantidad)];
            const ejemplo = cantidades[cantidades.length - 1] + cantidades[cantidades.length - 2];
            const filas = [{ cantidad: 1, total: unitario }, ...precios].map((f) => `${f.cantidad} por ${colones(f.total)}`);
            texto = `La app cobra sola: ${filas.join(" · ")}. Por ejemplo, ${ejemplo} números: ${colones(totalCompra(ejemplo, unitario, precios))}.`;
        }
        // Solo si cambia: así un lector de pantalla no lo repite con cada tecla
        if (nota.textContent !== texto) nota.textContent = texto;
        nota.classList.toggle("is-error", !!error);
    }

    /** Devuelve el aviso de precio conservado, o "" si no aplica. */
    async function guardarConfig(cfg, btn) {
        if (esVendedor()) return "";
        if (btn) btn.disabled = true;
        const precioAntes = precioNumero();
        const tablaAntes = textoTabla(project);
        try {
            epoca++;
            const res = await api.post({ action: "update_config", hash: adminHash, config: cfg });
            epoca++;
            project = Object.assign({}, project, res.data?.project || cfg);
            // El servidor graba el precio anterior en las ventas que no lo tenían; aquí se refleja de una vez
            if (version && precioAntes && precioNumero() !== precioAntes) {
                numerosVendidos().forEach((n) => (datos[n].precio_venta = datos[n].precio_venta || precioAntes));
            }
            fillConfigForm();
            prepararAccesoDirecto();
            refreshBannerPreview();
            renderMensaje(true);
            renderSummary();
            syncCobro();
            renderCompradores();
            renderEquipo();
            if (tablaAntes && !cfg.precios && !tablaPrecios().length) {
                return "Datos guardados. El precio por varios números ya no calza con el precio nuevo: revíselo en Ajustes.";
            }
            if (!precioAntes || (precioNumero() === precioAntes && textoTabla(project) === tablaAntes)) return "";
            const ventas = numerosVendidos().filter((n) => datos[n].precio_venta > 0).length;
            if (!ventas) return "";
            return ventas === 1
                ? "Datos guardados. La venta ya anotada conserva su precio."
                : `Datos guardados. Las ${ventas} ventas ya anotadas conservan su precio.`;
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    /* ---------- Asistente de primera vez ---------- */
    const WZ_LAST = 6;

    function wzSyncPremios() {
        document.querySelectorAll("#wz-premios-n [data-n]").forEach((b) => {
            const on = Number(b.getAttribute("data-n")) === wzPremios;
            b.classList.toggle("is-active", on);
            b.setAttribute("aria-checked", String(on));
        });
        document.querySelectorAll("[data-wz-premio]").forEach((el) => {
            el.hidden = Number(el.getAttribute("data-wz-premio")) > wzPremios;
        });
    }

    function wzSyncMismo() {
        $("wz-whatsapp-wrap").hidden = $("wz-mismo-wa").checked;
    }

    /** «Se sortea el miércoles 20 de enero de 2027, en esta app.»; vacío si falta juego o fecha válida. */
    function wzTextoSorteo() {
        const mod = wzModalidad();
        const f = $("wz-fecha").value;
        if (!mod || !f || wzErrorFecha(f)) return "";
        const con = { Chances: "con Chances", "Loteria Nacional": "con la Lotería Nacional" }[mod] || "en esta app";
        return `Se sortea el ${formatFechaLargaEs(f).toLowerCase()}, ${con}.`;
    }

    function wzModalidad() {
        return document.querySelector('input[name="wz-modalidad"]:checked')?.value || "";
    }

    /** Mismas reglas de fecha que tenía el creador del hub, más la fecha en que se archiva la rifa. */
    function wzErrorFecha(f) {
        const mod = wzModalidad();
        if (!mod) return "Elija con qué juega el sorteo.";
        if (!f) return "Elija la fecha del sorteo.";
        const err = validateFechaModalidad(mod, f);
        if (err) return err;
        if (f < hoyIso()) return "La fecha del sorteo ya pasó. Elija una fecha de hoy en adelante.";
        const archivo = archivoPendiente(project) ? "" : project?.fecha_archivo || "";
        if (archivo && f > archivo) {
            return `La fecha del sorteo debe ser a más tardar el ${formatFechaLargaEs(archivo).toLowerCase()}, porque ese día se archiva la rifa.`;
        }
        return "";
    }

    function wzSyncFecha() {
        const hint = $("wz-fecha-hint");
        if (!hint) return;
        // La regla del número oficial: solo rifas de 1 000 que juegan con la lotería
        $("wz-loteria").hidden = !(wzObligatorio && esMil() && ["Chances", "Loteria Nacional"].includes(wzModalidad()));
        const f = $("wz-fecha").value;
        const err = f && wzModalidad() ? wzErrorFecha(f) : "";
        hint.textContent = err || (wzModalidad() ? fechaHint(wzModalidad()) : "Primero elija con qué juega el sorteo.");
        hint.classList.toggle("is-error", !!err);
        $("wz-sorteo-cuando").textContent = wzTextoSorteo() || "Revise bien el sorteo.";
        const nota = $("wz-archivo-note");
        if (nota) {
            const archivo = project?.fecha_archivo || "";
            nota.hidden = !archivo;
            if (archivoPendiente(project)) {
                nota.innerHTML = `${icono("calendario")} Su enlace funciona hasta una semana después del sorteo. Después la rifa se archiva.`;
            } else if (archivo) {
                nota.innerHTML = `${icono("calendario")} Su rifa está activa hasta el ${escapeHtml(formatFechaLargaEs(archivo).toLowerCase())}. El sorteo debe ser ese día o antes.`;
            }
        }
    }

    /** Lo escrito en el asistente, con la forma que espera update_config. */
    function wzCfg() {
        const cfg = {
            nombre_display: $("wz-nombre").value.trim(),
            cantidad_premios: wzPremios,
            premio_1: $("wz-premio1").value.trim(),
            premio_2: wzPremios >= 2 ? $("wz-premio2").value.trim() : "",
            premio_3: wzPremios >= 3 ? $("wz-premio3").value.trim() : "",
            precio: formatColonPrice($("wz-precio").value.trim()),
            sinpe: $("wz-sinpe").value.trim(),
            whatsapp: $($("wz-mismo-wa").checked ? "wz-sinpe" : "wz-whatsapp").value.trim()
        };
        if (dineroActivo()) cfg.cobro = document.querySelector('input[name="wz-cobro"]:checked')?.value || project.cobro;
        // El sorteo solo se manda en la configuración de primer uso; después queda fijo.
        if (wzObligatorio) {
            cfg.modalidad = wzModalidad();
            cfg.fecha_sorteo = $("wz-fecha").value;
            if (conLoteria({ cantidad_numeros: project.cantidad_numeros, modalidad: cfg.modalidad })) {
                cfg.sin_ganador = document.querySelector('input[name="wz-sin-ganador"]:checked')?.value || "app";
            }
        }
        return cfg;
    }

    /** La imagen como quedará al terminar el asistente. */
    function wzDiseno(cfg) {
        const b = wzTheme ? aplicarDiseno(diseno, wzTheme) : mergeBanner(diseno);
        if (!bannerExtras.setup?.done) b.head.mode = "text";
        // El título sigue al nombre de la rifa, salvo que se haya escrito otro
        if (!bannerExtras.setup?.done || !b.head.title || b.head.title === tituloRifa()) b.head.title = cfg.nombre_display || tituloRifa();
        return b;
    }

    function wzPreview() {
        const box = $("wz-preview");
        if (!box) return;
        const cfg = wzCfg();
        // La vista previa usa los datos recién escritos, aunque todavía no se hayan guardado
        const p = Object.assign({}, project, cfg);
        const b = wzDiseno(cfg);
        pintarEn(box, () => ({ b, ancho: window.innerWidth <= 768 ? 180 : 216, p }));
        pintarDisenos("wz-themes", wzTheme || disenoActivo(), b, p);
    }

    function wzFill() {
        // Rifa recién creada desde el hub: lo guardado son valores de relleno, se empieza en blanco.
        const nueva = String(project?.premio_1 || "").trim() === PREMIO_PENDIENTE;
        $("wz-nombre").value = project?.nombre_display && project.nombre_display !== project.sheet_name ? project.nombre_display : "";
        wzPremios = Math.min(3, Math.max(1, Number(project?.cantidad_premios) || 1));
        $("wz-premio1").value = project?.premio_1 && project.premio_1 !== "Premio" && !nueva ? project.premio_1 : "";
        $("wz-premio2").value = project?.premio_2 || "";
        $("wz-premio3").value = project?.premio_3 || "";
        $("wz-precio").value = String(project?.precio || "").replace(/\D/g, "") ? formatColonPrice(project.precio) : "";
        const mod = nueva ? "" : project?.modalidad || "";
        document.querySelectorAll('input[name="wz-modalidad"]').forEach((r) => (r.checked = r.value === mod));
        $("wz-fecha").value = nueva ? "" : (project?.fecha_sorteo || "").slice(0, 10);
        $("wz-fecha").min = hoyIso();
        $("wz-fecha").max = project?.fecha_archivo && !archivoPendiente(project) ? project.fecha_archivo : "";
        $("wz-sorteo-edit").hidden = !wzObligatorio;
        $("wz-sorteo-warn").hidden = !wzObligatorio;
        $("wz-sorteo-locked").hidden = wzObligatorio;
        $("wz-sorteo-txt").textContent = textoSorteo() || "—";
        $("wz-regla-txt").hidden = !conLoteria();
        $("wz-regla-txt").textContent = conLoteria() ? textoSinPagar() : "";
        document.querySelectorAll('input[name="wz-sin-ganador"]').forEach((r) => (r.checked = r.value === (project?.sin_ganador || "app")));
        $("wz-sinpe").value = project?.sinpe || "";
        $("wz-whatsapp").value = project?.whatsapp || "";
        const soloDigitos = (v) => String(v || "").replace(/\D/g, "");
        // En una rifa ya configurada sin WhatsApp no se llena solo
        const wa = soloDigitos(project?.whatsapp);
        $("wz-mismo-wa").checked = wa ? wa === soloDigitos(project?.sinpe) : wzObligatorio;
        wzSyncMismo();
        $("wz-cobro-wrap").hidden = !dineroActivo();
        document.querySelectorAll('input[name="wz-cobro"]').forEach((r) => (r.checked = r.value === (project?.cobro || "organizador")));
        // Una rifa nueva estrena diseño moderno; una ya configurada solo cambia si toca otro
        wzTheme = bannerExtras.setup?.done ? "" : bannerExtras.theme || "claro";
        wirePrecioInput($("wz-precio"));
        wzSyncPremios();
        wzSyncFecha();
    }

    function wzShow(step) {
        wzStep = Math.max(0, Math.min(WZ_LAST, step));
        document.querySelectorAll(".rf-wz-pane").forEach((p) => {
            p.hidden = Number(p.getAttribute("data-wz")) !== wzStep;
        });
        $("rf-wz-bar").style.width = `${Math.round((wzStep / WZ_LAST) * 100)}%`;
        $("rf-wz-step").textContent = wzStep === 0 ? "Bienvenida" : wzStep === WZ_LAST ? "¡Listo!" : `Paso ${wzStep} de ${WZ_LAST - 1}`;
        $("rf-wz-back").hidden = wzStep === 0 || wzStep === WZ_LAST;
        // Mientras falten datos de la rifa el asistente no se puede saltar
        $("rf-wz-skip").hidden = wzStep !== 0 || wzObligatorio;
        $("rf-wz-next").textContent = wzStep === 0 ? "Empezar" : wzStep === WZ_LAST - 1 ? "Guardar y terminar" : wzStep === WZ_LAST ? "Ir a mis números" : "Siguiente";
        wzLimpiarError();
        if (wzStep === 5) {
            const cuando = wzObligatorio ? wzTextoSorteo() : "";
            $("wz-fijo").hidden = !cuando;
            $("wz-fijo").textContent = cuando ? `${cuando} Después de guardar no se puede cambiar.` : "";
            wzPreview();
        }
        if (wzStep === WZ_LAST) pintarInstalar("wz-install");
        const titulo = $(`rf-wz-title-${wzStep}`);
        const box = $("rf-wizard").querySelector(".rf-wizard__box");
        box.setAttribute("aria-labelledby", titulo.id);
        // En computadora se empieza a escribir de una vez; en el teléfono el teclado taparía el paso
        const campo = document.querySelector(`.rf-wz-pane[data-wz="${wzStep}"] input:not([type=radio]):not([type=checkbox])`);
        (campo && window.matchMedia("(min-width: 769px)").matches ? campo : titulo).focus({ preventScroll: true });
        box.scrollTo?.(0, 0);
    }

    /** Devuelve [mensaje, campo con el error] o null. */
    function wzValidar(step) {
        const v = (id) => $(id)?.value.trim() || "";
        const cifras = (id) => v(id).replace(/[^\d]/g, "");
        if (step === 1 && v("wz-nombre").length < 2) return ["Escriba el nombre de la rifa.", "wz-nombre"];
        if (step === 2) {
            if (!v("wz-premio1")) return ["Escriba el primer premio.", "wz-premio1"];
            if (wzPremios >= 2 && !v("wz-premio2")) return ["Escriba el segundo premio o elija menos premios.", "wz-premio2"];
            if (wzPremios >= 3 && !v("wz-premio3")) return ["Escriba el tercer premio o elija menos premios.", "wz-premio3"];
        }
        if (step === 3) {
            if (!cifras("wz-precio")) return ["Escriba el precio de cada número.", "wz-precio"];
            const err = wzObligatorio ? wzErrorFecha(v("wz-fecha")) : "";
            if (err) return [err, wzModalidad() ? "wz-fecha" : ""];
        }
        if (step === 4) {
            if (cifras("wz-sinpe").length < 8) return ["Escriba el número de SINPE Móvil (8 dígitos).", "wz-sinpe"];
            const wa = cifras("wz-whatsapp").length;
            if (!$("wz-mismo-wa").checked && wa < 8 && (wzObligatorio || wa)) return ["Escriba el número de WhatsApp (8 dígitos).", "wz-whatsapp"];
        }
        return null;
    }

    function wzLimpiarError() {
        $("rf-wz-error").textContent = "";
        $("rf-wizard").querySelectorAll("[aria-invalid]").forEach((el) => {
            el.removeAttribute("aria-invalid");
            el.removeAttribute("aria-describedby");
        });
    }

    function wzMostrarError([texto, id]) {
        wzLimpiarError();
        $("rf-wz-error").textContent = texto;
        // Sin modalidad elegida, el campo es la primera opción
        const campo = id ? $(id) : document.querySelector('input[name="wz-modalidad"]');
        campo.setAttribute("aria-invalid", "true");
        campo.setAttribute("aria-describedby", "rf-wz-error");
        campo.focus({ preventScroll: true });
        campo.scrollIntoView({ block: "center" });
    }

    async function wzGuardar() {
        const cfg = wzCfg();
        const b = wzDiseno(cfg);
        const extras = { theme: wzTheme || bannerExtras.theme, setup: { done: true, at: new Date().toISOString() } };
        const cambiaImagen = wzTheme && bannerExtras.setup?.done;
        if (cambiaImagen && !bannerExtras.original) extras.original = { diseno, theme: bannerExtras.theme || "" };
        const aviso = await guardarConfig(cfg, $("rf-wz-next"));
        clearTimeout(disenoTimer);
        const rev = disenoRev;
        adoptarDiseno(b);
        pasos = [];
        await guardarBanner(diseno, extras);
        disenoGuardado = rev;
        estadoGuardado("");
        pintarEditor();
        if (aviso) showMessage(aviso, "success");
    }

    async function wzSiguiente() {
        if (wzStep === WZ_LAST) {
            cerrarAsistente();
            return;
        }
        const err = wzValidar(wzStep);
        if (err) {
            wzMostrarError(err);
            return;
        }
        if (wzStep === WZ_LAST - 1) {
            const cfg = wzCfg();
            if (cfg.cobro && !confirmarCobro(cfg.cobro)) {
                document.querySelector(`input[name="wz-cobro"][value="${project.cobro}"]`).checked = true;
                wzShow(4);
                return;
            }
            $("rf-wz-next").textContent = "Guardando…";
            try {
                await wzGuardar();
            } catch (e) {
                $("rf-wz-error").textContent = mensajeError(e);
                $("rf-wz-next").textContent = "Guardar y terminar";
                return;
            }
        }
        wzShow(wzStep + 1);
    }

    function abrirAsistente() {
        $("rf-wizard").abridor = document.activeElement;
        wzObligatorio = configIncompleta(project);
        wzFill();
        $("rf-wizard").hidden = false;
        document.body.classList.add("rf-modal-open");
        wzShow(0);
    }

    function cerrarAsistente() {
        $("rf-wizard").hidden = true;
        if (!document.querySelector(".rf-modal:not([hidden])")) document.body.classList.remove("rf-modal-open");
        showAdTab("numeros");
        enfocar($("rf-wizard").abridor);
    }

    async function saltarAsistente() {
        cerrarAsistente();
        if (bannerExtras.setup?.done) return;
        try {
            await guardarBanner(diseno, { setup: { done: true, at: new Date().toISOString(), saltado: true } });
        } catch (e) {
            /* si no se pudo guardar, el asistente vuelve a ofrecerse la próxima vez */
        }
    }

    /** Oyentes de window y document: una sola vez, aunque la pantalla se vuelva a crear. */
    function wireGlobales() {
        if (globalesListos) return;
        globalesListos = true;

        document.addEventListener("keydown", (ev) => {
            if (ev.key === "Tab") return atraparTab(ev);
            if (ev.key !== "Escape") return;
            if ($("rifa-banner-result")) return closeBannerResult();
            const open = document.querySelector(".rf-modal:not([hidden])");
            if (open) cerrarModalUsuario(open.id);
        });
        // Al instalarse como app, el aviso del navegador ya no hace falta
        window.addEventListener("beforeinstallprompt", (e) => {
            e.preventDefault();
            window.__cpmInstallPrompt = e;
        });
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) {
                clearTimeout(temporizador);
                void guardarDiseno();
            } else {
                consultarPronto();
                void guardarDiseno();
            }
        });
        // El oyente lo pone index.html antes que app.js
        if ("cpmRifaAtras" in window) window.cpmRifaAtras = alRetroceder;
        document.addEventListener("click", () => setTimeout(anotarCapas, 0), true);
        document.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") setTimeout(anotarCapas, 0);
        });
        window.addEventListener("pagehide", guardarAlSalir);
        window.addEventListener("pageshow", consultarPronto);
        window.addEventListener("online", consultarPronto);
        window.addEventListener("hashchange", () => {
            if (vigilando && window.location.hash !== hashVigilado) {
                guardarAlSalir();
                detenerVigilancia();
            }
        });
        const toque = () => {
            const estabaQuieto = Date.now() - ultimoToque > 180000;
            ultimoToque = Date.now();
            if (estabaQuieto) programar();
        };
        document.addEventListener("pointerdown", toque, { passive: true });
        document.addEventListener("keydown", toque);
    }

    function cerrarModalUsuario(id) {
        if (id === "rf-sheet") cancelarHoja();
        else closeModal(id);
    }

    function wireAdminEvents() {
        wireGlobales();
        const raiz = $("rifa-admin");
        if (raiz.dataset.wired === "1") return;
        raiz.dataset.wired = "1";

        document.querySelectorAll(".rf-tab").forEach((tab) => {
            tab.addEventListener("click", () => showAdTab(tab.getAttribute("data-adtab")));
        });

        // Números
        $("rifa-numbers-grid")?.addEventListener("click", (ev) => {
            const b = ev.target.closest("[data-num]");
            if (b) tocarNumero(b.dataset.num);
        });
        alEscribir(
            $("rf-search"),
            () => {
                // Con las 3 cifras se llega a ese número: al borrar, queda en su grupo
                const q = $("rf-search").value.trim();
                if (esMil() && /^\d{3}$/.test(q)) grupoActivo = Number(q.charAt(0));
                renderGrid();
            },
            esMil
        );
        $("rf-grupos")?.addEventListener("click", (ev) => {
            const chip = ev.target.closest("[data-grupo]");
            if (!chip) return;
            grupoActivo = Number(chip.dataset.grupo);
            renderGrid();
        });
        $("rf-azar")?.addEventListener("click", venderAlAzar);
        document.querySelectorAll("[data-filter]").forEach((chip) => {
            chip.addEventListener("click", () => setFiltroNumeros(chip.getAttribute("data-filter")));
        });
        $("rf-selbar-clear")?.addEventListener("click", limpiarSeleccion);
        $("rf-selbar-go")?.addEventListener("click", () => abrirHoja({ deBarra: true }));
        $("rf-siguiente")?.addEventListener("click", () => pasoSiguiente?.ir());
        $("rf-sheet-acciones")?.addEventListener("click", (ev) => void onHojaAccion(ev));
        $("rf-sheet-current")?.addEventListener("click", (ev) => {
            const b = ev.target.closest("[data-fuera]");
            if (b && ev.detail <= 1) dejarFuera(b.dataset.fuera);
        });
        $("rf-bienvenida-ok")?.addEventListener("click", () => {
            guardarBienvenida();
            pintarBienvenida();
        });
        $("rf-hito-seguir")?.addEventListener("click", () => {
            closeModal("rf-hito");
            showAdTab("numeros");
        });
        $("rf-hito-compartir")?.addEventListener("click", () => {
            closeModal("rf-hito");
            if (hitoVisto === totalNumeros()) void compartirCompleta();
            else showAdTab("compartir");
        });

        // Hoja y modales
        document.querySelectorAll(".rf-estado__opt").forEach((b) => {
            b.addEventListener("click", () => {
                if (guardando) return;
                const estado = b.getAttribute("data-estado");
                if (hoja && estado === "Reservado") hoja.tocoApartado = true;
                setSheetEstado(estado);
            });
        });
        $("rf-dinero-opts")?.addEventListener("change", (ev) => {
            if (hoja) hoja.elegido = ev.target.value;
        });
        $("rf-vend-confirmar")?.addEventListener("click", (ev) => void onConfirmarClick(ev));
        $("rf-cobro-form")?.addEventListener("submit", (ev) => {
            ev.preventDefault();
            void guardarCobro();
        });
        $("rifa-sel-guardar")?.addEventListener("click", () => void guardarSeleccion());
        const tel = $("rifa-sel-tel");
        let recien = false;
        tel?.addEventListener("focus", () => {
            recien = true;
            tel.select();
        });
        // El clic que lo enfocó no deshace la selección
        tel?.addEventListener("mouseup", (ev) => {
            if (recien) ev.preventDefault();
            recien = false;
        });
        $("rifa-sel-nombre")?.addEventListener("change", () => {
            const k = claveNombre($("rifa-sel-nombre").value);
            const iguales = compradores().filter((g) => claveNombre(g.nombre) === k);
            if (iguales.length !== 1) return;
            if (!$("rifa-sel-tel").value) $("rifa-sel-tel").value = iguales[0].telefono;
            if (!$("rifa-sel-contacto").value) $("rifa-sel-contacto").value = iguales[0].contacto;
        });
        document.querySelectorAll(".rf-modal").forEach((m) => {
            m.addEventListener("click", (ev) => {
                // El segundo clic del doble toque que abrió la hoja no la cierra
                if (ev.detail > 1) return;
                if (ev.target === m || ev.target.closest("[data-close]")) cerrarModalUsuario(m.id);
            });
        });

        // Compradores
        alEscribir($("rf-buyer-search"), renderCompradores);
        $("rf-buyer-vendio")?.addEventListener("change", () => {
            filtroVendio = $("rf-buyer-vendio").value;
            cobrados.clear();
            renderCompradores();
        });
        $("rf-vend-form")?.addEventListener("submit", (ev) => {
            ev.preventDefault();
            void agregarVendedor();
        });
        $("rf-vend-aviso-wa")?.addEventListener("click", () => enviarEnlaceVendedor($("rf-vend-aviso").dataset.vendId));
        $("rf-vend-lista")?.addEventListener("click", (ev) => void onVendedorClick(ev));
        $("rf-vend-lista")?.addEventListener("submit", (ev) => void onVendedorGuardar(ev));
        document.querySelectorAll("[data-bfilter]").forEach((chip) => {
            chip.addEventListener("click", () => {
                setFiltroCompradores(chip.getAttribute("data-bfilter"));
                renderCompradores();
            });
        });
        $("rf-buyers-list")?.addEventListener("click", async (ev) => {
            const btn = ev.target.closest("button");
            const accion = btn && ACCIONES_COMPRADOR.find((a) => btn.hasAttribute("data-buyer-" + a));
            const key = accion && btn.getAttribute("data-buyer-" + accion);
            const g = key ? compradorPorClave(key) : null;
            if (!g) return;
            if (accion === "wa" || accion === "copiar") {
                enviarComprobante(g, accion);
            } else if (accion === "edit") {
                seleccion = new Set(g.nums.map((x) => x.n));
                showAdTab("numeros");
                seleccion = new Set(g.nums.map((x) => x.n));
                renderGrid();
                abrirHoja({ editar: true });
            } else {
                cobrados.set(g.clave, g.apartados.length);
                await onCompradorCobro(g, accion, btn);
            }
        });
        $("rifa-csv-dl")?.addEventListener("click", descargarCsv);
        $("rifa-lista-guardar")?.addEventListener("click", () => void guardarListaCompleta());
        $("rifa-lista-traer")?.addEventListener("click", traerFilasEnChoque);
        // Al salir de una fila sin cambios, se pone al día
        $("rifa-lista-tbody")?.addEventListener("focusout", () => setTimeout(renderLista, 0));

        // Compartir
        document.querySelectorAll("[data-share-act]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const act = btn.getAttribute("data-share-act");
                if (act === "both") void compartirImagenYMensaje();
                else if (act === "download") void descargarBannerJpg();
                else if (act === "copy") void copiarTexto($("rf-msg-text").value, "Mensaje copiado. Péguelo en el chat o grupo.");
                else if (act === "wa") window.open(waUrl("", $("rf-msg-text").value), "_blank", "noopener");
            });
        });
        ["rf-msg-saludo", "rf-msg-despedida"].forEach((id) => $(id)?.addEventListener("input", () => renderMensaje(true)));
        document.querySelectorAll("[data-msg]").forEach((c) => c.addEventListener("change", () => renderMensaje(true)));
        $("rf-msg-text")?.addEventListener("input", () => {
            msgTocado = true;
        });
        $("rf-msg-save")?.addEventListener("click", async () => {
            const o = opcionesMensaje();
            try {
                await guardarBanner(diseno, { mensaje: o });
                showMessage("Guardado: la próxima vez el mensaje empieza así.", "success");
            } catch (e) {
                showMessage(mensajeError(e), "error");
            }
        });

        // Personalizar la imagen
        document.querySelectorAll("[data-bg-modo]").forEach((btn) => {
            btn.addEventListener("click", () => {
                $("bn-grad").checked = btn.getAttribute("data-bg-modo") === "degradado";
                syncCustomUi();
                desdeFormulario();
            });
        });
        document.querySelectorAll("[data-head-modo]").forEach((btn) => {
            btn.addEventListener("click", () => setHeadMode(btn.getAttribute("data-head-modo")));
        });
        $("bn-font-all")?.addEventListener("change", () => {
            const v = $("bn-font-all").value;
            TYPO_FONT_IDS.forEach((id) => ensureFontSelectOptions($(id), v));
        });
        $("bn-font-each")?.addEventListener("change", () => {
            // Al volver a «una sola letra», todos los textos toman la elegida arriba
            if (!$("bn-font-each").checked) {
                const v = $("bn-font-all").value;
                TYPO_FONT_IDS.forEach((id) => ensureFontSelectOptions($(id), v));
            }
            syncCustomUi();
        });
        ["bn-i-wa", "bn-i-sinpe", "bn-i-tomado"].forEach((id) => {
            $(id)?.addEventListener("change", syncIconUploadPanels);
        });
        // Estos oyentes van después de los de cada control: leen el formulario ya ajustado
        $("rifa-banner-form")?.addEventListener("input", () => {
            syncCustomUi();
            desdeFormulario();
        });
        $("rifa-banner-form")?.addEventListener("change", desdeFormulario);
        $("rifa-banner-form")?.addEventListener("submit", (ev) => ev.preventDefault());
        syncIconUploadPanels();

        // Al elegir el archivo se sube solo: no hay un segundo botón «Subir»
        $("bn-logo-file")?.addEventListener("change", async () => {
            const input = $("bn-logo-file");
            const file = input?.files?.[0];
            if (!file) return;
            const status = $("bn-logo-status");
            const textoInicial = status?.textContent || "";
            if (status) status.textContent = "Subiendo el logotipo…";
            try {
                $("bn-logo-url").value = await uploadImageToImgBB(file);
                syncCustomUi();
                desdeFormulario();
            } catch (e) {
                showMessage(mensajeError(e), "error");
            } finally {
                if (status) status.textContent = textoInicial;
                input.value = "";
            }
        });
        $("bn-logo-clear")?.addEventListener("click", () => {
            $("bn-logo-url").value = "";
            syncCustomUi();
            desdeFormulario();
        });

        document.querySelectorAll("[data-icon-file]").forEach((input) => {
            input.addEventListener("change", async () => {
                const kind = input.getAttribute("data-icon-file");
                const file = input.files?.[0];
                if (!file) return;
                showMessage("Subiendo el ícono…", "info");
                try {
                    $(ICON_URL_IDS[kind]).value = await uploadImageToImgBB(file);
                    syncCustomUi();
                    desdeFormulario();
                    showMessage("Ícono listo.", "success");
                } catch (e) {
                    showMessage(mensajeError(e), "error");
                } finally {
                    input.value = "";
                }
            });
        });
        document.querySelectorAll("[data-icon-reset]").forEach((btn) => {
            btn.addEventListener("click", () => {
                $(ICON_URL_IDS[btn.getAttribute("data-icon-reset")]).value = "";
                syncCustomUi();
                desdeFormulario();
            });
        });
        ["rf-banner-advanced", "rf-diseno-det"].forEach((id) => $(id)?.addEventListener("toggle", () => refreshBannerPreview()));
        // Al abrir el editor, la imagen y los controles quedan juntos a la vista
        let abriendoEditor = false;
        $("rf-diseno-det")?.querySelector("summary").addEventListener("click", () => (abriendoEditor = !$("rf-diseno-det").open));
        $("rf-diseno-det")?.addEventListener("toggle", () => {
            if (abriendoEditor && editandoImagen()) {
                const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                const destino = window.innerWidth <= 768 ? $("rf-share-preview") : $("rf-share-preview").closest(".rf-card");
                destino.scrollIntoView({ block: "start", behavior: quieto ? "auto" : "smooth" });
            }
            abriendoEditor = false;
        });
        $("rf-ver-grande")?.addEventListener("click", () => void verImagenGrande());
        let anchoVista = window.innerWidth;
        window.addEventListener("resize", () => {
            if (window.innerWidth === anchoVista) return;
            anchoVista = window.innerWidth;
            refreshBannerPreview();
        });

        // Editor: tocar la imagen o la lista, controles de la parte y diseños terminados
        $("rf-share-estilos")?.addEventListener("click", (ev) => {
            const parte = ev.target.closest("[data-parte]");
            if (parte) return elegirParte(parte.getAttribute("data-parte"));
            const accion = ev.target.closest("[data-acc]");
            if (accion) return cambiarParte(accion.getAttribute("data-acc"), accion.getAttribute("data-val"));
            const tema = ev.target.closest("#rf-themes [data-theme]");
            if (tema) {
                const id = tema.getAttribute("data-theme");
                cambiarDiseno(aplicarDiseno(diseno, id), { tema: id });
            }
        });
        $("rf-zonas")?.addEventListener("click", (ev) => {
            const zona = ev.target.closest("[data-parte]");
            if (zona) elegirParte(zona.getAttribute("data-parte"), true);
        });
        $("rf-parte")?.addEventListener("input", (ev) => {
            if (ev.target.dataset.campo === "titulo") cambiarParte("titulo", ev.target.value);
        });
        $("rf-parte")?.addEventListener("change", async (ev) => {
            const el = ev.target;
            if (el.dataset.campo === "letra") cambiarParte("letra", el.value);
            if (el.dataset.campo !== "logo" || !el.files?.[0]) return;
            const gen = generacion;
            const rotulo = el.previousElementSibling;
            rotulo.textContent = "Subiendo…";
            try {
                const url = await uploadImageToImgBB(el.files[0]);
                if (gen === generacion) cambiarParte("logo", url);
            } catch (e) {
                rotulo.textContent = "Subir imagen";
                showMessage(mensajeError(e), "error");
            }
        });
        $("rf-parte-cerrar")?.addEventListener("click", () => elegirParte(""));
        $("rf-deshacer")?.addEventListener("click", deshacer);
        $("rf-original")?.addEventListener("click", volverAlOriginal);
        $("rf-diseno-reintentar")?.addEventListener("click", () => void guardarDiseno());
        $("wz-themes")?.addEventListener("click", (ev) => {
            const tema = ev.target.closest("[data-theme]");
            if (!tema) return;
            wzTheme = tema.getAttribute("data-theme");
            wzPreview();
        });

        // Ajustes
        $("cfg-premios-n")?.addEventListener("change", () => syncPremioFields("cfg-premios-n", "data-cfg-premio"));
        $("rifa-config-form")?.addEventListener("input", pintarNotaTabla);
        $("rifa-config-form")?.addEventListener("submit", async (ev) => {
            ev.preventDefault();
            if (!$("cfg-nombre").value.trim()) {
                showMessage("La rifa requiere un nombre.", "error");
                return;
            }
            const tabla = leerTabla();
            if (tabla.error) {
                showMessage(tabla.error, "error");
                $(tabla.campo).focus();
                return;
            }
            const cantidad = Number($("cfg-premios-n").value) || 1;
            try {
                const aviso = await guardarConfig(
                    {
                        nombre_display: $("cfg-nombre").value.trim(),
                        cantidad_premios: cantidad,
                        premio_1: $("cfg-premio1").value.trim(),
                        premio_2: cantidad >= 2 ? $("cfg-premio2").value.trim() : "",
                        premio_3: cantidad >= 3 ? $("cfg-premio3").value.trim() : "",
                        whatsapp: $("cfg-whatsapp").value.trim(),
                        sinpe: $("cfg-sinpe").value.trim(),
                        precio: formatColonPrice($("cfg-precio").value.trim()),
                        precios: tabla.precios
                    },
                    ev.submitter
                );
                showMessage(aviso || "Datos de la rifa guardados.", "success");
            } catch (e) {
                showMessage(mensajeError(e), "error");
            }
        });
        $("rf-install-open")?.addEventListener("click", () => {
            pintarInstalar("rf-install-body");
            openModal("rf-install");
        });
        $("rf-install-body")?.addEventListener("click", (ev) => void onInstalarClick(ev));
        $("wz-install")?.addEventListener("click", (ev) => void onInstalarClick(ev));
        $("rf-link-copy")?.addEventListener("click", () => void copiarTexto(window.location.href, "Enlace copiado. Guárdelo en un lugar seguro."));
        $("rf-wizard-open")?.addEventListener("click", abrirAsistente);

        // Asistente
        // El error se borra en cuanto escribe o elige algo
        ["input", "change"].forEach((tipo) => $("rf-wizard")?.addEventListener(tipo, wzLimpiarError));
        $("wz-premios-n")?.addEventListener("click", wzLimpiarError);
        $("wz-themes")?.addEventListener("click", wzLimpiarError);
        $("wz-mismo-wa")?.addEventListener("change", wzSyncMismo);
        $("rf-wz-next")?.addEventListener("click", () => void wzSiguiente());
        $("rf-wz-back")?.addEventListener("click", () => wzShow(wzStep - 1));
        $("rf-wz-skip")?.addEventListener("click", () => void saltarAsistente());
        document.querySelectorAll("#wz-premios-n [data-n]").forEach((b) => {
            b.addEventListener("click", () => {
                wzPremios = Number(b.getAttribute("data-n")) || 1;
                wzSyncPremios();
            });
        });
        document.querySelectorAll('input[name="wz-modalidad"]').forEach((r) => r.addEventListener("change", wzSyncFecha));
        $("wz-fecha")?.addEventListener("change", wzSyncFecha);
        $("wz-nombre")?.addEventListener("input", () => {
            if (wzStep === 5) wzPreview();
        });
        $("rf-wizard")?.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" && ev.target.matches("input:not([type=radio])")) {
                ev.preventDefault();
                void wzSiguiente();
            }
        });

        // Sorteo
        $("rifa-rng-btn")?.addEventListener("click", () => void sortear());
        ["rf-lot-numero", "rf-lot-serie"].forEach((id) =>
            $(id)?.addEventListener("input", () => {
                $(id).value = $(id).value.replace(/\D/g, "");
                pintarSorteo();
            })
        );
        $("rf-loteria")?.addEventListener("submit", (ev) => {
            ev.preventDefault();
            void sortear();
        });

        $("rifa-public-home-link")?.addEventListener("click", (ev) => {
            ev.preventDefault();
            document.body.classList.remove("cpm-rifa-standalone");
            restaurarSitio();
            navigateHome();
        });
    }

    /** Al abrir una rifa no queda nada de la anterior. */
    function reiniciarEstado() {
        generacion++;
        epoca++;
        detenerVigilancia();
        // Cambio de enlace sin recargar: lo pendiente se envía antes de olvidar la rifa
        if (api) guardarAlSalir();
        clearTimeout(disenoTimer);
        diseno = null;
        parteElegida = "";
        pasos = [];
        pasoClave = "";
        disenoRev = disenoGuardado = disenoSalida = 0;
        disenoEnviando = false;
        estadoGuardado("");
        vistas.clear();
        ["rifa-banner-stage", "wz-preview"].forEach((id) => $(id) && liberarCanvas($(id)));
        ["rf-themes", "wz-themes"].forEach((id) => {
            const box = $(id);
            if (!box) return;
            liberarCanvas(box);
            box.replaceChildren();
        });
        $("rf-zonas")?.replaceChildren();
        $("rf-parte-body")?.replaceChildren();
        if ($("rf-parte")) $("rf-parte").hidden = true;
        ["rf-banner-advanced", "rf-diseno-det", "rf-msg-det"].forEach((id) => $(id)?.removeAttribute("open"));
        clearTimeout(hitoTimer);
        hitoVisto = null;
        pasoSiguiente = null;
        if ($("rf-siguiente")) $("rf-siguiente").hidden = true;
        delete $("rf-sheet-acciones")?.dataset.huella;
        $("rf-sheet-acciones")?.replaceChildren();
        guardando = false;
        pendiente = null;
        ultimoCambio = null;
        bienvenidaVista = false;
        opsSinConfirmar.clear();
        hoja = null;
        borrador = null;
        version = "";
        datos = {};
        project = null;
        seleccion.clear();
        filtroNumeros = "todos";
        grupoActivo = 0;
        $("rf-grupos")?.replaceChildren();
        delete $("rf-grupos")?.dataset.visto;
        ["rf-mil", "rf-grid-vacio", "rf-loteria", "wz-loteria"].forEach((id) => $(id) && ($(id).hidden = true));
        ["rf-lot-numero", "rf-lot-serie"].forEach((id) => $(id) && (($(id).value = ""), ($(id).disabled = false)));
        ["rf-lot-vista", "rf-lot-fecha"].forEach((id) => $(id) && ($(id).textContent = ""));
        delete $("rf-loteria")?.dataset.premio;
        if ($("rifa-rng-display")) $("rifa-rng-display").hidden = false;
        document.querySelectorAll("[data-filter]").forEach((c) => {
            c.classList.toggle("is-active", c.getAttribute("data-filter") === "todos");
            c.setAttribute("aria-pressed", String(c.getAttribute("data-filter") === "todos"));
        });
        setFiltroCompradores("todos");
        vendedores = null;
        filtroVendio = "todos";
        vendOcupado = false;
        vendOp = null;
        entregaOp = null;
        ["rf-search", "rf-buyer-search"].forEach((id) => $(id) && ($(id).value = ""));
        $("rf-vend-form")?.reset();
        $("rf-vend-nuevo")?.removeAttribute("open");
        delete $("rf-vend-nuevo")?.dataset.hay;
        ["rf-vend-nombre", "rf-vend-whatsapp", "rf-vend-sinpe"].forEach((id) => $(id) && ($(id).readOnly = false));
        $("rf-cobro-form")?.reset();
        delete $("rf-cobro-form")?.dataset.actual;
        delete $("rf-vend-confirmar")?.dataset.huella;
        $("rf-vend-confirmar")?.replaceChildren();
        ["rf-leyenda-conf", "rf-tab-badge", "rf-mi-dinero", "rf-cobro-card", "rf-money-conf-wrap"].forEach((id) => $(id) && ($(id).hidden = true));
        $("rf-mi-historial")?.removeAttribute("open");
        const agregar = $("rf-vend-agregar");
        if (agregar) {
            agregar.disabled = false;
            agregar.textContent = "Agregar vendedor";
        }
        if ($("rf-vend-error")) $("rf-vend-error").textContent = "";
        if ($("rf-vend-aviso")) $("rf-vend-aviso").hidden = true;
        $("rf-vend-resumen")?.replaceChildren();
        $("rf-vend-lista")?.replaceChildren();
        document.querySelectorAll("#rifa-admin .rf-modal, #rf-wizard").forEach((m) => (m.hidden = true));
        closeBannerResult();
        msgTocado = false;
        rngBusy = false;
        rngOp = null;
        clearTimeout(rngTimer);
        ["rf-sorteo-participan", "rf-sorteo-estado"].forEach((id) => $(id) && ($(id).textContent = ""));
        if ($("rifa-rng-display")) $("rifa-rng-display").textContent = "--";
        if ($("rifa-rng-btn")) $("rifa-rng-btn").disabled = false;
        delete $("rf-sorteo-avisos")?.dataset.huella;
        $("rf-sorteo-avisos")?.replaceChildren();
        $("rifa-lista-tbody")?.replaceChildren();
        $("rifa-rng-winners")?.replaceChildren();
        document.body.classList.remove("rf-has-selbar", "rf-modal-open");
    }

    async function initAdmin(hash) {
        reiniciarEstado();
        const gen = generacion;
        $("rifa-hub").hidden = true;
        $("rifa-admin").hidden = false;
        document.body.classList.add("cpm-rifa-standalone");
        adminHash = decodeURIComponent(String(hash || "").trim());
        hashAbierto = window.location.hash;
        nivelVisto = window.history.state?.rfNivel || 0;
        try {
            const res = await api.post({ action: "resolve_by_hash", hash: adminHash });
            if (gen !== generacion) return;
            project = res.data?.project;
            tomarVendedores(res.data);
            datos = numerosFromApi(res.data?.numeros);
            version = String(res.data?.version || "");
            bannerExtras = extrasDe(project?.banner);
            prepararAccesoDirecto();
            fillConfigForm();
            adoptarDiseno(project?.banner);
            wireAdminEvents();
            pintarEditor();
            cargarOpcionesMensaje();
            aplicarRol();
            renderGrid();
            renderLista();
            renderEquipo();
            showAdTab("numeros");
            iniciarHito();
            iniciarVigilancia();
            finalizeSplash(true);
            if (!esVendedor() && (!bannerExtras.setup?.done || configIncompleta(project))) abrirAsistente();
        } catch (e) {
            if (gen !== generacion) return;
            finalizeSplash(false);
            const deRed = e.tipo === "red" || e.tipo === "tiempo";
            const splash = $("rifa-splash");
            if (splash) {
                splash.replaceChildren(crear("p", "rifa-splash-error-text", mensajeError(e)));
                if (deRed) {
                    const otra = boton("Intentar de nuevo", "rifa-btn rifa-btn--primary", () => void reintentarCarga(hash));
                    otra.dataset.reintentar = "1";
                    splash.appendChild(otra);
                }
            }
            // Con fallo de red no se relanza: app.js borraría el botón
            if (!deRed) throw e;
            if (!esperaRed) window.addEventListener("online", () => $("rifa-splash")?.querySelector("[data-reintentar]")?.click());
            esperaRed = true;
        }
    }

    let esperaRed = false;

    async function reintentarCarga(hash) {
        const splash = $("rifa-splash");
        const app = $("rifa-app");
        app.classList.remove("rifa-ready", "rifa-init-error", "rifa-splash-done");
        app.classList.add("rifa-booting");
        splash.innerHTML = '<div class="cpm-app-loader__spinner" role="img" aria-label="Cargando"></div>';
        splash.setAttribute("aria-busy", "true");
        try {
            await initAdmin(hash);
        } catch (e) {
            console.error(e);
        }
    }

    window.initRifaApp = async function initRifaApp(ctx) {
        if (typeof ctx?.showMessage === "function") showMessage = ctx.showMessage;
        if (typeof ctx?.navigateHome === "function") navigateHome = ctx.navigateHome;
        api = window.CPMRifaApi;
        if (!api || typeof api.post !== "function") {
            throw new Error("CPMRifaApi no está cargado.");
        }
        const rifa = ctx?.rifa || { mode: "hub" };
        mode = rifa.mode === "admin" ? "admin" : "hub";
        if (mode === "admin") {
            await initAdmin(rifa.hash);
        } else {
            initHub();
        }
    };
})();
