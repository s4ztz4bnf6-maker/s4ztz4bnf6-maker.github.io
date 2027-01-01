const readEInvoice=function readEInvoice(xml, lang = "de") {
  const T = (de, en) => lang === "en" ? en : de;
  xml = String(xml).replace(/^\uFEFF/, "");
  if (!xml.trim())
    throw Error(T("Die Datei ist leer.", "The file is empty."));
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw Error(T("Die Datei enth\xE4lt Anweisungen, die in einer E-Rechnung nichts zu suchen haben. Wir lesen sie deshalb nicht. Fragen Sie beim Absender nach.", "The file contains instructions that do not belong in an e-invoice, so we do not read it. Please ask the sender."));
  const broken = () => {
    throw Error(T("Die Datei ist besch\xE4digt oder keine XML-Datei.", "The file is damaged or not an XML file."));
  }, chars = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }, plain = (t) => t.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (a, d, h, n) => {
    const c = d ? +d : h ? parseInt(h, 16) : 0;
    return n ? chars[n] ?? a : c > 0 && c <= 1114111 ? String.fromCodePoint(c) : "";
  }), top = { n: "", a: {}, c: [], t: "" }, stack = [top], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|</g;
  let m;
  while (m = re.exec(xml)) {
    const here = stack[stack.length - 1];
    if (m[1] !== void 0)
      here.t += m[1];
    else if (m[6] !== void 0)
      here.t += plain(m[6]);
    else if (m[3]) {
      const n = m[3].replace(/^.*:/, "");
      if (m[2]) {
        if (here.n !== n || stack.length < 2)
          broken();
        stack.pop();
      } else {
        const e = { n, a: {}, c: [], t: "" };
        for (const x of m[4].matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
          e.a[x[1]] = plain(x[2] ?? x[3]);
        here.c.push(e);
        if (!m[5]) {
          if (stack.length > 60)
            broken();
          stack.push(e);
        }
      }
    } else if (m[0] === "<")
      broken();
  }
  if (stack.length !== 1 || top.c.length !== 1)
    broken();
  const root = top.c[0], all = (e, path) => path.split("/").reduce((l, n) => l.flatMap((x) => x.c.filter((c) => c.n === n)), e ? [e] : []), one = (e, path) => all(e, path)[0], val = (e, path) => (path ? one(e, path) : e)?.t.trim().replace(/\s+/g, " ") ?? "", pick = (e, ...paths) => {
    for (const p of paths) {
      const v = val(e, p);
      if (v)
        return v;
    }
    return "";
  }, join = (...x) => x.filter(Boolean).join(", "), day = (v) => {
    const d = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v);
    if (!d)
      return "";
    const t = new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])), i = `${d[1]}-${d[2]}-${d[3]}`;
    return t.toISOString().slice(0, 10) === i ? i : "";
  }, cents = (v) => {
    const x = /^([+-]?)(\d{1,12})(?:\.(\d+))?$/.exec(v);
    if (!x)
      return null;
    const f = (x[3] ?? "").padEnd(3, "0"), n = +x[2] * 100 + +f.slice(0, 2) + (+f[2] >= 5 ? 1 : 0);
    return x[1] === "-" && n ? -n : n;
  };
  let r;
  if (root.n === "CrossIndustryDocument")
    throw Error(T("Das ist eine Rechnung im alten Format ZUGFeRD 1.0. Es entspricht nicht der heutigen Norm EN 16931. Bitten Sie den Absender um eine aktuelle E-Rechnung.", "This invoice uses the old format ZUGFeRD 1.0, which does not meet today\u2019s standard EN 16931. Please ask the sender for a current e-invoice."));
  if (root.n === "CrossIndustryInvoice") {
    const doc = one(root, "ExchangedDocument"), tx = one(root, "SupplyChainTradeTransaction"), ag = one(tx, "ApplicableHeaderTradeAgreement"), de = one(tx, "ApplicableHeaderTradeDelivery"), se = one(tx, "ApplicableHeaderTradeSettlement"), su = one(se, "SpecifiedTradeSettlementHeaderMonetarySummation"), party = (p) => {
      const a = one(p, "PostalTradeAddress"), ids = all(p, "SpecifiedTaxRegistration/ID");
      return { name: pick(p, "Name", "SpecifiedLegalOrganization/TradingBusinessName"), address: join(pick(a, "LineOne"), pick(a, "LineTwo"), [pick(a, "PostcodeCode"), pick(a, "CityName")].filter(Boolean).join(" "), pick(a, "CountryID")), vatId: val(ids.find((i) => i.a.schemeID === "VA")), taxNumber: val(ids.find((i) => i.a.schemeID === "FC")) };
    }, allow = all(se, "SpecifiedTradeAllowanceCharge").map((a) => (val(a, "ChargeIndicator/Indicator") === "true" ? 1 : -1) * (cents(val(a, "ActualAmount")) ?? 0)).concat(all(se, "SpecifiedLogisticsServiceCharge/AppliedAmount").map((e) => cents(val(e)) ?? 0)), cur = val(se, "InvoiceCurrencyCode"), taxes = all(su, "TaxTotalAmount"), period = one(se, "BillingSpecifiedPeriod");
    r = {
      syntax: "CII",
      profile: val(root, "ExchangedDocumentContext/GuidelineSpecifiedDocumentContextParameter/ID"),
      number: val(doc, "ID"),
      type: val(doc, "TypeCode"),
      date: day(val(doc, "IssueDateTime/DateTimeString")),
      due: day(val(se, "SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString")),
      terms: val(se, "SpecifiedTradePaymentTerms/Description"),
      delivery: day(val(de, "ActualDeliverySupplyChainEvent/OccurrenceDateTime/DateTimeString")),
      from: day(val(period, "StartDateTime/DateTimeString")),
      to: day(val(period, "EndDateTime/DateTimeString")),
      currency: cur,
      reference: val(ag, "BuyerReference"),
      order: val(ag, "BuyerOrderReferencedDocument/IssuerAssignedID"),
      seller: party(one(ag, "SellerTradeParty")),
      buyer: party(one(ag, "BuyerTradeParty")),
      notes: all(doc, "IncludedNote/Content").map((e) => val(e)).filter(Boolean),
      ibans: all(se, "SpecifiedTradeSettlementPaymentMeans/PayeePartyCreditorFinancialAccount/IBANID").map((e) => val(e)).filter(Boolean),
      lines: all(tx, "IncludedSupplyChainTradeLineItem").map((l) => {
        const q = one(l, "SpecifiedLineTradeDelivery/BilledQuantity"), t = one(l, "SpecifiedLineTradeSettlement/ApplicableTradeTax");
        return { id: val(l, "AssociatedDocumentLineDocument/LineID"), text: join(val(l, "SpecifiedTradeProduct/Name"), val(l, "SpecifiedTradeProduct/Description")), quantity: val(q), unit: q?.a.unitCode ?? "", price: val(l, "SpecifiedLineTradeAgreement/NetPriceProductTradePrice/ChargeAmount"), net: cents(val(l, "SpecifiedLineTradeSettlement/SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount")), dated: !!(one(l, "SpecifiedLineTradeSettlement/BillingSpecifiedPeriod") ?? one(l, "SpecifiedLineTradeDelivery/ActualDeliverySupplyChainEvent")), rate: val(t, "RateApplicablePercent"), sub: !!val(l, "AssociatedDocumentLineDocument/ParentLineID"), status: val(l, "AssociatedDocumentLineDocument/LineStatusReasonCode") };
      }),
      tax: all(se, "ApplicableTradeTax").map((t) => ({ category: val(t, "CategoryCode"), rate: val(t, "RateApplicablePercent"), basis: cents(val(t, "BasisAmount")), amount: cents(val(t, "CalculatedAmount")), reason: pick(t, "ExemptionReason", "ExemptionReasonCode") })),
      allowances: allow,
      sum: cents(val(se, "SpecifiedTradeSettlementHeaderMonetarySummation/LineTotalAmount")),
      net: cents(val(su, "TaxBasisTotalAmount")),
      vat: cents(val(taxes.find((e) => e.a.currencyID === cur) ?? (taxes.length === 1 ? taxes[0] : void 0))),
      gross: cents(val(su, "GrandTotalAmount")),
      prepaid: cents(val(su, "TotalPrepaidAmount")) ?? 0,
      rounding: cents(val(su, "RoundingAmount")) ?? 0,
      payable: cents(val(su, "DuePayableAmount"))
    };
  } else if ((root.n === "Invoice" || root.n === "CreditNote") && Object.values(root.a).some((v) => v.includes("ubl:schema:xsd"))) {
    const credit = root.n === "CreditNote", su = one(root, "LegalMonetaryTotal"), cur = val(root, "DocumentCurrencyCode"), totals = all(root, "TaxTotal"), tt = totals.find((t) => one(t, "TaxAmount")?.a.currencyID === cur) ?? totals[0], party = (p) => {
      const a = one(p, "PostalAddress"), ids = all(p, "PartyTaxScheme"), of = (v) => val(ids.find((i) => val(i, "TaxScheme/ID").toUpperCase() === "VAT" === v), "CompanyID");
      return { name: pick(p, "PartyLegalEntity/RegistrationName", "PartyName/Name"), address: join(pick(a, "StreetName"), pick(a, "AdditionalStreetName"), [pick(a, "PostalZone"), pick(a, "CityName")].filter(Boolean).join(" "), pick(a, "Country/IdentificationCode")), vatId: of(!0), taxNumber: of(!1) };
    };
    r = {
      syntax: "UBL",
      profile: val(root, "CustomizationID"),
      number: val(root, "ID"),
      type: pick(root, "InvoiceTypeCode", "CreditNoteTypeCode") || (credit ? "381" : ""),
      date: day(val(root, "IssueDate")),
      due: day(pick(root, "DueDate", "PaymentMeans/PaymentDueDate")),
      terms: val(root, "PaymentTerms/Note"),
      delivery: day(val(root, "Delivery/ActualDeliveryDate")),
      from: day(val(root, "InvoicePeriod/StartDate")),
      to: day(val(root, "InvoicePeriod/EndDate")),
      currency: cur,
      reference: val(root, "BuyerReference"),
      order: val(root, "OrderReference/ID"),
      seller: party(one(root, "AccountingSupplierParty/Party")),
      buyer: party(one(root, "AccountingCustomerParty/Party")),
      notes: all(root, "Note").map((e) => val(e)).filter(Boolean),
      ibans: all(root, "PaymentMeans").filter((p) => /^(30|58)$/.test(val(p, "PaymentMeansCode"))).map((p) => val(p, "PayeeFinancialAccount/ID")).filter(Boolean),
      lines: all(root, credit ? "CreditNoteLine" : "InvoiceLine").map((l) => {
        const q = one(l, credit ? "CreditedQuantity" : "InvoicedQuantity");
        return { id: val(l, "ID"), text: join(val(l, "Item/Name"), val(l, "Item/Description")), quantity: val(q), unit: q?.a.unitCode ?? "", price: val(l, "Price/PriceAmount"), net: cents(val(l, "LineExtensionAmount")), dated: !!one(l, "InvoicePeriod"), rate: val(l, "Item/ClassifiedTaxCategory/Percent"), sub: !1, status: "" };
      }),
      tax: all(tt, "TaxSubtotal").map((t) => ({ category: val(t, "TaxCategory/ID"), rate: val(t, "TaxCategory/Percent"), basis: cents(val(t, "TaxableAmount")), amount: cents(val(t, "TaxAmount")), reason: pick(t, "TaxCategory/TaxExemptionReason", "TaxCategory/TaxExemptionReasonCode") })),
      allowances: all(root, "AllowanceCharge").map((a) => (val(a, "ChargeIndicator") === "true" ? 1 : -1) * (cents(val(a, "Amount")) ?? 0)),
      sum: cents(val(su, "LineExtensionAmount")),
      net: cents(val(su, "TaxExclusiveAmount")),
      vat: cents(val(tt, "TaxAmount")),
      gross: cents(val(su, "TaxInclusiveAmount")),
      prepaid: cents(val(su, "PrepaidAmount")) ?? 0,
      rounding: cents(val(su, "PayableRoundingAmount")) ?? 0,
      payable: cents(val(su, "PayableAmount"))
    };
  } else
    throw Error(T("Die Datei ist XML, aber keine Rechnung im Format XRechnung oder ZUGFeRD.", "The file is XML, but not an invoice in the XRechnung or ZUGFeRD format."));
  const findings = [], hit = (severity, problem) => findings.push({ severity, problem }), show = (c) => (c < 0 ? "-" : "") + Math.floor(Math.abs(c) / 100).toLocaleString(T("de-DE", "en-GB")) + T(",", ".") + String(Math.abs(c) % 100).padStart(2, "0") + " " + (r.currency || "EUR"), add = (l) => l.reduce((a, b) => a + b, 0), ibanOk = (v) => {
    const s = v.replace(/\s/g, "").toUpperCase();
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) || s.startsWith("DE") && s.length !== 22)
      return !1;
    let x = 0;
    for (const c of s.slice(4) + s.slice(0, 4))
      for (const d of String(parseInt(c, 36)))
        x = (x * 10 + +d) % 97;
    return x === 1;
  }, vatOk = (v) => {
    const s = v.replace(/[\s.-]/g, "").toUpperCase();
    if (!s.startsWith("DE"))
      return /^[A-Z]{2}[A-Z0-9+*]{2,12}$/.test(s);
    if (!/^DE[1-9]\d{8}$/.test(s))
      return !1;
    let p = 10;
    for (const c of s.slice(2, 10)) {
      let t = (+c + p) % 10;
      if (!t)
        t = 10;
      p = 2 * t % 11;
    }
    return (11 - p) % 10 === +s[10];
  }, extra = root.c.some((e) => /^(PrepaidPayment|CollectionInvoiceLine|CollectionCreditNoteLine)$/.test(e.n)), p = r.profile.toLowerCase(), poor = /:minimum$|:basicwl$/.test(p);
  r.format = p.includes("xrechnung") ? "XRechnung" : poor ? T("ZUGFeRD, Profil ", "ZUGFeRD, profile ") + (p.endsWith("minimum") ? "MINIMUM" : "BASIC WL") : r.syntax === "CII" ? "ZUGFeRD / Factur-X" : p.includes("peppol") ? "Peppol BIS Billing" : T("UBL-Rechnung", "UBL invoice");
  if (poor)
    hit("hoch", T("Das Profil ", "The profile ") + (p.endsWith("minimum") ? "MINIMUM" : "BASIC WL") + T(" enth\xE4lt zu wenige Angaben. Es gilt in Deutschland nicht als E-Rechnung", " holds too little information. In Germany it does not count as an e-invoice"));
  else if (!r.profile)
    hit("mittel", T("Die Angabe fehlt, nach welcher Norm die Rechnung erstellt ist", "The invoice does not say which standard it follows"));
  for (const [v, name] of [[r.number, T("Die Rechnungsnummer", "The invoice number")], [r.date, T("Ein g\xFCltiges Rechnungsdatum", "A valid invoice date")], [r.seller.name, T("Der Name des Verk\xE4ufers", "The seller\u2019s name")], [r.seller.address, T("Die Anschrift des Verk\xE4ufers", "The seller\u2019s address")], [r.buyer.name, T("Der Name des K\xE4ufers", "The buyer\u2019s name")], [r.buyer.address, T("Die Anschrift des K\xE4ufers", "The buyer\u2019s address")], [r.seller.vatId || r.seller.taxNumber, T("Steuernummer oder USt-IdNr. des Verk\xE4ufers", "The seller\u2019s tax number or VAT ID")], [r.currency, T("Die W\xE4hrung", "The currency")]])
    if (!v)
      hit("hoch", name + T(" fehlt", " is missing"));
  if (!r.lines.length && !poor)
    hit("hoch", T("Die Rechnung enth\xE4lt keine Positionen", "The invoice has no lines"));
  if (r.lines.some((l) => !l.text))
    hit("mittel", T("Mindestens eine Position hat keine Bezeichnung", "At least one line has no description"));
  if (!r.delivery && !r.from && !r.to && !(r.lines.length && r.lines.every((l) => l.dated)))
    hit("mittel", T("Das Lieferdatum oder der Leistungszeitraum steht nicht im daf\xFCr vorgesehenen Feld. Pr\xFCfen Sie, ob er im Text genannt ist", "The delivery date or service period is not in its field. Check whether the text names it"));
  if (r.seller.vatId && !vatOk(r.seller.vatId))
    hit("hoch", T("Die USt-IdNr. des Verk\xE4ufers (", "The seller\u2019s VAT ID (") + r.seller.vatId + T(") hat eine falsche Form oder Pr\xFCfziffer", ") has a wrong form or check digit"));
  if (r.buyer.vatId && !vatOk(r.buyer.vatId))
    hit("mittel", T("Die USt-IdNr. des K\xE4ufers (", "The buyer\u2019s VAT ID (") + r.buyer.vatId + T(") hat eine falsche Form oder Pr\xFCfziffer", ") has a wrong form or check digit"));
  for (const i of new Set(r.ibans))
    if (/^[a-z]{2}/i.test(i) && !ibanOk(i))
      hit("hoch", T("Die IBAN ", "The IBAN ") + i + T(" ist ung\xFCltig. Bitte nicht dorthin \xFCberweisen, sondern beim Verk\xE4ufer nachfragen", " is invalid. Please do not pay to it, ask the seller instead"));
  const main = r.lines.filter((l) => !l.sub && !/^(GROUP|INFORMATION)$/.test(l.status)), same = (a, b, tell, slack = 0) => {
    if (a !== null && b !== null && Math.abs(a - b) > slack)
      hit("hoch", tell + T(": angegeben ", ": stated ") + show(b) + T(", gerechnet ", ", calculated ") + show(a));
  };
  if (main.length && main.length === r.lines.length && main.every((l) => l.net !== null))
    same(add(main.map((l) => l.net)), r.sum, T("Die Summe der Positionen stimmt nicht", "The sum of the lines is wrong"));
  if (r.sum !== null)
    same(r.sum + add(r.allowances), r.net, T("Der Nettobetrag stimmt nicht", "The net amount is wrong"));
  if (r.net !== null && r.vat !== null)
    same(r.net + r.vat, r.gross, T("Der Bruttobetrag stimmt nicht", "The gross amount is wrong"));
  if (r.gross !== null && !poor && !extra)
    same(r.gross - r.prepaid + r.rounding, r.payable, T("Der Zahlbetrag stimmt nicht", "The amount payable is wrong"));
  if (r.tax.length && r.tax.every((t) => t.amount !== null))
    same(add(r.tax.map((t) => t.amount)), r.vat, T("Die Summe der Umsatzsteuer stimmt nicht", "The total VAT is wrong"));
  for (const t of r.tax) {
    if (t.basis !== null && t.amount !== null && /^\d{1,2}(\.\d+)?$/.test(t.rate))
      same(Math.round(t.basis * +t.rate / 100), t.amount, T("Die Umsatzsteuer zu " + String(+t.rate).replace(".", ",") + " % stimmt nicht", "The VAT at " + +t.rate + "% is wrong"), Math.max(2, Math.ceil(r.lines.length / 2)));
    if (/^(E|AE|K|G|O)$/.test(t.category) && !t.reason)
      hit("mittel", T("Es wird keine Umsatzsteuer berechnet, aber der Grund daf\xFCr fehlt", "No VAT is charged, but the reason is missing"));
  }
  for (const [v, name] of [[r.net, T("Nettobetrag", "net amount")], [r.gross, T("Bruttobetrag", "gross amount")], [r.payable, T("Zahlbetrag", "amount payable")]])
    if (v === null)
      hit("hoch", T("Der ", "The ") + name + T(" fehlt oder ist nicht lesbar", " is missing or cannot be read"));
  if (r.date && r.due && r.due < r.date)
    hit("mittel", T("Die F\xE4lligkeit liegt vor dem Rechnungsdatum", "The due date is before the invoice date"));
  r.findings = findings;
  return r;
};
const xmlFromPdf=async function xmlFromPdf(bytes) {
  const isInvoice = (t) => /<(?:[\w.-]+:)?(?:CrossIndustryInvoice|CrossIndustryDocument|Invoice|CreditNote)[\s>]/.test(t.slice(0, 200000).replace(/<!--[\s\S]*?-->/g, "").slice(0, 5000)), s = new TextDecoder("latin1").decode(bytes), re = /stream\r?\n/g;
  let m;
  const text = (b) => new TextDecoder(b[0] === 255 && b[1] === 254 ? "utf-16le" : "utf-8").decode(b);
  while (m = re.exec(s)) {
    if (s.slice(m.index - 3, m.index) === "end")
      continue;
    const from = m.index + m[0].length, objAt = s.lastIndexOf(" obj", m.index), dict = s.slice(Math.max(objAt, m.index - 3000), m.index);
    let to = s.indexOf("endstream", from);
    if (to < 0)
      break;
    re.lastIndex = to + 9;
    if (/\/Subtype\s*\/Image|\/FontFile|\/Length1\b/.test(dict))
      continue;
    const said = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(dict);
    if (said && from + +said[1] <= to)
      to = from + +said[1];
    else
      while (to > from && `\r
`.includes(s[to - 1]))
        to--;
    const raw = bytes.subarray(from, to);
    if (!/\/FlateDecode|\/Fl\b/.test(dict)) {
      const t = text(raw);
      if (isInvoice(t))
        return t;
      continue;
    }
    const parts = [];
    let size = 0;
    try {
      const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
      for (;; ) {
        const { done, value } = await r.read();
        if (done)
          break;
        parts.push(value);
        if ((size += value.length) > 1e7) {
          await r.cancel();
          break;
        }
      }
    } catch {
      continue;
    }
    if (size > 1e7)
      continue;
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    const t = text(all);
    if (isInvoice(t))
      return t;
  }
  return null;
};
const EXAMPLE="<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Invoice xmlns=\"urn:oasis:names:specification:ubl:schema:xsd:Invoice-2\" xmlns:cac=\"urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2\" xmlns:cbc=\"urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2\">\n<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID><cbc:ID>RE-2027-001</cbc:ID><cbc:IssueDate>2027-01-04</cbc:IssueDate><cbc:DueDate>2027-01-18</cbc:DueDate><cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cbc:BuyerReference>Einkauf</cbc:BuyerReference>\n<cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cbc:StreetName>Musterweg 1</cbc:StreetName><cbc:CityName>Musterstadt</cbc:CityName><cbc:PostalZone>12345</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>DE136695976</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>Muster Papier GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>\n<cac:AccountingCustomerParty><cac:Party><cac:PostalAddress><cbc:StreetName>Beispielplatz 2</cbc:StreetName><cbc:CityName>Beispielstadt</cbc:CityName><cbc:PostalZone>54321</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyLegalEntity><cbc:RegistrationName>Beispiel Technik AG</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>\n<cac:Delivery><cbc:ActualDeliveryDate>2027-01-02</cbc:ActualDeliveryDate></cac:Delivery><cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013001</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>\n<cac:TaxTotal><cbc:TaxAmount currencyID=\"EUR\">76.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID=\"EUR\">400.00</cbc:TaxableAmount><cbc:TaxAmount currencyID=\"EUR\">76.00</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>\n<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID=\"EUR\">400.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID=\"EUR\">400.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID=\"EUR\">467.00</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID=\"EUR\">467.00</cbc:PayableAmount></cac:LegalMonetaryTotal>\n<cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode=\"H87\">20</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID=\"EUR\">400.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Druckerpapier, Karton</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID=\"EUR\">20.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine></Invoice>",$=i=>document.getElementById(i),out=$("out"),add=(t,c,p=out)=>{const e=document.createElement(t);e.textContent=c;p.append(e);return e};let revision=0;
const EN=document.documentElement?.lang==="en",T=(de,en)=>EN?en:de,LOC=T("de-DE","en-GB");
const UNIT={H87:T("Stück","pcs"),C62:T("Stück","pcs"),EA:T("Stück","pcs"),HUR:T("Std.","h"),DAY:T("Tage","days"),MON:T("Monate","months"),KGM:"kg",MTR:"m",MTK:"m²",LTR:"l",LS:T("pauschal","lump sum"),KMT:"km"},num=v=>/^-?\d+(\.\d+)?$/.test(v)?Number(v).toLocaleString(LOC,{maximumFractionDigits:6}):v,date=v=>v?EN?new Date(v+"T00:00:00Z").toLocaleDateString(LOC,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):v.split("-").reverse().join("."):"";
const reset=()=>{out.textContent="";$("next").hidden=true;return ++revision};
const show=xml=>{let r;try{r=readEInvoice(xml,EN?"en":"de")}catch(e){add("p",e.message);return}
 const cur=/^[A-Z]{3}$/.test(r.currency)?r.currency:"EUR",eur=c=>c===null?T("fehlt","missing"):new Intl.NumberFormat(LOC,{style:"currency",currency:cur}).format(c/100),n=r.findings.length;
 add("h2",n?(n===1?T("1 Auffälligkeit","1 finding"):n+T(" Auffälligkeiten"," findings")):T("Keine Auffälligkeiten gefunden","Nothing unusual found"));if(n){const u=add("ul","");for(const f of r.findings)add("li",f.problem+" ("+(EN?{hoch:"high",mittel:"medium"}[f.severity]:f.severity)+").",u)}
 add("h2",(r.type==="381"?T("Gutschrift ","Credit note "):r.type==="384"?T("Rechnungskorrektur ","Corrected invoice "):T("Rechnung ","Invoice "))+r.number);const total=add("p",T("Zu zahlen: ","To pay: ")+eur(r.payable)+(r.due?T(" bis "," by ")+date(r.due):""));total.className="price";
 const d=add("dl",""),row=(k,v)=>{if(v){add("dt",k,d);add("dd",v,d)}},who=p=>[p.name,p.address,p.vatId&&T("USt-IdNr. ","VAT ID ")+p.vatId,p.taxNumber&&T("Steuernummer ","Tax number ")+p.taxNumber].filter(Boolean).join("; ");
 row("Format",r.format);row(T("Rechnungsdatum","Invoice date"),date(r.date));row(T("Geliefert oder geleistet","Delivered or performed"),r.delivery?date(r.delivery):[date(r.from),date(r.to)].filter(Boolean).join(T(" bis "," to ")));row(T("Verkäufer","Seller"),who(r.seller));row(T("Käufer","Buyer"),who(r.buyer));row(T("Ihre Referenz","Your reference"),r.reference);row(T("Bestellnummer","Order number"),r.order);row("IBAN",[...new Set(r.ibans)].join(", "));row(T("Zahlungsbedingungen","Payment terms"),r.terms);row(T("Hinweise","Notes"),r.notes.join(" "));
 if(r.lines.length){add("h3",T("Positionen","Lines"));const w=add("div","");w.className="scroll";const t=add("table","",w),h=add("tr","",add("thead","",t)),b=add("tbody","",t);for(const x of EN?["Description","Quantity","Unit price","VAT","Net"]:["Bezeichnung","Menge","Einzelpreis","USt","Netto"])add("th",x,h);
  for(const l of r.lines.slice(0,500)){const q=add("tr","",b);for(const x of[l.text,num(l.quantity)+" "+(UNIT[l.unit]||l.unit),num(l.price),l.rate?num(l.rate)+" %":"",eur(l.net)])add("td",x,q)}if(r.lines.length>500)add("p",T("Gezeigt sind die ersten 500 Positionen.","The first 500 lines are shown."))}
 const s=add("dl","");for(const [k,v] of[[T("Netto","Net"),r.net],[T("Umsatzsteuer","VAT"),r.vat],[T("Brutto","Gross"),r.gross],[T("Bereits gezahlt","Already paid"),r.prepaid||null]])if(v!==null){add("dt",k,s);add("dd",eur(v),s)}
 const b=add("button",T("Drucken oder als PDF sichern","Print or save as PDF"));b.type="button";b.className="noprint";b.onclick=()=>print();$("next").hidden=false};
