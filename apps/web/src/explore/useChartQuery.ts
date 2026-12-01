/** Hook: runs a builder spec's query in the worker whenever the spec, dataset or filters change. */
import { useEffect, useMemo, useState } from 'react';
import type { FieldDef, FilterClause, QueryResult } from '@chartmaker/contracts';
import { getEngine } from '../integration/engineClient';
import { toQuerySpec, type BuilderSpec } from './model';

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
  const key = JSON.stringify(query);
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
          setResult(r);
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
