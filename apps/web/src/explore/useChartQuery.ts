/** Hook: runs a builder spec's query in the worker whenever the spec, dataset or filters change, and shapes the result. */
import { useEffect, useMemo, useState } from 'react';
import type { FieldDef, FilterClause, QueryResult } from '@chartmaker/contracts';
import { getEngine } from '../integration/engineClient';
import { effectiveHideEmpty, shapeResult, toQuerySpec, type BuilderSpec } from './model';

export function useChartQuery(
  spec: BuilderSpec,
  fields: readonly FieldDef[],
  datasetIds: string[],
  filters: FilterClause[],
): { result: QueryResult | null; error: string | null; loading: boolean } {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const query = useMemo(() => toQuerySpec(spec, fields, datasetIds, filters), [spec, fields, datasetIds, filters]);
  // The shaping options (hide empty categories) are part of the key: they change the result without the query.
  const key = `${JSON.stringify(query)}|${String(effectiveHideEmpty(spec, fields))}`;
  useEffect(() => {
    if (datasetIds.length === 0) {
      setResult(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      getEngine()
        .query(query)
        .then((r) => {
          if (cancelled) return;
          // Hidden zero categories, "Other" last, missing weeks noted (QA CM-12, CM-16).
          setResult(shapeResult(spec, r, fields));
          setError(null);
          setLoading(false);
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          setError(e instanceof Error ? e.message : String(e));
          setLoading(false);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // `key` is the serialised query.
  }, [key]);
  return { result, error, loading };
}
