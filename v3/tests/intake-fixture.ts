export const xmlBill = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">
 <ID>OB-114477</ID><IssueDate>2026-03-10</IssueDate><DueDate>2026-04-02</DueDate>
 <InvoiceTypeCode>380</InvoiceTypeCode><DocumentCurrencyCode>EUR</DocumentCurrencyCode>
 <AccountingSupplierParty><Party><PartyLegalEntity><RegistrationName>Testlieferant Nord</RegistrationName></PartyLegalEntity></Party></AccountingSupplierParty>
 <LegalMonetaryTotal><TaxExclusiveAmount currencyID="EUR">100.00</TaxExclusiveAmount><TaxInclusiveAmount currencyID="EUR">119.00</TaxInclusiveAmount><PayableAmount currencyID="EUR">109.00</PayableAmount></LegalMonetaryTotal>
</Invoice>`
export const eml = Buffer.from(
  [
    'From: Sender <bill@example.org>',
    'Subject: Rechnung zur Lieferung',
    'Content-Type: multipart/mixed; boundary=example',
    '',
    '--example',
    'Content-Type: application/xml',
    'Content-Disposition: attachment; filename="rechnung.xml"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(xmlBill).toString('base64'),
    '--example--',
    '',
  ].join('\r\n')
)
