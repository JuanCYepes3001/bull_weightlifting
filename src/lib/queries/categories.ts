import { createClient } from "@/lib/supabase/server";
import type { Category, Gender } from "@/types";

/**
 * Categorías ordenadas por `position`.
 *
 * Con `gender` se devuelven las de ese género y las unisex: una categoría
 * general (Camisetas, Accesorios…) puede tener productos de hombre y de mujer;
 * el género de cada producto se filtra aparte en /products.
 *
 * `images` reúne la primera foto de cada producto activo y, al final, la imagen
 * propia de la categoría (si tiene), para que el carrusel del inicio las rote.
 */
export async function getCategories(gender?: Gender): Promise<Category[]> {
  const supabase = await createClient();

  let query = supabase
    .from("categories")
    .select("*")
    .order("position", { ascending: true });

  if (gender) query = query.or(`gender.eq.${gender},gender.eq.unisex`);

  const { data: cats, error } = await query;
  if (error) throw error;
  if (!cats?.length) return [];

  const { data: products } = await supabase
    .from("products")
    .select("category_id, created_at, product_images(url, position)")
    .in("category_id", cats.map((c) => c.id))
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  const productImages = new Map<string, string[]>();
  for (const p of (products ?? []) as Array<{
    category_id: string;
    product_images: Array<{ url: string; position: number }> | null;
  }>) {
    const first = [...(p.product_images ?? [])].sort((a, b) => a.position - b.position)[0];
    if (!first?.url) continue;
    const list = productImages.get(p.category_id) ?? [];
    list.push(first.url);
    productImages.set(p.category_id, list);
  }

  return cats.map((c) => {
    const images = [...(productImages.get(c.id) ?? []), ...(c.image_url ? [c.image_url] : [])];
    return { ...c, image_url: images[0] ?? null, images };
  }) as Category[];
}