$("file").onchange=async e=>{const current=reset(),f=e.target.files[0];if(!f)return;if(f.size>2e7){add("p",T("Die Datei ist größer als 20 MB.","The file is larger than 20 MB."));return}
 try{const b=new Uint8Array(await f.arrayBuffer());let x;if(b[0]===37&&b[1]===80&&b[2]===68&&b[3]===70){x=await xmlFromPdf(b);if(current!==revision)return;if(x===null){add("h2",T("In diesem PDF haben wir keine E-Rechnung gefunden","We found no e-invoice in this PDF"));add("p",T("Ein gewöhnliches PDF enthält keine Rechnungsdaten für Programme. Ist das PDF mit einem Passwort geschützt, können wir es nicht lesen. Fragen Sie den Absender nach XRechnung oder ZUGFeRD.","An ordinary PDF holds no invoice data for programs. If the PDF is protected with a password, we cannot read it. Ask the sender for XRechnung or ZUGFeRD."));$("next").hidden=false;return}}
  else{if(current!==revision)return;const head=new TextDecoder("latin1").decode(b.subarray(0,200)),c=/encoding=["']([\w-]+)["']/i.exec(head);let name=b[0]===255&&b[1]===254?"utf-16le":b[0]===254&&b[1]===255?"utf-16be":c?c[1]:"utf-8";try{x=new TextDecoder(name).decode(b)}catch{x=new TextDecoder().decode(b)}}show(x)}
 catch{if(current===revision)add("p",T("Die Datei konnte nicht gelesen werden. Bitte wählen Sie sie erneut.","The file could not be read. Please choose it again."))}};
$("example").onclick=()=>{reset();$("file").value="";show(EXAMPLE)};