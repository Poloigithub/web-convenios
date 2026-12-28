/* Buscador de convenios — JS vanilla, sin dependencias.
   Carga datos/convenios.json (lo genera el scraper) y filtra en cliente. */

"use strict";

/* Orden fijo de la paleta categórica del sistema: violeta, terracota,
   azul, ocre, rosa, verde. Cada diario conserva su color en toda la
   página. El nombre va SIEMPRE en tinta: el color vive en la marca de
   al lado, nunca en el texto. */
const FUENTES = {
  "BOP-CS": { nombre: "BOP Castelló",     color: "var(--d1)", url: "https://bop.dipcas.es/PortalBOP/" },
  "BOP-V":  { nombre: "BOP València",     color: "var(--d2)", url: "https://bop.dival.es/bop/" },
  "BOP-A":  { nombre: "BOP Alacant",      color: "var(--d3)", url: "https://sede.diputacionalicante.es/consultas-bop/" },
  "DOGV":   { nombre: "DOGV",             color: "var(--d4)", url: "https://dogv.gva.es" },
  "BORM":   { nombre: "BORM · Múrcia",    color: "var(--d5)", url: "https://www.borm.es" },
  "BOE":    { nombre: "BOE · Estatal",    color: "var(--d6)", url: "https://www.boe.es" },
};
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
               "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const PAGINA = 50;

const $ = (id) => document.getElementById(id);
let todos = [], filtrados = [], visibles = 0, mesPintado = "";
const activas = new Set(Object.keys(FUENTES));

/* ---------- utilidades ---------- */

const cifra = (n) => n.toLocaleString("es-ES");          // 1.234 a la española
const fechaBonita = (iso) => iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "";
const mesLargo = (iso) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;
const normaliza = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function esc(s) {
  const d = document.createElement("span");
  d.textContent = s || "";
  return d.innerHTML.replaceAll('"', "&quot;");
}

/* ---------- filtro ---------- */

function filtrosActivos() {
  let n = 0;
  if ($("desde").value) n++;
  if ($("hasta").value) n++;
  if (activas.size < Object.keys(FUENTES).length) n++;
  return n;
}

function aplicarFiltro() {
  const palabras = normaliza($("q").value.trim()).split(/\s+/).filter(Boolean);
  const desde = $("desde").value, hasta = $("hasta").value;

  filtrados = todos.filter((c) => {
    if (!activas.has(c.fuente)) return false;
    if (desde && c.fecha_publicacion < desde) return false;
    if (hasta && c.fecha_publicacion > hasta) return false;
    if (palabras.length) {
      const pajar = normaliza(
        `${c.titulo} ${c.codigo_convenio} ${c.numero_diario} ` +
        `${c.fecha_publicacion} ${c.fuente} ${FUENTES[c.fuente]?.nombre || ""}`);
      if (!palabras.every((p) => pajar.includes(p))) return false;
    }
    return true;
  });

  visibles = 0; mesPintado = ""; $("lista").innerHTML = "";
  mostrarMas();

  $("recuento").textContent = `${cifra(filtrados.length)} de ${cifra(todos.length)}`;
  $("vacio").hidden = filtrados.length > 0;

  const n = filtrosActivos();
  $("num-filtros").textContent = String(n);
  $("num-filtros").hidden = n === 0;
}

/* ---------- pintado ---------- */

function esqueleto() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 5; i++) {
    const d = document.createElement("div");
    d.className = "carga";
    d.setAttribute("aria-hidden", "true");
    d.innerHTML = '<i style="width:30%"></i><i style="width:92%"></i><i style="width:64%"></i>';
    frag.appendChild(d);
  }
  $("lista").appendChild(frag);
}

function tarjeta(c) {
  const f = FUENTES[c.fuente] || { nombre: c.fuente, color: "var(--ctx)" };
  const art = document.createElement("article");
  art.className = "conv";
  const codigo = c.codigo_convenio
    ? `<span class="codigo">Código ${esc(c.codigo_convenio)}</span>` : "";
  art.innerHTML = `
    <div class="cab">
      <span class="diario"><i class="marca" style="--c:${f.color}"></i>${esc(f.nombre)}</span>
      <time class="fecha" datetime="${c.fecha_publicacion}">${fechaBonita(c.fecha_publicacion)}</time>
    </div>
    <h3>${esc(c.titulo)}</h3>
    <div class="pie">${codigo}
      <a class="pdf" href="${esc(c.url_pdf)}" target="_blank" rel="noopener">Ver PDF ↗</a>
    </div>`;
  return art;
}

function mostrarMas() {
  const trozo = filtrados.slice(visibles, visibles + PAGINA);
  const frag = document.createDocumentFragment();
  for (const c of trozo) {
    const mes = mesLargo(c.fecha_publicacion);
    if (mes !== mesPintado) {
      mesPintado = mes;
      const h = document.createElement("p");
      h.className = "mes";
      h.textContent = mes;
      frag.appendChild(h);
    }
    frag.appendChild(tarjeta(c));
  }
  $("lista").appendChild(frag);
  visibles += trozo.length;
  $("mas").hidden = visibles >= filtrados.length;
  $("mas").textContent = `Mostrar más (${cifra(filtrados.length - visibles)} restantes)`;
}

