import { check, type Action } from '../core/schema.ts'
export type Role = 'read' | 'draft' | 'approve' | 'owner'
export type Actor = { name: string; tenant: string; role: Role; accessId?: string }
export const roles: Role[] = ['read', 'draft', 'approve', 'owner']
export function authorize(actor: Actor, required: Role) {
  check(
    roles.includes(required) &&
      roles.includes(actor.role) &&
      roles.indexOf(actor.role) >= roles.indexOf(required),
    'Keine Berechtigung'
  )
}
export function needed(a: Action): Role {
  switch (a.type) {
    case 'prepareBank':
    case 'booking':
    case 'invoice':
    case 'bank':
    case 'rule':
      return 'draft'
    case 'yearFile':
    case 'mailTemplate':
    case 'smallBusiness':
    case 'vatSettings':
    case 'fileVat':
    case 'profile':
    case 'finalizeMonth':
    case 'reopenMonth':
      return 'owner'
    case 'purchase':
    case 'receivePurchase':
    case 'cancelPurchase':
    case 'countStock':
    case 'allocate':
    case 'movement':
    case 'minimum':
    case 'drive':
    case 'cancelDrive':
    case 'ignoreHint':
    case 'learnedBatch':
    case 'importArticles':
    case 'importContacts':
    case 'numbering':
    case 'quoteStatus':
    case 'dispatch':
    case 'timeAccount':
    case 'timeEvent':
    case 'removeTimeEvent':
    case 'removeTimeAccount':
    case 'job':
    case 'startTimer':
    case 'tickTimer':
    case 'discardTimer':
    case 'recordJob':
    case 'costJob':
    case 'removeJobItem':
    case 'billJob':
    case 'pricing':
    case 'quote':
    case 'convertQuote':
    case 'article':
    case 'archiveArticle':
    case 'invoicePlan':
    case 'pauseInvoicePlan':
    case 'prepareInvoices':
    case 'contact':
    case 'archiveContact':
    case 'stationery':
    case 'issue':
    case 'scenario':
    case 'removeScenario':
    case 'pauseRule':
    case 'moveRule':
    case 'task':
    case 'setDone':
    case 'series':
    case 'pauseSeries':
    case 'schedule':
    case 'asset':
    case 'depreciate':
    case 'disposeWrittenOff':
    case 'unregisterAsset':
    case 'undoPayment':
    case 'linkProofs':
    case 'undoMatch':
    case 'partialPayment':
    case 'settlePayment':
    case 'cancelInvoice':
    case 'autoReconcile':
    case 'reconcile':
    case 'reverseEntry':
    case 'approve':
    case 'reject':
    case 'verifyReceiptText':
    case 'documents':
    case 'document':
    case 'item':
    case 'link':
    case 'payment':
    case 'match':
    case 'remind':
    case 'closeMonth':
      return 'approve'
    default: {
      a satisfies never
      throw Error('Aktion nicht freigegeben')
    }
  }
}
