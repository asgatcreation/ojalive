/**
 * The wordmark.
 *
 * "Ojà" is a Yoruba word for market, and it keeps its grave accent everywhere —
 * which is why the font subsets in `globals.css` include `latin-ext`. The dot
 * is the only logo this site has: a live market has a pulse, so the mark does
 * too, and it stops pulsing nowhere because there is always a sale running.
 */
export function Wordmark({ size = 'normal' }: { size?: 'normal' | 'large' }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="oja-pulse inline-block rounded-full"
        style={{
          background: 'var(--live)',
          width: size === 'large' ? '0.6rem' : '0.45rem',
          height: size === 'large' ? '0.6rem' : '0.45rem',
        }}
      />
      <span
        className={`font-display font-bold ${size === 'large' ? 'text-2xl' : 'text-xl'}`}
        style={{ letterSpacing: '-0.02em' }}
      >
        Ojà Live
      </span>
    </span>
  );
}
