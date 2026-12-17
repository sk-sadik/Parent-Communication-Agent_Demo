// All parent/teacher-facing text. English and Telugu (per-guardian language).
// No secrets, IDs or internal details belong in these strings.

import type { Language } from "../generated/prisma/enums.js";
import type { QuestionCategory } from "../services/classifier.js";
import type { ConsentStateByCategory } from "../services/consentService.js";
import { formatDate } from "../services/format.js";

// Shared by /consent and /privacy so both always show the same state.
function consentStatusText(
  state: ConsentStateByCategory,
  language: Language,
): string {
  const categoryLabels = {
    data_processing: {
      en: "School data (attendance, marks, fees)",
      te: "పాఠశాల డేటా (హాజరు, మార్కులు, ఫీజు)",
    },
    announcements: { en: "Class announcements", te: "తరగతి ప్రకటనలు" },
    fee_alerts: { en: "Fee reminders", te: "ఫీజు గుర్తుచేయడం" },
  } as const;

  const lines =
    language === "te" ? ["మీ అనుమతి స్థితి:", ""] : ["Your permission settings:", ""];

  for (const category of ["data_processing", "announcements", "fee_alerts"] as const) {
    const status = state[category];
    const mark = status === "granted" ? "[x]" : "[ ]";
    const label =
      status === "granted"
        ? language === "te"
          ? "అంగీకరించారు"
          : "agreed"
        : status === "withdrawn"
          ? language === "te"
            ? "ఉపసంహరించారు"
            : "withdrawn"
          : language === "te"
            ? "ఇంకా నిర్ణయించలేదు"
            : "not set";
    lines.push(`${mark} ${categoryLabels[category][language]} — ${label}`);
  }

  return lines.join("\n");
}

