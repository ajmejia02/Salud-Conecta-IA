/**
═══════════════════════════════════════════════════════════════
BASE DE DATOS DE SALUD — Salud-Conecta AI (Granada, Nicaragua)
═══════════════════════════════════════════════════════════════
📌 VERSIÓN: 7.3.0
📌 ÚLTIMA ACTUALIZACIÓN: 2026-04-15
📌 CAMBIOS v7.3:
- Nuevos centros: 3 clínicas, 2 laboratorios, 4 farmacias
- Nueva categoría: LABORATORIOS integrada en el mapa
- Mejoras en la visualización de información completa (v7.2+)
📌 CAMBIOS v7.2:
- +80 medicamentos nuevos del PDF Comercial F.A (27/01/2026)
- Precios actualizados según lista vigente Laboratorio Ramos
- Nuevas categorías: Material médico, Dispositivos, Higiene
- Sinónimos ampliados para mejor búsqueda
═══════════════════════════════════════════════════════════════
*/

const VERSION_BASE_DATOS = '7.3.4';
const ULTIMA_ACTUALIZACION = '2026-03-25';

















// ═══════════════════════════════════════════════════════════════
//  FUNCIONES DE DISTANCIA (CANÓNICA — no duplicar en app.js)
// ═══════════════════════════════════════════════════════════════
function calcularDistancia(lat1, lng1, lat2, lng2) {
  const R = 6371000; // metros
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// ═══════════════════════════════════════════════════════════════
//  FUNCIONES DE BÚSQUEDA
// ═══════════════════════════════════════════════════════════════
function obtenerTodosLosCentros() {
  return [...HOSPITALES, ...CLINICAS, ...FARMACIAS, ...LABORATORIOS].filter(c => c.disponible);
}

function buscarCentrosPorCategoria(categoria) {
  return obtenerTodosLosCentros().filter(c => c.categoria === categoria);
}

function buscarCentrosPorBarrio(barrio) {
  return obtenerTodosLosCentros().filter(c =>
    c.barrio?.toLowerCase().includes(barrio.toLowerCase())
  );
}

function buscarCentrosCercanos(lat, lng, radioMetros = 2000) {
  return obtenerTodosLosCentros()
    .map(c => ({ ...c, distance: calcularDistancia(lat, lng, c.lat, c.lng) }))
    .filter(c => c.distance <= radioMetros)
    .sort((a, b) => a.distance - b.distance);
}

/**
 * Busca un medicamento por nombre, sinónimos o nombres comerciales.
 * v7.1: incluye búsqueda ampliada en campo `sinonimos` y normaliza tildes.
 */
function buscarMedicamento(nombre) {
  const results = buscarMultiplesMedicamentos(nombre);
  return results.length > 0 ? results[0] : null;
}

/**
 * Busca todos los medicamentos que coincidan con el término.
 */
function buscarMultiplesMedicamentos(nombre) {
  const lower = normalizar(nombre);
  if (lower.length < 3) return [];
  return MEDICAMENTOS.filter(m => {
    const n_es = normalizar(m.nombre_es);
    const n_en = normalizar(m.nombre_en);
    return n_es.includes(lower) || lower.includes(n_es) ||
           n_en.includes(lower) || lower.includes(n_en) ||
           m.nombres_comerciales.some(n => {
             const c = normalizar(n);
             return c.includes(lower) || lower.includes(c);
           }) ||
           (m.sinonimos && m.sinonimos.some(s => {
             const sn = normalizar(s);
             return sn.includes(lower) || lower.includes(sn);
           }));
  });
}

function obtenerTodosLosMedicamentos() { return MEDICAMENTOS; }

/**
 * buscarSintoma — v6: fuzzy matching + sinónimos.
 * Orden de prioridad:
 * 1. Coincidencia exacta en nombre
 * 2. Coincidencia en algún sinónimo
 * 3. El texto contiene el nombre del síntoma
 * 4. El nombre del síntoma está contenido en el texto
 */
function buscarSintoma(texto) {
  const results = buscarMultiplesSintomas(texto);
  return results.length > 0 ? results[0] : null;
}

/**
 * Busca todos los síntomas que coincidan con el término.
 */
function buscarMultiplesSintomas(texto) {
  const lower = normalizar(texto);
  if (lower.length < 3) return [];
  
  return SINTOMAS.filter(s => {
    const n = normalizar(s.nombre);
    const inName = n === lower || lower.includes(n) || n.includes(lower);
    const inSynonyms = s.sinonimos && s.sinonimos.some(sin => {
      const sn = normalizar(sin);
      return sn === lower || lower.includes(sn) || sn.includes(lower);
    });
    return inName || inSynonyms;
  });
}

function obtenerTodosLosSintomas() { return SINTOMAS; }

function obtenerMedicamentosEmbarazadas() {
  return MEDICAMENTOS.filter(m =>
    m.categoria.includes('Prenatal') ||
    m.categoria.includes('Embarazo') ||
    (m.embarazo && (m.embarazo.includes('Categoría A') || m.embarazo.includes('Categoría B')))
  );
}

function obtenerEmergencias() {
  return EMERGENCIAS.filter(e => e.disponible);
}

function obtenerEstadisticasBD() {
  return {
    version: VERSION_BASE_DATOS,
    ultima_actualizacion: ULTIMA_ACTUALIZACION,
    total_centros: obtenerTodosLosCentros().length,
    total_medicamentos: MEDICAMENTOS.length,
    total_sintomas: SINTOMAS.length,
    hospitales: HOSPITALES.length,
    clinicas: CLINICAS.length,
    farmacias: FARMACIAS.length,
    emergencias: EMERGENCIAS.length,
    barrios_cubiertos: BARRIOS_GRANADA.length
  };
}

// ─────────────────────────────────────────────
//  UTILIDAD INTERNA: normalizar texto (sin tildes, minúsculas)
// ─────────────────────────────────────────────
function normalizar(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // eliminar diacríticos
    .trim();
}

// ═══════════════════════════════════════════════════════════════
//  EXPORTS (para uso en Node.js / módulos)
// ═══════════════════════════════════════════════════════════════
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    VERSION_BASE_DATOS,
    ULTIMA_ACTUALIZACION,
    HOSPITALES,
    CLINICAS,
    FARMACIAS,
    LABORATORIOS,
    MEDICAMENTOS,
    SINTOMAS,
    EMERGENCIAS,
    BARRIOS_GRANADA,
    calcularDistancia,
    obtenerTodosLosCentros,
    buscarCentrosPorCategoria,
    buscarCentrosPorBarrio,
    buscarCentrosCercanos,
    buscarMedicamento,
    obtenerTodosLosMedicamentos,
    buscarSintoma,
    obtenerTodosLosSintomas,
    obtenerMedicamentosEmbarazadas,
    obtenerEmergencias,
    obtenerEstadisticasBD,
    normalizar
  };
}