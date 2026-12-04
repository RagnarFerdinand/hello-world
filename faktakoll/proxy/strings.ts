/** Fasta texter som proxyn själv skriver (aldrig språkmodellen). */
import type { Language, StatementKind } from '../src/core/types';

type Text = Record<Language, string>;

export const KIND_EXPLANATION: Record<Exclude<StatementKind, 'SAKPASTAENDE'>, Text> = {
  ASIKT: {
    sv: 'Uttalandet uttrycker en åsikt eller ståndpunkt. Åsikter kan vara mer eller mindre välgrundade men kan inte faktagranskas som sanna eller falska.',
    en: 'The statement expresses an opinion or position. Opinions can be more or less well founded but cannot be fact-checked as true or false.',
  },
  VARDERING: {
    sv: 'Uttalandet är en värdering. Vad som är bra, dåligt, rimligt eller orättvist beror på vilka värden man utgår från och kan inte avgöras med källor.',
    en: 'The statement is a value judgement. What is good, bad, reasonable or unfair depends on the values applied and cannot be settled by sources.',
  },
  FORUTSAGELSE: {
    sv: 'Uttalandet är en förutsägelse om framtiden. Det går inte att kontrollera mot källor i dag; det som kan granskas är de uppgifter prognosen bygger på.',
    en: 'The statement is a prediction about the future. It cannot be checked against sources today; what can be checked is the data the forecast relies on.',
  },
  RETORIK: {
    sv: 'Uttalandet är retorik, satir, en uppmaning eller en fråga och innehåller inget konkret sakpåstående som kan kontrolleras.',
    en: 'The statement is rhetoric, satire, an exhortation or a question and contains no concrete factual claim that can be checked.',
  },
};

export const KIND_REASON: Text = {
  sv: 'Bedömningen gäller vilken typ av uttalande det är, inte om det stämmer.',
  en: 'The assessment concerns what type of statement this is, not whether it is correct.',
};

export const NO_EVIDENCE: Record<
  'explanation' | 'reason' | 'noCandidates' | 'noneOpened' | 'noneVerified' | 'noAssessment',
  Text
> = {
  explanation: {
    sv: 'Otillräckligt underlag för bedömning. Kontrollen hittade inga källor som gick att öppna, läsa och knyta till påståendet.',
    en: 'Insufficient evidence for an assessment. The check found no sources that could be opened, read and tied to the claim.',
  },
  reason: {
    sv: 'Utan lästa källor görs ingen bedömning. Det är bättre än en gissning.',
    en: 'Without sources that have been read, no assessment is made. That is better than a guess.',
  },
  noCandidates: {
    sv: 'Sökningen gav inga användbara källor för det här påståendet.',
    en: 'The search returned no usable sources for this claim.',
  },
  noneOpened: {
    sv: 'Ingen av de föreslagna källsidorna gick att öppna.',
    en: 'None of the suggested source pages could be opened.',
  },
  noneVerified: {
    sv: 'Inga källhänvisningar klarade kontrollen att utdraget ska stå ordagrant på den öppnade sidan.',
    en: 'No source citations passed the check that the excerpt must appear verbatim on the opened page.',
  },
  noAssessment: {
    sv: 'Bedömningssteget lämnade inget svar för det här påståendet.',
    en: 'The assessment step returned no answer for this claim.',
  },
};

export const NOTES: Record<'citationsDropped' | 'urlsDropped' | 'method' | 'claimsTrimmed', Text> = {
  citationsDropped: {
    sv: '{n} källhänvisning(ar) ströks automatiskt eftersom utdraget inte återfanns ordagrant på den öppnade sidan.',
    en: '{n} source citation(s) were removed automatically because the excerpt was not found verbatim on the opened page.',
  },
  urlsDropped: {
    sv: '{n} föreslagen adress/föreslagna adresser hämtades inte eftersom de inte kom från sökresultaten eller inte var tillåtna.',
    en: '{n} suggested address(es) were not fetched because they did not come from the search results or were not allowed.',
  },
  method: {
    sv: 'Så gjordes kontrollen: en språkmodell föreslog källor via webbsökning, proxyn öppnade själv {opened} sida/sidor ({failed} kunde inte öppnas), och bedömningen bygger enbart på text från de öppnade sidorna. Varje utdrag har kontrollerats ordagrant mot sidan. Titel, utgivare och datum är hämtade ur sidans egna metadata.',
    en: 'How the check was done: a language model suggested sources via web search, the proxy itself opened {opened} page(s) ({failed} could not be opened), and the assessment relies only on text from the opened pages. Every excerpt has been checked verbatim against the page. Title, publisher and date are taken from the page’s own metadata.',
  },
  claimsTrimmed: {
    sv: 'Texten innehöll fler uttalanden än som granskas åt gången; endast de första {n} behandlades.',
    en: 'The text contained more statements than are checked at once; only the first {n} were processed.',
  },
};

export function fillText(template: string, params: Record<string, number | string>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in params ? String(params[key]) : whole,
  );
}
