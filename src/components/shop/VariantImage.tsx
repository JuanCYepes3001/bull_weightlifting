"use client";

import { useMemo } from "react";
import { getProductImageCandidates } from "@/lib/storage";
import { ProductImage } from "./ProductImage";

interface VariantImageProps {
  productName: string;
  color: string;
  /** Foto general del producto, si no hay una del color. */
  fallbackUrl: string | null;
  sizes: string;
}

export function VariantImage({ productName, color, fallbackUrl, sizes }: VariantImageProps) {
  // Memo: ProductImage reinicia la búsqueda cuando cambia la lista
  const candidates = useMemo(
    () => [
      ...(color ? getProductImageCandidates(productName, color) : []),
      ...(fallbackUrl ? [fallbackUrl] : []),
    ],
    [productName, color, fallbackUrl]
  );
  return (
    <ProductImage
      candidates={candidates}
      alt={`${productName} ${color}`.trim()}
      sizes={sizes}
      className="object-contain"
      placeholderTextClassName="font-heading text-crimson/20 text-sm select-none"
    />
  );
}