export const messages = {
  needCode(): string {
    return (
      "Welcome!\n\n" +
      "To link your account, send /start followed by the one-time activation code from your school.\n" +
      "Example: /start PARENT-A1B2\n\n" +
      "మీ ఖాతాను లింక్ చేయడానికి, పాఠశాల నుండి వచ్చిన ఒకసారి వాడే కోడ్‌తో /start కోడ్ పంపండి.\n" +
      "ఉదాహరణ: /start PARENT-A1B2"
    );
  },

  languagePrompt(name: string): string {
    return (
      `Hello ${name}! Your account is linked.\n` +
      "Please choose your language.\n\n" +
      "దయచేసి మీ భాషను ఎంచుకోండి."
    );
  },

  welcome(name: string, language: Language): string {
    if (language === "te") {
      return (
        `స్వాగతం, ${name}!\n\n` +
        "మీరు ఇప్పుడు AI సహాయకుడితో మాట్లాడుతున్నారు. ఇది మీ పిల్లల హాజరు, మార్కులు, ఫీజు వివరాలు " +
        "మరియు పాఠశాల ప్రకటనలను అందిస్తుంది. ఇది ఉపాధ్యాయుల స్థానాన్ని భర్తీ చేయదు.\n\n" +
        "మీరు ఇలా అడగవచ్చు:\n" +
        "• నా పిల్లల హాజరు ఎలా ఉంది?\n" +
        "• మార్కులు ఎలా ఉన్నాయి?\n" +
        "• ఫీజు బాకీ ఉందా?\n" +
        "• తరగతికి ఏమైనా ప్రకటనలు ఉన్నాయా?\n\n" +
        "నేను ఏమి చేయగలనో తెలుసుకోవడానికి /help పంపండి.\n" +
        "భాష మార్చడానికి /language పంపండి."
      );
    }

    return (
      `Welcome, ${name}!\n\n` +
      "You are talking to an AI assistant. It shares attendance, marks, fee updates and school " +
      "announcements for your child, and never replaces your child's teacher.\n\n" +
      "You can ask questions like:\n" +
      "• What is my child's attendance?\n" +
      "• How are the marks?\n" +
      "• Are there any fees due?\n" +
      "• Any announcements for the class?\n\n" +
      "Send /help to see what I can do.\n" +
      "To change your language, send /language."
    );
  },

  /** Short greeting: friendly, no data and no teacher escalation. */
  greeting(name: string, language: Language): string {
    if (language === "te") {
      return (
        `నమస్కారం ${name}!\n` +
        "నేను మీ పిల్లల హాజరు, మార్కులు, ఫీజు మరియు తరగతి ప్రకటనల గురించి సహాయం చేయగలను. " +
        "ఉదాహరణలకు /help పంపండి."
      );
    }
    return (
      `Hello ${name}!\n` +
      "I can help with your child's attendance, marks, fees and class announcements. " +
      "Send /help to see examples."
    );
  },

  /** Parent help: only what a parent can do, in their saved language. */
  parentHelp(language: Language): string {
    if (language === "te") {
      return (
        "నేను మీ పిల్లల పాఠశాల సహాయకుడిని (AI). నేను ఇవి చేయగలను:\n" +
        "• హాజరు చెప్పగలను — ఉదా: నా పిల్లల హాజరు ఎలా ఉంది?\n" +
        "• మార్కులు, ప్రగతిని సరళమైన వివరణతో చెప్పగలను\n" +
        "• ఫీజు బాకీలు చెప్పగలను\n" +
        "• తరగతి ప్రకటనలు చూపగలను\n" +
        "• భాష మార్చగలను — /language\n\n" +
        "మీరు ఉపాధ్యాయుడిని అడగాలనుకునే ప్రశ్న పంపితే, నేను దానిని మీ పిల్లల ఉపాధ్యాయుడికి పంపుతాను. " +
        "ఇలాంటి ప్రశ్నలకు నేను స్వయంగా సమాధానం ఇవ్వను."
      );
    }
    return (
      "I am your child's school AI assistant. I can help with:\n" +
      "• Attendance — e.g. What is my child's attendance?\n" +
      "• Marks and progress, with a short explanation\n" +
      "• Fee dues\n" +
      "• Class announcements\n" +
      "• Changing your language — /language\n\n" +
      "If you send a question that needs a teacher, I forward it to your child's teacher. " +
      "I do not answer those questions myself."
    );
  },

  /** Teacher help: only what a teacher can do. */
  teacherHelp(language: Language = "en"): string {
    if (language === "te") {
      return (
        "ఉపాధ్యాయ ఆదేశాలు:\n" +
        "• /announce — తరగతి ప్రకటన రూపొందించండి (Approve చేసిన తర్వాతే తల్లిదండ్రులకు పంపబడుతుంది)\n" +
        "• /escalations — తల్లిదండ్రుల నుండి తెరిచి ఉన్న ప్రశ్నలు\n" +
        "• /trigger_fee_reminder — మీ తరగతి ఫీజు గుర్తుచేయడం పంపండి\n" +
        "• /cancel — ప్రస్తుత సందేశాన్ని రద్దు చేయండి\n" +
        "• /help — ఈ సహాయం"
      );
    }
    return (
      "Teacher commands:\n" +
      "• /announce — create a class announcement (it is sent only after you Approve it)\n" +
      "• /escalations — open questions from parents\n" +
      "• /trigger_fee_reminder — send fee reminders for your class\n" +
      "• /cancel — cancel the current message\n" +
      "• /help — this help"
    );
  },

  teacherLinked(name: string, assignedClass: string, language: Language = "en"): string {
    if (language === "te") {
      return (
        `నమస్కారం ${name}!\n\n` +
        `మీరు తరగతి ${assignedClass} ఉపాధ్యాయుడిగా లింక్ అయ్యారు.\n` +
        "ఈ తరగతికి సంబంధించిన ప్రకటనలు మరియు తల్లిదండ్రుల ప్రశ్నలు మీకు వస్తాయి. " +
        "ఆదేశాల కోసం /help పంపండి."
      );
    }
    return (
      `Hello ${name}!\n\n` +
      `You are linked as a teacher for class ${assignedClass}.\n` +
      "You will receive class announcements and parent questions for this class. " +
      "Send /help to see the teacher commands."
    );
  },

  // Used for invalid, expired and reused codes alike: do not tell a stranger
  // which one it was.
  linkFailed(): string {
    return (
      "We could not link this account.\n" +
      "The activation code is not valid, has expired, or has already been used. " +
      "Please ask your school for a new one-time code.\n\n" +
      "ఈ ఖాతాను లింక్ చేయలేకపోయాము. కోడ్ చెల్లనిది, గడువు ముగిసింది లేదా ఇప్పటికే ఉపయోగించబడింది. " +
      "దయచేసి పాఠశాల నుండి కొత్త కోడ్ తీసుకోండి."
    );
  },

  alreadyLinked(): string {
    return (
      "This Telegram account is already linked to a school account, so the new code was not used.\n" +
      "If you need to change it, please contact the school office.\n" +
      "To change your language, send /language.\n\n" +
      "ఈ టెలిగ్రామ్ ఖాతా ఇప్పటికే పాఠశాల ఖాతాకు లింక్ అయింది. మార్పు కోసం పాఠశాల కార్యాలయాన్ని సంప్రదించండి.\n" +
      "భాష మార్చడానికి /language పంపండి."
    );
  },

  unknownChat(): string {
    return (
      "This chat is not linked to a school account yet.\n" +
      "Please get an activation code from your school, then send: /start CODE\n\n" +
      "ఈ చాట్ ఇంకా పాఠశాల ఖాతాకు లింక్ కాలేదు. దయచేసి పాఠశాల నుండి యాక్టివేషన్ కోడ్ తీసుకుని /start కోడ్ పంపండి."
    );
  },

  languageNotAvailable(): string {
    return (
      "Language selection is available to parents after linking with /start CODE.\n\n" +
      "భాష ఎంపిక లింక్ అయిన తర్వాత మాత్రమే అందుబాటులో ఉంటుంది."
    );
  },

  chooseChild(language: Language): string {
    if (language === "te") {
      return "మీరు ఏ పిల్లల గురించి అడుగుతున్నారు? దయచేసి క్రింద ఎంచుకోండి.";
    }
    return "Which child do you mean? Please choose below.";
  },

  otherQuestion(language: Language): string {
    if (language === "te") {
      return (
        "నేను మీ పిల్లల హాజరు, మార్కులు, ఫీజు మరియు తరగతి ప్రకటనల గురించి సహాయం చేయగలను. " +
        "ఇతర ప్రశ్నలను నేను మీ పిల్లల ఉపాధ్యాయుడికి పంపుతాను; ఉపాధ్యాయుడు ఇక్కడ సమాధానం ఇస్తారు."
      );
    }
    return (
      "I can help with attendance, marks, fees and class announcements for your child. " +
      "For other questions I will forward your message to your child's teacher, " +
      "and the teacher will reply to you here."
    );
  },

  escalated(language: Language): string {
    if (language === "te") {
      return (
        "మీ ప్రశ్నకు ధన్యవాదాలు. మీ ప్రశ్నను మీ పిల్లల ఉపాధ్యాయుడికి పంపాను. " +
        "ఉపాధ్యాయుడు ఇక్కడ మీకు సమాధానం ఇస్తారు. ఇలాంటి ప్రశ్నలకు నేను స్వయంగా సమాధానం ఇవ్వలేను."
      );
    }
    return (
      "Thank you for telling me. I have sent your question to your child's teacher, " +
      "and a teacher will reply to you here. I cannot answer this kind of question myself."
    );
  },

  noData(category: QuestionCategory, studentName: string, language: Language): string {
    const subject =
      category === "attendance"
        ? { en: "attendance records", te: "హాజరు నమోదులు" }
        : category === "marks" || category === "progress"
          ? { en: "marks records", te: "మార్కుల నమోదులు" }
          : category === "fees"
            ? { en: "fee records", te: "ఫీజు నమోదులు" }
            : { en: "approved announcements", te: "ఆమోదించిన ప్రకటనలు" };

    if (language === "te") {
      return (
        `${studentName} కోసం ${subject.te} ఇంకా లేవు, కాబట్టి నేను అంచనా వేయలేను. ` +
        "ఇది తప్పుగా అనిపిస్తే దయచేసి పాఠశాల కార్యాలయాన్ని సంప్రదించండి."
      );
    }
    return (
      `There are no ${subject.en} for ${studentName} yet, so I cannot calculate an answer. ` +
      "If this looks wrong, please contact the school office."
    );
  },

  noChildren(language: Language): string {
    if (language === "te") {
      return (
        "ఈ ఖాతాకు ధృవీకరించిన పిల్లలు ఎవరూ లింక్ కాలేదు. " +
        "దయచేసి పాఠశాల కార్యాలయాన్ని సంప్రదించండి."
      );
    }
    return (
      "No verified child is linked to this account yet. Please contact the school office."
    );
  },

  notAllowed(language: Language): string {
    if (language === "te") {
      return "మీరు మీ పిల్లల సమాచారాన్ని మాత్రమే చూడగలరు.";
    }
    return "You can only see information for your own children.";
  },

  teacherOnly(language: Language): string {
    if (language === "te") {
      return (
        "ఈ ఆదేశం ఉపాధ్యాయులకు మాత్రమే. " +
        "మీ పిల్లల హాజరు, మార్కులు, ఫీజు మరియు తరగతి ప్రకటనల గురించి నేను సహాయం చేయగలను."
      );
    }
    return (
      "This command is for teachers only. " +
      "I can help you with your child's attendance, marks, fees and class announcements."
    );
  },

  teacherNoClass(): string {
    return (
      "Your teacher account is not assigned to a class yet. Please contact the school office.\n\n" +
      "మీ ఉపాధ్యాయ ఖాతాకు ఇంకా తరగతి కేటాయించలేదు. దయచేసి పాఠశాల కార్యాలయాన్ని సంప్రదించండి."
    );
  },

  cancelled(): string {
    return (
      "Cancelled. Send a command to start again.\n\n" +
      "రద్దు చేయబడింది. మళ్లీ ప్రారంభించడానికి ఆదేశం పంపండి."
    );
  },

  /** Non-text messages (photos, stickers) are never sent to the AI or a teacher. */
  textOnly(language: Language): string {
    if (language === "te") {
      return "దయచేసి మీ ప్రశ్నను వచన సందేశంగా పంపండి.";
    }
    return "Please send your question as a text message.";
  },

  // Consent and privacy. The demo only ever holds synthetic data, and this text
  // says so plainly. Nothing here asks for more data than the school already has.

  consentNotice(language: Language): string {
    if (language === "te") {
      return (
        "మీరు AI సహాయకుడితో మాట్లాడుతున్నారు. ఇది ఒక డెమో; ఇక్కడ ఉన్న విద్యార్థి డేటా కల్పితమైనది.\n\n" +
        "మీ పిల్లల హాజరు, మార్కులు, ఫీజు వివరాలు మరియు తరగతి ప్రకటనలు చూపడానికి నేను మీ అనుమతి కావాలి. " +
        "మీరు ఎప్పుడైనా /withdraw పంపి అనుమతిని ఉపసంహరించుకోవచ్చు.\n\n" +
        "కొనసాగించడానికి 'అంగీకరిస్తున్నాను' నొక్కండి. వివరాలకు /privacy పంపండి."
      );
    }
    return (
      "You are talking to an AI assistant. This is a demo, and the student data here is synthetic.\n\n" +
      "To show your child's attendance, marks, fee details and class announcements, I need your " +
      "permission to process this school data. You can withdraw it at any time with /withdraw.\n\n" +
      "Tap \"I agree\" to continue. Send /privacy for details."
    );
  },

  consentGranted(language: Language): string {
    if (language === "te") {
      return (
        "ధన్యవాదాలు. మీరు ఇప్పుడు హాజరు, మార్కులు, ఫీజు మరియు తరగతి ప్రకటనల గురించి అడగవచ్చు. " +
        "మీ అనుమతిని ఎప్పుడైనా /withdraw తో ఉపసంహరించుకోవచ్చు."
      );
    }
    return (
      "Thank you. You can now ask about attendance, marks, fees and class announcements. " +
      "You can withdraw your permission at any time with /withdraw."
    );
  },

  consentDeclined(language: Language): string {
    if (language === "te") {
      return (
        "సరే. మీరు అంగీకరించే వరకు నేను పాఠశాల డేటాను చూపను. " +
        "మళ్లీ అనుమతి ఇవ్వడానికి /consent పంపండి."
      );
    }
    return (
      "No problem. I will not share school data until you agree. " +
      "Send /consent whenever you want to review or agree."
    );
  },

  consentRequired(language: Language): string {
    if (language === "te") {
      return (
        "పాఠశాల డేటాను చూపడానికి ముందు మీ అనుమతి కావాలి. " +
        "దయచేసి /consent పంపి 'అంగీకరిస్తున్నాను' నొక్కండి. వివరాలకు /privacy."
      );
    }
    return (
      "I need your permission before I can share school data. " +
      "Send /consent and tap \"I agree\". Send /privacy for details."
    );
  },

  consentStatus(state: ConsentStateByCategory, language: Language): string {
    const base = consentStatusText(state, language);
    if (Object.values(state).every((value) => value === "granted")) {
      return base;
    }
    return (
      base +
      "\n\n" +
      (language === "te"
        ? "అనుమతి ఇవ్వడానికి క్రింది బటన్ నొక్కండి. ఉపసంహరించడానికి /withdraw పంపండి."
        : "Tap the button below to agree. Send /withdraw to remove permission.")
    );
  },

  privacyNotice(state: ConsentStateByCategory, language: Language): string {
    const status = consentStatusText(state, language);

    if (language === "te") {
      return (
        "గోప్యతా సమాచారం (డెమో)\n\n" +
        "• ఈ బాట్ డెమో కోసం మాత్రమే; విద్యార్థి డేటా కల్పితమైనది.\n" +
        "• నేను పాఠశాల రికార్డుల నుండి హాజరు, మార్కులు, ఫీజు మరియు ప్రకటనలను మాత్రమే చూస్తాను.\n" +
        "• గణనలు (శాతం, సగటు, బాకీ) బ్యాకెండ్‌లో లెక్కిస్తారు; AI కేవలం వివరణ ఇస్తుంది.\n" +
        "• AIకి పేర్లు, ఫోన్ నంబర్లు, చిరునామాలు పంపబడవు — 'Student A' వంటి గుర్తింపు లేని వివరాలే పంపబడతాయి.\n" +
        "• ఉపాధ్యాయుడికి పంపే ప్రశ్నలు మినహా, మీ ప్రశ్న వచనం ఆడిట్ లాగ్‌లో నిల్వ చేయబడదు.\n" +
        "• మీరు /withdraw తో అనుమతిని ఉపసంహరించుకోవచ్చు; అప్పుడు డేటా సమాధానాలు, ప్రకటనలు, ఫీజు గుర్తుచేయడం ఆగిపోతాయి.\n\n" +
        status
      );
    }

    return (
      "Privacy notice (demo)\n\n" +
      "• This bot is a demo; all student data is synthetic.\n" +
      "• I only read attendance, marks, fees and announcements from school records.\n" +
      "• Percentages, averages, trends and dues are calculated by school code; the AI only explains them.\n" +
      "• The AI never receives names, phone numbers or addresses — only pseudonymized facts such as \"Student A\".\n" +
      "• Your question text is not stored in the audit log, except questions forwarded to your child's teacher.\n" +
      "• You can withdraw permission with /withdraw. Data answers, announcements and fee reminders then stop.\n\n" +
      status
    );
  },

  consentWithdrawn(language: Language): string {
    if (language === "te") {
      return (
        "మీ అనుమతి ఉపసంహరించబడింది. ఇప్పుడు నేను పాఠశాల డేటాను చూపను, ప్రకటనలు లేదా ఫీజు గుర్తుచేయడం పంపను. " +
        "మళ్లీ అనుమతి ఇవ్వడానికి /consent పంపండి."
      );
    }
    return (
      "Your permission has been withdrawn. I will not share school data, announcements or fee reminders now. " +
      "Send /consent to agree again."
    );
  },

  announcePrompt(): string {
    return (
      "Send the announcement text for your class.\n" +
      "You can also use /announce followed by the text in one message.\n" +
      "Send /cancel to stop."
    );
  },

  announceEditPrompt(): string {
    return "Send the replacement announcement text. Send /cancel to stop.";
  },

  announceEmpty(): string {
    return (
      "The announcement text was empty. Send /announce to try again.\n\n" +
      "ప్రకటన వచనం ఖాళీగా ఉంది. మళ్లీ ప్రయత్నించడానికి /announce పంపండి."
    );
  },

  announceDraft(className: string, text: string, usedAi: boolean): string {
    return (
      `Draft announcement for class ${className}` +
      (usedAi ? " (wording improved by AI)" : "") +
      `:\n\n${text}\n\n` +
      "Approve, edit or reject this announcement."
    );
  },

  announceRejected(): string {
    return "Announcement rejected. It will not be sent to parents.";
  },

  announceNotDraft(): string {
    return (
      "This announcement can no longer be edited or rejected. It was already approved or rejected.\n\n" +
      "ఈ ప్రకటనను ఇకపై మార్చడం లేదా తిరస్కరించడం సాధ్యం కాదు. ఇది ఇప్పటికే ఆమోదించబడింది లేదా తిరస్కరించబడింది."
    );
  },

  announceRejectedReminder(): string {
    return (
      "This announcement was rejected earlier, so it cannot be sent.\n\n" +
      "ఈ ప్రకటన ఇంతకుముందు తిరస్కరించబడింది, కాబట్టి దానిని పంపలేము."
    );
  },

  announceDeliveryReport(report: {
    alreadyDelivered: boolean;
    sent: number;
    skippedUnlinked: number;
    skippedConsent: number;
    failed: number;
  }): string {
    if (report.alreadyDelivered) {
      return "This announcement was already delivered. Nothing was sent again.";
    }

    const lines = [
      `Announcement delivered to ${report.sent} parent${report.sent === 1 ? "" : "s"}.`,
    ];
    if (report.skippedUnlinked > 0) {
      lines.push(
        `${report.skippedUnlinked} parent${report.skippedUnlinked === 1 ? " was" : "s were"} skipped: no linked Telegram chat.`,
      );
    }
    if (report.skippedConsent > 0) {
      lines.push(
        `${report.skippedConsent} parent${report.skippedConsent === 1 ? " was" : "s were"} skipped: no permission for announcements.`,
      );
    }
    if (report.failed > 0) {
      lines.push(
        `Delivery failed for ${report.failed} parent${report.failed === 1 ? "" : "s"}.`,
      );
    }
    return lines.join("\n");
  },

  escalationForTeacher(studentName: string, question: string): string {
    return (
      "New question from a parent\n\n" +
      `Student: ${studentName}\n` +
      `Question: ${question}\n\n` +
      "Tap Reply to answer the parent."
    );
  },

  escalationReplyPrompt(studentName: string, question: string): string {
    return (
      `Reply to the parent of ${studentName} about:\n\n"${question}"\n\n` +
      "Send your reply as the next message. Send /cancel to stop."
    );
  },

  escalationReplySent(): string {
    return "Your reply was sent to the parent and the escalation is now closed.";
  },

  escalationReplyFailed(reason: string): string {
    return `The escalation was closed and your reply was saved, but it could not be delivered to the parent (${reason}).`;
  },

  escalationReplyClosed(): string {
    return "This escalation is already closed.";
  },

  escalationUnavailable(): string {
    return "This escalation is already closed or is not for your class.";
  },

  escalationReplyEmpty(): string {
    return "The reply was empty. Send your reply as a text message.";
  },

  escalationReplyWrongClass(): string {
    return "This escalation is not for your class.";
  },

  escalationReplyConsent(language: Language = "en"): string {
    if (language === "te") {
      return (
        "తల్లిదండ్రులు తమ అనుమతిని ఉపసంహరించుకున్నారు, కాబట్టి సమాధానం పంపబడలేదు. " +
        "ప్రశ్న ఇంకా తెరిచి ఉంది."
      );
    }
    return (
      "The parent has withdrawn permission, so the reply was not sent. " +
      "The escalation is still open."
    );
  },

  escalationNotFound(): string {
    return "That escalation no longer exists.";
  },

  teacherReply(teacherName: string, reply: string, language: Language): string {
    if (language === "te") {
      return `${teacherName} గారి సమాధానం:\n\n${reply}`;
    }
    return `Reply from ${teacherName}:\n\n${reply}`;
  },

  escalationList(
    className: string,
    items: readonly { studentName: string; question: string; createdAt: Date }[],
    language: Language = "en",
  ): string {
    if (items.length === 0) {
      return language === "te"
        ? `తరగతి ${className}కు తెరిచి ఉన్న ప్రశ్నలు లేవు.`
        : `No open escalations for class ${className}.`;
    }

    const lines = [
      language === "te"
        ? `తరగతి ${className} తెరిచి ఉన్న ప్రశ్నలు:`
        : `Open escalations for class ${className}:`,
    ];
    items.forEach((item, index) => {
      lines.push(
        `${index + 1}. ${item.studentName} — ${item.question} (${formatDate(
          item.createdAt,
          language,
        )})`,
      );
    });
    lines.push(
      "",
      language === "te"
        ? "సమాధానం ఇవ్వడానికి Reply నొక్కండి."
        : "Tap Reply to answer a parent.",
    );
    return lines.join("\n");
  },

  feeReminderHeader(studentName: string, className: string, language: Language): string {
    if (language === "te") {
      return `ఫీజు గుర్తుచేయడం: ${studentName} (తరగతి ${className})`;
    }
    return `Fee reminder for ${studentName} (class ${className})`;
  },

  feeReminderFooter(language: Language): string {
    if (language === "te") {
      return (
        "దయచేసి గడువు తేదీలోగా చెల్లించండి. " +
        "మీరు ఇప్పటికే చెల్లించి ఉంటే పాఠశాల కార్యాలయాన్ని సంప్రదించండి."
      );
    }
    return (
      "Please pay by the due date. " +
      "If you have already paid, please contact the school office."
    );
  },

  feeReminderReport(report: {
    sent: number;
    sentFees: number;
    students: number;
    skipped: Record<string, number>;
  }): string {
    const lines = [
      `Fee reminders sent: ${report.sent} message${report.sent === 1 ? "" : "s"} covering ${
        report.sentFees
      } fee${report.sentFees === 1 ? "" : "s"} (${report.students} student${
        report.students === 1 ? "" : "s"
      } checked).`,
    ];

    const labels: Record<string, string> = {
      no_consent: "guardian has not agreed to fee alerts",
      no_dues: "no dues",
      no_fee_contact: "no fee-contact guardian",
      no_telegram: "guardian has no linked Telegram chat",
      already_sent: "already reminded",
      delivery_failed: "delivery failed",
    };

    const skipped = Object.entries(report.skipped)
      .filter(([, count]) => count > 0)
      .map(([reason, count]) => `${count} ${labels[reason] ?? reason}`);

    if (skipped.length > 0) {
      lines.push(`Skipped: ${skipped.join(", ")}.`);
    }
    return lines.join("\n");
  },

  teacherPlaceholder(): string {
    return "You are linked as a teacher. Send /help to see the teacher commands.";
  },

  /** Friendly DB/sleeping-database fallback. Bilingual like genericError. */
  databaseBusy(): string {
    return (
      "The school system is waking up or busy right now. Please try again in a moment.\n\n" +
      "పాఠశాల వ్యవస్థ ఇప్పుడు బిజీగా ఉంది. దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి."
    );
  },

  genericError(): string {
    return (
      "Something went wrong. Please try again in a moment.\n\n" +
      "ఏదో తప్పు జరిగింది. దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి."
    );
  },
};
