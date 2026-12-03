"use client";

import type { ComponentProps } from "react";

import { InlineSelectCell } from "@/components/admin/inline-edit-cell";

/**
 * Celda de categoría de las listas de productos/usados. Con una sola
 * categoría se edita en línea como antes; con varias (principal +
 * adicionales) muestra todas y se cambian desde el formulario del producto,
 * porque el selector en línea solo maneja una.
 */
export function ProductCategoriesCell({
  extraNombres,
  ...props
}: ComponentProps<typeof InlineSelectCell> & { extraNombres: string[] }) {
  if (extraNombres.length === 0) return <InlineSelectCell {...props} />;

  const all = [props.valueLabel, ...extraNombres].join(", ");
  return (
    <span
      className="block truncate py-1"
      title={`${all} — para cambiarlas, editá el producto`}
    >
      {all}
    </span>
  );
}