/* ---------- pie: diarios con su último boletín ---------- */

function pintarDiarios(ultimos) {
  const cont = $("diarios");
  cont.innerHTML = "";
  for (const [clave, f] of Object.entries(FUENTES)) {
    const u = ultimos?.[clave];
    const detalle = u ? `nº ${esc(u.numero)} · ${fechaBonita(u.fecha)}` : "sin dato";
    const li = document.createElement("li");
    li.innerHTML = `
      <a href="${f.url}" target="_blank" rel="noopener">
        <i class="marca" style="--c:${f.color}"></i>
        <span class="nombre">${esc(f.nombre)}</span>
        <span class="ult">${detalle}</span>
      </a>`;
    cont.appendChild(li);
  }
}

/* ---------- tema claro / oscuro ---------- */

const consultaOscuro = window.matchMedia("(prefers-color-scheme: dark)");
const temaActual = () => document.documentElement.dataset.theme ||
                         (consultaOscuro.matches ? "dark" : "light");

function pintarBotonTema() {
  const oscuro = temaActual() === "dark";
  $("tema").textContent = oscuro ? "Ver en claro" : "Ver en oscuro";
}

function prepararTema() {
  pintarBotonTema();
  $("tema").addEventListener("click", () => {
    const nuevo = temaActual() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nuevo;
    try { localStorage.setItem("tema", nuevo); } catch (e) { /* modo privado */ }
    pintarBotonTema();
  });
  consultaOscuro.addEventListener("change", () => {
    if (!document.documentElement.dataset.theme) pintarBotonTema();
  });
}

/* ---------- filtros por diario ---------- */

function estiloBoton(btn, clave, activa) {
  const f = FUENTES[clave];
  btn.setAttribute("aria-pressed", String(activa));
  btn.innerHTML = `<i class="marca" style="--c:${f.color}"></i>${esc(f.nombre)}`;
}

function pintarFuentes() {
  const cont = $("fuentes");
  for (const clave of Object.keys(FUENTES)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.fuente = clave;
    estiloBoton(btn, clave, true);
    btn.addEventListener("click", () => {
      const activa = activas.has(clave);
      if (activa && activas.size === 1) return;      // siempre una activa
      activa ? activas.delete(clave) : activas.add(clave);
      estiloBoton(btn, clave, !activa);
      aplicarFiltro();
    });
    cont.appendChild(btn);
  }
}

function quitarFiltros() {
  $("q").value = ""; $("desde").value = ""; $("hasta").value = "";
  activas.clear();
  Object.keys(FUENTES).forEach((k) => activas.add(k));
  document.querySelectorAll("#fuentes button").forEach((b) =>
    estiloBoton(b, b.dataset.fuente, true));
  aplicarFiltro();
}

/* ---------- arranque ---------- */

async function arrancar() {
  prepararTema();
  pintarFuentes();
  pintarDiarios(null);
  esqueleto();

  $("abrir-filtros").addEventListener("click", () => {
    const abierto = !$("filtros").hidden;
    $("filtros").hidden = abierto;
    $("abrir-filtros").setAttribute("aria-expanded", String(!abierto));
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !/^(input|textarea|select)$/i.test(e.target.tagName)) {
      e.preventDefault();
      $("q").focus();
    }
  });

  let datos;
  try {
    // Sin "no-store": el navegador revalida con el ETag (respuesta 304)
    // en vez de bajarse el fichero entero en cada visita.
    datos = await (await fetch("datos/convenios.json")).json();
  } catch {
    $("lista").innerHTML = "";
    $("c-total").textContent = "—";
    $("estado-fuentes").textContent = "No se han podido cargar los datos.";
    return;
  }

  todos = datos.items || [];
  $("c-total").textContent = cifra(datos.total || 0);
  $("c-fecha").textContent = fechaBonita((datos.generado || "").slice(0, 10));
  pintarDiarios(datos.ultimos);

  const conError = Object.entries(datos.estado || {})
    .filter(([, v]) => String(v).startsWith("error")).map(([k]) => k);
  if (conError.length) {
    $("estado-fuentes").textContent =
      `En la última actualización fallaron: ${conError.join(", ")}.`;
  }

  let temporizador;
  $("q").addEventListener("input", () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(aplicarFiltro, 200);
  });
  $("desde").addEventListener("change", aplicarFiltro);
  $("hasta").addEventListener("change", aplicarFiltro);
  $("mas").addEventListener("click", mostrarMas);
  $("limpiar").addEventListener("click", quitarFiltros);
  $("limpiar-vacio").addEventListener("click", quitarFiltros);

  aplicarFiltro();
}

arrancar();
