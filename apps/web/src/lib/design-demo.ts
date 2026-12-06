/**
 * Demo data for the design-direction page.
 *
 * This file exists so the design can be judged against something that looks
 * like Nigeria rather than lorem ipsum. Two things make it more than a mockup:
 *
 * - The category schema below goes through the **real** `parseSchemaDocument`,
 *   and the spec table, card summaries and filter rail are produced by the
 *   **real** `specTable`, `cardSummary` and `filterModel`. If the design page
 *   renders, the generation works.
 * - The quick-bid amounts come from the **real** `quickBidAmounts` in the bid
 *   engine, so the buttons show the increments a bidder would actually get.
 *
 * It is demo data and nothing imports it but the design page.
 */

import { naira } from '@ojalive/shared';
import { quickBidAmounts, type IncrementBand } from '@ojalive/bid-engine';
import {
  cardSummary,
  filterModel,
  parseSchemaDocument,
  specTable,
  type CategorySchemaDocument,
  type FilterModel,
  type SpecGroup,
} from '@ojalive/categories';
import type { LotCardModel } from '../components/auction/lot-card';

/** Typed by staff in the admin console, not by a developer. */
const vehicleSchemaDocument = {
  groups: [
    { key: 'identity', label: 'Vehicle identity' },
    { key: 'condition', label: 'Condition and history' },
    { key: 'paperwork', label: 'Paperwork' },
  ],
  fields: [
    {
      key: 'make',
      label: 'Make',
      group: 'identity',
      type: 'select',
      required: true,
      showOnCard: true,
      filterable: true,
      options: ['Toyota', 'Honda', 'Lexus', 'Mercedes-Benz', 'Hyundai'],
    },
    {
      key: 'model',
      label: 'Model',
      group: 'identity',
      type: 'text',
      required: true,
      showOnCard: true,
      validation: { maxLength: 40 },
    },
    {
      key: 'year',
      label: 'Year',
      group: 'identity',
      type: 'number',
      required: true,
      showOnCard: true,
      filterable: true,
      grouped: false,
      validation: { min: 1980, max: 2027, integer: true },
    },
    {
      key: 'vin',
      label: 'Chassis number',
      group: 'identity',
      type: 'text',
      sensitive: true,
      help: 'Seventeen characters, from the door frame',
      validation: { pattern: '^[A-HJ-NPR-Z0-9]{17}$', maxLength: 17 },
    },
    {
      key: 'mileage',
      label: 'Mileage',
      group: 'condition',
      type: 'number',
      unit: 'km',
      showOnCard: true,
      filterable: true,
      validation: { min: 0, max: 1_000_000, integer: true },
    },
    {
      key: 'transmission',
      label: 'Transmission',
      group: 'condition',
      type: 'select',
      filterable: true,
      options: ['Automatic', 'Manual'],
    },
    {
      key: 'accident_history',
      label: 'Accident history',
      group: 'condition',
      type: 'longtext',
      validation: { maxLength: 2_000 },
    },
    {
      key: 'customs_papers',
      label: 'Customs papers',
      group: 'paperwork',
      type: 'boolean',
      filterable: true,
    },
    {
      key: 'registered_state',
      label: 'Registered in',
      group: 'paperwork',
      type: 'select',
      filterable: true,
      options: ['Lagos', 'Abuja (FCT)', 'Rivers', 'Kano', 'Oyo'],
    },
  ],
};

export const vehicleSchema: CategorySchemaDocument = parseSchemaDocument(vehicleSchemaDocument);

export const vehicleFilters: readonly FilterModel[] = filterModel(vehicleSchema);

const featuredAttributes: Record<string, unknown> = {
  make: 'Toyota',
  model: 'Corolla LE',
  year: 2016,
  vin: 'JTDBR32E030123456',
  mileage: 128_400,
  transmission: 'Automatic',
  accident_history: 'Front bumper resprayed in 2022. No structural damage on inspection.',
  customs_papers: true,
  registered_state: 'Lagos',
};

export const featuredSpecs: readonly SpecGroup[] = specTable(vehicleSchema, featuredAttributes);

const bands: readonly IncrementBand[] = [
  { upToKobo: naira(1_000_000), stepKobo: naira(10_000) },
  { upToKobo: naira(20_000_000), stepKobo: naira(100_000) },
  { upToKobo: null, stepKobo: naira(500_000) },
];

