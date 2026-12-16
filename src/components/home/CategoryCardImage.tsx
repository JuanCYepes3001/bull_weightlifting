"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

const ROTATE_MS = 3500;

interface CategoryCardImageProps {
  images: string[];
  alt: string;
  /** Se muestra si ninguna imagen carga (o no hay ninguna). */
  fallback: React.ReactNode;
}

/**
 * Foto de una tarjeta del carrusel de categorías. Con varias fotos las rota con
 * un fundido; las que fallan al cargar (archivo borrado o mal nombrado en
 * storage) se descartan en vez de dejar la tarjeta en negro.
 */
export function CategoryCardImage({ images, alt, fallback }: CategoryCardImageProps) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [tick, setTick] = useState(0);

  const valid = images.filter((src) => !failed.has(src));
  const active = valid.length > 0 ? valid[tick % valid.length] : null;

  useEffect(() => {
    if (valid.length < 2) return;
    const id = setInterval(() => setTick((t) => t + 1), ROTATE_MS);
    return () => clearInterval(id);
  }, [valid.length]);

  if (!active) return <>{fallback}</>;

  return (
    <>
      {valid.map((src) => (
        <Image
          key={src}
          src={src}
          alt={src === active ? alt : ""}
          aria-hidden={src !== active}
          fill
          sizes="288px"
          draggable={false}
          onError={() => setFailed((prev) => new Set(prev).add(src))}
          className={`object-cover transition-[opacity,transform] duration-1000 group-hover:scale-105 ${
            src === active ? "opacity-60" : "opacity-0"
          }`}
        />
      ))}
    </>
  );
}
