import Link from 'next/link';
import { Badge, Button } from '../ui';
import { Wordmark } from './wordmark';

const NAV = ['Live now', 'Vehicles', 'Phones', 'Electronics', 'Art', 'How it works'] as const;

/**
 * The site header, which every public page wears.
 *
 * Two rows on a wide screen and one on a phone. The top strip is the thing most
 * auction sites leave out: how many sales are live and when the next one opens,
 * visible before you have clicked anything, because that is what makes a market
 * feel like a market rather than a catalogue.
 *
 * Nothing here navigates yet — the real routes arrive with the category and lot
 * pages later in milestone 7.
 */
export function SiteHeader({
  liveSales,
  nextSale,
  signedInAs,
}: {
  /** Omitted until a page has a real count; the strip is then left out. */
  liveSales?: number | undefined;
  nextSale?: string | undefined;
  signedInAs?: string | undefined;
}) {
  return (
    <header>
      {liveSales === undefined ? null : (
        <div
          className="border-b px-4 py-1.5 text-xs"
          style={{ borderColor: 'var(--border)', background: 'var(--surface-sunken)' }}
        >
          <div
            className="mx-auto flex max-w-6xl items-center justify-between gap-3"
            style={{ color: 'var(--muted)' }}
          >
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="oja-pulse inline-block size-1.5 rounded-full"
                style={{ background: 'var(--live)' }}
              />
              <span className="oja-numeric font-semibold" style={{ color: 'var(--foreground)' }}>
                {liveSales} sales live now
              </span>
            </span>
            {nextSale === undefined ? null : (
              <span className="hidden sm:inline">Next sale opens {nextSale} · Lagos time</span>
            )}
          </div>
        </div>
      )}

      <div
        className="border-b px-4"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <div className="mx-auto flex max-w-6xl items-center gap-4 py-3">
          <Link href="/" aria-label="Oja Live home">
            <Wordmark />
          </Link>

          <div className="hidden flex-1 md:block">
            <label className="sr-only" htmlFor="site-search">
              Search lots
            </label>
            <input
              id="site-search"
              type="search"
              placeholder="Search 1,480 lots — Corolla, iPhone, generator…"
              className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
              style={{
                borderColor: 'var(--border)',
                background: 'var(--surface-sunken)',
                color: 'var(--foreground)',
              }}
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            {signedInAs === undefined ? (
              <>
                <Link href="/sign-up" className="hidden sm:inline">
                  <Button variant="quiet">Create account</Button>
                </Link>
                <Link href="/sign-in">
                  <Button variant="secondary">Sign in</Button>
                </Link>
              </>
            ) : (
              <Link href="/account">
                <Button variant="secondary">{signedInAs}</Button>
              </Link>
            )}
          </div>
        </div>

        <nav
          className="mx-auto -mb-px flex max-w-6xl items-center gap-5 overflow-x-auto pb-2 text-sm"
          aria-label="Categories"
        >
          {NAV.map((item, index) => (
            <span
              key={item}
              className="shrink-0 font-medium"
              style={{ color: index === 0 ? 'var(--accent)' : 'var(--muted)' }}
            >
              {item}
            </span>
          ))}
          <span className="ml-auto hidden shrink-0 sm:inline">
            <Badge tone="accent">Sandbox demo</Badge>
          </span>
        </nav>
      </div>
    </header>
  );
}
