/**
 * The two views that are generated rather than written: the specification
 * table on a lot page, and the filter rail on a category page.
 *
 * Neither component knows what a VIN, an IMEI or a stitch type is. They take
 * `SpecGroup[]` and `FilterModel[]` straight from `@ojalive/categories`, which
 * built them from the category's own published schema document. Add
 * "Industrial Sewing Machines" in the admin console on a Tuesday and these
 * render it on Tuesday.
 */

import type { FilterModel, SpecGroup } from '@ojalive/categories';
import { Badge } from '../ui';

export function SpecTable({ groups }: { groups: readonly SpecGroup[] }) {
  if (groups.length === 0) {
    return (
      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        No specifications recorded for this lot.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.key}>
          <h3
            className="mb-2 text-xs font-semibold tracking-widest uppercase"
            style={{ color: 'var(--muted)' }}
          >
            {group.label}
          </h3>
          <dl className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {group.rows.map((row) => (
              <div key={row.key} className="flex items-baseline justify-between gap-6 py-2">
                <dt className="text-sm" style={{ color: 'var(--muted)' }}>
                  {row.label}
                </dt>
                <dd className="oja-numeric text-right text-sm font-medium">
                  {row.value}
                  {row.unit === null ? null : (
                    <span style={{ color: 'var(--muted)' }}> {row.unit}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

/**
 * The filter rail.
 *
 * Each filter is drawn in the style the schema asked for — chips for choices,
 * a range for numbers and dates, a toggle for a yes/no. Interactivity and the
 * query-string round trip come with the real category page; what is being
 * shown here is that the controls themselves are derived, not hand-built.
 */
export function FilterRail({ filters }: { filters: readonly FilterModel[] }) {
  return (
    <div className="flex flex-col gap-6">
      {filters.map((filter) => (
        <fieldset key={filter.key}>
          <legend className="text-sm font-semibold">
            {filter.label}
            {filter.unit === null ? null : (
              <span style={{ color: 'var(--muted)' }}> ({filter.unit})</span>
            )}
          </legend>

          <div className="mt-2">
            {filter.style === 'chips' ? (
              <div className="flex flex-wrap gap-2">
                {filter.options.map((option) => (
                  <Badge key={option} tone="neutral">
                    {option}
                  </Badge>
                ))}
              </div>
            ) : filter.style === 'select' ? (
              <div
                className="rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
              >
                Any {filter.label.toLowerCase()}
              </div>
            ) : filter.style === 'toggle' ? (
              <div className="flex gap-2">
                <Badge tone="neutral">Any</Badge>
                <Badge tone="neutral">Yes</Badge>
                <Badge tone="neutral">No</Badge>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }}>
                <span
                  className="oja-numeric rounded-xl border px-3 py-2"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {filter.min === null ? 'From' : filter.min.toLocaleString('en-NG')}
                </span>
                <span aria-hidden="true">–</span>
                <span
                  className="oja-numeric rounded-xl border px-3 py-2"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {filter.max === null ? 'To' : filter.max.toLocaleString('en-NG')}
                </span>
              </div>
            )}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
