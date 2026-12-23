/** Supabase's default "Max rows" setting. Longer results are cut off here without an error. */
export const MAX_ROWS_PER_REQUEST = 1000;

interface PageResult<Row, QueryError> {
  data: Row[] | null;
  error: QueryError | null;
}

interface PageableQuery<Row, QueryError> {
  range(from: number, to: number): PromiseLike<PageResult<Row, QueryError>>;
}

/**
 * Reads every row a query matches, one page at a time. `buildQuery` must end in an order that is
 * unique per row (add `.order("id")` as a tie-breaker), or rows can repeat or go missing between
 * pages. A failed page fails the whole read, so callers never mistake part of the data for all of it.
 */
export async function fetchAllRows<Row, QueryError>(
  buildQuery: () => PageableQuery<Row, QueryError>
): Promise<PageResult<Row, QueryError>> {
  const rows: Row[] = [];

  for (;;) {
    const { data, error } = await buildQuery().range(rows.length, rows.length + MAX_ROWS_PER_REQUEST - 1);
    if (error) return { data: null, error };

    const page = data ?? [];
    for (const row of page) rows.push(row);
    if (page.length < MAX_ROWS_PER_REQUEST) return { data: rows, error: null };
  }
}
