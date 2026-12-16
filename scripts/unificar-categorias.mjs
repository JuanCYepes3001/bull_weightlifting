// scripts/unificar-categorias.mjs
// Unifica categorías duplicadas y renombra "Camisa*" → "Camiseta*" (2026-12-16).
//
//   node scripts/unificar-categorias.mjs          → simulación (no cambia nada)
//   node scripts/unificar-categorias.mjs --apply  → aplica los cambios
//
// Antes de aplicar guarda una copia de categorías, productos e imágenes en
// scripts/backups/ para poder revertir a mano.
//
// Las fotos se resuelven por el nombre exacto del producto
// ("{nombre} {COLOR}.jpeg", ver src/lib/storage.ts). Por eso, al renombrar un
// producto se COPIAN sus archivos al nombre nuevo (los viejos se conservan para
// que carritos guardados y enlaces antiguos sigan funcionando).
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, mkdirSync } from "fs";

const APPLY = process.argv.includes("--apply");
const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")];
    })
);
const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const BUCKET = "products";
const publicUrl = (file) =>
  `${env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${encodeURIComponent(file)}`;

function check(res, what) {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

// ── Estado actual ───────────────────────────────────────────
const categories = check(await supabase.from("categories").select("*"), "categorías");
const products = check(
  await supabase.from("products").select("id,name,slug,gender,category_id,product_images(id,url,position)"),
  "productos"
);
const files = check(await supabase.storage.from(BUCKET).list("", { limit: 1000 }), "storage").map((f) => f.name);

const catBySlug = (slug) => {
  const c = categories.find((c) => c.slug === slug);
  if (!c) throw new Error(`No existe la categoría con slug "${slug}"`);
  return c;
};
const optionalCat = (slug) => categories.find((c) => c.slug === slug);

const log = [];
const ops = [];
const plan = (msg, fn) => { log.push(msg); ops.push(fn); };

// ── 1. Fusiones de categorías ───────────────────────────────
// target: la categoría que se queda. sources: las que se vacían y se borran.
const MERGES = [
  { target: "sports-bras", sources: ["sportbras", "sports"],       name: "Sport-Bra",  slug: "sport-bra",  gender: "mujer"  },
  { target: "camisetas",   sources: ["camisas"],                   name: "Camisetas",  slug: "camisetas",  gender: "unisex" },
  { target: "busos",       sources: ["busos-compresion"],          name: "Buzos",      slug: "buzos",      gender: "unisex" },
  { target: "accesorios",  sources: ["wristbands", "bandanas"],    name: "Accesorios", slug: "accesorios", gender: "unisex" },
  { target: "tops",        sources: ["toptanks"],                  name: "Tops",       slug: "tops",       gender: "mujer"  },
];

for (const m of MERGES) {
  const target = catBySlug(m.target);
  plan(`Categoría "${target.name}" → "${m.name}" (slug ${m.slug}, ${m.gender})`, () =>
    supabase.from("categories").update({ name: m.name, slug: m.slug, gender: m.gender }).eq("id", target.id)
  );
  for (const slug of m.sources) {
    const src = optionalCat(slug);
    if (!src) continue;
    for (const p of products.filter((p) => p.category_id === src.id)) {
      plan(`  mover producto "${p.name}" de "${src.name}" a "${m.name}"`, () =>
        supabase.from("products").update({ category_id: target.id }).eq("id", p.id)
      );
    }
    plan(`  borrar categoría "${src.name}" (${src.slug})`, () =>
      supabase.from("categories").delete().eq("id", src.id)
    );
  }
}

// Shorts tiene short de hombre y de mujer → categoría general.
plan(`Categoría "Shorts" → unisex (contiene shorts de hombre y de mujer)`, () =>
  supabase.from("categories").update({ gender: "unisex" }).eq("id", catBySlug("shorts").id)
);

// Imagen fija de Accesorios: la bandana todavía no es un producto, así que su
// foto entra como imagen de la categoría y rota con la de las wristbands.
if (files.includes("BandanaDeportivaMujer.jpeg")) {
  plan(`Accesorios: imagen de categoría = BandanaDeportivaMujer.jpeg`, () =>
    supabase.from("categories").update({ image_url: publicUrl("BandanaDeportivaMujer.jpeg") }).eq("id", catBySlug("accesorios").id)
  );
}

// Orden del carrusel (las que no están en la lista quedan al final).
const ORDER = ["camisetas", "buzos", "sudaderas", "tops", "sport-bra", "crop-tops", "shorts", "licras", "leggings", "trusas", "accesorios"];
const slugAfterMerge = (c) => MERGES.find((m) => m.target === c.slug)?.slug ?? c.slug;
const deleted = new Set(MERGES.flatMap((m) => m.sources));
categories
  .filter((c) => !deleted.has(c.slug))
  .forEach((c) => {
    const idx = ORDER.indexOf(slugAfterMerge(c));
    const position = idx === -1 ? ORDER.length + 1 : idx + 1;
    if (c.position !== position) {
      plan(`  posición "${c.name}" ${c.position} → ${position}`, () =>
        supabase.from("categories").update({ position }).eq("id", c.id)
      );
    }
  });

// ── 2. Camisa → Camiseta (con copia de fotos) ──────────────
for (const p of products.filter((p) => p.name.startsWith("Camisa"))) {
  const newName = p.name.replace(/^Camisa/, "Camiseta");
  plan(`Producto "${p.name}" → "${newName}" (el slug /products/${p.slug} no cambia)`, () =>
    supabase.from("products").update({ name: newName }).eq("id", p.id)
  );
  for (const file of files.filter((f) => f.startsWith(`${p.name} `) || f.startsWith(`${p.name}.`))) {
    const newFile = newName + file.slice(p.name.length);
    if (files.includes(newFile)) continue;
    plan(`  copiar foto "${file}" → "${newFile}"`, () => supabase.storage.from(BUCKET).copy(file, newFile));
  }
  for (const img of p.product_images) {
    const file = decodeURIComponent(img.url.split("/").pop());
    if (!file.startsWith(p.name)) continue;
    const newFile = newName + file.slice(p.name.length);
    plan(`  imagen #${img.position}: ${file} → ${newFile}`, () =>
      supabase.from("product_images").update({ url: publicUrl(newFile) }).eq("id", img.id)
    );
  }
}

// ── 3. Enlaces de fotos rotos que sí tienen archivo ─────────
// Las filas de product_images apuntaban a nombres que no existen en el bucket
// ("SportBra Lila.jpeg" en vez de "Sport Bra LILA.jpeg"), por eso el carrusel
// no mostraba Sport Bra ni Shorts.
const URL_FIXES = {
  "SportBra Verde.jpeg": "Sport Bra VERDE.jpeg",
  "SportBra Lila.jpeg": "Sport Bra LILA.jpeg",
  "SportBra Negro.jpeg": "Sport Bra NEGRO.jpeg",
  "SportBra Rosado.jpeg": "Sport Bra ROSADO.jpeg",
  "ShortHombre Negro .jpeg": "Short Para Hombre NEGRO.jpeg",
};
for (const p of products) {
  for (const img of p.product_images) {
    const file = decodeURIComponent(img.url.split("/").pop());
    if (files.includes(file) || p.name.startsWith("Camisa")) continue;
    const match = files.includes(URL_FIXES[file]) ? URL_FIXES[file] : null;
    if (match) {
      plan(`Arreglar imagen de "${p.name}" #${img.position}: ${file} → ${match}`, () =>
        supabase.from("product_images").update({ url: publicUrl(match) }).eq("id", img.id)
      );
    } else {
      log.push(`(sin archivo) "${p.name}" #${img.position}: ${file} — hay que subir la foto`);
    }
  }
}

// ── Ejecutar ────────────────────────────────────────────────
console.log(log.join("\n"));
if (!APPLY) {
  console.log(`\nSimulación: ${ops.length} cambios. Usa --apply para aplicarlos.`);
  process.exit(0);
}

mkdirSync("scripts/backups", { recursive: true });
const backup = `scripts/backups/categorias-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(backup, JSON.stringify({ categories, products, files }, null, 2));
console.log(`\nCopia de seguridad: ${backup}`);

for (const [i, op] of ops.entries()) {
  const res = await op();
  if (res?.error) throw new Error(`Falló "${log.filter((l) => !l.startsWith("(sin"))[i]}": ${res.error.message}`);
}
console.log(`Aplicados ${ops.length} cambios.`);
