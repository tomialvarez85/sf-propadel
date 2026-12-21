// Modo mantenimiento: con esto en true, todo el sitio público muestra
// /mantenimiento (con HTTP 503, para que Google no indexe esa página ni
// borre las existentes). Siguen funcionando /admin y /api (incluido el
// aviso de Payway). Para volver a abrir el sitio: poner false y deployar.
export const SITIO_EN_MANTENIMIENTO = false;

// Acceso para el dueño mientras el sitio está cerrado: entrar una vez a
// https://sf-propadel.com.ar/?acceso=<MAINTENANCE_ACCESS_KEY> deja una
// cookie en ese navegador y desde ahí ve el sitio normal (para probar
// compras, Payway, etc.). No es un secreto crítico — solo permite ver la
// tienda —, pero no lo compartas públicamente.
export const MAINTENANCE_ACCESS_KEY = "fjNx96mH8lRA";
export const MAINTENANCE_COOKIE = "sfp_acceso";
