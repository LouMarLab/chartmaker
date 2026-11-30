/** Hook: faceted counts for the filter panel, re-queried (debounced) when filters or the dataset change. */
import { useEffect, useState } from 'react';
import type { CanonicalTableName, FacetCounts, FilterClause } from '@chartmaker/contracts';
import { facetsFor } from '../integration/engineClient';

/** Facet counts keyed by field. */
export function useFacets(
  datasetId: string | null,
  table: CanonicalTableName,
  fields: string[],
  filters: FilterClause[],
  revision = 0,
  delayMs = 80,
): { facets: Record<string, FacetCounts>; loading: boolean } {
  const [facets, setFacets] = useState<Record<string, FacetCounts>>({});
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify([datasetId, table, fields, filters, revision]);
  useEffect(() => {
    if (!datasetId || fields.length === 0) {
      setFacets({});
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      facetsFor({ datasetIds: [datasetId], table, fields, filters, maxValues: 500 })
        .then((list) => {
          if (cancelled) return;
          setFacets(Object.fromEntries(list.map((f) => [f.field, f])));
          setLoading(false);
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // `key` captures every input (arrays are compared by value).
  }, [key]);
  return { facets, loading };
}
