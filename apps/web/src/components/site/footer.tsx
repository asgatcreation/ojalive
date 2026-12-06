import { Wordmark } from './wordmark';

const COLUMNS = [
  { heading: 'Buy', links: ['Live now', 'Closing soon', 'How bidding works', 'Deposits'] },
  { heading: 'Sell', links: ['Consign a lot', 'Fees', 'Valuations'] },
  { heading: 'Ojà Live', links: ['About', 'Status', 'Contact'] },
] as const;

/**
 * The footer, which carries the one disclosure this project must always make:
 * it runs on sandbox payment keys with demo data, and says so in public rather
 * than in a README nobody opens.
 */
export function SiteFooter() {
  return (
    <footer
      className="border-t px-4 py-10"
      style={{ borderColor: 'var(--border)', background: 'var(--surface-sunken)' }}
    >
      <div className="mx-auto grid max-w-6xl gap-8 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-3">
          <Wordmark />
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Live online auctions across Nigeria. Every lot has a real closing time, and a bid in the
            last two minutes extends it.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.heading}>
            <p className="text-xs font-semibold tracking-widest uppercase">{column.heading}</p>
            <ul className="mt-3 flex flex-col gap-2 text-sm" style={{ color: 'var(--muted)' }}>
              {column.links.map((link) => (
                <li key={link}>{link}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div
        className="mx-auto mt-8 max-w-6xl border-t pt-6 text-xs"
        style={{ borderColor: 'var(--border)', color: 'var(--muted)' }}
      >
        A portfolio build by Akanji Oluwaseun Gabriel. Sandbox payment keys and demo lots only — no
        real money moves and no real bid is placed here.
      </div>
    </footer>
  );
}