export const featuredLot = {
  title: '2016 Toyota Corolla LE — Lagos, customs duty paid',
  priceKobo: naira(4_850_000),
  bidCount: 37,
  softCloseWindowMillis: 120_000,
  quickBidsKobo: quickBidAmounts({
    bidCount: 37,
    priceKobo: naira(4_850_000),
    startingPriceKobo: naira(2_000_000),
    bands,
  }),
  minimumKobo: naira(4_950_000),
  summary: cardSummary(vehicleSchema, featuredAttributes),
} as const;

/** Recent bids, as the lot page's activity list will show them. */
export const featuredActivity: readonly {
  readonly seq: number;
  readonly bidder: string;
  readonly amountKobo: bigint;
  readonly agoSeconds: number;
  readonly automatic: boolean;
}[] = [
  { seq: 37, bidder: 'Bidder 4412', amountKobo: naira(4_850_000), agoSeconds: 14, automatic: true },
  {
    seq: 36,
    bidder: 'Bidder 2098',
    amountKobo: naira(4_750_000),
    agoSeconds: 14,
    automatic: false,
  },
  { seq: 35, bidder: 'Bidder 4412', amountKobo: naira(4_700_000), agoSeconds: 96, automatic: true },
  {
    seq: 34,
    bidder: 'Bidder 7731',
    amountKobo: naira(4_600_000),
    agoSeconds: 96,
    automatic: false,
  },
];

/**
 * Lots for the listing grid. Times are expressed as "seconds from now" and
 * turned into instants by the page, so the countdowns are always sensible
 * however long after this was written the page is opened.
 */
const listing: readonly {
  readonly id: string;
  readonly title: string;
  readonly attributes: Record<string, unknown>;
  readonly priceNaira: number;
  readonly bidCount: number;
  readonly closesInSeconds: number;
  readonly live: boolean;
  readonly reserveMet: boolean | null;
}[] = [
  {
    id: 'lot-1',
    title: '2016 Toyota Corolla LE',
    attributes: { make: 'Toyota', model: 'Corolla LE', year: 2016, mileage: 128_400 },
    priceNaira: 4_850_000,
    bidCount: 37,
    closesInSeconds: 95,
    live: true,
    reserveMet: true,
  },
  {
    id: 'lot-2',
    title: '2014 Honda Accord EX-L',
    attributes: { make: 'Honda', model: 'Accord EX-L', year: 2014, mileage: 164_000 },
    priceNaira: 3_200_000,
    bidCount: 12,
    closesInSeconds: 1_880,
    live: true,
    reserveMet: false,
  },
  {
    id: 'lot-3',
    title: '2018 Lexus RX 350',
    attributes: { make: 'Lexus', model: 'RX 350', year: 2018, mileage: 92_300 },
    priceNaira: 18_400_000,
    bidCount: 54,
    closesInSeconds: 9_400,
    live: true,
    reserveMet: true,
  },
  {
    id: 'lot-4',
    title: '2012 Hyundai Elantra GLS',
    attributes: { make: 'Hyundai', model: 'Elantra GLS', year: 2012, mileage: 211_500 },
    priceNaira: 1_450_000,
    bidCount: 0,
    closesInSeconds: 176_000,
    live: false,
    reserveMet: null,
  },
];

export function listingLots(nowMillis: number): readonly LotCardModel[] {
  return listing.map((lot) => {
    const remainingMillis = lot.closesInSeconds * 1_000;
    return {
      id: lot.id,
      title: lot.title,
      summary: cardSummary(vehicleSchema, lot.attributes),
      priceKobo: naira(lot.priceNaira),
      bidCount: lot.bidCount,
      endsAtMillis: nowMillis + remainingMillis,
      remainingMillis,
      softCloseWindowMillis: 120_000,
      live: lot.live,
      reserveMet: lot.reserveMet,
    };
  });
}

/** The launch categories, for the home page's category grid. */
export const categoryTiles: readonly { readonly name: string; readonly lots: number }[] = [
  { name: 'Vehicles', lots: 142 },
  { name: 'Phones & tablets', lots: 318 },
  { name: 'Computers & laptops', lots: 204 },
  { name: 'Generators & machinery', lots: 76 },
  { name: 'Jewellery & watches', lots: 51 },
  { name: 'Art & collectibles', lots: 33 },
  { name: 'Corporate disposals', lots: 19 },
];
