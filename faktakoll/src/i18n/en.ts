import type { Messages } from './sv';

export const en: Messages = {
  appName: 'Faktakoll',
  menuTitle: 'Fact-check selected text',
  modeDemo: 'Demo mode – synthetic test data',
  modeDemoExplain:
    'Demo mode uses made-up example data about the fictional town of Exempelköping. No real sources have been checked and nothing leaves your computer.',
  modeProxy: 'AI check via local proxy',
  machineNotice: 'Machine-generated assessment – may contain errors. Check the sources yourself.',
  machineBadge: 'Machine assessment – not a definitive answer.',
  idleTitle: 'Select text and right-click',
  idleBody:
    'Select text on a web page, right-click and choose “Fact-check selected text”. The result is shown here.',
  idlePrivacy:
    'The extension cannot read or change web pages. It only receives the text you select yourself, and only when you choose the command.',
  running: 'Checking selected text …',
  cancel: 'Cancel',
  cancelled: 'The check was cancelled.',
  clear: 'Clear',
  cleared: 'The result has been cleared.',
  settings: 'Settings',
  consentTitle: 'Send selected text for checking?',
  consentBody:
    'The following is sent to your local proxy at {url} and from there on to the external AI service the proxy is configured for. The text therefore leaves your computer:',
  consentWhat: 'the whole selected text below ({count} characters)',
  consentLang: 'which language the answer should be in',
  consentNot:
    'Nothing about the web page is sent – not its address, not the rest of the page, no cookies. Apart from the text and the language, only technical fields are sent (format version and a random id).',
  consentPreview: 'Text to be sent (full text)',
  consentSend: 'Send and check',
  inputTruncated:
    'The selection is {original} characters. Only the first {analyzed} characters have been checked.',
  summaryOne: '1 statement · check performed {time}',
  summaryMany: '{count} statements · check performed {time}',
  claimHeading: 'Statement {n} of {total}',
  labelClaim: 'Statement',
  labelVerdict: 'Assessment',
  labelKind: 'Type of statement',
  labelExplanation: 'What the sources show (machine summary)',
  labelFor: 'What supports it',
  labelAgainst: 'What contradicts or qualifies it',
  labelUncertain: 'Uncertainties',
  labelSources: 'Sources',
  labelConfidence: 'Confidence in the assessment',
  labelDetails: 'More about the assessment',
  labelAutoChecks: 'Automatic checks',
  noneListed: 'Nothing listed.',
  noSources: 'No sources.',
  showMore: 'Show more',
  showLess: 'Show less',
  copy: 'Copy fact box',
  copied: 'The fact box has been copied.',
  copyFailed: 'Could not copy. Select the text and copy it manually.',
  report: 'Report an error',
  disclaimer:
    'This result is machine-generated and may contain errors. It is not an answer key. Always check the sources yourself before drawing conclusions or sharing the claim.',
  checkedAt: 'Check performed {time}',
  published: 'Published {date}',
  updated: 'updated {date}',
  noDate: 'No publication date',
  retrieved: 'Retrieved {time}',
  unavailable: 'Could not be opened – not part of the assessment',
  opensNewTab: '(opens in a new tab)',
  notCarrying: 'Cannot carry a conclusion on its own',
  quote: 'Excerpt',
  userGenerated: 'User-generated content',
  adjusted:
    'The assessment was automatically adjusted from “{from}” because the evidence did not justify it.',
  rejectedExplanation:
    'The machine-generated answer contained judgements about a person or their motives and has therefore been rejected. Faktakoll assesses claims, not people.',
  adjustedExplanation:
    'The explanation in the machine response is not shown, because it did not agree with the automatic checks. See the checks and the sources below.',
  seeSources: 'At least one opened source contradicts or qualifies the claim – see the source list.',
  stanceCaveat: 'machine reading of the excerpt',
  publisherFromPage: 'The publisher name comes from the page itself',
  retry: 'Try again',
  noReason: 'No reason is shown. See the automatic checks under “Show more”.',
  syntheticTag: 'DEMO MODE: synthetic test data, no real sources have been checked.',
  clipboardHeader: 'FACT BOX – machine-generated, check the sources yourself',
  producedBy: 'Produced with Faktakoll {version}',
  noteInjection:
    'The text contains wording that resembles instructions to an AI system. It has been treated as text and not followed.',
  noteClaimsTrimmed: 'The text contained {total} statements. Only the first {shown} are shown.',
  noteNoClaims: 'No statements to check were found in the text.',
  noteProvider: 'Message from the service: {text}',
  errorTitle: 'The check could not be completed',
  reportTitle: 'Report an error in the assessment',
  reportIntro:
    'Nothing is sent automatically. Describe the error, copy the report and submit it wherever you like – for example as an issue in the project’s issue tracker.',
  reportCommentLabel: 'What is wrong?',
  reportPreviewLabel: 'Report that will be copied',
  reportCopy: 'Copy report',
  reportCopied: 'The report has been copied.',
  reportHeader: 'ERROR REPORT – Faktakoll {version}',
  reportComment: 'User’s description',
  reportNoComment: '(no description)',
  close: 'Close',
  originTitle: 'Origin and AI indications',
  originExperimental: 'Experimental',
  originIntro:
    'Check which provenance information is embedded in an image file. The file is read locally in the browser and is not sent anywhere.',
  originPick: 'Choose image file (JPEG, PNG or WebP)',
  originPickHelp: 'Save the image from the page and choose the file here.',
  originFile: 'Analysed file: {name}',
  originResult: 'Result',
  originSignals: 'This was found in the file',
  originNoSignals: 'No provenance information or other relevant metadata was found in the file.',
  originCaveatsTitle: 'Important to know',
  originCaveats: [
    'Missing metadata does not prove that the material is authentic.',
    'Metadata can disappear when an image is copied, screenshotted or edited.',
    'AI detectors can give both false positives and false negatives.',
    'AI-generated content can be true.',
    'Human-made content can be false.',
  ],
  originTextNote:
    'For text there is no reliable method in this version. The result for text is therefore always:',
  originUnsupported: 'The file type is not supported. Choose a JPEG, PNG or WebP file.',
  originTooLarge: 'The file is too large (max {max} MB).',
  originSeparate: 'This feature is separate and never affects the fact assessment above.',
  originSignal: {
    C2PA_PRESENT:
      'Content Credentials (C2PA) are embedded in the file. The signature has not been cryptographically verified in this version – check the file with a Content Credentials verification tool.',
    C2PA_VERIFIED: 'Content Credentials (C2PA) are present and the signature was verified by {issuer}.',
    C2PA_INVALID: 'Content Credentials (C2PA) are present but verification failed.',
    DECLARED_AI_GENERATED:
      'Metadata states that the image was produced with generative AI ({where}). The statement is not verified.',
    DECLARED_AI_EDITED:
      'Metadata states that the image was edited with generative AI ({where}). The statement is not verified.',
    DECLARED_CAMERA:
      'Metadata states that the image was taken with a camera ({where}). The statement is not verified and may have been changed.',
    GENERATION_PARAMETERS:
      'The file contains embedded generation parameters of the kind AI image tools write ({where}).',
    EXIF_PRESENT: 'EXIF metadata is present ({where}). It may have been changed afterwards.',
    XMP_PRESENT: 'XMP metadata is present, without a digital source type.',
    DETECTOR: 'A detector ({where}) flagged the material. A single detector is not enough for an assessment.',
    CREATOR_STATEMENT: 'The creator or platform states: {where}.',
  },
  originVerdict: {
    VERIFIERAD_URSPRUNGSINFORMATION: 'VERIFIED PROVENANCE INFORMATION EXISTS',
    INDIKATIONER_AI_BEARBETNING: 'INDICATIONS OF AI EDITING',
    MOJLIGEN_AI_GENERERAT: 'POSSIBLY AI-GENERATED',
    INGEN_TILLFORLITLIG_BEDOMNING: 'NO RELIABLE ASSESSMENT CAN BE MADE',
  },
  originVerdictHelp: {
    VERIFIERAD_URSPRUNGSINFORMATION:
      'The file has cryptographically verified provenance information. It shows who signed the information – not that the content is true.',
    INDIKATIONER_AI_BEARBETNING:
      'There is information suggesting that the material has been edited with AI. It is an indication, not proof.',
    MOJLIGEN_AI_GENERERAT:
      'There is information suggesting that the material may have been produced with AI. It is an indication, not proof.',
    INGEN_TILLFORLITLIG_BEDOMNING:
      'The evidence is not sufficient to say anything reliable about how the material was created.',
  },
  verdict: {
    BELAGT: 'SUBSTANTIATED',
    DELVIS_BELAGT: 'PARTLY SUBSTANTIATED',
    MISSVISANDE_UTAN_SAMMANHANG: 'MISLEADING WITHOUT CONTEXT',
    MOTSAGS_AV_KALLOR: 'Contradicted by available sources',
    OBESTYRKT: 'UNCONFIRMED',
    OTILLRACKLIGT_UNDERLAG: 'INSUFFICIENT EVIDENCE',
    INTE_KONTROLLERBART: 'NOT A CHECKABLE FACTUAL CLAIM',
  },
  verdictHelp: {
    BELAGT:
      'At least two mutually independent sources, or a public authority or official statistics source, support the claim and no key source contradicts it.',
    DELVIS_BELAGT:
      'Parts of the claim are supported by the sources, other parts lack support or are contradicted.',
    MISSVISANDE_UTAN_SAMMANHANG:
      'The figure may be factually correct but gives a skewed picture without context that the sources add.',
    MOTSAGS_AV_KALLOR: 'The opened sources state something other than what is claimed.',
    OBESTYRKT: 'The claim could not be confirmed by independent, carrying sources, or the sources disagree.',
    OTILLRACKLIGT_UNDERLAG: 'Insufficient evidence for an assessment. That is better than a guess.',
    INTE_KONTROLLERBART:
      'The statement is an opinion, value judgement, prediction or rhetoric and cannot be tested against sources.',
  },
  kind: {
    SAKPASTAENDE: 'Factual claim',
    ASIKT: 'Opinion',
    VARDERING: 'Value judgement',
    FORUTSAGELSE: 'Prediction',
    RETORIK: 'Rhetoric',
  },
  confidence: { HOG: 'High', MEDEL: 'Medium', LAG: 'Low' },
  tier: {
    LAG_MYNDIGHET_DOMSTOL: 'Law, public authority or court',
    OFFICIELL_STATISTIK: 'Official statistics',
    VETENSKAP: 'Scientific study or review',
    PRIMARDOKUMENT: 'Primary document from the organisation concerned',
    FAKTAGRANSKARE: 'Independent fact-checker',
    JOURNALISTIK: 'Journalism',
    OVRIGT: 'Other source',
  },
  role: {
    PRIMARKALLA: 'Primary source',
    OBEROENDE_VERIFIERING: 'Independent verification',
    PARTSKALLA: 'Interested party (own statement)',
  },
  stance: {
    STODER: 'Supports the claim',
    MOTSAGER: 'Contradicts the claim',
    NYANSERAR: 'Qualifies',
  },
  systemNote: {
    KIND_NOT_CHECKABLE:
      'The statement is not a factual claim and has therefore not been assessed on the facts.',
    NO_USABLE_SOURCES: 'No source that could be opened and read supports the assessment.',
    NO_INDEPENDENT_SUPPORT:
      'The support only comes from sources that may not carry a conclusion alone (interested party or user-generated content).',
    SOURCES_CONFLICT: 'Credible sources disagree. Both sides are listed among the sources.',
    NOT_CORROBORATED:
      'The assessment lacks independent confirmation. It takes a public authority or official statistics source, or at least two mutually independent sources that say the same thing.',
    NO_CONTEXT_SOURCE:
      'No key source shows the context that the label “misleading without context” presupposes.',
    SINGLE_SOURCE: 'The assessment rests on fewer than two mutually independent sources.',
    STALE_SOURCES: 'The key sources are older than the period the claim is about and may be out of date.',
    NO_CONFIRMED_TIER:
      'No key source is a public authority, official statistics or an established fact-checker on the fixed list. Confidence therefore cannot be high.',
    CLAIM_REPHRASED:
      'The claim does not appear word for word in the selected text; it has been rephrased by machine. Compare with the original text.',
    CLAIM_NOT_IN_SELECTION:
      'The claim could not be found in the selected text and has therefore not been assessed.',
    WORDING_REMOVED:
      'Parts of the machine response were removed because they expressed certainty or an invented figure for confidence.',
    UNDATED_SOURCES: 'The carrying sources have no publication date, so timeliness cannot be checked.',
    SOURCE_UNDATED: 'At least one source has no publication date.',
    SOURCE_UNAVAILABLE:
      'At least one source could not be opened and is therefore not part of the assessment.',
    UGC_NOT_COUNTED:
      'Blogs, social media and other user-generated content do not count as carrying evidence.',
    PARTY_SOURCE_LIMITED:
      'A party’s own website can show what the party has said or decided, but cannot alone prove that the party’s description is correct.',
    INVALID_SOURCE_REMOVED: 'At least one source had an invalid link or timestamp and has been removed.',
    SOURCES_TRIMMED:
      'The source list has been shortened. The assessment rests only on the sources shown; sources of each stance have been kept.',
    EXPLANATION_TRIMMED: 'The explanation has been shortened. The full text is below.',
    PERSONAL_JUDGEMENT_REJECTED:
      'The answer contained judgements about a person or motives and has been rejected.',
    CONFIDENCE_LOWERED: 'Confidence was automatically lowered because the evidence is limited.',
    VERDICT_ADJUSTED: 'The assessment was automatically adjusted to a more cautious label.',
  },
  error: {
    EMPTY_INPUT:
      'No text to check. Select text on the page, right-click and choose “Fact-check selected text”.',
    ABORTED: 'The check was cancelled.',
    TIMEOUT: 'The service did not respond in time. Try again or raise the time limit in the settings.',
    NETWORK:
      'Could not reach the local proxy. Check that it is running and that the address in the settings is correct.',
    RATE_LIMITED: 'Too many requests in a short time. Wait a moment and try again.',
    HTTP_ERROR: 'The proxy responded with an error (HTTP {status}). Check the proxy log and try again.',
    INVALID_RESPONSE:
      'The response from the service had the wrong format and has therefore not been shown. No assessment has been made.',
    TOO_LARGE:
      'The response from the service was too large and has not been shown. Select a shorter passage and try again.',
    CONFIG: 'The proxy is not configured correctly. Check the settings and the proxy configuration.',
    FORBIDDEN:
      'The proxy did not accept the extension. Check that the extension origin (shown in Settings) is listed in ALLOWED_ORIGINS in the proxy .env file, then restart the proxy.',
    UPSTREAM: 'The AI service behind the proxy responded with an error. Try again later.',
    REFUSED: 'The AI service declined to process the text. No assessment has been made.',
    INTERNAL: 'An unexpected error occurred. No assessment has been made. Try again.',
  },
  optTitle: 'Faktakoll settings',
  optMode: 'Checking mode',
  optModeMock: 'Demo mode (default)',
  optModeMockHelp:
    'Fully local, no network and no API key. Uses synthetic test data – no real sources are checked.',
  optModeProxy: 'Local proxy',
  optModeProxyHelp:
    'The selected text is sent to a proxy that you run on your own computer and from there on to the external AI service the proxy is configured for. The proxy holds the API key and searches for and reads sources on the web.',
  optProxyUrl: 'Proxy address',
  optProxyUrlHelp:
    'Only http://127.0.0.1 or http://localhost with a port, for example http://127.0.0.1:8787.',
  optProxyUrlInvalid: 'Invalid address. Enter http://127.0.0.1:PORT or http://localhost:PORT.',
  optConfirm: 'Always ask before selected text is sent',
  optConfirmHelp: 'Shows the full text to be sent and where it goes, and requires a click for every check.',
  optTimeout: 'Time limit in seconds',
  optTimeoutInvalid: 'Enter a whole number between {min} and {max}.',
  optDisplay: 'Show the result in',
  optDisplayPanel: 'Side panel',
  optDisplayWindow: 'Separate window',
  optLanguage: 'Language',
  optSave: 'Save',
  optSaved: 'The settings have been saved.',
  optReset: 'Restore defaults',
  optResetDone: 'The default settings have been restored.',
  optTest: 'Test connection',
  optTestOk: 'The proxy is responding ({backend}).',
  optTestFail: 'No contact with the proxy at the given address. Check that the proxy is running.',
  optTestForbidden:
    'The proxy responds but does not accept the extension. Add the extension origin to ALLOWED_ORIGINS and restart the proxy.',
  optSaveFailed: 'The settings could not be saved.',
  optExtensionId: 'Extension origin',
  optExtensionIdHelp: 'Set this value as ALLOWED_ORIGINS in the proxy’s .env file.',
  optPrivacyTitle: 'Privacy in brief',
  optPrivacy: [
    'The extension has no permission to read or change web pages and cannot publish, comment on or like anything.',
    'It only receives the text you select yourself, and only when you choose the command in the context menu.',
    'Selected text is not saved. It is kept in memory while the check runs and disappears when the panel is closed or cleared.',
    'In demo mode nothing leaves your computer. In proxy mode the selected text and the desired answer language are sent to your local proxy, which passes them on to an external AI service and fetches source pages from the web. The text therefore leaves your computer.',
    'Only your settings are saved, locally in the browser.',
  ],
};
