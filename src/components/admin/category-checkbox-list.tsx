"use client";

import { Checkbox } from "@/components/ui/checkbox";
import type { CategoryOption } from "@/lib/admin-categories";
import { cn } from "@/lib/utils";

/** Árbol de categorías aplanado: cada padre seguido de sus hijas (alfabético). */
export function orderCategoryTree(
  categories: CategoryOption[],
): (CategoryOption & { depth: number })[] {
  const byParent = new Map<string | null, CategoryOption[]>();
  for (const category of categories) {
    const key =
      category.parentId && categories.some((c) => c.id === category.parentId)
        ? category.parentId
        : null;
    byParent.set(key, [...(byParent.get(key) ?? []), category]);
  }

  const result: (CategoryOption & { depth: number })[] = [];
  const visit = (parentId: string | null, depth: number) => {
    const children = [...(byParent.get(parentId) ?? [])].sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es"),
    );
    for (const child of children) {
      result.push({ ...child, depth });
      visit(child.id, depth + 1);
    }
  };
  visit(null, 0);
  return result;
}

/**
 * Selección múltiple de categorías con casillas. `value` siempre sale
 * ordenado según el árbol: el primero es el que se guarda como categoría
 * principal del producto (Product.categoryId) y el resto como adicionales.
 */
export function CategoryCheckboxList({
  categories,
  value,
  onChange,
  invalid,
}: {
  categories: CategoryOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  invalid?: boolean;
}) {
  const ordered = orderCategoryTree(categories);
  const selected = new Set(value);

  function toggle(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    onChange(ordered.filter((c) => next.has(c.id)).map((c) => c.id));
  }

  return (
    <div
      className={cn(
        "border-input max-h-64 overflow-y-auto rounded-lg border px-3 py-2",
        invalid && "border-destructive",
      )}
    >
      {ordered.length === 0 ? (
        <p className="text-muted-foreground py-1 text-sm">
          No hay categorías cargadas.
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {ordered.map((category) => (
            <li
              key={category.id}
              style={{ paddingLeft: `${category.depth * 1.25}rem` }}
            >
              <label className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm">
                <Checkbox
                  checked={selected.has(category.id)}
                  onCheckedChange={(checked) =>
                    toggle(category.id, checked === true)
                  }
                />
                <span className={cn(category.depth === 0 && "font-medium")}>
                  {category.nombre}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
