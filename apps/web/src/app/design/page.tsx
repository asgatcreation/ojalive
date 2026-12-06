import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { formatLagos, formatNaira, naira } from '@ojalive/shared';
import { Badge, Button, Card, SectionHeading, Stat } from '../../components/ui';
import { Countdown } from '../../components/auction/countdown';
import { BidPanel } from '../../components/auction/bid-panel';
import { LotCard } from '../../components/auction/lot-card';
import { FilterRail, SpecTable } from '../../components/auction/generated';
import { SiteHeader } from '../../components/site/header';
import { SiteFooter } from '../../components/site/footer';
import { Wordmark } from '../../components/site/wordmark';
import {
  categoryTiles,
  featuredActivity,
  featuredLot,
  featuredSpecs,
  listingLots,
  vehicleFilters,
} from '../../lib/design-demo';

export const metadata: Metadata = {
  title: 'Visual direction',
  robots: { index: false, follow: false },
};

/**
 * The countdowns must be relative to the moment the page is requested, not to
 * the moment it was built, so this page is rendered per request.
 */
export const dynamic = 'force-dynamic';

/**
 * A screen, framed.
 *
 * The three screens below are shown as whole pages — with the real header on
 * top and, where it matters, the real footer at the bottom — rather than as
 * fragments in a card. A header, a nav and a search box are most of what a
 * visitor sees before they look at anything else, so a direction that leaves
 * them out is not a direction yet.
 */
function Screen({
  label,
  title,
  note,
  children,
}: {
  label: string;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-4">
        <p
          className="text-xs font-semibold tracking-widest uppercase"
          style={{ color: 'var(--accent)' }}
        >
          {label}
        </p>
        <h2 className="font-display mt-1 text-2xl font-bold">{title}</h2>
        <p className="mt-1 max-w-3xl text-sm" style={{ color: 'var(--muted)' }}>
          {note}
        </p>
      </div>
      <div
        className="overflow-hidden border shadow-sm"
        style={{
          borderColor: 'var(--border)',
          borderRadius: 'var(--radius-lg)',
          background: 'var(--background)',
        }}
      >
        {children}
      </div>
    </section>
  );
}

/** The thin "you are here" line a category and a lot page both carry. */
function Crumbs({ parts }: { parts: readonly string[] }) {
  return (
    <p className="text-xs" style={{ color: 'var(--muted)' }}>
      {parts.join('  ›  ')}
    </p>
  );
}

