"""BOP de Alicante — webservice JSON de la sede de la Diputación.

La consulta BOP_COV devuelve LA BASE ENTERA de convenios colectivos
(desde el año 2000) con extracto, fecha, nº de edicto, denominación del
convenio y URL del PDF. Cada pasada re-lee todo y el INSERT OR IGNORE
de la BBDD se queda solo con lo nuevo.

Ojo: la URL funciona con la ruta LITERAL (con ../) tal y como la usa el
JS de la sede; normalizada devuelve "File not found".

Al ser la sección oficial de convenios colectivos, se incluye todo lo
que devuelve sin pasar el filtro de palabras: si está ahí, es laboral.
"""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

from ..comun import (TIMEOUT, USER_AGENT, Recuento, log, registro,
                     reintentar)

ESPERA = 60          # recogida: el servicio devuelve la base entera (~400 KB)
ESPERA_CANARIO = 15  # canario: tiene que decir rápido si el portal responde
WS = ("https://sede.diputacionalicante.es/wp-content/themes/generatepress/"
      "../Desarrollo-Diputacion/webservices/wseConsultaAjax.php")
RE_NUM_BOLETIN = re.compile(r"/\d{4}/\d{2}/\d{2}_(\d+)/")

# Copia que deja n8n en el repositorio. Desde el 20 de diciembre de 2026
# el portal no responde a las IPs desde las que corre GitHub Actions
# (Azure, EE. UU.): no rechaza la conexión, la deja morir. Desde una IP
# española contesta en menos de un segundo, así que n8n baja el dato en
# casa y lo deja aquí. Si algún día lo desbloquean, el directo vuelve a
# ganar solo: esta copia es el plan B, no el camino principal.
COPIA = Path(__file__).resolve().parents[2] / "datos" / "alicante-crudo.ndjson"
DIAS_COPIA = 3       # más vieja que esto, la alarma lo dice


def _campo(reg: dict, clave: str) -> str:
    v = reg.get(clave) or [""]
    return str(v[0]).strip() if isinstance(v, list) else str(v).strip()


def _del_servicio() -> list[dict] | None:
    """Los registros del webservice. None si no se puede llegar."""
    q = urllib.parse.urlencode({
        "nemo": "BOP_COV",
        "param": "<parametros><tipo></tipo><entidad></entidad></parametros>",
        "usuario": "-",
    })
    # Por reintentar(), como las demás fuentes: un tropiezo de red no
    # debe dejar la fuente fuera de la pasada entera.
    req = urllib.request.Request(f"{WS}?{q}", headers={"User-Agent": USER_AGENT})

    def pedir():
        with urllib.request.urlopen(req, timeout=ESPERA) as r:
            return r.read().decode("utf-8", "replace")

    try:
        datos = json.loads(reintentar(pedir, "BOP-A"))
    except Exception as e:
        log.info("BOP-A: el webservice no responde (%s); tiro de la copia",
                 str(e)[:60])
        return None
    if "convenios" not in datos:
        raise RuntimeError(f"BOP-A: respuesta inesperada: {str(datos)[:120]}")
    return datos["convenios"]["registro"]


def _de_la_copia() -> list[dict]:
    """Los registros de la copia que deja n8n, y su antigüedad.

    La primera línea es la marca de cuándo se copió; el resto, un
    registro por línea tal y como los da el webservice, sin filtrar:
    así el criterio de qué es un convenio vive en un solo sitio.
    """
    if not COPIA.exists():
        raise RuntimeError(
            "BOP-A: el webservice no responde y no hay copia en "
            f"{COPIA.name} (la deja n8n)")

    lineas = [l for l in COPIA.read_text("utf-8").splitlines() if l.strip()]
    if not lineas:
        raise RuntimeError(f"BOP-A: la copia {COPIA.name} está vacía")

    cabecera = json.loads(lineas[0])
    copiado = str(cabecera.get("copiado") or "")[:10]
    registros = [json.loads(l) for l in lineas[1:]]

    try:
        atraso = (date.today() - date.fromisoformat(copiado)).days
    except ValueError:
        raise RuntimeError(f"BOP-A: la copia no dice cuándo se hizo") from None
    if atraso > DIAS_COPIA:
        raise RuntimeError(
            f"el webservice no responde y la copia que deja n8n lleva "
            f"{atraso} días sin refrescarse (del {copiado})")

    log.info("BOP-A: desde la copia del %s (%d registros)", copiado, len(registros))
    return registros


def rango(inicio: date, fin: date,
          cuenta: Recuento | None = None) -> list[dict]:
    todos = _del_servicio()
    if todos is None:
        todos = _de_la_copia()
    # Aquí no hay boletines: el webservice devuelve la base entera de
    # convenios. Que conteste con cero registros ya es la señal de rotura.
    if cuenta:
        cuenta.boletines += 1
        cuenta.anuncios += len(todos)

    fuera = []
    for reg in todos:
        pub = _campo(reg, "publicacion")           # dd/mm/yyyy
        try:
            fecha = datetime.strptime(pub, "%d/%m/%Y").date()
        except ValueError:
            continue
        if not (inicio <= fecha <= fin):
            continue
        extracto = _campo(reg, "extracto")
        denominacion = _campo(reg, "denominacion")
        # El extracto a veces no dice de qué convenio va; la denominación
        # de la BBDD de la Diputación sí. La anteponemos si falta.
        titulo = extracto
        if denominacion and denominacion.lower() not in extracto.lower():
            titulo = f"{denominacion}: {extracto}"
        url = _campo(reg, "ubicacion")
        m = RE_NUM_BOLETIN.search(url)
        edicto = _campo(reg, "edicto")
        fuera.append(registro(
            fuente="BOP-A",
            ident=f"BOP-A-{fecha.year}-{edicto}",
            titulo=titulo,
            numero_diario=m.group(1) if m else "",
            fecha_publicacion=fecha,
            url_pdf=url,
        ))
    return fuera


def ultimo() -> dict | None:
    """Consulta BOP_CON retrocediendo hasta dar con el último boletín."""
    from datetime import timedelta
    from ..comun import hoy_madrid
    for n in range(6):
        f = hoy_madrid() - timedelta(days=n)
        q = urllib.parse.urlencode({
            "nemo": "BOP_CON",
            "param": (f"<raiz><entrada><registro><fechaPub>{f:%d/%m/%Y}"
                      "</fechaPub><tipoorganismo></tipoorganismo>"
                      "</registro></entrada></raiz>"),
            "usuario": "-",
        })
        req = urllib.request.Request(f"{WS}?{q}",
                                     headers={"User-Agent": USER_AGENT})
        # Sin reintentar() a propósito: esto recorre hasta 6 días y, con
        # tres intentos y esperas largas en cada uno, una caída del portal
        # colgaba la pasada media hora. El canario solo tiene que decir si
        # el portal responde; de insistir ya se encarga la recogida.
        try:
            with urllib.request.urlopen(req, timeout=ESPERA_CANARIO) as r:
                datos = json.loads(r.read().decode("utf-8", "replace"))
        except Exception:
            continue
        for reg in ((datos.get("boletin") or {}).get("boletin") or [{}])[0].get("registro", []):
            m = re.search(r"N[ºo°]\s*(\d+)\s+del?\s+(\d{2})-(\d{2})-(\d{4})",
                          _campo(reg, "sumario"))
            if m:
                return {"numero": m.group(1),
                        "fecha": f"{m.group(4)}-{m.group(3)}-{m.group(2)}"}
    return None
