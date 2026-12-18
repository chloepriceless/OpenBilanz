import { z } from 'zod'
export const features = {
  'booking-search': 'Jahresübergreifende Buchungssuche',
  'booking-templates': 'Buchungsvorlagen',
  'receipt-number': 'Belegnummer',
  'receipt-position': 'Belegposition',
  'journal-print': 'Journal als PDF',
  'accounts-print': 'Sachkonten als PDF',
  'light-blue-buttons': 'Hellblaue Schaltflächen',
  'light-pink-buttons': 'Rosa Warnschaltflächen',
  'bulk-delete-bookings': 'Mehrere offene Buchungen löschen',
  'persistent-context': 'Letzte Ansicht wiederherstellen',
}
export const dateFormats = [
  'dd.MM.yyyy',
  'yyyy-MM-dd',
  'dd/MM/yyyy',
  'MM/dd/yyyy',
  'dd-MM-yyyy',
] as const
export const encodings = [
  'auto',
  'utf-8',
  'windows-1252',
  'iso-8859-1',
  'utf-16le',
  'utf-16be',
] as const
export const preferences = z
  .object({
    features: z.record(z.enum(Object.keys(features) as (keyof typeof features)[]), z.boolean()),
    maxResults: z.int().min(1).max(10000),
    datevEncoding: z.enum(encodings),
    dateFormat: z.enum(dateFormats),
    customDates: z.boolean(),
  })
  .transform((o) => ({
    ...o,
    features: {
      ...o.features,
      'receipt-position': o.features['receipt-number'] && o.features['receipt-position'],
    },
  }))
export type Preferences = z.infer<typeof preferences>
export const defaults: Preferences = {
  features: {
    'booking-search': true,
    'booking-templates': true,
    'receipt-number': false,
    'receipt-position': false,
    'journal-print': true,
    'accounts-print': true,
    'light-blue-buttons': false,
    'light-pink-buttons': false,
    'bulk-delete-bookings': false,
    'persistent-context': false,
  },
  maxResults: 10,
  datevEncoding: 'auto',
  dateFormat: 'dd.MM.yyyy',
  customDates: false,
}
export const navigation = z.object({
  mandantId: z.string().min(1).max(256),
  abschlussId: z.string().min(1).max(256).nullable(),
  view: z.string().regex(/^[a-z]+$/),
})
export type Navigation = z.infer<typeof navigation>