export default function DesignPage() {
  const now = Date.now();
  const lots = listingLots(now);
  const featuredEndsAt = now + 95_000;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-16 px-4 py-12">
      <header className="flex flex-col gap-4">
        <Wordmark size="large" />
        <h1 className="font-display max-w-3xl text-4xl font-bold sm:text-5xl">
          How the site will look
        </h1>
        <p className="max-w-2xl text-lg" style={{ color: 'var(--muted)' }}>
          Three whole screens, then the system they are built from. Headlines are set in a serif
          because an auction house is an old institution and should sound like one; every figure is
          set in Inter with tabular numerals, because a price and a countdown must not shift the
          layout while you are reading them. Switch your phone or laptop between light and dark: the
          accent moves from green to gold, since deep green on near-black loses its confidence and
          gold is already the colour of the money.
        </p>
      </header>

      {/* ------------------------------------------------------------------ */}
      <Screen
        label="Screen one"
        title="Home"
        note="What a bidder sees first: how much is live right now, what is closing soonest, and
          nothing else competing for the same attention."
      >
        <SiteHeader liveSales={14} nextSale="tomorrow, 10:00" />

        <div className="oja-wash border-b px-4 py-12" style={{ borderColor: 'var(--border)' }}>
          <div className="mx-auto flex max-w-6xl flex-col gap-6">
            <h2 className="font-display max-w-3xl text-3xl leading-tight font-bold sm:text-5xl">
              Bid live on everything valuable, across Nigeria.
            </h2>
            <p className="max-w-xl text-lg" style={{ color: 'var(--muted)' }}>
              Vehicles, phones, generators, art and corporate disposals. Every lot has a real
              closing time, and a bid in the last two minutes extends it — so nobody wins by being
              faster at the very last second.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button>Browse live lots</Button>
              <Button variant="secondary">How bidding works</Button>
            </div>
            <dl className="mt-2 grid max-w-xl grid-cols-3 gap-6">
              {[
                ['Lots live', '1,480'],
                ['Sold this month', '₦412m'],
                ['Average bids a lot', '31'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dd className="oja-numeric text-2xl font-extrabold tracking-tight">{value}</dd>
                  <dt className="text-xs" style={{ color: 'var(--muted)' }}>
                    {label}
                  </dt>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-10">
          <div>
            <SectionHeading hint="Written by staff in the admin console, not by a developer">
              Browse by category
            </SectionHeading>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {categoryTiles.map((tile) => (
                <div
                  key={tile.name}
                  className="rounded-xl border p-3"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                >
                  <p className="text-sm font-semibold">{tile.name}</p>
                  <p className="oja-numeric text-xs" style={{ color: 'var(--muted)' }}>
                    {tile.lots} lots
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <SectionHeading hint="Closing soonest first">Closing soon</SectionHeading>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {lots.map((lot) => (
                <LotCard key={lot.id} lot={lot} />
              ))}
            </div>
          </div>
        </div>

        <SiteFooter />
      </Screen>

      {/* ------------------------------------------------------------------ */}
      <Screen
        label="Screen two"
        title="A category"
        note="Every control in the rail was produced by filterModel() from the category's own
          published schema. Nothing in the web app knows what a vehicle is."
      >
        <SiteHeader liveSales={14} nextSale="tomorrow, 10:00" />

        <div className="mx-auto max-w-6xl px-4 py-8">
          <Crumbs parts={['Home', 'Vehicles']} />
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-3xl font-bold">Vehicles</h2>
              <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
                <span className="oja-numeric">142</span> lots · 38 closing today
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary">Sort: closing soonest</Button>
              <Button variant="quiet">Save this search</Button>
            </div>
          </div>

          <div className="mt-8 grid gap-10 lg:grid-cols-[16rem_1fr]">
            <aside>
              <div
                className="rounded-xl border p-4"
                style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
              >
                <p className="mb-4 text-xs font-semibold tracking-widest uppercase">Refine</p>
                <FilterRail filters={vehicleFilters} />
              </div>
              <p className="mt-4 text-xs" style={{ color: 'var(--muted)' }}>
                Add “Industrial Sewing Machines” in the admin console on a Tuesday and this rail
                renders it on Tuesday.
              </p>
            </aside>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {lots.map((lot) => (
                <LotCard key={lot.id} lot={lot} />
              ))}
            </div>
          </div>
        </div>
      </Screen>

      {/* ------------------------------------------------------------------ */}
      <Screen
        label="Screen three"
        title="A lot"
        note="The screen the whole project is for. The price and the time left are the two loudest
          things on it, in that order, and both sit above the fold on a phone."
      >
        <SiteHeader liveSales={14} nextSale="tomorrow, 10:00" />

        <div className="mx-auto max-w-6xl px-4 py-8">
          <Crumbs parts={['Home', 'Vehicles', 'Lot 14']} />

          <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display max-w-2xl text-3xl font-bold">{featuredLot.title}</h2>
              <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
                Lot 14 · Lagos Vehicle Sale · closes {formatLagos(featuredEndsAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone="live" dot>
                Live
              </Badge>
              <Button variant="secondary">Watch</Button>
            </div>
          </div>

          {/*
            The price band. On a phone this is the first thing under the title,
            which is the point: a bidder arriving from a shared link wants the
            price and the time left before anything else.
          */}
          <div
            className="oja-wash mt-6 flex flex-wrap items-end justify-between gap-6 border p-5"
            style={{ borderColor: 'var(--border)', borderRadius: 'var(--radius-lg)' }}
          >
            <Stat label="Current bid">
              <p className="oja-numeric text-4xl font-extrabold tracking-tight sm:text-5xl">
                {formatNaira(featuredLot.priceKobo)}
              </p>
              <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
                <span className="oja-numeric">{featuredLot.bidCount}</span> bids · reserve met
              </p>
            </Stat>
            <Stat label="Closes in">
              <Countdown
                endsAtMillis={featuredEndsAt}
                initialRemainingMillis={featuredEndsAt - now}
                softCloseWindowMillis={featuredLot.softCloseWindowMillis}
                size="large"
              />
            </Stat>
          </div>

          {/*
            Three cells, in the order a phone should read them: the photography,
            then the bid panel, then the specification. On a wide screen the
            bid column moves to the right and spans both rows, so the panel is
            beside the photographs rather than below them.
          */}
          <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-6 lg:col-start-1 lg:row-start-1">
              {/* Lot photography arrives with the seller console in milestone 9;
                  until then the slots are held so the layout is the real one. */}
              <div
                className="flex aspect-[4/3] items-center justify-center rounded-xl"
                style={{ background: 'var(--surface-sunken)', color: 'var(--muted)' }}
              >
                <span className="text-xs tracking-widest uppercase">Lot photography</span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {[0, 1, 2, 3, 4].map((index) => (
                  <div
                    key={index}
                    className="aspect-square rounded-lg border"
                    style={{ background: 'var(--surface-sunken)', borderColor: 'var(--border)' }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <BidPanel
                priceKobo={featuredLot.priceKobo}
                minimumKobo={featuredLot.minimumKobo}
                quickBidsKobo={featuredLot.quickBidsKobo}
                bidCount={featuredLot.bidCount}
                reserve="met"
                showCurrentBid={false}
              />

              <Card>
                <SectionHeading hint="Newest first">Bidding</SectionHeading>
                <ol className="flex flex-col gap-2">
                  {featuredActivity.map((entry) => (
                    <li
                      key={entry.seq}
                      className="flex items-baseline justify-between gap-3 text-sm"
                    >
                      <span className="flex items-baseline gap-2">
                        <span style={{ color: 'var(--muted)' }}>{entry.bidder}</span>
                        {entry.automatic ? (
                          <span className="text-xs" style={{ color: 'var(--muted)' }}>
                            automatic
                          </span>
                        ) : null}
                      </span>
                      <span className="oja-numeric font-semibold">
                        {formatNaira(entry.amountKobo)}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
                  Two bids share a timestamp because one is the automatic response to the other —
                  the proxy bidding the engine already does.
                </p>
              </Card>

              <Card>
                <SectionHeading>If you win</SectionHeading>
                <dl className="flex flex-col gap-2 text-sm">
                  {[
                    ['Hammer price', formatNaira(featuredLot.priceKobo)],
                    ["Buyer's premium (7.5%)", formatNaira(naira(363_750))],
                    ['VAT on premium (7.5%)', formatNaira(naira(27_281))],
                    ['Refundable deposit to bid', formatNaira(naira(100_000))],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-4">
                      <dt style={{ color: 'var(--muted)' }}>{label}</dt>
                      <dd className="oja-numeric font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
                  Shown before you bid, not after you win.
                </p>
              </Card>
            </div>

            <Card className="lg:col-start-1 lg:row-start-2">
              <SectionHeading hint="Generated from the category schema">
                Specification
              </SectionHeading>
              <SpecTable groups={featuredSpecs} />
              <p className="mt-4 text-xs" style={{ color: 'var(--muted)' }}>
                The chassis number is masked here and everywhere else, because the schema marked it
                sensitive. No page had to remember to do that.
              </p>
            </Card>
          </div>
        </div>

        <SiteFooter />
      </Screen>

      {/* ------------------------------------------------------------------ */}
      <section>
        <SectionHeading hint="The semantic layer. Components never touch the raw palette.">
          The system
        </SectionHeading>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { name: 'Accent', token: 'var(--accent)', note: 'Trust, navigation, primary action' },
            { name: 'Live / money', token: 'var(--live)', note: 'Prices and the live state' },
            { name: 'Urgent', token: 'var(--urgent)', note: 'Only inside the soft-close window' },
            { name: 'Surface', token: 'var(--surface-sunken)', note: 'Cards, inputs, rails' },
          ].map((swatch) => (
            <Card key={swatch.name} padded={false}>
              <div className="h-16 w-full" style={{ background: swatch.token }} />
              <div className="p-3">
                <p className="text-sm font-semibold">{swatch.name}</p>
                <p className="text-xs" style={{ color: 'var(--muted)' }}>
                  {swatch.note}
                </p>
              </div>
            </Card>
          ))}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Card>
            <p className="text-xs font-semibold tracking-widest uppercase">Headlines — Fraunces</p>
            <p className="font-display mt-2 text-3xl font-bold">Bid live on everything valuable</p>
            <p className="font-display mt-1 text-xl">Lagos Vehicle Sale, Thursday 10:00</p>
          </Card>
          <Card>
            <p className="text-xs font-semibold tracking-widest uppercase">Figures — Inter</p>
            <p className="oja-numeric mt-2 text-3xl font-extrabold tracking-tight">₦4,850,000</p>
            <p className="oja-numeric mt-1 text-xl font-bold">00:01:35</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
              Tabular, so neither one jitters as it changes.
            </p>
          </Card>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Badge tone="live" dot>
            Live
          </Badge>
          <Badge tone="accent">You lead</Badge>
          <Badge tone="urgent" dot>
            Closing
          </Badge>
          <Badge tone="neutral">Reserve not met</Badge>
          <Button>Place bid</Button>
          <Button variant="secondary">Watch</Button>
          <Button variant="quiet">Share</Button>
        </div>
      </section>

      <footer className="text-sm" style={{ color: 'var(--muted)' }}>
        Demo data. Sandbox keys only. Nothing on this page places a real bid.
      </footer>
    </main>
  );
}
